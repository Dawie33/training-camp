import { Injectable, Logger } from '@nestjs/common'
import { Knex } from 'knex'
import { InjectModel } from 'nest-knexjs'
import { isISO8601 } from 'class-validator'
import { AnalyticsService } from 'src/analytics/analytics.service'
import type { RunningResult } from 'src/analytics/types/analytics.types'
import type { PerformanceDiagnosticSummary, RunningDiagnostic } from 'src/common/ai/diagnostic.types'
import { parseStoredInjuries } from 'src/common/injuries/injury.schema'
import { toDateOnly, toParisDate } from 'src/common/utils/date-only'
import {
  readStoredProfileField,
  SchedulePreferencesSchema,
  StoredGoalsSchema,
  StoredLimitationsSchema,
  TrainingPreferencesSchema,
} from 'src/common/profile/profile.schema'
import { RecommendedExerciseSchema } from 'src/skills/schemas/skill-program.schema'
import type {
  ActiveSkillContext,
  ProgressionReportSummary,
  RecentAnalysis,
  RecentSession,
  UserAIContext,
} from './types/user-context.types'

/**
 * Agrège le contexte complet d'un utilisateur (profil, 1RMs, équipements, historique
 * multi-sport, compétences actives, rapports de progression) pour les services de
 * génération IA. Le résultat est mis en cache en mémoire par utilisateur (TTL 30 min).
 */
@Injectable()
export class UserContextService {
  private readonly logger = new Logger(UserContextService.name)

  private parseSkillExercises(value: unknown, stepId: string): ActiveSkillContext['recommended_exercises'] {
    if (value == null) return []
    let decoded: unknown = value
    if (typeof value === 'string') {
      try {
        decoded = JSON.parse(value)
      } catch {
        this.logger.warn(`Exercices de skill ignores : JSON invalide (etape ${stepId})`)
        return []
      }
    }
    const parsed = RecommendedExerciseSchema.array().safeParse(decoded)
    if (!parsed.success) {
      this.logger.warn(`Exercices de skill ignores : structure invalide (etape ${stepId})`)
      return []
    }
    return parsed.data
  }
  private readonly cache = new Map<string, { data: UserAIContext; expiresAt: number }>()
  private readonly pending = new Map<string, Promise<UserAIContext>>()
  private readonly TTL_MS = 30 * 60 * 1000

  constructor(
    @InjectModel() private readonly knex: Knex,
    private readonly analyticsService: AnalyticsService
  ) {}

  /**
   * Invalide le contexte IA mis en cache pour un utilisateur, à appeler après toute
   * modification de son profil, de ses 1RMs, équipements ou historique.
   * @param userId ID de l'utilisateur
   */
  invalidateCache(userId: string): void {
    this.cache.delete(userId)
    this.pending.delete(userId)
  }

  /**
   * Récupère (ou construit et met en cache) le contexte IA complet d'un utilisateur.
   * @param userId ID de l'utilisateur
   * @returns Le contexte utilisateur agrégé
   */
  async getUserAIContext(userId: string): Promise<UserAIContext> {
    const cached = this.cache.get(userId)
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data
    }
    const existing = this.pending.get(userId)
    if (existing) return existing

    const load = this.loadUserAIContext(userId)
    this.pending.set(userId, load)
    try {
      const data = await load
      if (this.pending.get(userId) === load) {
        this.cache.set(userId, { data, expiresAt: Date.now() + this.TTL_MS })
      }
      return data
    } finally {
      if (this.pending.get(userId) === load) this.pending.delete(userId)
    }
  }

  private async loadUserAIContext(userId: string): Promise<UserAIContext> {
    const [
      profile,
      oneRepMaxes,
      cfSessions,
      recentAnalysesRaw,
      activeSkillsRaw,
      completedSkillNames,
      progressionReportsRaw,
    ] = await Promise.all([
      this.knex('users')
        .select(
          'sport_level',
          'height',
          'weight',
          'body_fat_percentage',
          'benchmark_results',
          'injuries',
          'physical_limitations',
          'global_goals',
          'equipment_available',
          'training_preferences',
          'schedule_preferences',
          'dateOfBirth',
          'gender',
          'resting_heart_rate',
          'max_heart_rate'
        )
        .where('id', userId)
        .first(),

      this.knex('one_rep_maxes').select('lift', 'value').where('user_id', userId).orderBy('lift'),

      this.knex('workout_sessions as ws')
        .leftJoin('workouts as w', 'ws.workout_id', 'w.id')
        .leftJoin('personalized_workouts as pw', 'ws.personalized_workout_id', 'pw.id')
        .select(
          'ws.started_at',
          'ws.completed_at',
          this.knex.raw("ws.results->'exercise_results' as exercise_results"),
          this.knex.raw("COALESCE(ws.results->>'rpe', ws.results->>'perceived_effort') as perceived_effort"),
          this.knex.raw("COALESCE(w.workout_type, pw.plan_json->>'workout_type') as workout_type")
        )
        .where('ws.user_id', userId)
        .whereNotNull('ws.completed_at')
        .whereRaw("ws.started_at >= NOW() - INTERVAL '21 days'")
        .orderBy('ws.started_at', 'desc'),

      this.knex('workout_sessions as ws')
        .leftJoin('workouts as w', 'ws.workout_id', 'w.id')
        .select('ws.started_at', 'ws.ai_analysis', 'w.name as workout_name')
        .where('ws.user_id', userId)
        .whereNotNull('ws.ai_analysis')
        .orderBy('ws.started_at', 'desc')
        .limit(5),

      this.knex('skill_programs as sp')
        .join('skill_program_steps as sps', function () {
          this.on('sps.program_id', '=', 'sp.id').andOnVal('sps.status', 'in_progress')
        })
        .leftJoin('skill_progress_logs as spl', 'spl.step_id', 'sps.id')
        .where('sp.user_id', userId)
        .where('sp.status', 'active')
        .select(
          'sp.id as program_id',
          'sp.skill_name',
          'sp.skill_category',
          'sps.id as step_id',
          'sps.title as step_title',
          'sps.description as step_description',
          'sps.recommended_exercises',
          'sps.coaching_tips',
          this.knex.raw('MAX(spl.session_date) as last_trained')
        )
        .groupBy(
          'sp.id',
          'sp.skill_name',
          'sp.skill_category',
          'sps.id',
          'sps.title',
          'sps.description',
          'sps.recommended_exercises',
          'sps.coaching_tips'
        ),

      this.knex('skill_programs').where({ user_id: userId, status: 'completed' }).pluck('skill_name') as Promise<
        string[]
      >,

      this.knex('tracking_reports')
        .where('user_id', userId)
        .select('sport', 'period_months', 'report', 'generated_at')
        .orderBy('generated_at', 'desc'),
    ])

    const cfMapped: RecentSession[] = (cfSessions ?? []).map(
      (s: { started_at: string; completed_at: string; workout_type?: string; perceived_effort?: string; exercise_results?: unknown }) => {
        const start = new Date(s.started_at)
        const end = new Date(s.completed_at)
        const exerciseLoads = (Array.isArray(s.exercise_results) ? s.exercise_results : []).flatMap(raw => {
          const result = ExerciseResultSchema.safeParse(raw)
          if (!result.success || !result.data.load_kg) return []
          const { name, load_kg, sets_completed, reps_completed } = result.data
          return [{ name, load_kg, sets_completed, reps_completed }]
        })
        return {
          date: toParisDate(start),
          sport: 'crossfit' as const,
          workout_type: s.workout_type ?? undefined,
          duration_minutes: Math.round((end.getTime() - start.getTime()) / 60000),
          perceived_effort: s.perceived_effort ? Number(s.perceived_effort) : undefined,
          ...(exerciseLoads.length > 0 && { exerciseLoads }),
        }
      }
    )

    const recentSessionsMapped = [...cfMapped].sort((a, b) => b.date.localeCompare(a.date))

    const recentAnalyses: RecentAnalysis[] = (recentAnalysesRaw ?? [])
      .map((row: { started_at: string; ai_analysis: unknown; workout_name?: string }) => {
        const a = typeof row.ai_analysis === 'string' ? JSON.parse(row.ai_analysis) : row.ai_analysis
        if (!a) return null
        return {
          date: toParisDate(row.started_at),
          workout_name: row.workout_name ?? 'Workout inconnu',
          performance_level: a.performance_level,
          strengths: a.strengths ?? [],
          improvements: a.improvements ?? [],
          next_steps: a.next_steps ?? '',
        }
      })
      .filter(Boolean) as RecentAnalysis[]

    const activeSkills: ActiveSkillContext[] = (activeSkillsRaw ?? []).map(
      (row: {
        program_id: string
        skill_name: string
        skill_category: string
        step_id: string
        step_title: string
        step_description?: string
        recommended_exercises: unknown
        coaching_tips?: string
        last_trained: string | null
      }) => ({
        program_id: row.program_id,
        skill_name: row.skill_name,
        skill_category: row.skill_category,
        step_id: row.step_id,
        step_title: row.step_title,
        step_description: row.step_description ?? undefined,
        recommended_exercises: this.parseSkillExercises(row.recommended_exercises, row.step_id),
        coaching_tips: row.coaching_tips ?? undefined,
        last_trained: row.last_trained ?? null,
      })
    )

    const progressionReports: ProgressionReportSummary[] = (progressionReportsRaw ?? []).map(
      (row: { sport: string; period_months: number; report: unknown; generated_at: string }) => {
        const r = typeof row.report === 'string' ? JSON.parse(row.report) : (row.report as Record<string, unknown>)
        return {
          sport: row.sport,
          period_months: row.period_months,
          overall_trend: r.overall_trend as 'improving' | 'stable' | 'declining',
          period_summary: r.period_summary as string,
          strengths: (r.strengths as string[]) ?? [],
          weak_points: (r.weak_points as string[]) ?? [],
          recommendations: (r.recommendations as string[]) ?? [],
          overall_fitness_level: r.overall_fitness_level as string | undefined,
          generated_at: row.generated_at,
        }
      }
    )

    const result: UserAIContext = {
      sport_level: profile?.sport_level ?? 'intermediate',
      height: profile?.height ?? undefined,
      weight: profile?.weight ?? undefined,
      age: this.getAge(profile?.dateOfBirth),
      gender: profile?.gender ?? undefined,
      resting_heart_rate: profile?.resting_heart_rate ?? undefined,
      max_heart_rate: profile?.max_heart_rate ?? undefined,
      schedule_preferences: readStoredProfileField(
        SchedulePreferencesSchema,
        profile?.schedule_preferences,
        {},
        'schedule_preferences'
      ),
      oneRepMaxes: oneRepMaxes ?? [],
      benchmarkResults: profile?.benchmark_results ?? {},
      global_goals: readStoredProfileField(StoredGoalsSchema, profile?.global_goals, {}, 'global_goals'),
      injuries: parseStoredInjuries(profile?.injuries),
      physical_limitations: readStoredProfileField(
        StoredLimitationsSchema,
        profile?.physical_limitations,
        {},
        'physical_limitations'
      ),
      equipment_available: profile?.equipment_available ?? [],
      training_preferences: readStoredProfileField(
        TrainingPreferencesSchema.passthrough(),
        profile?.training_preferences,
        {},
        'training_preferences'
      ),
      recentSessions: recentSessionsMapped,
      recentAnalyses,
      activeSkills,
      completedSkillNames: completedSkillNames ?? [],
      progressionReports,
      diagnostic: await this.buildDiagnosticSummary(userId),
    }

    return result
  }

  private getAge(birthDate: string | Date | null | undefined): number | undefined {
    if (!birthDate) return undefined
    const date = toDateOnly(birthDate)
    const today = toParisDate(new Date())
    const age = Number(today.slice(0, 4)) - Number(date.slice(0, 4)) - (today.slice(5) < date.slice(5) ? 1 : 0)
    if (!isISO8601(date, { strict: true }) || date > today || !Number.isInteger(age) || age < 0 || age > 130) {
      this.logger.warn('Date de naissance historique invalide ignoree dans le contexte IA')
      return undefined
    }
    return age
  }

  /**
   * Condense le diagnostic calculé pour le prompt : uniquement les écarts, les manques
   * et les alertes, c'est-à-dire ce qui doit peser sur une décision de programmation.
   *
   * Ces valeurs viennent du module analytics ; l'IA les commente, elle ne les recalcule
   * jamais — un LLM n'est pas fiable pour dériver un ratio, et n'a pas les fourchettes
   * de référence qui lui donnent son sens.
   *
   * @param userId ID de l'utilisateur
   */
  private async buildDiagnosticSummary(userId: string): Promise<PerformanceDiagnosticSummary> {
    const overview = await this.analyticsService.getOverview(userId, 3)

    return {
      ratio_imbalances: overview.strength_ratios.ratios.flatMap(ratio =>
        (ratio.verdict === 'below' || ratio.verdict === 'above') && ratio.value_pct !== null
          ? [
              {
                label: ratio.label,
                value_pct: ratio.value_pct,
                target: `${ratio.target_min_pct}-${ratio.target_max_pct} %`,
                direction: ratio.verdict,
                reading: ratio.interpretation,
                estimated: ratio.based_on_estimate,
              },
            ]
          : []
      ),

      underworked_domains: overview.energy_systems.domains
        .filter(domain => overview.energy_systems.underworked.includes(domain.domain))
        .map(domain => `${domain.label} (${domain.range_label})`),

      load_zone: overview.load.acwr_zone,
      load_change_pct: overview.load.last_week_change_pct,
      most_scaled_movements: overview.movements.most_scaled,

      benchmark_trends: overview.benchmarks.slice(0, 5).map(benchmark => ({
        name: benchmark.name,
        trend: benchmark.trend,
        delta_pct: benchmark.delta_pct,
      })),

      sessions_per_week: overview.volume.avg_per_week,
      consistency_pct: overview.volume.consistency_pct,
      running: this.buildRunningDiagnostic(overview.running),
    }
  }

  /** Réduit le bloc course du diagnostic à ce que le prompt affiche. */
  private buildRunningDiagnostic(running: RunningResult | undefined): RunningDiagnostic | null {
    if (!running?.available) return null

    const zoneShare = (zones: number[]) =>
      running.zones
        ? running.zones.filter(zone => zones.includes(zone.zone)).reduce((sum, zone) => sum + zone.share_pct, 0)
        : null
    const stations = running.segments.find(segment => segment.kind === 'stations')
    const laps = running.segments.find(segment => segment.kind === 'laps')

    return {
      last_28_days_km: running.last_28_days_km,
      previous_28_days_km: running.previous_28_days_km,
      recent_pace_min_km: running.recent_pace_min_km,
      pace_change_pct: running.pace_change_pct,
      run_types: running.run_types,
      easy_zone_pct: zoneShare([1, 2]),
      hard_zone_pct: zoneShare([4, 5]),
      latest_stations: stations
        ? {
            segment_count: stations.paces_min_km.length,
            spread_pct: stations.spread_pct,
            drift_pct: stations.drift_pct,
          }
        : null,
      latest_laps:
        laps && laps.drift_pct !== null ? { segment_count: laps.paces_min_km.length, drift_pct: laps.drift_pct } : null,
      hyrox_simulations: running.hyrox_simulations.map(simulation => ({
        format: simulation.format,
        count: simulation.count,
        total_seconds: simulation.latest.total_seconds,
        run_share_pct: simulation.latest.run_share_pct,
        run_drift_pct: simulation.latest.run_drift_pct,
        delta_pct: simulation.delta_pct,
      })),
    }
  }
}
import { ExerciseResultSchema } from '../workout-sessions/schemas/session-results.schema'

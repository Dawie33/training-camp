import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { Knex } from 'knex'
import { InjectModel } from 'nest-knexjs'
import { toDateOnly } from 'src/common/utils/date-only'
import { isUniqueViolation } from 'src/common/utils/postgres-errors'
import { GoogleCalendarService } from '../google-calendar/google-calendar.service'
import { assertBeforeLinkedCompetitions } from '../race-kit/race-session-date'
import {
  CreateScheduledActivityDto,
  UnifiedActivityQueryDto,
  UpdateScheduledActivityDto,
} from './dto/scheduled-activity.dto'
import { RaceProgramReference, UnifiedActivity } from './types/unified-activity.type'

const ACTIVITY_LABELS: Record<string, string> = { skill: 'Skill', wod: 'WOD', conditioning: 'Conditioning' }

/** Index unique (user_id, scheduled_date, activity_type) : migration unique_scheduled_activity_per_day */
const UNIQUE_PER_DAY_INDEX = 'scheduled_activities_user_date_type_unique'

const alreadyScheduled = (activityType: string) =>
  new ConflictException(`Une activité ${activityType} est déjà planifiée pour cette date`)

export interface SkillEnrichment {
  title: string
  skill_program_id: string
  skill_name: string
  skill_category: string
  skill_step_title?: string
  skill_progress: number
}

@Injectable()
export class ScheduledActivitiesService {
  constructor(
    @InjectModel() private readonly knex: Knex,
    private readonly googleCalendarService: GoogleCalendarService
  ) {}

  /**
   * Enrichit un lot de programmes de skill : nom, catégorie, étape en cours et % de progression.
   * Retourne une Map indexée par skill_program_id.
   * Seuls les programmes de `userId` sont lus : un activity_id pointant vers le programme d'un autre
   * utilisateur (donnée ancienne ou modifiée) ne révèle jamais ses informations.
   */
  private async getSkillEnrichment(userId: string, programIds: string[]): Promise<Map<string, SkillEnrichment>> {
    const map = new Map<string, SkillEnrichment>()
    const uniqueIds = [...new Set(programIds.filter(Boolean))]
    if (uniqueIds.length === 0) return map

    const programs = await this.knex('skill_programs').whereIn('id', uniqueIds).where('user_id', userId)
    if (programs.length === 0) return map

    const steps = await this.knex('skill_program_steps')
      .whereIn(
        'program_id',
        programs.map(p => p.id)
      )
      .select('program_id', 'title', 'status')

    const stepsByProgram = new Map<string, Array<{ title: string; status: string }>>()
    for (const s of steps) {
      const list = stepsByProgram.get(s.program_id) ?? []
      list.push({ title: s.title, status: s.status })
      stepsByProgram.set(s.program_id, list)
    }

    for (const p of programs) {
      const programSteps = stepsByProgram.get(p.id) ?? []
      const total = programSteps.length
      const done = programSteps.filter(s => s.status === 'completed' || s.status === 'skipped').length
      const currentStep = programSteps.find(s => s.status === 'in_progress')

      map.set(p.id, {
        title: p.skill_name,
        skill_program_id: p.id,
        skill_name: p.skill_name,
        skill_category: p.skill_category,
        skill_step_title: currentStep?.title,
        skill_progress: total > 0 ? Math.round((done / total) * 100) : 0,
      })
    }

    return map
  }

  /**
   * Convertit une ligne de `scheduled_activities` en activité unifiée, enrichie du programme
   * de skill lié s'il y en a un. Seul endroit où cette conversion est faite.
   */
  private toUnifiedActivity(row: Record<string, any>, skill?: SkillEnrichment): UnifiedActivity {
    return {
      id: row.id,
      user_id: row.user_id,
      scheduled_date: toDateOnly(row.scheduled_date),
      module: row.activity_type,
      status: row.status,
      title: skill?.title ?? row.title ?? (ACTIVITY_LABELS[row.activity_type] || row.activity_type),
      ...(row.estimated_duration != null && { estimated_duration: row.estimated_duration }),
      notes: row.notes,
      location: row.location,
      created_at: row.created_at,
      updated_at: row.updated_at,
      activity_type: row.activity_type,
      ...(row.from_race_cycle && { from_race_cycle: true }),
      activity_id: row.activity_id,
      ...(skill && {
        skill_program_id: skill.skill_program_id,
        skill_name: skill.skill_name,
        skill_category: skill.skill_category,
        skill_step_title: skill.skill_step_title,
        skill_progress: skill.skill_progress,
      }),
      _source: 'scheduled_activities',
    }
  }

  /** Charge le programme de skill d'une seule ligne (création, mise à jour). */
  private async enrichOne(row: Record<string, any>): Promise<UnifiedActivity> {
    const skill =
      row.activity_type === 'skill' && row.activity_id
        ? (await this.getSkillEnrichment(row.user_id, [row.activity_id])).get(row.activity_id)
        : undefined
    return this.toUnifiedActivity(row, skill)
  }

  private async lockSkillProgram(trx: Knex.Transaction, userId: string, programId: string): Promise<void> {
    const program = await trx('skill_programs').where({ id: programId, user_id: userId }).forUpdate().first('id')
    if (!program) {
      throw new NotFoundException('Programme de skill non trouvé')
    }
  }

  private async hasSkillLog(trx: Knex.Transaction, userId: string, programId: string, date: string): Promise<boolean> {
    const log = await trx('skill_progress_logs')
      .join('skill_program_steps', 'skill_program_steps.id', 'skill_progress_logs.step_id')
      .where({
        'skill_program_steps.program_id': programId,
        'skill_progress_logs.user_id': userId,
        'skill_progress_logs.session_date': toDateOnly(date),
      })
      .first('skill_progress_logs.id')
    return !!log
  }

  /**
   * Exécute une écriture et traduit une violation de l'index unique par jour en 409.
   * La vérification préalable du service reste là pour le cas courant ; l'index couvre
   * les requêtes simultanées (double clic) qui passaient toutes les deux.
   */
  private async rejectDuplicate<T>(activityType: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write()
    } catch (error) {
      if (isUniqueViolation(error, UNIQUE_PER_DAY_INDEX)) throw alreadyScheduled(activityType)
      throw error
    }
  }

  /**
   * Retourne la liste unifiée de toutes les activités planifiées d'un utilisateur
   * (CrossFit depuis user_workout_schedule + nouveaux modules depuis scheduled_activities)
   */
  async findUnified(userId: string, query: UnifiedActivityQueryDto): Promise<UnifiedActivity[]> {
    const { start_date, end_date, status, module: moduleFilter } = query

    const activities: UnifiedActivity[] = []

    // --- CrossFit (user_workout_schedule) ---
    if (!moduleFilter || moduleFilter === 'crossfit') {
      let cfQuery = this.knex('user_workout_schedule')
        .select(
          'user_workout_schedule.*',
          this.knex.raw(`COALESCE(workouts.name, personalized_workouts.plan_json->>'name') as workout_name`),
          this.knex.raw(
            `COALESCE(workouts.workout_type, personalized_workouts.plan_json->>'workout_type') as workout_type`
          ),
          this.knex.raw(`COALESCE(workouts.difficulty, personalized_workouts.plan_json->>'difficulty') as difficulty`),
          this.knex.raw(`COALESCE(workouts.intensity, personalized_workouts.plan_json->>'intensity') as intensity`),
          this.knex.raw(
            `COALESCE(workouts.estimated_duration, CAST(NULLIF(personalized_workouts.plan_json->>'estimated_duration', '') AS INTEGER)) as estimated_duration`
          )
        )
        .leftJoin('workouts', 'user_workout_schedule.workout_id', 'workouts.id')
        .leftJoin('personalized_workouts', 'user_workout_schedule.personalized_workout_id', 'personalized_workouts.id')
        .where('user_workout_schedule.user_id', userId)

      if (start_date) cfQuery = cfQuery.where('user_workout_schedule.scheduled_date', '>=', start_date)
      if (end_date) cfQuery = cfQuery.where('user_workout_schedule.scheduled_date', '<=', end_date)
      if (status) cfQuery = cfQuery.where('user_workout_schedule.status', status)

      const cfRows = await cfQuery.orderBy('user_workout_schedule.scheduled_date', 'asc')

      for (const row of cfRows) {
        const sessionData =
          row.session_data && typeof row.session_data === 'object'
            ? (row.session_data as { title?: string; estimated_duration?: number })
            : null

        let title: string
        if (row.session_type === 'box_session') {
          title = 'Jour Box'
        } else if (row.session_type === 'rest') {
          title = 'Repos'
        } else if (row.session_type === 'program_session') {
          title = sessionData?.title || 'Séance programme'
        } else {
          title = row.workout_name || 'Workout'
        }

        activities.push({
          id: row.id,
          user_id: row.user_id,
          scheduled_date: toDateOnly(row.scheduled_date),
          module: 'crossfit',
          status: row.status,
          title,
          notes: row.notes,
          location: row.location,
          created_at: row.created_at,
          updated_at: row.updated_at,
          workout_id: row.workout_id,
          personalized_workout_id: row.personalized_workout_id,
          session_type: row.session_type,
          workout_name: row.workout_name,
          workout_type: row.workout_type,
          difficulty: row.difficulty,
          intensity: row.intensity,
          estimated_duration: row.estimated_duration ?? sessionData?.estimated_duration,
          completed_session_id: row.completed_session_id,
          program_enrollment_id: row.program_enrollment_id,
          session_data: row.session_data,
          _source: 'workout_schedule',
        })
      }
    }

    // --- Nouveaux modules (scheduled_activities) ---
    if (!moduleFilter || moduleFilter !== 'crossfit') {
      let saQuery = this.knex('scheduled_activities').where('user_id', userId)

      if (start_date) saQuery = saQuery.where('scheduled_date', '>=', start_date)
      if (end_date) saQuery = saQuery.where('scheduled_date', '<=', end_date)
      if (status) saQuery = saQuery.where('status', status)
      if (moduleFilter) saQuery = saQuery.where('activity_type', moduleFilter)

      const saRows = await saQuery.orderBy('scheduled_date', 'asc')

      // Batch-fetch les programmes de skill liés pour enrichir les créneaux skill planifiés
      const skillProgramIds = saRows.filter(r => r.activity_type === 'skill' && r.activity_id).map(r => r.activity_id)
      const skillEnrichmentMap = await this.getSkillEnrichment(userId, skillProgramIds)

      for (const row of saRows) {
        const skill =
          row.activity_type === 'skill' && row.activity_id ? skillEnrichmentMap.get(row.activity_id) : undefined
        activities.push(this.toUnifiedActivity(row, skill))
      }
    }

    if (query.include_race_programs === 'true' && activities.length > 0) {
      await this.addRaceProgramReferences(userId, activities)
    }

    // Tri global par date
    return activities.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))
  }

  private async addRaceProgramReferences(userId: string, activities: UnifiedActivity[]) {
    const links = await this.knex<
      RaceProgramReference & { scheduled_activity_id: string | null; workout_schedule_id: string | null }
    >('race_preparation_sessions as links')
      .join('race_preparations as prep', 'prep.id', 'links.preparation_id')
      .where('prep.user_id', userId)
      .whereNotNull('links.program')
      .select(
        'links.id as link_id',
        'links.preparation_id',
        'prep.name as preparation_name',
        'links.scheduled_activity_id',
        'links.workout_schedule_id'
      )
      .orderBy('prep.name')
      .orderBy('links.id')

    const bySourceAndId = new Map(activities.map(activity => [`${activity._source}:${activity.id}`, activity]))
    for (const { scheduled_activity_id, workout_schedule_id, ...reference } of links) {
      const key = scheduled_activity_id
        ? `scheduled_activities:${scheduled_activity_id}`
        : `workout_schedule:${workout_schedule_id}`
      const activity = bySourceAndId.get(key)
      if (activity) (activity.race_programs ??= []).push(reference)
    }
  }

  /**
   * Crée une nouvelle activité planifiée (nouveaux modules uniquement)
   */
  async create(
    userId: string,
    data: CreateScheduledActivityDto & { title?: string; estimated_duration?: number; from_race_cycle?: boolean },
    link?: (trx: Knex.Transaction, id: string) => Promise<void>,
    transaction?: Knex.Transaction
  ): Promise<UnifiedActivity> {
    const db = transaction ?? this.knex
    const existing = !data.from_race_cycle && await db('scheduled_activities')
      .where('user_id', userId)
      .where('scheduled_date', data.scheduled_date)
      .where('activity_type', data.activity_type)
      .first()

    if (existing) {
      throw alreadyScheduled(data.activity_type)
    }

    const insert = (db: Knex | Knex.Transaction, status: 'scheduled' | 'completed') =>
      db('scheduled_activities')
        .insert({
          user_id: userId,
          scheduled_date: data.scheduled_date,
          activity_type: data.activity_type,
          activity_id: data.activity_id || null,
          status,
          location: data.location || null,
          notes: data.notes || null,
          ...(data.from_race_cycle && { from_race_cycle: true }),
          ...(data.title !== undefined && { title: data.title, estimated_duration: data.estimated_duration }),
        })
        .returning('*')

    const [row] = await this.rejectDuplicate(data.activity_type, async () => {
      if (data.activity_type !== 'skill' || !data.activity_id) {
        if (!link) return insert(db, 'scheduled')
        const write = async (trx: Knex.Transaction) => {
          const rows = await insert(trx, 'scheduled')
          await link(trx, rows[0].id)
          return rows
        }
        return transaction ? write(transaction) : db.transaction(write)
      }
      const programId = data.activity_id
      return db.transaction(async trx => {
        await this.lockSkillProgram(trx, userId, programId)
        const logged = await this.hasSkillLog(trx, userId, programId, data.scheduled_date)
        const rows = await insert(trx, logged ? 'completed' : 'scheduled')
        if (link) await link(trx, rows[0].id)
        return rows
      })
    })

    const activity = await this.enrichOne(row)

    // Sync Google Calendar en arrière-plan (silencieux si non connecté) : la réponse n'attend pas Google
    if (!transaction) this.syncCreated(userId, activity)

    return activity
  }

  syncCreated(userId: string, activity: UnifiedActivity): void {
    void this.syncToGoogle(userId, activity.id, activity)
  }

  /**
   * Crée l'événement Google de l'activité et garde son id pour pouvoir le déplacer ou le supprimer.
   * Le titre est celui de l'activité : nom du programme pour une skill, libellé du type sinon.
   * Ne lève jamais d'erreur.
   */
  private async syncToGoogle(userId: string, id: string, activity: UnifiedActivity): Promise<void> {
    try {
      const eventId = await this.googleCalendarService.syncWorkout(userId, {
        name: activity.title,
        scheduledDate: activity.scheduled_date,
      })
      if (eventId) {
        const updated = await this.knex('scheduled_activities').where('id', id).update({ google_event_id: eventId })
        if (!updated) await this.syncDeleted(userId, eventId)
      }
    } catch {
      // Google Calendar non connecté ou erreur silencieuse
    }
  }

  /**
   * Met à jour une activité planifiée (nouveaux modules uniquement)
   */
  async update(id: string, userId: string, data: UpdateScheduledActivityDto): Promise<UnifiedActivity> {
    const newDate = data.scheduled_date ?? undefined
    const { row, googleEventId } = await this.knex.transaction(async trx => {
      const slot = () => trx('scheduled_activities').where({ id, user_id: userId })
      const schedulePatch = newDate !== undefined || data.activity_id != null
      const initial = schedulePatch ? await slot().first('activity_type', 'activity_id') : undefined
      if (schedulePatch && !initial) throw new NotFoundException('Activité non trouvée')

      const programId = initial?.activity_type === 'skill' ? data.activity_id ?? initial.activity_id : null
      if (programId && (newDate !== undefined || programId !== initial?.activity_id)) {
        // Le journal verrouille d'abord le programme, puis ses créneaux.
        await this.lockSkillProgram(trx, userId, programId)
      }

      const existing = await slot().forUpdate().first()
      if (!existing) throw new NotFoundException('Activité non trouvée')
      if (initial?.activity_type === 'skill' && initial.activity_id !== existing.activity_id) {
        throw new ConflictException('Le programme de la séance a changé ; rechargez le calendrier')
      }
      const linkedProgramId = existing.activity_type === 'skill' ? data.activity_id ?? existing.activity_id : null
      if (linkedProgramId && data.status === 'completed') {
        throw new BadRequestException('Enregistrez la seance dans le journal du programme de skill')
      }

      const dateChanged = newDate !== undefined && toDateOnly(newDate) !== toDateOnly(existing.scheduled_date)
      const programChanged = data.activity_id != null && data.activity_id !== existing.activity_id
      if (existing.status === 'completed') {
        if (existing.activity_type === 'skill' && (dateChanged || programChanged)) {
          throw new ConflictException('Une seance de skill terminee ne peut pas changer de date ou de programme')
        }
        if (dateChanged) throw new ConflictException('Une séance terminée ne peut pas être déplacée')
      }

      if (dateChanged) {
        await assertBeforeLinkedCompetitions(trx, userId, 'scheduled_activity_id', id, newDate)
        if (!existing.from_race_cycle) {
          const conflict = await trx('scheduled_activities')
            .where({ user_id: userId, scheduled_date: newDate, activity_type: existing.activity_type })
            .whereNot('id', id)
            .first()

          if (conflict) throw alreadyScheduled(existing.activity_type)
        }
      }

      const logged = dateChanged && linkedProgramId && (await this.hasSkillLog(trx, userId, linkedProgramId, newDate))
      const [row] = await this.rejectDuplicate(existing.activity_type, () =>
        slot()
          .update({
            scheduled_date: newDate ?? existing.scheduled_date,
            status: logged ? 'completed' : data.status ?? existing.status,
            activity_id: data.activity_id ?? existing.activity_id,
            location: data.location ?? existing.location,
            notes: data.notes ?? existing.notes,
            updated_at: new Date(),
          })
          .returning('*')
      )
      return { row, googleEventId: dateChanged || programChanged ? existing.google_event_id : null }
    })

    const activity = await this.enrichOne(row)

    // Date ou programme de skill changé : l'événement Google suit (silencieux en cas d'erreur Google)
    if (googleEventId) {
      await this.googleCalendarService
        .updateEvent(userId, googleEventId, { name: activity.title, scheduledDate: activity.scheduled_date })
        .catch(() => undefined)
    }

    return activity
  }

  /**
   * Supprime une activité planifiée (nouveaux modules uniquement)
   */
  async delete(id: string, userId: string): Promise<{ success: boolean }> {
    const deleted: { google_event_id: string | null }[] = await this.knex('scheduled_activities')
      .where('id', id)
      .where('user_id', userId)
      .delete(['google_event_id'])

    if (deleted.length === 0) {
      throw new NotFoundException('Activité non trouvée')
    }

    await this.syncDeleted(userId, deleted[0].google_event_id)
    return { success: true }
  }

  async syncDeleted(userId: string, googleEventId: string | null): Promise<void> {
    if (!googleEventId) return
    try {
      await this.googleCalendarService.deleteEvent(userId, googleEventId)
    } catch {
      Logger.warn('Impossible de supprimer un événement Google Calendar', ScheduledActivitiesService.name)
    }
  }

  async markAsCompleted(id: string, userId: string): Promise<UnifiedActivity> {
    return this.update(id, userId, { status: 'completed' })
  }

  async markAsSkipped(id: string, userId: string): Promise<UnifiedActivity> {
    return this.update(id, userId, { status: 'skipped' })
  }
}

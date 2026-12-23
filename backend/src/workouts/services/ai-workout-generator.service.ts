import { BadRequestException, Injectable } from '@nestjs/common'
import { z } from 'zod'
import { AIInvalidResponseException } from '../../common/ai/ai-invalid-response.exception'
import { OpenAIClientService } from '../../common/ai/openai-client.service'
import { buildCrossFitSystemPrompt, buildCrossFitWorkoutPrompt } from '../prompts/crossfit-generator.prompt'
import { buildWodLookupPrompt, buildWodTextPrompt } from '../prompts/wod-extraction.prompt'
import { GeneratedWorkoutSchema, GeneratedWorkoutValidated } from '../schemas/workout.schema'
import type { ActiveSkillContext } from 'src/user-context/types/user-context.types'
import { UserContextService } from 'src/user-context/user-context.service'

/**
 * Type pour la structure du workout généré par l'IA
 * Inféré automatiquement depuis le schéma Zod
 */
export type GeneratedWorkout = GeneratedWorkoutValidated

// Types de séance dont la structure ne prévoit pas de bloc skill_work
const SKILL_FREE_WORKOUT_TYPES = ['core', 'conditioning', 'vo2max']

// Une génération doit varier ; une extraction doit rester fidèle à la source
const GENERATION_TEMPERATURE = 0.8
const EXTRACTION_TEMPERATURE = 0.2

// Réponse de l'IA quand elle ne connaît pas le WOD demandé (voir le prompt de lookupWorkoutByName)
const UnknownWodSchema = z.object({ error: z.literal('UNKNOWN_WOD') })

/**
 * Paramètres communs à la génération d'un workout via l'IA.
 */
export interface WorkoutGenerationParams {
  workoutType?: string
  duration: number
  difficulty?: 'beginner' | 'intermediate' | 'advanced' | 'elite'
  equipment?: string[]
  focus?: string | string[]
  additionalInstructions?: string
  coachInstructions?: string
  skipSkillBlock?: boolean
}

/**
 * Génère des workouts CrossFit via OpenAI (générique ou personnalisé), retrouve des WODs
 * de référence connus et parse du texte libre en workout structuré.
 */
@Injectable()
export class AIWorkoutGeneratorService {
  constructor(
    private readonly openaiClientService: OpenAIClientService,
    private readonly userContextService: UserContextService
  ) {}

  /**
   * Génère un workout CrossFit via l'IA
   * @param params Paramètres de génération
   * @returns Le workout généré au format JSON
   */
  async generateWorkout(params: WorkoutGenerationParams): Promise<GeneratedWorkout> {
    const systemPrompt = buildCrossFitSystemPrompt(params.equipment)
    const userPrompt = buildCrossFitWorkoutPrompt({
      workoutType: params.workoutType || 'conditioning',
      duration: params.duration,
      difficulty: params.difficulty || 'intermediate',
      equipment: params.equipment,
      focus: Array.isArray(params.focus) ? params.focus.join(', ') : params.focus,
      athleteConstraints: params.additionalInstructions,
      coachInstructions: params.coachInstructions,
    })
    return this.callOpenAI('génération de workout', systemPrompt, userPrompt, GeneratedWorkoutSchema)
  }

  /**
   * Génère un workout personnalisé enrichi avec le profil complet de l'utilisateur
   * @param userId ID de l'utilisateur
   * @param params Paramètres de génération (difficulty et equipment optionnels — fallback sur profil)
   * @returns Le workout généré au format JSON
   */
  async generatePersonalizedWorkout(userId: string, params: WorkoutGenerationParams): Promise<GeneratedWorkout> {
    const context = await this.userContextService.getUserAIContext(userId)

    const difficulty =
      params.difficulty ?? (context.sport_level as WorkoutGenerationParams['difficulty']) ?? 'intermediate'
    const equipment =
      params.equipment && params.equipment.length > 0
        ? params.equipment
        : context.equipment_available.length > 0
          ? context.equipment_available
          : undefined

    const workoutType = params.workoutType || 'conditioning'

    // core, conditioning et vo2max n'ont pas de bloc skill : le travail de compétence n'y a pas sa place
    const skillInstruction =
      params.skipSkillBlock || SKILL_FREE_WORKOUT_TYPES.includes(workoutType)
        ? null
        : this.buildSkillInstruction(context.activeSkills)

    const systemPrompt = buildCrossFitSystemPrompt(equipment, context)
    const userPrompt = buildCrossFitWorkoutPrompt({
      workoutType,
      duration: params.duration,
      difficulty,
      equipment,
      focus: Array.isArray(params.focus) ? params.focus.join(', ') : params.focus,
      athleteConstraints: params.additionalInstructions,
      coachInstructions: params.coachInstructions,
      skillInstruction: skillInstruction ?? undefined,
    })
    return this.callOpenAI('génération de workout personnalisé', systemPrompt, userPrompt, GeneratedWorkoutSchema)
  }

  /**
   * Suggère le prochain workout_type CrossFit à générer en se basant sur l'historique
   * récent de l'utilisateur, pour éviter d'enchaîner systématiquement des metcons.
   * Règles issues du skill coach-crossfit : jamais deux séances de suite sur le même
   * type de stress, et la force max doit revenir 1-2x/semaine.
   */
  async suggestNextWorkoutType(userId: string): Promise<{ workoutType: string; reason: string }> {
    const context = await this.userContextService.getUserAIContext(userId)
    const recentCrossfit = context.recentSessions.filter(s => s.sport === 'crossfit' && s.workout_type)

    if (recentCrossfit.length === 0) {
      return { workoutType: 'technique_metcon', reason: "Première séance générée — pas d'historique récent." }
    }

    const rotationPool = ['technique_metcon', 'strength_max', 'conditioning', 'vo2max']
    const lastType = recentCrossfit[0].workout_type
    const last3Types = recentCrossfit.slice(0, 3).map(s => s.workout_type)

    if (!last3Types.includes('strength_max')) {
      return {
        workoutType: 'strength_max',
        reason: 'Pas de séance de force max sur les 3 dernières séances CrossFit — on rééquilibre le cycle.',
      }
    }

    const occurrences: Record<string, number> = {}
    for (const type of rotationPool) occurrences[type] = 0
    for (const s of recentCrossfit) {
      if (s.workout_type && occurrences[s.workout_type] !== undefined) occurrences[s.workout_type]++
    }

    const candidates = rotationPool.filter(type => type !== lastType).sort((a, b) => occurrences[a] - occurrences[b])

    return {
      workoutType: candidates[0],
      reason: `Séance précédente : ${lastType}. On varie le stimulus pour respecter l'alternance recommandée.`,
    }
  }

  /**
   * Sélectionne le skill le moins récemment travaillé parmi les skills actifs
   * et construit l'instruction à injecter dans le prompt de génération.
   */
  private buildSkillInstruction(activeSkills: ActiveSkillContext[]): string | null {
    if (!activeSkills.length) return null

    // Trier par last_trained ASC (null = jamais travaillé → priorité maximale)
    const sorted = [...activeSkills].sort((a, b) => {
      if (!a.last_trained && !b.last_trained) return 0
      if (!a.last_trained) return -1
      if (!b.last_trained) return 1
      return new Date(a.last_trained).getTime() - new Date(b.last_trained).getTime()
    })

    const skill = sorted[0]

    const exercisesText = (skill.recommended_exercises ?? [])
      .map(ex => {
        const parts = [ex.name]
        if (ex.sets) parts.push(`${ex.sets} séries`)
        if (ex.reps) parts.push(`${ex.reps} reps`)
        if (ex.rest) parts.push(`repos ${ex.rest}`)
        if (ex.intensity) parts.push(ex.intensity)
        if (ex.notes) parts.push(`(${ex.notes})`)
        return `  - ${parts.join(' — ')}`
      })
      .join('\n')

    const lastTrainedNote = skill.last_trained
      ? `(dernière séance : ${new Date(skill.last_trained).toLocaleDateString('fr-FR')})`
      : '(jamais travaillé)'

    return [
      `**TRAVAIL TECHNIQUE À INTÉGRER** ${lastTrainedNote}, sauf s'il contredit les contraintes de l'athlète :`,
      `Skill : "${skill.skill_name}" (${skill.skill_category})`,
      `Étape : "${skill.step_title}"`,
      skill.step_description ? `Objectif : ${skill.step_description}` : null,
      exercisesText ? `Exercices de progression :\n${exercisesText}` : null,
      skill.coaching_tips ? `Tips : ${skill.coaching_tips}` : null,
      `→ Inclus une section "skill_work" de 15-20 min AVANT le MetCon avec ces exercices.`,
      `→ Si pertinent et compatible avec les contraintes, intègre "${skill.skill_name}" ou ses variantes progressives dans le MetCon.`,
    ]
      .filter(Boolean)
      .join('\n')
  }

  /**
   * Extrait et structure un WOD depuis du texte brut (ex: légende Instagram)
   * @param text Texte brut contenant la description du workout
   * @returns Le workout structuré au format JSON
   */
  async parseWorkoutText(text: string): Promise<GeneratedWorkout> {
    const { system, user } = buildWodTextPrompt(text)

    try {
      return await this.callOpenAI(
        'extraction de workout depuis un texte',
        system,
        user,
        GeneratedWorkoutSchema,
        EXTRACTION_TEMPERATURE
      )
    } catch (error) {
      // Réponse inexploitable : le texte ne décrit sans doute pas un workout, réessayer n'y changerait rien
      if (error instanceof AIInvalidResponseException) {
        throw new BadRequestException('Le texte ne semble pas contenir un workout valide')
      }
      throw error
    }
  }

  /**
   * Retrouve un WOD de référence connu (benchmark, Open, Hero WOD) par son nom
   * @param name Nom du WOD (ex: "Open 18.1", "Murph", "Fran")
   * @param referenceData Détails officiels fournis par l'utilisateur pour les WOD postérieurs
   *   à début 2025, inconnus de l'IA (voir endpoint `/workouts/lookup`)
   * @returns Le workout structuré au format JSON
   * @throws BadRequestException si le WOD est inconnu (`UNKNOWN_WOD`) et qu'aucune référence n'est fournie
   */
  async lookupWorkoutByName(name: string, referenceData?: string): Promise<GeneratedWorkout> {
    const { system, user } = buildWodLookupPrompt(name, referenceData)
    const result = await this.callOpenAI(
      'recherche de WOD',
      system,
      user,
      z.union([UnknownWodSchema, GeneratedWorkoutSchema]),
      EXTRACTION_TEMPERATURE
    )

    if ('error' in result) {
      throw new BadRequestException(
        `Impossible de trouver le WOD "${name}". S'il s'agit d'un WOD récent, colle ses détails dans le champ prévu.`
      )
    }

    return result
  }

  private callOpenAI<S extends z.ZodTypeAny>(
    purpose: string,
    systemPrompt: string,
    userPrompt: string,
    schema: S,
    temperature = GENERATION_TEMPERATURE
  ): Promise<z.output<S>> {
    return this.openaiClientService.createJsonCompletion({
      purpose,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature,
      maxOutputTokens: 4096,
      schema,
    })
  }
}

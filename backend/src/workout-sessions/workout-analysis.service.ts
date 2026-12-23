import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Knex } from 'knex'
import { InjectConnection } from 'nest-knexjs'
import { OpenAIClientService } from 'src/common/ai/openai-client.service'
import { UserContextService } from 'src/user-context/user-context.service'
import { applyVisibility } from 'src/workouts/services/workout-visibility'
import { WodAnalysis, WodAnalysisSchema } from './schemas/wod-analysis.schema'
import { AnalyzedSession, AnalyzedWorkout, buildWodAnalysisPrompt } from './prompts/wod-analysis.prompt'

@Injectable()
export class WorkoutAnalysisService {
  constructor(
    @InjectConnection() private readonly knex: Knex,
    private readonly openaiClientService: OpenAIClientService,
    private readonly userContextService: UserContextService
  ) {}

  async analyzeSession(sessionId: string, userId: string, force = false): Promise<WodAnalysis> {
    // 1. Récupérer la session
    const session = await this.knex('workout_sessions')
      .select('*', this.knex.raw('updated_at::text as analysis_version'))
      .where({ id: sessionId, user_id: userId })
      .first()

    if (!session) throw new NotFoundException('Séance non trouvée')

    // Retourner l'analyse déjà stockée en DB si elle existe et qu'on ne force pas la régénération
    if (!force && session.ai_analysis) {
      const stored = typeof session.ai_analysis === 'string' ? JSON.parse(session.ai_analysis) : session.ai_analysis
      const parsed = WodAnalysisSchema.safeParse(stored)
      // Analyse stockée hors contrat : on la régénère plutôt que de casser l'affichage
      if (parsed.success) return parsed.data
    }

    // 2. Récupérer le workout associé
    let workout: AnalyzedWorkout | null = null
    if (session.workout_id) {
      workout = await applyVisibility(this.knex('workouts').where({ id: session.workout_id }), { id: userId }).first()
      if (!workout) throw new NotFoundException('Workout non trouvé')
    }

    // 3. Récupérer les sessions passées pour le même workout (pour comparaison)
    const pastSessions: AnalyzedSession[] = []
    if (session.workout_id) {
      const rows = await this.knex('workout_sessions')
        .where({ workout_id: session.workout_id, user_id: userId })
        .whereNot({ id: sessionId })
        .whereNotNull('completed_at')
        .orderBy('started_at', 'desc')
        .limit(5)
      pastSessions.push(...rows)
    }

    // 4. Analyser la performance
    const analysis = await this.openaiClientService.createJsonCompletion({
      purpose: 'analyse de séance',
      messages: [{ role: 'user', content: buildWodAnalysisPrompt(session, workout, pastSessions) }],
      temperature: 0.7,
      maxOutputTokens: 800,
      schema: WodAnalysisSchema,
    })

    const updated = await this.knex('workout_sessions')
      .where({ id: sessionId, user_id: userId, updated_at: session.analysis_version })
      .update({ ai_analysis: JSON.stringify(analysis) })
    if (!updated) throw new ConflictException('La séance a changé pendant l’analyse. Relancez l’analyse.')

    this.userContextService.invalidateCache(userId)

    return analysis
  }
}

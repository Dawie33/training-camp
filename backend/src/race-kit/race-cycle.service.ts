import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import type { Knex } from 'knex'
import { InjectModel } from 'nest-knexjs'
import { AIInvalidResponseException } from '../common/ai/ai-invalid-response.exception'
import { OpenAIClientService } from '../common/ai/openai-client.service'
import { toDateOnly, toParisDate } from '../common/utils/date-only'
import { ScheduledActivitiesService } from '../scheduled-activities/scheduled-activities.service'
import type { UnifiedActivity } from '../scheduled-activities/types/unified-activity.type'
import { UserContextService } from '../user-context/user-context.service'
import { raceCyclePrompt, raceCycleSystemPrompt, racePerformanceSources } from './race-cycle.prompt'
import {
  firstBlock,
  cycleWeeks,
  GeneratedCycle,
  matchesCycle,
  PreviewCycle,
  MAX_CYCLE_WEEKS,
  PublishCycle,
} from './race-cycle.schema'
import { RacePreparationService } from './race-preparation.service'
import { RaceSessionService } from './race-session.service'

@Injectable()
export class RaceCycleService {
  private readonly logger = new Logger(RaceCycleService.name)

  constructor(
    @InjectModel() private readonly knex: Knex,
    private readonly preparations: RacePreparationService,
    private readonly sessions: RaceSessionService,
    private readonly activities: ScheduledActivitiesService,
    private readonly context: UserContextService,
    private readonly ai: OpenAIClientService
  ) {}

  async generate(userId: string, id: string, input: unknown) {
    const parsed = PreviewCycle.safeParse(input)
    if (!parsed.success) throw new BadRequestException('Indique 1 à 7 jours, dont au moins un jour spécifique')
    const { budget } = parsed.data
    const prep = await this.preparations.findOne(userId, id)
    const start = toParisDate(new Date())
    const weeks = cycleWeeks(start, prep.competition_date, budget)
    if (!weeks) throw new BadRequestException(`La génération couvre au maximum ${MAX_CYCLE_WEEKS} semaines calendaires`)
    if (!weeks.some(week => week.total > 0)) throw new BadRequestException('Pas assez de jours avant la compétition')
    const block = firstBlock(weeks)

    const [context, slots] = await Promise.all([
      this.context.getUserAIContext(userId),
      this.activities.findUnified(userId, { start_date: start, end_date: prep.competition_date }),
    ])
    const sources = racePerformanceSources(context)
    const result = await this.ai.createJsonCompletion({
      purpose: 'cycle RaceKit',
      messages: [
        { role: 'system', content: raceCycleSystemPrompt },
        {
          role: 'user',
          content: raceCyclePrompt(
            prep,
            context,
            weeks,
            [...new Set(slots.map(slot => slot.scheduled_date))],
            block,
            sources
          ),
        },
      ],
      temperature: 0.3,
      maxOutputTokens: 14000,
      schema: GeneratedCycle,
    })
    if (
      !matchesCycle(weeks, result.sessions, prep.type) ||
      result.priorities.length > block.capacity ||
      new Set(result.priorities.map(priority => priority.kind)).size !== result.priorities.length ||
      result.priorities.some(
        priority =>
          !sources[priority.source - 1] ||
          !result.sessions.some(
            session => session.kind === priority.kind && block.dates.includes(session.scheduled_date)
          )
      )
    ) {
      this.logger.warn('Cycle RaceKit généré non conforme aux quotas, aux dates ou aux priorités')
      throw new AIInvalidResponseException()
    }
    return {
      start,
      end: prep.competition_date,
      budget,
      priorities: result.priorities.map(({ kind, label, source }) => ({ kind, label, evidence: sources[source - 1] })),
      slots,
      sessions: result.sessions.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date)),
    }
  }

  async publish(userId: string, id: string, input: unknown) {
    const parsed = PublishCycle.safeParse(input)
    if (!parsed.success) throw new BadRequestException('Cycle invalide : vérifie les dates et les consignes')
    const { start, budget, sessions } = parsed.data
    if (start < toParisDate(new Date())) throw new ConflictException('Cet aperçu a expiré, génère un nouveau cycle')

    const created = await this.knex.transaction(async trx => {
      const prep = await trx('race_preparations').where({ id, user_id: userId }).forUpdate().first('competition_date', 'type')
      if (!prep) throw new NotFoundException('Préparation introuvable')
      const weeks = cycleWeeks(start, toDateOnly(prep.competition_date), budget)
      if (!weeks || !matchesCycle(weeks, sessions, prep.type)) {
        throw new ConflictException('Le cycle ne respecte plus la répartition hebdomadaire ou la date de compétition')
      }

      const dates = sessions.map(session => session.scheduled_date)
      const [activities, workouts] = await Promise.all([
        trx('scheduled_activities').where('user_id', userId).whereIn('scheduled_date', dates).select('scheduled_date'),
        trx('user_workout_schedule').where('user_id', userId).whereIn('scheduled_date', dates).select('scheduled_date'),
      ])
      const occupied = new Set([...activities, ...workouts].map(row => toDateOnly(row.scheduled_date)))
      const conflicts = sessions.filter(session => !session.attachment && occupied.has(session.scheduled_date))
      if (conflicts.length) {
        throw new ConflictException(`Créneaux occupés : ${conflicts.map(session => session.scheduled_date).join(', ')}`)
      }

      const newSlots: UnifiedActivity[] = []
      for (const session of sessions) {
        if (session.attachment) {
          await this.sessions.attachSlot(trx, userId, id, session.attachment, session.scheduled_date)
        } else {
          newSlots.push(await this.sessions.createSlot(userId, id, session, trx))
        }
      }
      return newSlots
    })

    for (const activity of created) this.activities.syncCreated(userId, activity)
    return { published: sessions.length }
  }
}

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
  matchesWeekPlans,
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
    if (prep.cycle_published) throw new ConflictException('Le cycle est déjà publié')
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
    const occupied = new Set(slots.map(slot => slot.scheduled_date))
    const plannedSlots = weeks.flatMap(week => {
      const free = week.dates.filter(date => !occupied.has(date))
      const candidates = free.length >= week.total
        ? free
        : [...free, ...week.dates.filter(date => occupied.has(date)).slice(0, week.total - free.length)].sort()
      return Array.from({ length: week.total }, (_, index) => ({
        scheduled_date: candidates[Math.floor((index + 0.5) * candidates.length / week.total)],
        specifique: Math.floor((index + 1) * week.specific / week.total) > Math.floor(index * week.specific / week.total),
      }))
    })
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
            plannedSlots,
            block,
            sources
          ),
        },
      ],
      temperature: 0.3,
      maxOutputTokens: 14000,
      schema: GeneratedCycle,
    })
    const issues: string[] = []
    if (!matchesWeekPlans(weeks, result.weeks)) {
      issues.push(`débuts de semaine attendus : ${weeks.map(week => week.dates[0]).join(', ')} ; reçus : ${result.weeks.map(week => week.start).join(', ')}`)
    }
    if (!matchesCycle(weeks, result.sessions, prep.type)) {
      const dates = result.sessions.map(session => session.scheduled_date)
      const allowedDates = new Set(weeks.flatMap(week => week.dates))
      const outside = dates.filter(date => !allowedDates.has(date))
      const duplicates = [...new Set(dates.filter((date, index) => dates.indexOf(date) !== index))]
      if (outside.length) issues.push(`dates hors cycle : ${outside.join(', ')}`)
      if (duplicates.length) issues.push(`dates répétées : ${duplicates.join(', ')}`)
      for (const week of weeks) {
        const items = result.sessions.filter(session => week.dates.includes(session.scheduled_date))
        const specific = items.filter(session => session.kind !== 'wod').length
        if (items.length !== week.total || specific !== week.specific) {
          issues.push(`semaine ${week.dates[0]} : total ${items.length}/${week.total}, spécifiques ${specific}/${week.specific}`)
        }
      }
      const allowedKinds: readonly string[] = specificKinds[prep.type]
      if (result.sessions.some(session => session.kind !== 'wod' && !allowedKinds.includes(session.kind))) {
        issues.push(`types de séances incompatibles avec ${prep.type}`)
      }
    } else {
      const byDate = new Map(result.sessions.map(session => [session.scheduled_date, session.kind !== 'wod']))
      if (plannedSlots.some(slot => byDate.get(slot.scheduled_date) !== slot.specifique)) {
        issues.push('dates ou types déplacés par rapport aux créneaux calculés')
      }
    }
    if (result.priorities.length > block.capacity) issues.push('trop de priorités pour le premier bloc')
    if (new Set(result.priorities.map(priority => priority.kind)).size !== result.priorities.length) {
      issues.push('types de priorité répétés')
    }
    for (const priority of result.priorities) {
      if (!sources[priority.source - 1]) issues.push(`source de priorité introuvable : ${priority.source}`)
      if (!result.sessions.some(session => session.kind === priority.kind && block.dates.includes(session.scheduled_date))) {
        issues.push(`priorité ${priority.kind} sans séance correspondante dans le premier bloc`)
      }
    }
    if (issues.length) {
      this.logger.warn(`Cycle RaceKit généré non conforme — ${issues.join(' ; ')}`)
      throw new AIInvalidResponseException()
    }
    return {
      start,
      end: prep.competition_date,
      budget,
      weeks: result.weeks,
      priorities: result.priorities.map(({ kind, label, source }) => ({ kind, label, evidence: sources[source - 1] })),
      slots,
      sessions: result.sessions.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date)),
    }
  }

  async publish(userId: string, id: string, input: unknown) {
    const parsed = PublishCycle.safeParse(input)
    if (!parsed.success) throw new BadRequestException('Cycle invalide : vérifie les dates et les consignes')
    const { start, budget, sessions, weeks: plans } = parsed.data
    if (start < toParisDate(new Date())) throw new ConflictException('Cet aperçu a expiré, génère un nouveau cycle')

    const created = await this.knex.transaction(async trx => {
      const prep = await trx('race_preparations')
        .where({ id, user_id: userId })
        .forUpdate()
        .first('competition_date', 'type', 'cycle_published')
      if (!prep) throw new NotFoundException('Préparation introuvable')
      if (prep.cycle_published) throw new ConflictException('Le cycle est déjà publié')
      const weeks = cycleWeeks(start, toDateOnly(prep.competition_date), budget)
      if (!weeks || !matchesCycle(weeks, sessions, prep.type, true) || (plans && !matchesWeekPlans(weeks, plans))) {
        throw new ConflictException('Le cycle ne respecte plus la répartition hebdomadaire ou la date de compétition')
      }

      const newSlots: UnifiedActivity[] = []
      const plansByDate = new Map(
        weeks.flatMap((week, index) => week.dates.map(date => [date, plans?.[index]] as const))
      )
      for (const session of sessions) {
        const week = plansByDate.get(session.scheduled_date)
        const program =
          week && session.details ? { ...session.details, week, instructions: session.instructions } : undefined
        if (session.attachment) {
          await this.sessions.attachSlot(trx, userId, id, session.attachment, session.scheduled_date, program)
        } else {
          newSlots.push(await this.sessions.createSlot(userId, id, session, trx, program))
        }
      }
      await trx('race_preparations').where({ id, user_id: userId }).update({ cycle_published: true })
      return newSlots
    })

    for (const activity of created) this.activities.syncCreated(userId, activity)
    return { published: sessions.length }
  }

  async remove(userId: string, id: string) {
    const removed = await this.knex.transaction(async trx => {
      const preparation = trx('race_preparations').where({ id, user_id: userId })
      const prep = await preparation.clone().forUpdate().first('cycle_published')
      if (!prep) throw new NotFoundException('Préparation introuvable')
      if (!prep.cycle_published) throw new ConflictException('Aucun cycle publié à supprimer')

      const links = trx('race_preparation_sessions').where('preparation_id', id)
      await links.clone().select('id').forUpdate()
      const deleted = await trx('scheduled_activities')
        .where({ user_id: userId, from_race_cycle: true })
        .whereNot('status', 'completed')
        .whereIn('id', links.clone().select('scheduled_activity_id'))
        .whereNotExists(
          trx('race_preparation_sessions')
            .whereRaw('?? = ??', ['scheduled_activity_id', 'scheduled_activities.id'])
            .whereNot('preparation_id', id)
        )
        .whereNotExists(
          trx('workout_sessions').whereRaw('?? = ??', ['scheduled_activity_id', 'scheduled_activities.id'])
        )
        .delete<{ google_event_id: string | null }[]>(['google_event_id'])

      await links.whereNotNull('program').update({ program: null })
      await preparation.update({ cycle_published: false })
      return deleted
    })
    this.context.invalidateCache(userId)
    await Promise.all(removed.map(row => this.activities.syncDeleted(userId, row.google_event_id)))
    return { removed: removed.length }
  }
}
import { specificKinds } from './race-types'

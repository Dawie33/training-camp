import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { Knex } from 'knex'
import { InjectModel } from 'nest-knexjs'
import { toDateOnly, toParisDate } from '../common/utils/date-only'
import { ScheduledActivitiesService } from '../scheduled-activities/scheduled-activities.service'
import { RacePreparationService } from './race-preparation.service'
import type { RaceProgram } from './race-cycle.schema'
import type { AttachRaceSessionDto, CreateRaceSessionDto, RecordRaceSessionDto } from './race-preparation.dto'

const sources = {
  scheduled_activities: { table: 'scheduled_activities', column: 'scheduled_activity_id' },
  workout_schedule: { table: 'user_workout_schedule', column: 'workout_schedule_id' },
} as const

const labels = {
  crossfit_event: 'Prépa CrossFit',
  run: 'Course',
  stations: 'Ateliers',
  brick: 'Enchaînement',
  simulation: 'Simulation',
  wod: 'WOD CrossFit',
}

type SessionLink = {
  id: string
  preparation_id: string
  scheduled_activity_id: string | null
  workout_schedule_id: string | null
  actual: string | null
  feeling: string | null
  program: RaceProgram | null
}

@Injectable()
export class RaceSessionService {
  constructor(
    @InjectModel() private readonly knex: Knex,
    private readonly preparations: RacePreparationService,
    private readonly activities: ScheduledActivitiesService
  ) {}

  private async link(db: Knex, preparationId: string, column: string, id: string, program?: RaceProgram) {
    const query = db('race_preparation_sessions')
      .insert({ preparation_id: preparationId, [column]: id, ...(program && { program }) })
      .onConflict(['preparation_id', column])
    if (program) await query.merge(['program'])
    else await query.ignore()
  }

  async list(userId: string, preparationId: string) {
    await this.preparations.findOne(userId, preparationId)
    const [links, activities] = await Promise.all([
      this.knex<SessionLink>('race_preparation_sessions').where('preparation_id', preparationId),
      this.activities.findUnified(userId, {}),
    ])
    const ids = new Map(
      links.map(link => [
        link.scheduled_activity_id
          ? `scheduled_activities:${link.scheduled_activity_id}`
          : `workout_schedule:${link.workout_schedule_id}`,
        link,
      ])
    )
    const linked = activities.flatMap(activity => {
      const link = ids.get(`${activity._source}:${activity.id}`)
      return link ? [{ id: link.id, activity, actual: link.actual, feeling: link.feeling, program: link.program }] : []
    })
    const logs = await this.knex('workout_sessions').where('user_id', userId).whereNotNull('completed_at')
      .where(query => query
        .whereIn('scheduled_activity_id', links.flatMap(link => link.scheduled_activity_id ? [link.scheduled_activity_id] : []))
        .orWhereIn('id', linked.flatMap(({ activity }) => activity.completed_session_id ? [activity.completed_session_id] : [])))
      .select('id', 'scheduled_activity_id', 'workout_id', 'personalized_workout_id', 'completed_at', 'results', 'notes')
    const byId = new Map(logs.map(log => [log.id, log]))
    const byActivity = new Map(logs.map(log => [log.scheduled_activity_id, log]))
    return linked.map(session => {
      const { activity } = session
      const log = activity._source === 'scheduled_activities'
        ? byActivity.get(activity.id)
        : byId.get(activity.completed_session_id)
      return {
        ...session,
        log: log ? {
          results: log.results,
          notes: log.notes,
          completedAt: log.completed_at,
          workoutKey: log.workout_id ? `workout:${log.workout_id}`
            : log.personalized_workout_id ? `personalized:${log.personalized_workout_id}` : null,
        } : null,
      }
    })
  }

  async getProgram(userId: string, preparationId: string, linkId: string): Promise<RaceProgram> {
    await this.preparations.findOne(userId, preparationId)
    const link = await this.knex<SessionLink>('race_preparation_sessions')
      .where({ id: linkId, preparation_id: preparationId })
      .first('program')
    if (!link?.program) throw new NotFoundException('Programme de séance introuvable')
    return link.program
  }

  async record(userId: string, preparationId: string, linkId: string, dto: RecordRaceSessionDto) {
    await this.preparations.findOne(userId, preparationId)
    await this.knex.transaction(async trx => {
      const link = await trx<SessionLink>('race_preparation_sessions')
        .where({ id: linkId, preparation_id: preparationId })
        .forUpdate()
        .first()
      if (!link) throw new NotFoundException('Séance rattachée introuvable')
      if (!link.scheduled_activity_id) throw new ConflictException('Utilise le journal CrossFit pour cette séance')
      const slot = trx('scheduled_activities').where({ id: link.scheduled_activity_id, user_id: userId })
      const activity = await slot.clone().forUpdate().first('activity_type', 'scheduled_date', 'status')
      if (!activity) throw new NotFoundException('Créneau introuvable')
      if (activity.activity_type === 'skill') throw new ConflictException('Utilise le journal de compétence')
      if (toDateOnly(activity.scheduled_date) > toParisDate(new Date())) {
        throw new ConflictException('La séance est prévue à une date future')
      }
      if (activity.status !== 'completed') await slot.update({ status: 'completed', updated_at: trx.fn.now() })
      await trx<SessionLink>('race_preparation_sessions').where('id', linkId).update(dto)
    })
    return { success: true }
  }

  async attach(userId: string, preparationId: string, dto: AttachRaceSessionDto) {
    await this.preparations.findOne(userId, preparationId)
    await this.knex.transaction(trx => this.attachSlot(trx, userId, preparationId, dto))
    return { success: true }
  }

  async create(userId: string, preparationId: string, dto: CreateRaceSessionDto) {
    await this.preparations.findOne(userId, preparationId)
    return this.createSlot(userId, preparationId, dto)
  }

  async attachSlot(
    trx: Knex.Transaction,
    userId: string,
    preparationId: string,
    dto: AttachRaceSessionDto,
    date?: string,
    program?: RaceProgram
  ) {
    const { table, column } = sources[dto.source]
    const query = trx(table).where({ id: dto.id, user_id: userId })
    if (dto.source === 'workout_schedule') query.whereNot('session_type', 'rest')
    if (date) query.where('scheduled_date', date)
    const slot = await query.forShare().first('id')
    if (!slot) {
      if (date) throw new ConflictException(`Le créneau choisi n’est plus disponible le ${date}`)
      throw new NotFoundException('Créneau introuvable')
    }
    await this.link(trx, preparationId, column, dto.id, program)
  }

  createSlot(
    userId: string,
    preparationId: string,
    dto: Omit<CreateRaceSessionDto, 'kind'> & { kind: keyof typeof labels },
    trx?: Knex.Transaction,
    program?: RaceProgram
  ) {
    return this.activities.create(
      userId,
      {
        activity_type: dto.kind === 'wod' ? 'wod' : 'conditioning',
        scheduled_date: dto.scheduled_date,
        notes: program ? program.intention : `${labels[dto.kind]} : ${dto.instructions}`,
        ...(trx && { from_race_cycle: true }),
        ...(program && { title: program.title, estimated_duration: program.duration }),
      },
      (db, id) => this.link(db, preparationId, 'scheduled_activity_id', id, program),
      trx
    )
  }
}

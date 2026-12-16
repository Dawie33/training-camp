import { NotFoundException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { getConnectionToken } from 'nest-knexjs'
import { ScheduledActivitiesService } from '../scheduled-activities/scheduled-activities.service'
import { RacePreparationService } from './race-preparation.service'
import { RaceSessionService } from './race-session.service'

describe('RaceSessionService', () => {
  const findOne = jest.fn()
  const findUnified = jest.fn()
  const create = jest.fn()
  const insert = jest.fn()
  const onConflict = jest.fn()
  const ignore = jest.fn()
  const whereLinks = jest.fn()
  const firstLink = jest.fn()
  const selectLogs = jest.fn()
  const logsQuery = { where: jest.fn().mockReturnThis(), whereNotNull: jest.fn().mockReturnThis(), select: selectLogs }
  const first = jest.fn()
  const slotQuery = { whereNot: jest.fn().mockReturnThis(), forShare: jest.fn().mockReturnThis(), first }
  const trx = jest.fn()
  let service: RaceSessionService

  beforeAll(async () => {
    const knex = Object.assign((table: string) => table === 'workout_sessions' ? logsQuery : { where: whereLinks }, {
      transaction: (callback: (db: typeof trx) => Promise<void>) => callback(trx),
    })
    const module = await Test.createTestingModule({
      providers: [
        RaceSessionService,
        { provide: getConnectionToken(), useValue: knex },
        { provide: RacePreparationService, useValue: { findOne } },
        { provide: ScheduledActivitiesService, useValue: { findUnified, create } },
      ],
    }).compile()
    service = module.get(RaceSessionService)
  })

  beforeEach(() => {
    jest.clearAllMocks()
    findOne.mockResolvedValue({ id: 'prep' })
    trx.mockImplementation(table => (table === 'race_preparation_sessions' ? { insert } : { where: () => slotQuery }))
    insert.mockReturnValue({ onConflict })
    onConflict.mockReturnValue({ ignore })
  })

  it('ne confond pas les créneaux des deux sources quand leurs identifiants sont identiques', async () => {
    const workout = { id: 'same', _source: 'workout_schedule', completed_session_id: 'logged' }
    whereLinks.mockResolvedValue([{ id: 'link', workout_schedule_id: 'same' }])
    findUnified.mockResolvedValue([{ id: 'same', _source: 'scheduled_activities' }, workout])
    selectLogs.mockResolvedValue([
      { id: 'other', scheduled_activity_id: 'same', results: { rpe: 9 } },
      { id: 'logged', workout_id: 'fran', completed_at: '2026-12-10', notes: 'Bon rythme', results: { rpe: 6 } },
    ])

    await expect(service.list('owner', 'prep')).resolves.toEqual([
      { id: 'link', activity: workout, log: {
        notes: 'Bon rythme', results: { rpe: 6 }, workoutKey: 'workout:fran', completedAt: '2026-12-10',
      } },
    ])
  })

  it('ne recrée pas de créneau lors de rattachements répétés', async () => {
    first.mockResolvedValue({ id: 'slot' })
    const dto = { source: 'workout_schedule', id: 'slot' } as const
    await service.attach('owner', 'prep', dto)
    await service.attach('owner', 'prep', dto)

    expect(trx).toHaveBeenCalledWith('user_workout_schedule')
    expect(onConflict).toHaveBeenCalledWith(['preparation_id', 'workout_schedule_id'])
    expect(ignore).toHaveBeenCalledTimes(2)
    expect(create).not.toHaveBeenCalled()
  })

  it('lit le programme de la séance exacte dans la préparation du compte', async () => {
    const program = { title: 'Intervalles', blocks: ['Échauffement'], instructions: 'Garder une allure régulière' }
    whereLinks.mockReturnValue({ first: firstLink })
    firstLink.mockResolvedValue({ program })

    await expect(service.getProgram('owner', 'prep', 'link')).resolves.toEqual(program)
    expect(findOne).toHaveBeenCalledWith('owner', 'prep')
    expect(whereLinks).toHaveBeenCalledWith({ id: 'link', preparation_id: 'prep' })
  })

  it('ne renvoie pas de programme si le lien a été supprimé ou ne contient plus de programme', async () => {
    whereLinks.mockReturnValue({ first: firstLink })
    firstLink.mockResolvedValue({ program: null })
    await expect(service.getProgram('owner', 'prep', 'link')).rejects.toBeInstanceOf(NotFoundException)
  })

  it('ne lit pas le programme si la préparation n’appartient pas au compte', async () => {
    findOne.mockRejectedValue(new NotFoundException())
    await expect(service.getProgram('other', 'prep', 'link')).rejects.toBeInstanceOf(NotFoundException)
    expect(whereLinks).not.toHaveBeenCalled()
  })

  it('ne rattache pas un créneau absent pour ce compte', async () => {
    first.mockResolvedValue(undefined)
    await expect(
      service.attach('owner', 'prep', { source: 'scheduled_activities', id: 'other' })
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(insert).not.toHaveBeenCalled()
  })

  it('planifie une course à allure cible et rattache le créneau dans la transaction du planificateur', async () => {
    create.mockImplementation(async (_user, data, link) => {
      await link(trx, 'new-slot')
      return { id: 'new-slot', ...data }
    })
    await expect(
      service.create('owner', 'prep', {
        kind: 'run',
        scheduled_date: '2027-01-02',
        instructions: '5:15 min/km',
      })
    ).resolves.toMatchObject({ activity_type: 'conditioning', notes: 'Course : 5:15 min/km' })
    expect(insert).toHaveBeenCalledWith({ preparation_id: 'prep', scheduled_activity_id: 'new-slot' })
  })
})

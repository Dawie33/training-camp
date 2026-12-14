import { ConflictException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { getConnectionToken } from 'nest-knexjs'
import { AIInvalidResponseException } from '../common/ai/ai-invalid-response.exception'
import { OpenAIClientService } from '../common/ai/openai-client.service'
import { ScheduledActivitiesService } from '../scheduled-activities/scheduled-activities.service'
import { UserContextService } from '../user-context/user-context.service'
import { RaceCycleService } from './race-cycle.service'
import { RacePreparationService } from './race-preparation.service'
import { RaceSessionService } from './race-session.service'

describe('RaceCycleService.generate', () => {
  const weeks = [{ start: '2027-01-04', phase: 'Base', focus: 'Endurance', lighter: false }]
  const completion = jest.fn()
  const findOne = jest.fn()
  const session = { scheduled_date: '2027-01-07', kind: 'run', instructions: 'Course régulière à effort modéré' }
  const budget = { total: 1, specific: 1 }
  let service: RaceCycleService

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        RaceCycleService,
        { provide: getConnectionToken(), useValue: {} },
        {
          provide: RacePreparationService,
          useValue: { findOne },
        },
        { provide: RaceSessionService, useValue: {} },
        { provide: ScheduledActivitiesService, useValue: { findUnified: async () => [] } },
        { provide: OpenAIClientService, useValue: { createJsonCompletion: completion } },
        {
          provide: UserContextService,
          useValue: {
            getUserAIContext: async () => ({
              injuries: [],
              recentSessions: [{
                date: '2027-01-02', sport: 'crossfit', duration_minutes: 42,
                exerciseLoads: [{ name: 'Farmer carry', load_kg: 20, sets_completed: 3 }],
              }],
              oneRepMaxes: [{ lift: 'Back squat', value: 100 }],
              benchmarkResults: { Fran: { date: '2026-12-30', result: { seconds: 290 } } },
              diagnostic: {
                ratio_imbalances: [],
                underworked_domains: ['aérobie'],
                most_scaled_movements: [],
                load_zone: null,
                benchmark_trends: [],
              },
            }),
          },
        },
      ],
    }).compile()
    service = module.get(RaceCycleService)
  })

  beforeEach(() => {
    jest.clearAllMocks()
    findOne.mockResolvedValue({ competition_date: '2027-01-11', type: '10k', cycle_published: false })
    jest.useFakeTimers().setSystemTime(new Date('2027-01-04T10:00:00Z'))
  })

  afterEach(() => jest.useRealTimers())

  it('refuse de régénérer un cycle publié sans appeler l’IA', async () => {
    findOne.mockResolvedValueOnce({ cycle_published: true })
    await expect(service.generate('owner', 'prep', { budget })).rejects.toBeInstanceOf(ConflictException)
    expect(completion).not.toHaveBeenCalled()
  })

  it('transmet les quatre sources et restitue la preuve issue du diagnostic', async () => {
    completion.mockResolvedValue({
      sessions: [session],
      weeks,
      priorities: [{ kind: 'run', label: 'Endurance', source: 4 }],
    })
    const result = await service.generate('owner', 'prep', { budget })
    const prompt = completion.mock.calls[0][0].messages[1].content
    expect(JSON.parse(prompt).creneaux).toEqual([{ scheduled_date: '2027-01-07', specifique: true }])
    expect(completion.mock.calls[0][0].messages[0].content).toMatch(/\bjson\b/i)
    expect(completion.mock.calls[0][0].messages[0].content).toContain('120 caractères maximum')
    for (const evidence of ['42 min', '1RM Back squat : 100 kg', 'Benchmark Fran', 'aérobie']) {
      expect(prompt).toContain(evidence)
    }
    expect(result.priorities).toEqual([{ kind: 'run', label: 'Endurance', evidence: '- aérobie' }])
    expect(result.weeks).toEqual(weeks)
  })

  it('impose quatre créneaux dont trois spécifiques malgré une réponse avec des séances en trop', async () => {
    completion.mockResolvedValue({
      sessions: Array.from({ length: 6 }, (_, index) => ({ ...session, scheduled_date: `2027-01-0${index + 4}` })),
      weeks, priorities: [],
    })
    await expect(service.generate('owner', 'prep', { budget: { total: 4, specific: 3 } })).rejects.toBeInstanceOf(AIInvalidResponseException)
    const { creneaux } = JSON.parse(completion.mock.calls[0][0].messages[1].content)
    expect(creneaux).toHaveLength(4)
    expect(creneaux.filter((slot: { specifique: boolean }) => slot.specifique)).toHaveLength(3)
  })

  it('transmet la charge observée sans la convertir en charge par main', async () => {
    completion.mockResolvedValue({ sessions: [session], weeks, priorities: [] })
    await service.generate('owner', 'prep', { budget })
    expect(JSON.parse(completion.mock.calls[0][0].messages[1].content).charges_observees).toEqual([
      { date: '2027-01-02', name: 'Farmer carry', load_kg: 20, sets_completed: 3 },
    ])
  })

  it('refuse une phase hebdomadaire datée hors de la semaine demandée', async () => {
    completion.mockResolvedValue({ sessions: [session], priorities: [], weeks: [{ ...weeks[0], start: '2027-01-05' }] })
    await expect(service.generate('owner', 'prep', { budget })).rejects.toBeInstanceOf(AIInvalidResponseException)
  })

  it.each([
    { kind: 'run', source: 99 },
    { kind: 'brick', source: 4 },
  ])('refuse une priorité sans source vérifiable ou séance correspondante : %o', async priority => {
    completion.mockResolvedValue({ sessions: [session], weeks, priorities: [{ ...priority, label: 'Priorité' }] })
    await expect(service.generate('owner', 'prep', { budget })).rejects.toBeInstanceOf(AIInvalidResponseException)
  })
})

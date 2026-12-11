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
  const completion = jest.fn()
  const session = { scheduled_date: '2027-01-05', kind: 'run', instructions: 'Course régulière à effort modéré' }
  const budget = { total: 1, specific: 1 }
  let service: RaceCycleService

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        RaceCycleService,
        { provide: getConnectionToken(), useValue: {} },
        { provide: RacePreparationService, useValue: { findOne: async () => ({ competition_date: '2027-01-11', type: '10k' }) } },
        { provide: RaceSessionService, useValue: {} },
        { provide: ScheduledActivitiesService, useValue: { findUnified: async () => [] } },
        { provide: OpenAIClientService, useValue: { createJsonCompletion: completion } },
        {
          provide: UserContextService,
          useValue: {
            getUserAIContext: async () => ({
              injuries: [],
              recentSessions: [{ date: '2027-01-02', sport: 'crossfit', duration_minutes: 42 }],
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
    jest.useFakeTimers().setSystemTime(new Date('2027-01-04T10:00:00Z'))
  })

  afterEach(() => jest.useRealTimers())

  it('transmet les quatre sources et restitue la preuve issue du diagnostic', async () => {
    completion.mockResolvedValue({
      sessions: [session],
      priorities: [{ kind: 'run', label: 'Endurance', source: 4 }],
    })
    const result = await service.generate('owner', 'prep', { budget })
    const prompt = completion.mock.calls[0][0].messages[1].content
    for (const evidence of ['42 min', '1RM Back squat : 100 kg', 'Benchmark Fran', 'aérobie']) {
      expect(prompt).toContain(evidence)
    }
    expect(result.priorities).toEqual([{ kind: 'run', label: 'Endurance', evidence: '- aérobie' }])
  })

  it.each([
    { kind: 'run', source: 99 },
    { kind: 'brick', source: 4 },
  ])('refuse une priorité sans source vérifiable ou séance correspondante : %o', async priority => {
    completion.mockResolvedValue({ sessions: [session], priorities: [{ ...priority, label: 'Priorité' }] })
    await expect(service.generate('owner', 'prep', { budget })).rejects.toBeInstanceOf(AIInvalidResponseException)
  })
})

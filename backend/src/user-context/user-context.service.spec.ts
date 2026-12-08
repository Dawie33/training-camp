import { Test } from '@nestjs/testing'
import { Logger } from '@nestjs/common'
import { getConnectionToken } from 'nest-knexjs'
import { AnalyticsService } from 'src/analytics/analytics.service'
import { UserContextService } from './user-context.service'
import { buildAthleteContextSection } from 'src/workouts/prompts/crossfit-generator.prompt'
import { buildRecommendationUserPrompt } from 'src/recommendations/prompts/recommendation.prompt'

/**
 * Le diagnostic vient du module analytics, testé séparément par ses propres
 * calculateurs : ici on le neutralise pour n'éprouver que l'agrégation de contexte.
 */
const emptyOverview = {
  strength_ratios: { ratios: [], missing_lifts: [] },
  energy_systems: { total_scored_sessions: 0, domains: [], underworked: [] },
  load: { acwr_zone: null, last_week_change_pct: null },
  movements: { most_scaled: [] },
  benchmarks: [],
  volume: { avg_per_week: 0, consistency_pct: 0 },
  running: { available: false },
}

const analyticsMock = { getOverview: jest.fn().mockResolvedValue(emptyOverview) }

/**
 * Le service enchaîne 7 requêtes Knex en Promise.all, chacune terminée par un
 * maillon différent (.first(), .orderBy(), .limit(), .groupBy(), .pluck()). Plutôt
 * que de mocker chaque méthode terminale une par une (voir skill testing-knex-nestjs),
 * on rend le builder "thenable" : toutes les méthodes de chaînage renvoient le
 * builder, et son .then() résout directement la valeur voulue, quel que soit le
 * dernier maillon appelé par le service.
 */
const CHAIN_METHODS = [
  'select',
  'where',
  'whereNotNull',
  'whereRaw',
  'whereIn',
  'leftJoin',
  'join',
  'orderBy',
  'limit',
  'offset',
  'groupBy',
  'first',
  'on',
  'andOnVal',
  'andOn',
  'pluck',
]

function createChainableBuilder(resolvedValue: unknown) {
  const builder: any = {}
  for (const method of CHAIN_METHODS) {
    builder[method] = jest.fn().mockReturnThis()
  }
  builder.then = (resolve: (value: unknown) => void) => resolve(resolvedValue)
  return builder
}

interface QueryOverrides {
  profile?: unknown
  oneRepMaxes?: unknown[]
  cfSessions?: unknown[]
  recentAnalyses?: unknown[]
  activeSkills?: unknown[]
  completedSkillNames?: unknown[]
  progressionReports?: unknown[]
}

/**
 * L'ordre des mockImplementationOnce suit l'ordre des `this.knex(...)` dans
 * getUserAIContext() : users, one_rep_maxes, workout_sessions (crossfit),
 * workout_sessions (analyses), skill_programs (actives), skill_programs (terminees),
 * tracking_reports.
 */
function createKnexMock(overrides: QueryOverrides = {}) {
  const knexMock: any = jest
    .fn()
    .mockImplementationOnce(() => createChainableBuilder(overrides.profile ?? null))
    .mockImplementationOnce(() => createChainableBuilder(overrides.oneRepMaxes ?? []))
    .mockImplementationOnce(() => createChainableBuilder(overrides.cfSessions ?? []))
    .mockImplementationOnce(() => createChainableBuilder(overrides.recentAnalyses ?? []))
    .mockImplementationOnce(() => createChainableBuilder(overrides.activeSkills ?? []))
    .mockImplementationOnce(() => createChainableBuilder(overrides.completedSkillNames ?? []))
    .mockImplementationOnce(() => createChainableBuilder(overrides.progressionReports ?? []))
  knexMock.raw = jest.fn((sql: string) => sql)
  return knexMock
}

/** Mock répétable (pas de mockImplementationOnce) pour les tests de cache. */
function createRepeatableKnexMock() {
  const knexMock: any = jest.fn(() => createChainableBuilder([]))
  knexMock.raw = jest.fn((sql: string) => sql)
  return knexMock
}

async function buildService(knexMock: any): Promise<UserContextService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      UserContextService,
      { provide: getConnectionToken(), useValue: knexMock },
      { provide: AnalyticsService, useValue: analyticsMock },
    ],
  }).compile()

  return moduleRef.get(UserContextService)
}

describe('UserContextService.getUserAIContext', () => {
  it('injecte les donnees de profil dans le prompt sans transmettre la date de naissance', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-14T12:00:00Z'))
    try {
      const profile = {
        dateOfBirth: new Date(1990, 5, 15),
        gender: 'female',
        resting_heart_rate: 51,
        max_heart_rate: 193,
        global_goals: { endurance: true },
        training_preferences: { preferred_duration: 55, sessions_per_week: 4 },
        physical_limitations: ['Amplitude cheville limitee'],
        schedule_preferences: { available_days: ['monday', 'friday'] },
      }
      const knexMock = createKnexMock({ profile })
      const service = await buildService(knexMock)
      const context = await service.getUserAIContext('u1')
      expect(context.age).toBe(35)
      expect(context.schedule_preferences).toEqual(profile.schedule_preferences)
      const prompt = buildAthleteContextSection(context)
      for (const text of [
        '35 ans',
        'female',
        '51 bpm',
        '193 bpm',
        '55 min',
        '4 seances',
        'monday',
        'friday',
        'endurance',
        'Amplitude cheville limitee',
      ]) {
        expect(prompt).toContain(text)
      }
      expect(prompt).not.toContain('1990-06-15')
      const recommendationPrompt = buildRecommendationUserPrompt(
        context,
        {
          total_sessions_21d: 2,
          days_since_last: 0,
          days_since_last_by_type: { conditioning: 0, strength_max: 3, core: null },
        },
        '2026-06-14'
      )
      expect(recommendationPrompt).toContain('Date du jour à Paris : 2026-06-14')
      expect(recommendationPrompt).toContain("- conditioning : aujourd'hui")
      expect(recommendationPrompt).toContain('- strength_max : il y a 3j')
      expect(recommendationPrompt).toContain('- core : aucune séance sur 21 jours')
      for (const text of ['55 min', '4 seances', 'monday', 'Amplitude cheville limitee']) {
        expect(recommendationPrompt).toContain(text)
      }
      const callsBefore = knexMock.mock.calls.length
      expect(await service.getUserAIContext('u1')).toBe(context)
      expect(knexMock).toHaveBeenCalledTimes(callsBefore)
    } finally {
      jest.useRealTimers()
    }
  })

  it('conserve les limitations historiques et ignore avec diagnostic les preferences invalides', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    try {
      const service = await buildService(
        createKnexMock({
          profile: {
            physical_limitations: { mobility: 'Cheville' },
            training_preferences: { preferred_duration: 45, old_preference: 'keep' },
            schedule_preferences: { available_days: 'monday' },
          },
        })
      )
      const context = await service.getUserAIContext('u1')
      expect(context.physical_limitations).toEqual({ mobility: 'Cheville' })
      expect(context.training_preferences.preferred_duration).toBe(45)
      expect(context.schedule_preferences).toEqual({})
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('schedule_preferences'))
    } finally {
      warn.mockRestore()
    }
  })

  it('actualise l age le jour anniversaire a Paris meme avant minuit UTC', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-14T22:30:00Z'))
    try {
      const service = await buildService(createKnexMock({ profile: { dateOfBirth: '1990-06-15' } }))
      expect((await service.getUserAIContext('u1')).age).toBe(36)
    } finally {
      jest.useRealTimers()
    }
  })

  it.each(['abc', '{"name":"Dip"}', '[{"name":5}]', 42])(
    'ignores malformed historic skill exercises with a logged diagnostic: %s',
    async recommended_exercises => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
      try {
        const service = await buildService(
          createKnexMock({
            activeSkills: [{ program_id: 'p', step_id: 's', recommended_exercises }],
          })
        )
        const result = await service.getUserAIContext('user-1')
        expect(result.activeSkills[0].recommended_exercises).toEqual([])
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('etape s'))
      } finally {
        warn.mockRestore()
      }
    }
  )
  it('profil absent en base → applique les valeurs par défaut', async () => {
    // Arrange
    const knexMock = createKnexMock()
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.sport_level).toBe('intermediate')
    expect(result.equipment_available).toEqual([])
    expect(result.training_preferences).toEqual({})
    expect(result.injuries).toEqual([])
    expect(result.oneRepMaxes).toEqual([])
  })

  it('profil présent → reprend les champs du profil tels quels', async () => {
    // Arrange
    const knexMock = createKnexMock({
      profile: {
        sport_level: 'advanced',
        height: 180,
        weight: 82,
        benchmark_results: { fran: { result: { time: '5:00' }, date: '2026-01-01' } },
        injuries: [
          { zone: 'shoulder', side: 'left', status: 'active', severity: 'moderate', painful_patterns: ['overhead'] },
        ],
        physical_limitations: {},
        global_goals: { strength: true },
        equipment_available: ['barbell', 'rower'],
        training_preferences: { preferred_duration: 60 },
      },
      oneRepMaxes: [{ lift: 'back_squat', value: 120 }],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.sport_level).toBe('advanced')
    expect(result.height).toBe(180)
    expect(result.weight).toBe(82)
    expect(result.equipment_available).toEqual(['barbell', 'rower'])
    expect(result.injuries).toEqual([
      { zone: 'shoulder', side: 'left', status: 'active', severity: 'moderate', painful_patterns: ['overhead'] },
    ])
    expect(result.oneRepMaxes).toEqual([{ lift: 'back_squat', value: 120 }])
    expect(knexMock).toHaveBeenNthCalledWith(1, 'users')
    expect(knexMock).toHaveBeenNthCalledWith(2, 'one_rep_maxes')
  })

  it('trie les séances par date décroissante et calcule leur durée', async () => {
    // Arrange
    const knexMock = createKnexMock({
      cfSessions: [
        {
          started_at: '2026-08-27T18:00:00Z',
          completed_at: '2026-08-27T18:50:00Z',
          workout_type: 'strength',
          perceived_effort: '7',
        },
        {
          started_at: '2026-08-28T10:00:00Z',
          completed_at: '2026-08-28T10:45:00Z',
          workout_type: 'metcon',
          perceived_effort: '8',
        },
      ],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert — le travail de force est désormais un type de séance CrossFit, pas un sport distinct
    expect(result.recentSessions).toEqual([
      { date: '2026-08-28', sport: 'crossfit', workout_type: 'metcon', duration_minutes: 45, perceived_effort: 8 },
      { date: '2026-08-27', sport: 'crossfit', workout_type: 'strength', duration_minutes: 50, perceived_effort: 7 },
    ])
  })

  it('date une séance faite à 0 h 30 à Paris du jour parisien, pas de la veille UTC', async () => {
    // Arrange — 22 h 30 UTC le 5 octobre = 0 h 30 le 6 octobre à Paris (heure d'été)
    const knexMock = createKnexMock({
      cfSessions: [
        { started_at: '2026-10-05T22:30:00Z', completed_at: '2026-10-05T23:20:00Z', workout_type: 'metcon' },
      ],
      recentAnalyses: [
        { started_at: '2026-10-05T22:30:00Z', workout_name: 'Fran', ai_analysis: { performance_level: 'pr' } },
      ],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.recentSessions[0].date).toBe('2026-10-06')
    expect(result.recentAnalyses[0].date).toBe('2026-10-06')
  })

  it('conserve toutes les séances de la fenêtre pour les statistiques, sans limite de nombre', async () => {
    // Arrange
    const cfSessions = Array.from({ length: 25 }, (_, i) => {
      const day = String(i + 1).padStart(2, '0')
      return {
        started_at: `2026-01-${day}T10:00:00Z`,
        completed_at: `2026-01-${day}T10:20:00Z`,
        workout_type: 'metcon',
        perceived_effort: '5',
      }
    })
    const knexMock = createKnexMock({ cfSessions })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.recentSessions).toHaveLength(25)
    expect(result.recentSessions[0].date).toBe('2026-01-25')
    expect(result.recentSessions[24].date).toBe('2026-01-01')
    const sessionsQuery = knexMock.mock.results[2].value
    expect(sessionsQuery.limit).not.toHaveBeenCalled()
    expect(sessionsQuery.whereRaw).toHaveBeenCalledWith("ws.started_at >= NOW() - INTERVAL '21 days'")
    expect(buildAthleteContextSection(result)).toContain('2026-01-06')
    expect(buildAthleteContextSection(result)).not.toContain('2026-01-05')
  })

  it("recentAnalyses : parse ai_analysis qu'il soit JSON string ou déjà objet", async () => {
    // Arrange
    const knexMock = createKnexMock({
      recentAnalyses: [
        {
          started_at: '2026-08-20T10:00:00Z',
          workout_name: 'Fran',
          ai_analysis: JSON.stringify({
            performance_level: 'pr',
            strengths: ['pacing'],
            improvements: ['grip'],
            next_steps: 'plus de volume',
          }),
        },
        {
          started_at: '2026-08-15T10:00:00Z',
          workout_name: 'Grace',
          ai_analysis: { performance_level: 'average', strengths: [], improvements: [], next_steps: '' },
        },
      ],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.recentAnalyses).toEqual([
      {
        date: '2026-08-20',
        workout_name: 'Fran',
        performance_level: 'pr',
        strengths: ['pacing'],
        improvements: ['grip'],
        next_steps: 'plus de volume',
      },
      {
        date: '2026-08-15',
        workout_name: 'Grace',
        performance_level: 'average',
        strengths: [],
        improvements: [],
        next_steps: '',
      },
    ])
  })

  it("activeSkills : parse recommended_exercises qu'il soit JSON string ou déjà tableau", async () => {
    // Arrange
    const knexMock = createKnexMock({
      activeSkills: [
        {
          program_id: 'p1',
          skill_name: 'Muscle-up',
          skill_category: 'gymnastics',
          step_id: 's1',
          step_title: 'Strict pull-ups',
          step_description: undefined,
          recommended_exercises: JSON.stringify([{ name: 'Strict pull-up', sets: 5, reps: 5 }]),
          coaching_tips: undefined,
          last_trained: null,
        },
        {
          program_id: 'p2',
          skill_name: 'Snatch',
          skill_category: 'weightlifting',
          step_id: 's2',
          step_title: 'Overhead squat',
          step_description: undefined,
          recommended_exercises: [{ name: 'Overhead squat', sets: 3, reps: 5 }],
          coaching_tips: undefined,
          last_trained: '2026-08-01',
        },
      ],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.activeSkills[0].recommended_exercises).toEqual([{ name: 'Strict pull-up', sets: 5, reps: 5 }])
    expect(result.activeSkills[1].recommended_exercises).toEqual([{ name: 'Overhead squat', sets: 3, reps: 5 }])
  })

  it("progressionReports : parse report qu'il soit JSON string ou déjà objet", async () => {
    // Arrange
    const knexMock = createKnexMock({
      progressionReports: [
        {
          sport: 'crossfit',
          period_months: 3,
          generated_at: '2026-08-01',
          report: JSON.stringify({
            overall_trend: 'improving',
            period_summary: 'Progression continue',
            strengths: ['engine'],
            weak_points: ['gymnastics'],
            recommendations: ['plus de skill work'],
          }),
        },
      ],
    })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.progressionReports).toEqual([
      {
        sport: 'crossfit',
        period_months: 3,
        overall_trend: 'improving',
        period_summary: 'Progression continue',
        strengths: ['engine'],
        weak_points: ['gymnastics'],
        recommendations: ['plus de skill work'],
        overall_fitness_level: undefined,
        generated_at: '2026-08-01',
      },
    ])
  })

  it('un deuxième appel dans le TTL (30min) ne réinterroge pas la base', async () => {
    // Arrange
    const knexMock = createRepeatableKnexMock()
    const service = await buildService(knexMock)

    // Act
    await service.getUserAIContext('user-1')
    await service.getUserAIContext('user-1')

    // Assert
    expect(knexMock).toHaveBeenCalledTimes(7)
  })

  it('invalidateCache force une nouvelle interrogation de la base', async () => {
    // Arrange
    const knexMock = createRepeatableKnexMock()
    const service = await buildService(knexMock)

    // Act
    await service.getUserAIContext('user-1')
    service.invalidateCache('user-1')
    await service.getUserAIContext('user-1')

    // Assert
    expect(knexMock).toHaveBeenCalledTimes(14)
  })

  it('partage le chargement en cours et ne remet pas en cache un contexte invalidé pendant sa lecture', async () => {
    const knexMock = createRepeatableKnexMock()
    const service = await buildService(knexMock)

    const first = service.getUserAIContext('user-1')
    const concurrent = service.getUserAIContext('user-1')
    service.invalidateCache('user-1')

    expect(await concurrent).toBe(await first)
    expect(knexMock).toHaveBeenCalledTimes(7)

    await service.getUserAIContext('user-1')
    expect(knexMock).toHaveBeenCalledTimes(14)
  })

  it('completedSkillNames : reprend les noms des programmes de competence termines', async () => {
    // Arrange
    const knexMock = createKnexMock({ completedSkillNames: ['Muscle-Up', 'Handstand Walk'] })
    const service = await buildService(knexMock)

    // Act
    const result = await service.getUserAIContext('user-1')

    // Assert
    expect(result.completedSkillNames).toEqual(['Muscle-Up', 'Handstand Walk'])
  })

  it('ratio_imbalances : garde les ratios trop bas ET trop hauts, écarte les autres', async () => {
    // Arrange
    const ratio = (key: string, verdict: string, value_pct: number | null) => ({
      key,
      label: key,
      value_pct,
      target_min_pct: 70,
      target_max_pct: 75,
      verdict,
      interpretation: `lecture ${key}`,
      // Le ratio trop haut repose sur un 1RM estimé : la nuance doit suivre jusqu'au prompt
      based_on_estimate: key === 'trop_haut',
    })
    analyticsMock.getOverview.mockResolvedValueOnce({
      ...emptyOverview,
      strength_ratios: {
        ratios: [
          ratio('trop_bas', 'below', 60),
          ratio('trop_haut', 'above', 90),
          ratio('dans_la_cible', 'in_range', 72),
          ratio('sans_1rm', 'unavailable', null),
        ],
        missing_lifts: [],
      },
    })
    const service = await buildService(createKnexMock())

    // Act
    const result = await service.getUserAIContext('user-ratios')

    // Assert
    expect(result.diagnostic.ratio_imbalances).toEqual([
      {
        label: 'trop_bas',
        value_pct: 60,
        target: '70-75 %',
        direction: 'below',
        reading: 'lecture trop_bas',
        estimated: false,
      },
      {
        label: 'trop_haut',
        value_pct: 90,
        target: '70-75 %',
        direction: 'above',
        reading: 'lecture trop_haut',
        estimated: true,
      },
    ])
  })
  it('running : réduit le bloc course aux zones cumulées et aux derniers segments de chaque type', async () => {
    // Arrange
    analyticsMock.getOverview.mockResolvedValueOnce({
      ...emptyOverview,
      running: {
        available: true,
        last_28_days_km: 24.5,
        previous_28_days_km: 18,
        run_types: { continuous: 3, intervals: 1, stations: 1 },
        recent_pace_min_km: 5.5,
        pace_change_pct: -3.2,
        zones: [
          { zone: 1, label: 'Recovery', share_pct: 10 },
          { zone: 2, label: 'Easy', share_pct: 55 },
          { zone: 3, label: 'Aerobic', share_pct: 20 },
          { zone: 4, label: 'Threshold', share_pct: 10 },
          { zone: 5, label: 'VO2 Max', share_pct: 5 },
        ],
        // Du plus récent au plus ancien : seul le premier de chaque type est gardé
        segments: [
          { session_date: '2026-10-29', kind: 'laps', paces_min_km: [5, 5.1, 5.4], spread_pct: 8, drift_pct: 8 },
          { session_date: '2026-10-20', kind: 'stations', paces_min_km: [5, 5.5], spread_pct: 10, drift_pct: null },
          { session_date: '2026-10-10', kind: 'laps', paces_min_km: [5, 5, 5], spread_pct: 0, drift_pct: 0 },
        ],
        hyrox_simulations: [
          {
            format: '8 × 1 km',
            run_segments: 8,
            count: 2,
            latest: {
              session_date: '2026-10-25',
              total_seconds: 4488,
              run_seconds: 2568,
              station_seconds: 1920,
              run_share_pct: 57,
              run_drift_pct: 14,
            },
            previous: null,
            delta_pct: -3.2,
          },
        ],
      },
    })
    const service = await buildService(createKnexMock())

    // Act
    const result = await service.getUserAIContext('user-running')

    // Assert
    expect(result.diagnostic.running).toEqual({
      last_28_days_km: 24.5,
      previous_28_days_km: 18,
      recent_pace_min_km: 5.5,
      pace_change_pct: -3.2,
      run_types: { continuous: 3, intervals: 1, stations: 1 },
      easy_zone_pct: 65,
      hard_zone_pct: 15,
      latest_stations: { segment_count: 2, spread_pct: 10, drift_pct: null },
      latest_laps: { segment_count: 3, drift_pct: 8 },
      hyrox_simulations: [
        { format: '8 × 1 km', count: 2, total_seconds: 4488, run_share_pct: 57, run_drift_pct: 14, delta_pct: -3.2 },
      ],
    })
  })

  it('running : null quand aucune course n’a été importée', async () => {
    const service = await buildService(createKnexMock())

    const result = await service.getUserAIContext('user-sans-course')

    expect(result.diagnostic.running).toBeNull()
  })
})

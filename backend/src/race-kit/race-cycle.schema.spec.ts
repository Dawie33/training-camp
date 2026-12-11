import { CycleBudget, cycleWeeks, matchesCycle, PublishCycle } from './race-cycle.schema'

it.each([[181, true], [400, true], [401, false]])('valide un bloc de %i caractères : %s', (length, expected) => {
  const parsed = PublishCycle.safeParse({
    start: '2027-01-04',
    budget: { total: 1, specific: 1 },
    weeks: [{ start: '2027-01-04', phase: 'Base', focus: 'Régularité', lighter: false }],
    sessions: [{
      scheduled_date: '2027-01-04',
      kind: 'stations',
      instructions: 'Reste régulier.',
      details: {
        title: 'Ateliers', duration: 40, intention: 'Rester régulier',
        blocks: ['a'.repeat(length)], effort: '5/10', recovery: '60 s',
        alternative: 'Réduire la charge', tracking: 'Noter la charge',
      },
    }],
  })
  expect(parsed.success).toBe(expected)
})

describe('Répartition du cycle RaceKit', () => {
  it('refuse les ateliers HYROX pour un 10 km malgré des quotas valides', () => {
    const weeks = cycleWeeks('2027-01-04', '2027-01-11', { total: 1, specific: 1 })!
    const session = { scheduled_date: '2027-01-06', instructions: 'Effort modéré' }
    expect(matchesCycle(weeks, [{ ...session, kind: 'stations' }], '10k')).toBe(false)
    expect(matchesCycle(weeks, [{ ...session, kind: 'run' }], '10k')).toBe(true)
    expect(matchesCycle(weeks, [{ ...session, kind: 'crossfit_event' }], 'crossfit')).toBe(true)
  })
  const budget = { total: 4, specific: 3 }
  const sessions = [
    { scheduled_date: '2027-01-04', kind: 'wod', instructions: 'WOD modéré' },
    { scheduled_date: '2027-01-06', kind: 'run', instructions: '30 min faciles' },
    { scheduled_date: '2027-01-08', kind: 'stations', instructions: 'Travail technique' },
    { scheduled_date: '2027-01-10', kind: 'brick', instructions: 'Alternance course et ateliers' },
  ] as const

  it('refuse un budget spécifique supérieur au nombre total de jours', () => {
    expect(CycleBudget.safeParse({ total: 3, specific: 4 }).success).toBe(false)
  })

  it('garde trois séances spécifiques et un WOD, sans inclure le jour J', () => {
    const weeks = cycleWeeks('2027-01-04', '2027-01-11', budget)!
    expect(matchesCycle(weeks, [...sessions])).toBe(true)
    expect(matchesCycle(weeks, [...sessions.slice(0, 3), { ...sessions[3], scheduled_date: '2027-01-11' }])).toBe(false)
    expect(matchesCycle(weeks, [{ ...sessions[0], kind: 'run' }, ...sessions.slice(1)])).toBe(false)
    expect(
      matchesCycle(weeks, [...sessions.slice(0, 3), { ...sessions[3], scheduled_date: sessions[2].scheduled_date }])
    ).toBe(false)
    expect(
      matchesCycle(weeks, [...sessions.slice(0, 3), { ...sessions[3], scheduled_date: sessions[2].scheduled_date }], 'hyrox', true)
    ).toBe(true)
  })

  it('ajuste les quotas de la dernière semaine incomplète sans reporter le WOD', () => {
    const weeks = cycleWeeks('2027-01-04', '2027-01-14', budget)!
    expect(
      matchesCycle(weeks, [
        ...sessions,
        { ...sessions[1], scheduled_date: '2027-01-11' },
        { ...sessions[2], scheduled_date: '2027-01-13' },
      ])
    ).toBe(true)
  })
})

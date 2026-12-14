import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RaceSession } from '../../../services/race-preparations'
import { buildHyroxStrategyDraft } from './hyrox-strategy-draft.ts'

function logged(day: string, results: NonNullable<NonNullable<RaceSession['log']>['results']>): RaceSession {
  return {
    id: day, actual: null, feeling: null, program: null,
    activity: {
      id: day, user_id: 'owner', scheduled_date: day, created_at: day, updated_at: day,
      module: 'conditioning', status: 'completed', title: 'HYROX', _source: 'scheduled_activities',
    },
    log: { notes: null, workoutKey: null, completedAt: day, results },
  }
}

test('calcule la médiane des allures par séance sans compter le vélo et reprend le dernier atelier non scalé', () => {
  const draft = buildHyroxStrategyDraft([
    logged('2026-12-10', {
      coros: { activities: [
        { sport: 'running', duration_seconds: 300, distance_meters: 1000 },
        { sport: 'cycling', duration_seconds: 200, distance_meters: 5000 },
      ] },
      exercise_results: [{ name: 'Wall Balls', load_kg: 6, reps_completed: 30, scaled: false }],
    }),
    logged('2026-12-12', {
      coros: { activities: [{ sport: 'running', duration_seconds: 660, distance_meters: 2000 }] },
      exercise_results: [{ name: 'Wall Balls', load_kg: 4, scaled: true }],
    }),
  ])
  assert.match(draft.pace, /^5:15 min\/km .*2 séances/)
  assert.match(draft.stations[7], /6 kg, 30 reps/)
  assert.match(draft.transitions, /non mesuré/)
})

test('laisse les champs vides sans mesure exploitable et ne confond pas le rameur avec un tirage', () => {
  const draft = buildHyroxStrategyDraft([logged('2026-12-10', {
    elapsed_time_seconds: 400,
    coros: { activities: [{ sport: 'running', duration_seconds: 300, distance_meters: 0 }] },
    exercise_results: [{ name: 'Dumbbell Row', load_kg: 20 }],
  })])
  assert.equal(draft.pace, '')
  assert.equal(draft.transitions, '')
  assert.equal(draft.stations.some(Boolean), false)
})

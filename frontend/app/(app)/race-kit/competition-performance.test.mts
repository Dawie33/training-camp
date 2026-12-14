import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RaceSession } from '../../../services/race-preparations'
import { compareCompetitionTimes } from './competition-performance.ts'

function attempt(day: number, workoutKey: string | null, results: NonNullable<NonNullable<RaceSession['log']>['results']>): RaceSession {
  const date = `2026-12-${String(day).padStart(2, '0')}`
  return {
    id: date, actual: null, feeling: null, program: null,
    activity: {
      id: date, user_id: 'athlete', scheduled_date: date, created_at: date, updated_at: date,
      module: 'crossfit', status: 'completed', title: 'Même titre', _source: 'workout_schedule',
    },
    log: { notes: null, workoutKey, completedAt: date, results },
  }
}

test('compare les deux derniers chronos du même WOD, pas les titres ni la durée totale', () => {
  const comparisons = compareCompetitionTimes([
    attempt(4, 'workout:a', { elapsed_time_seconds: 280, rpe: 7 }),
    attempt(1, 'workout:a', { elapsed_time_seconds: 320 }),
    attempt(5, 'workout:b', { elapsed_time_seconds: 100 }),
    attempt(2, 'workout:a', { elapsed_time_seconds: 300, rpe: 8 }),
    attempt(6, 'workout:a', { session_duration_minutes: 45 }),
  ])
  assert.deepEqual(comparisons.map(({ key, previous, latest }) => [key, previous.seconds, latest.seconds, latest.rpe]), [
    ['workout:a', 300, 280, 7],
  ])
})

test('ne compare pas un chrono plafonné, scalé ou sans WOD identifié', () => {
  assert.deepEqual(compareCompetitionTimes([
    attempt(1, 'workout:a', { elapsed_time_seconds: 300 }),
    attempt(2, 'workout:a', { elapsed_time_seconds: 250, cap_reached: true }),
    attempt(3, 'workout:a', { elapsed_time_seconds: 230, exercise_results: [{ scaled: true }] }),
    attempt(4, null, { elapsed_time_seconds: 200 }),
    attempt(5, null, { elapsed_time_seconds: 180 }),
  ]), [])
})

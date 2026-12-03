import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSkillPerformanceData, readSkillPerformanceValue } from './skill-performance.ts'

test('enregistre chaque critère dans son champ structuré', () => {
  for (const [type, field] of [
    ['reps', 'reps_achieved'],
    ['time', 'time_seconds'],
    ['weight', 'weight_used'],
    ['quality', 'quality_score'],
    ['distance', 'distance_m'],
    ['steps', 'steps_count'],
  ] as const) {
    assert.deepEqual(buildSkillPerformanceData(type, '12.5'), { [field]: 12.5 })
  }
})

test('préserve une valeur nulle et une saisie vide', () => {
  assert.deepEqual(buildSkillPerformanceData('steps', '0'), { steps_count: 0 })
  assert.deepEqual(buildSkillPerformanceData('distance', ''), {})
})

test('refuse une valeur non numérique avant envoi', () => {
  assert.throws(() => buildSkillPerformanceData('distance', 'invalide'))
})

test('lit les nouveaux champs et les anciens scores sans masquer un zéro', () => {
  assert.equal(readSkillPerformanceValue({ distance_m: 25 }, 'distance'), 25)
  assert.equal(readSkillPerformanceValue({ steps_count: 8 }, 'steps'), 8)
  assert.equal(readSkillPerformanceValue({ quality_score: 25 }, 'distance'), 25)
  assert.equal(readSkillPerformanceValue({ quality_score: 8 }, 'steps'), 8)
  assert.equal(readSkillPerformanceValue({ distance_m: 0, quality_score: 25 }, 'distance'), 0)
})

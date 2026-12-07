import type { ValidationCriteria } from '../domain/entities/skill'

const metricFields: Record<ValidationCriteria['type'], string> = {
  reps: 'reps_achieved',
  time: 'time_seconds',
  weight: 'weight_used',
  quality: 'quality_score',
  distance: 'distance_m',
  steps: 'steps_count',
}

export function buildSkillPerformanceData(type: ValidationCriteria['type'] | undefined, value: string) {
  if (!value) return {}
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error('Valeur de performance invalide')
  return { [metricFields[type ?? 'quality']]: number }
}

export function readSkillPerformanceValue(
  data: Record<string, unknown>,
  type: ValidationCriteria['type'] | undefined
): number {
  const field = metricFields[type ?? 'quality']
  return Number(data[field] ?? data.quality_score ?? 0)
}

export function formatSkillPerformanceData(
  data: Record<string, unknown>,
  type: ValidationCriteria['type'] | undefined
): string {
  const metricField = metricFields[type ?? 'quality']
  const units: Record<string, string> = {
    reps_achieved: ' reps',
    time_seconds: 's',
    weight_used: ' kg',
    quality_score: '/10',
    distance_m: ' m',
    steps_count: ' pas',
  }

  return Object.entries(data)
    .filter(([field]) => field !== 'quality_score' || metricField === field || data[metricField] == null)
    .map(([field, value]) => `${value}${units[field === 'quality_score' ? metricField : field] ?? ''}`)
    .join(', ')
}

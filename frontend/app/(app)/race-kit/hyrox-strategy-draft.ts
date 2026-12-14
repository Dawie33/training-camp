import type { RaceSession, RaceStrategy } from '@/services/race-preparations'

const stationPatterns = [
  ['SkiErg', /\bski\s*erg\b/i],
  ['Sled Push', /\bsled push\b/i],
  ['Sled Pull', /\bsled pull\b/i],
  ['Burpee Broad Jumps', /\bburpee broad jumps?\b/i],
  ['Row', /\b(row|rowing|rameur)\b/i],
  ['Farmers Carry', /\bfarmer'?s? carry\b/i],
  ['Sandbag Lunges', /\bsandbag lunges?\b/i],
  ['Wall Balls', /\bwall[ -]?balls?\b/i],
] as const

export const hyroxStations = stationPatterns.map(([name]) => name)

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

function loggedPace(activities: unknown) {
  if (!Array.isArray(activities)) return null
  let seconds = 0
  let meters = 0
  for (const activity of activities) {
    if (!activity || typeof activity !== 'object') continue
    const { sport, duration_seconds, distance_meters } = activity
    if (typeof sport !== 'string' || !/^running$|^run$/i.test(sport) ||
      !positive(duration_seconds) || !positive(distance_meters)) continue
    seconds += duration_seconds
    meters += distance_meters
  }
  return meters ? seconds * 1000 / meters : null
}

export function buildHyroxStrategyDraft(sessions: RaceSession[]): Pick<RaceStrategy, 'pace' | 'stations' | 'transitions'> {
  const logged = sessions.flatMap(({ log }) => log?.results && Number.isFinite(Date.parse(log.completedAt))
    ? [{ results: log.results, date: Date.parse(log.completedAt) }] : [])
    .sort((a, b) => b.date - a.date)
  const paces = logged.map(({ results }) => loggedPace(results.coros?.activities))
    .filter(pace => pace !== null).sort((a, b) => a - b)
  const middle = Math.floor(paces.length / 2)
  const pace = paces.length ? Math.round((paces[middle] + paces[Math.floor((paces.length - 1) / 2)]) / 2) : null
  const stations = stationPatterns.map(([, pattern], index) => {
    for (const { results } of logged) {
      const exercise = results.exercise_results?.find(item =>
        !item.scaled && typeof item.name === 'string' && pattern.test(item.name) &&
        // A Row in the journal should not match a dumbbell or barbell row.
        (index !== 4 || /^(row|rowing|rameur|row erg)$/i.test(item.name.trim())) &&
        (positive(item.load_kg) || positive(item.reps_completed)))
      if (!exercise) continue
      const metrics = [
        positive(exercise.load_kg) ? `${exercise.load_kg} kg` : '',
        positive(exercise.reps_completed) ? `${exercise.reps_completed} reps` : '',
      ].filter(Boolean).join(', ')
      return `Dernier repère non scalé : ${metrics}. Tester un découpage à la charge de l’épreuve avant le jour J.`
    }
    return ''
  })
  return {
    pace: pace === null ? '' : `${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')} min/km (repère observé sur ${paces.length} ${paces.length === 1 ? 'séance' : 'séances'}, à valider en enchaînement)`,
    stations,
    transitions: pace !== null && stations.some(Boolean)
      ? 'À tester en enchaînement : sortir de l’atelier sans accélération brusque, puis retrouver une allure régulière. Temps de transition non mesuré.'
      : '',
  }
}

import type { RaceSession } from '@/services/race-preparations'

export function compareCompetitionTimes(sessions: RaceSession[]) {
  const groups = new Map<string, { title: string; seconds: number; date: number; rpe?: number }[]>()
  for (const { log, activity } of sessions) {
    const seconds = log?.results?.elapsed_time_seconds
    if (!log?.workoutKey || !seconds || seconds < 0 || log.results?.cap_reached ||
      log.results?.exercise_results?.some(exercise => exercise.scaled)) continue
    const date = Date.parse(log.completedAt)
    if (!Number.isFinite(date)) continue
    const attempts = groups.get(log.workoutKey) ?? []
    attempts.push({ title: activity.workout_name || activity.title, seconds, date, rpe: log.results?.rpe })
    groups.set(log.workoutKey, attempts)
  }
  return [...groups].flatMap(([key, attempts]) => {
    const [latest, ...earlier] = attempts.sort((a, b) => b.date - a.date)
    const previous = earlier.find(attempt => attempt.date < latest.date)
    return previous ? [{ key, previous, latest }] : []
  }).sort((a, b) => b.latest.date - a.latest.date)
}

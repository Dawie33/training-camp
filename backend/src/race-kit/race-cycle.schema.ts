import { z } from 'zod'
import { specificKinds, type RaceType } from './race-types'

export const MAX_CYCLE_WEEKS = 16
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => {
    const parsed = new Date(value)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  })

export const CycleBudget = z
  .object({
    total: z.number().int().min(1).max(7),
    specific: z.number().int().min(1).max(7),
  })
  .strict()
  .refine(budget => budget.specific <= budget.total)

export const PreviewCycle = z
  .object({
    budget: CycleBudget,
  })
  .strict()

const session = z
  .object({
    scheduled_date: date,
    kind: z.enum(['wod', 'run', 'stations', 'brick', 'simulation', 'crossfit_event']),
    instructions: z.string().trim().min(1).max(485),
  })
  .strict()

export const GeneratedCycle = z
  .object({
    priorities: z
      .array(
        z
          .object({
            kind: z.enum(['run', 'brick', 'stations', 'simulation', 'crossfit_event']),
            label: z.string().trim().min(1).max(120),
            source: z.number().int().min(1),
          })
          .strict()
      )
      .max(2),
    sessions: z
      .array(session)
      .min(1)
      .max(MAX_CYCLE_WEEKS * 7),
  })
  .strict()

export const PublishCycle = z
  .object({
    budget: CycleBudget,
    start: date,
    sessions: z
      .array(
        session.extend({
          attachment: z
            .object({
              source: z.enum(['scheduled_activities', 'workout_schedule']),
              id: z.string().uuid(),
            })
            .strict()
            .optional(),
        })
      )
      .min(1)
      .max(MAX_CYCLE_WEEKS * 7),
  })
  .strict()

export function cycleWeeks(start: string, end: string, budget: z.infer<typeof CycleBudget>) {
  const weeks: { dates: string[]; total: number; specific: number }[] = []
  for (const day = new Date(start); day.toISOString().slice(0, 10) < end; ) {
    if (weeks.length >= MAX_CYCLE_WEEKS) return null
    const dates: string[] = []
    do {
      dates.push(day.toISOString().slice(0, 10))
      day.setUTCDate(day.getUTCDate() + 1)
    } while (day.getUTCDay() !== 1 && day.toISOString().slice(0, 10) < end)
    const total = Math.round((budget.total * dates.length) / 7)
    const specific = Math.round((total * budget.specific) / budget.total)
    weeks.push({ dates, total, specific })
  }
  return weeks
}

export function matchesCycle(
  weeks: NonNullable<ReturnType<typeof cycleWeeks>>,
  sessions: z.infer<typeof GeneratedCycle>['sessions'],
  type: RaceType = 'hyrox'
) {
  const allowed: readonly string[] = specificKinds[type]
  if (sessions.some(session => session.kind !== 'wod' && !allowed.includes(session.kind))) return false
  const days = new Set(sessions.map(item => item.scheduled_date))
  if (days.size !== sessions.length || sessions.length !== weeks.reduce((sum, week) => sum + week.total, 0))
    return false
  return weeks.every(week => {
    const items = sessions.filter(item => week.dates.includes(item.scheduled_date))
    return items.length === week.total && items.filter(item => item.kind !== 'wod').length === week.specific
  })
}

export function firstBlock(weeks: NonNullable<ReturnType<typeof cycleWeeks>>) {
  const active = weeks.filter(week => week.specific > 0).slice(0, 2)
  return {
    dates: active.flatMap(week => week.dates),
    capacity: active.reduce((sum, week) => sum + week.specific, 0),
  }
}

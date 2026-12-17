import apiClient from './apiClient'
import type { UnifiedActivity } from './activities'

export const raceTypeLabels = { hyrox: 'HYROX', crossfit: 'CrossFit', '5k': 'Course 5 km', '10k': 'Course 10 km' }
export type RaceType = keyof typeof raceTypeLabels
export type RaceSessionKind = 'run' | 'stations' | 'brick' | 'simulation' | 'crossfit_event'
export type RaceWeek = { start: string; phase: string; focus: string; lighter: boolean }
export type RaceSessionDetails = {
  title: string; duration: number; intention: string; blocks: string[]
  movementTips?: { movement: string; tip: string }[]
  effort: string; recovery: string; alternative: string; tracking: string
}
export type RaceSessionProgram = RaceSessionDetails & { week: RaceWeek; instructions: string }
export type RaceSession = {
  id: string; activity: UnifiedActivity; actual: string | null; feeling: string | null
  program: RaceSessionProgram | null
  log: {
    notes: string | null
    completedAt: string
    workoutKey: string | null
    results: {
      rpe?: number; session_duration_minutes?: number; elapsed_time_seconds?: number; cap_reached?: boolean
      exercise_results?: { name?: string; scaled?: boolean; load_kg?: number; reps_completed?: number }[]
      coros?: { activities?: unknown }
    } | null
  } | null
}
export type RaceCycleBudget = { total: number; specific: number }
export type RaceCycleSession = {
  kind: RaceSessionKind | 'wod'
  scheduled_date: string
  instructions: string
  details: RaceSessionDetails
  attachment?: { source: UnifiedActivity['_source']; id: string }
}
export type RaceCyclePreview = {
  budget: RaceCycleBudget
  start: string
  end: string
  sessions: RaceCycleSession[]
  slots: UnifiedActivity[]
  weeks: RaceWeek[]
  priorities: { kind: RaceSessionKind; label: string; evidence: string }[]
}

export interface RacePreparationFields {
  name: string
  competition_date: string
  objective: string
}

export interface CreateRacePreparation extends RacePreparationFields {
  type: RaceType
  hyrox_format?: 'solo' | 'duo'
}

export interface RacePreparation extends Omit<CreateRacePreparation, 'hyrox_format'> {
  id: string
  cycle_published: boolean
  hyrox_format: 'solo' | 'duo' | null
  strategy: RaceStrategy | null
  review: RaceReview | null
}

export type RaceStrategy = { pace: string; stations: string[]; transitions: string; duoSplit?: string }
export type RaceReview = { result?: string; timeSeconds?: number; deviations: string; lessons: string }

const endpoint = '/race-preparations'

export const racePreparationsApi = {
  list: () => apiClient.get<RacePreparation[]>(endpoint),
  get: (id: string) => apiClient.get<RacePreparation>(`${endpoint}/${id}`),
  create: (data: CreateRacePreparation) => apiClient.post<RacePreparation>(endpoint, data),
  remove: (id: string) => apiClient.delete<{ success: boolean }>(`${endpoint}/${id}`),
  update: (id: string, data: Partial<RacePreparationFields>) =>
    apiClient.patch<RacePreparation>(`${endpoint}/${id}`, data),
  listSessions: (id: string) => apiClient.get<RaceSession[]>(`${endpoint}/${id}/sessions`),
  getSessionProgram: (id: string, linkId: string) =>
    apiClient.get<RaceSessionProgram>(`${endpoint}/${id}/sessions/${linkId}/program`),
  saveStrategy: (id: string, strategy: RaceStrategy) =>
    apiClient.patch<RacePreparation>(`${endpoint}/${id}/strategy`, strategy),
  saveReview: (id: string, review: RaceReview) =>
    apiClient.patch<RacePreparation>(`${endpoint}/${id}/review`, review),
  previewCycle: (id: string, budget: RaceCycleBudget) =>
    apiClient.post<RaceCyclePreview>(`${endpoint}/${id}/cycle/preview`, { budget }),
  publishCycle: (id: string, preview: Pick<RaceCyclePreview, 'budget' | 'start' | 'sessions' | 'weeks'>) =>
    apiClient.post<{ published: number }>(`${endpoint}/${id}/cycle/publish`, preview),
  deleteCycle: (id: string) => apiClient.delete<{ removed: number }>(`${endpoint}/${id}/cycle`),
}

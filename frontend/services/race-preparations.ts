import apiClient from './apiClient'
import type { UnifiedActivity } from './activities'

export const raceTypeLabels = { hyrox: 'HYROX', crossfit: 'CrossFit', '5k': 'Course 5 km', '10k': 'Course 10 km' }
export type RaceType = keyof typeof raceTypeLabels
export type RaceSessionKind = 'run' | 'stations' | 'brick' | 'simulation' | 'crossfit_event'
export type RaceSession = { id: string; activity: UnifiedActivity; actual: string | null; feeling: string | null }
export type RaceCycleBudget = { total: number; specific: number }
export type RaceCycleSession = {
  kind: RaceSessionKind | 'wod'
  scheduled_date: string
  instructions: string
  attachment?: { source: UnifiedActivity['_source']; id: string }
}
export type RaceCyclePreview = {
  budget: RaceCycleBudget
  start: string
  end: string
  sessions: RaceCycleSession[]
  slots: UnifiedActivity[]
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
  hyrox_format: 'solo' | 'duo' | null
}

const endpoint = '/race-preparations'

export const racePreparationsApi = {
  list: () => apiClient.get<RacePreparation[]>(endpoint),
  get: (id: string) => apiClient.get<RacePreparation>(`${endpoint}/${id}`),
  create: (data: CreateRacePreparation) => apiClient.post<RacePreparation>(endpoint, data),
  update: (id: string, data: Partial<RacePreparationFields>) =>
    apiClient.patch<RacePreparation>(`${endpoint}/${id}`, data),
  listSessions: (id: string) => apiClient.get<RaceSession[]>(`${endpoint}/${id}/sessions`),
  recordSession: (id: string, linkId: string, result: { actual: string; feeling: string }) =>
    apiClient.patch(`${endpoint}/${id}/sessions/${linkId}/result`, result),
  previewCycle: (id: string, budget: RaceCycleBudget) =>
    apiClient.post<RaceCyclePreview>(`${endpoint}/${id}/cycle/preview`, { budget }),
  publishCycle: (id: string, preview: Pick<RaceCyclePreview, 'budget' | 'start' | 'sessions'>) =>
    apiClient.post<{ published: number }>(`${endpoint}/${id}/cycle/publish`, preview),
}

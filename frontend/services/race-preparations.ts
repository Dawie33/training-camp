import apiClient from './apiClient'
export const raceTypeLabels = { hyrox: 'HYROX', crossfit: 'CrossFit', '5k': 'Course 5 km', '10k': 'Course 10 km' }
export type RaceType = keyof typeof raceTypeLabels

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
}

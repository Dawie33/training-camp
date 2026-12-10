import apiClient from './apiClient'

export interface RacePreparationFields {
  name: string
  competition_date: string
  objective: string
}

export interface CreateRacePreparation extends RacePreparationFields {
  type: 'hyrox'
  hyrox_format: 'solo' | 'duo'
}

export interface RacePreparation extends CreateRacePreparation {
  id: string
}

const endpoint = '/race-preparations'

export const racePreparationsApi = {
  list: () => apiClient.get<RacePreparation[]>(endpoint),
  get: (id: string) => apiClient.get<RacePreparation>(`${endpoint}/${id}`),
  create: (data: CreateRacePreparation) => apiClient.post<RacePreparation>(endpoint, data),
  update: (id: string, data: Partial<RacePreparationFields>) =>
    apiClient.patch<RacePreparation>(`${endpoint}/${id}`, data),
}

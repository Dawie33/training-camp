export const raceTypes = ['hyrox', 'crossfit', '5k', '10k'] as const
export type RaceType = (typeof raceTypes)[number]

export const specificKinds = {
  hyrox: ['run', 'stations', 'brick', 'simulation'],
  crossfit: ['crossfit_event'],
  '5k': ['run'],
  '10k': ['run'],
} satisfies Record<RaceType, string[]>

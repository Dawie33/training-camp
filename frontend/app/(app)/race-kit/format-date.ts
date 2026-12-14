const formatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'UTC' })

export function formatRaceDate(date: string | number) {
  return formatter.format(typeof date === 'string' ? new Date(date) : date)
}

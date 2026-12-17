export function raceCalendarHref(date?: string) {
  return date ? `/calendar?date=${encodeURIComponent(date)}` : '/calendar'
}

export function raceCalendarOverviewHref(dates: readonly string[], today: string) {
  const ordered = [...dates].sort()
  return raceCalendarHref(ordered.find(date => date >= today) ?? ordered.at(-1))
}

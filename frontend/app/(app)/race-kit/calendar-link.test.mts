import assert from 'node:assert/strict'
import { test } from 'node:test'
import { raceCalendarHref, raceCalendarOverviewHref } from './calendar-link.ts'

test('opens the next scheduled session, including across a month boundary', () => {
  const dates = ['2027-01-20', '2026-12-10', '2027-01-04']
  assert.equal(raceCalendarOverviewHref(dates, '2026-12-29'), '/calendar?date=2027-01-04')
  assert.equal(raceCalendarOverviewHref(dates, '2026-12-10'), '/calendar?date=2026-12-10')
})

test('opens the latest session of a past cycle and uses the default calendar when empty', () => {
  assert.equal(raceCalendarOverviewHref(['2027-01-20', '2027-01-04'], '2027-01-21'), '/calendar?date=2027-01-20')
  assert.equal(raceCalendarOverviewHref([], '2027-01-21'), '/calendar')
  assert.equal(raceCalendarHref('2027-02-03'), '/calendar?date=2027-02-03')
})

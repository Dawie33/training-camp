import type { RaceSession } from '@/services/race-preparations'
import Link from 'next/link'
import { raceCalendarOverviewHref } from '../calendar-link'
import { compareCompetitionTimes } from '../competition-performance'
import { formatRaceDate } from '../format-date'
import { SessionProgram } from '@/components/race-kit/session-program'

const dayMs = 86_400_000
const formatTime = (seconds: number) => `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`

function sessionStatus({ activity }: RaceSession, today: string) {
  if (activity.status === 'completed') return 'Réalisée'
  return activity.status === 'skipped' || activity.scheduled_date < today ? 'Manquée' : 'Prévue'
}

function SessionProgress({ session, today }: {
  session: RaceSession; today: string
}) {
  const { activity } = session

  return (
    <li className="space-y-2 rounded-md border p-3">
      <p>{formatRaceDate(activity.scheduled_date)} — {activity.title} · {sessionStatus(session, today)}</p>
      {activity.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{activity.notes}</p>}
      {session.program && (
        <details>
          <summary className="cursor-pointer rounded-md bg-muted/50 px-3 py-3 text-sm font-semibold">{session.program.title} · {session.program.duration} min</summary>
          <SessionProgram details={session.program}>
            <p className="whitespace-pre-wrap"><strong>Consignes générales</strong><br />{session.program.instructions}</p>
          </SessionProgram>
        </details>
      )}
      {session.log?.notes && <p className="whitespace-pre-wrap text-sm">{session.log.notes}</p>}
      {session.log?.results?.session_duration_minutes != null && <p>Durée : {session.log.results.session_duration_minutes} min</p>}
      {session.log?.results?.rpe != null && <p>Effort ressenti : {session.log.results.rpe}/10</p>}
      {session.actual && <p className="whitespace-pre-wrap text-sm">Ancienne note : {session.actual}</p>}
      {session.feeling && <p className="whitespace-pre-wrap text-sm">Ressenti : {session.feeling}</p>}
    </li>
  )
}

export function PreparationProgress({ competitionDate, sessions }: {
  competitionDate: string; sessions: RaceSession[]
}) {
  const today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const days = (Date.parse(competitionDate) - Date.parse(today)) / dayMs
  const comparisons = compareCompetitionTimes(sessions)
  const counts = { Réalisée: 0, Manquée: 0, Prévue: 0 }
  const weeks = new Map<number, RaceSession[]>()
  for (const session of sessions) {
    counts[sessionStatus(session, today)]++
    const date = new Date(session.activity.scheduled_date)
    const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * dayMs
    const week = weeks.get(monday) ?? []
    week.push(session)
    weeks.set(monday, week)
  }
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">Progression chronométrée</h3>
      {comparisons.length ? (
        <>
          <p className="text-sm text-muted-foreground">
            Deux derniers chronos terminés du même WOD. L’effort ressenti, quand il est renseigné, aide à interpréter l’écart.
          </p>
          <ul className="space-y-2">
            {comparisons.map(({ key, previous, latest }) => {
              const difference = latest.seconds - previous.seconds
              return (
                <li key={key} className="rounded-md border p-3 text-sm">
                  <p className="font-medium">{latest.title}</p>
                  <p>{formatTime(previous.seconds)} → {formatTime(latest.seconds)} · {
                    difference === 0 ? 'Chrono stable' : `${formatTime(Math.abs(difference))} ${difference < 0 ? 'de moins' : 'de plus'}`
                  }</p>
                  {previous.rpe != null && latest.rpe != null && <p>Effort ressenti : {previous.rpe}/10 → {latest.rpe}/10</p>}
                </li>
              )
            })}
          </ul>
        </>
      ) : <p className="text-sm text-muted-foreground">Pas encore de chronos comparables : il faut deux résultats terminés sur le même WOD.</p>}
      <h3 className="font-semibold">Suivi des séances</h3>
      <p>{days > 0 ? `J−${days} avant la compétition` : days === 0 ? 'Jour J' : 'Compétition passée'}</p>
      <p className="text-sm">{counts.Réalisée} réalisées · {counts.Prévue} prévues · {counts.Manquée} manquées</p>
      <Link href={raceCalendarOverviewHref(sessions.map(({ activity }) => activity.scheduled_date), today)} className="underline">
        Ouvrir le calendrier
      </Link>
      {weeks.size === 0 && <p>Aucune séance rattachée.</p>}
      {weeks.size > 0 && <details className="space-y-2">
      <summary className="cursor-pointer font-medium">Voir le détail des semaines ({weeks.size})</summary>
      {[...weeks.entries()].sort(([a], [b]) => a - b).map(([monday, week]) => {
        const logged = week.filter(session => session.log)
        const minutes = logged.reduce((total, session) => total + (session.log?.results?.session_duration_minutes ?? 0), 0)
        const efforts = logged.flatMap(session => session.log?.results?.rpe ?? [])
        return (
        <details key={monday} className="space-y-2 rounded-md border p-3">
          <summary className="cursor-pointer text-sm">
            <span className="font-medium">Semaine du {formatRaceDate(monday)}</span> · {logged.length}/{week.length} séances enregistrées
            {minutes > 0 && ` · ${minutes} min renseignées`}
            {efforts.length > 0 && ` · Effort moyen : ${(efforts.reduce((sum, effort) => sum + effort, 0) / efforts.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}/10`}
          </summary>
          {[...new Map(week.flatMap(({ program }) => program ? [[program.week.focus, program.week] as const] : [])).values()]
            .map(plan => <p key={plan.focus} className="text-sm">{plan.phase}{plan.lighter ? ' · Allégée' : ''} — {plan.focus}</p>)}
          <ul className="space-y-2">
            {week.map(session => (
              <SessionProgress key={session.id} session={session} today={today} />
            ))}
          </ul>
        </details>
        )
      })}
      </details>}
    </section>
  )
}

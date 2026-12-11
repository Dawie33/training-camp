import type { RaceSession } from '@/services/race-preparations'
import Link from 'next/link'
import { SessionProgram } from './session-program'

const dayMs = 86_400_000
import { formatRaceDate } from '../format-date'

function SessionProgress({ session, today }: {
  session: RaceSession; today: string
}) {
  const { activity } = session
  const completed = activity.status === 'completed'
  const missed = activity.status === 'skipped' || (!completed && activity.scheduled_date < today)

  return (
    <li className="space-y-2 rounded-md border p-3">
      <p>{formatRaceDate(activity.scheduled_date)} — {activity.title} · {completed ? 'Réalisée' : missed ? 'Manquée' : 'Prévue'}</p>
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
  const weeks = new Map<number, RaceSession[]>()
  for (const session of sessions) {
    const date = new Date(session.activity.scheduled_date)
    const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * dayMs
    const week = weeks.get(monday) ?? []
    week.push(session)
    weeks.set(monday, week)
  }
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">Suivi semaine par semaine</h3>
      <p>{days > 0 ? `J−${days} avant la compétition` : days === 0 ? 'Jour J' : 'Compétition passée'}</p>
      <Link href="/calendar" className="underline">Ouvrir le calendrier</Link>
      {weeks.size === 0 && <p>Aucune séance rattachée.</p>}
      {[...weeks.entries()].sort(([a], [b]) => a - b).map(([monday, week]) => {
        const logged = week.filter(session => session.log)
        const minutes = logged.reduce((total, session) => total + (session.log?.results?.session_duration_minutes ?? 0), 0)
        const efforts = logged.flatMap(session => session.log?.results?.rpe ?? [])
        return (
        <section key={monday} className="space-y-2">
          <h4 className="font-medium">Semaine du {formatRaceDate(monday)}</h4>
          <p className="text-sm">
            {logged.length}/{week.length} séances loggées
            {minutes > 0 && ` · ${minutes} min renseignées`}
            {efforts.length > 0 && ` · Effort moyen : ${(efforts.reduce((sum, effort) => sum + effort, 0) / efforts.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}/10`}
          </p>
          {[...new Map(week.flatMap(({ program }) => program ? [[program.week.focus, program.week] as const] : [])).values()]
            .map(plan => <p key={plan.focus} className="text-sm">{plan.phase}{plan.lighter ? ' · Allégée' : ''} — {plan.focus}</p>)}
          <ul className="space-y-2">
            {week.map(session => (
              <SessionProgress key={session.id} session={session} today={today} />
            ))}
          </ul>
        </section>
        )
      })}
    </section>
  )
}

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { racePreparationsApi, type RaceSession } from '@/services/race-preparations'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'

const dayMs = 86_400_000
const formatDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' })

function SessionProgress({ preparationId, session, today, refresh }: {
  preparationId: string; session: RaceSession; today: string; refresh: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { activity } = session
  const completed = activity.status === 'completed'
  const missed = activity.status === 'skipped' || (!completed && activity.scheduled_date < today)
  const canRecord = activity._source === 'scheduled_activities' && activity.activity_type !== 'skill' &&
    activity.scheduled_date <= today

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    try {
      await racePreparationsApi.recordSession(preparationId, session.id, {
        actual: String(form.get('actual')).trim(), feeling: String(form.get('feeling')).trim(),
      })
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer le résultat.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="space-y-2 rounded-md border p-3">
      <p>{formatDate.format(new Date(activity.scheduled_date))} — {activity.title} · {completed ? 'Réalisée' : missed ? 'Manquée' : 'Prévue'}</p>
      {activity.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{activity.notes}</p>}
      {canRecord && (
        <form className="space-y-2" onSubmit={record}>
          <label className="block">Réalisé
            <Textarea name="actual" defaultValue={session.actual ?? ''} required maxLength={1000} readOnly={saving} />
          </label>
          <label className="block">Ressenti
            <Textarea name="feeling" defaultValue={session.feeling ?? ''} required maxLength={1000} readOnly={saving} />
          </label>
          <Button type="submit" disabled={saving}>{completed ? 'Enregistrer la note' : 'Enregistrer et marquer réalisée'}</Button>
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </form>
      )}
      {activity.completed_session_id && <p className="text-sm">Résultat déjà enregistré dans le journal CrossFit.</p>}
      {!completed && activity._source === 'workout_schedule' && (
        <Link className="underline" href={`/crossfit/log-workout?${new URLSearchParams({
          scheduleId: activity.id,
          ...(activity.workout_id ? { workoutId: activity.workout_id } : {}),
          ...(activity.personalized_workout_id ? { personalizedWorkoutId: activity.personalized_workout_id } : {}),
        })}`}>Enregistrer dans le journal CrossFit</Link>
      )}
      {activity.skill_program_id && (
        <Link className="underline" href={`/skills/${activity.skill_program_id}?logDate=${activity.scheduled_date}`}>
          Ouvrir le journal de compétence
        </Link>
      )}
    </li>
  )
}

export function PreparationProgress({ id, competitionDate, sessions, refresh }: {
  id: string; competitionDate: string; sessions: RaceSession[]; refresh: () => Promise<void>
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
      {[...weeks.entries()].sort(([a], [b]) => a - b).map(([monday, week]) => (
        <section key={monday} className="space-y-2">
          <h4 className="font-medium">Semaine du {formatDate.format(monday)}</h4>
          <ul className="space-y-2">
            {week.map(session => (
              <SessionProgress key={session.id} preparationId={id} session={session} today={today} refresh={refresh} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}

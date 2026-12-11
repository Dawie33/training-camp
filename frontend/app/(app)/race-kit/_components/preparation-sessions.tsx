'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { activitiesApi, type UnifiedActivity } from '@/services/activities'
import { racePreparationsApi, type RaceCyclePreview, type RaceCycleSession, type RaceSession } from '@/services/race-preparations'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'

const labels = { wod: 'WOD CrossFit', run: 'Course', stations: 'Ateliers', brick: 'Enchaînement', simulation: 'Simulation', crossfit_event: 'Prépa compétition CrossFit' }
const slotKey = (slot: UnifiedActivity) => `${slot._source}:${slot.id}`
const displayError = (error: unknown) => error instanceof Error ? error.message : 'Impossible de mettre à jour le cycle.'

function weekDates(date: string, start: string, end: string) {
  const day = new Date(date)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, index) => {
    const candidate = new Date(day)
    candidate.setUTCDate(day.getUTCDate() + index)
    return candidate.toISOString().slice(0, 10)
  }).filter(candidate => candidate >= start && candidate < end)
}

export function PreparationSessions({ id }: { id: string }) {
  const [linked, setLinked] = useState<RaceSession[]>([])
  const [preview, setPreview] = useState<RaceCyclePreview>()
  const [busy, setBusy] = useState<'preview' | 'publish'>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    racePreparationsApi.listSessions(id).then(
      rows => { if (active) setLinked(rows) },
      cause => { if (active) setError(displayError(cause)) },
    )
    return () => { active = false }
  }, [id])

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy('preview')
    setError('')
    setNotice('')
    try {
      setPreview(await racePreparationsApi.previewCycle(id, {
        total: Number(form.get('total')),
        specific: Number(form.get('specific')),
      }))
    } catch (cause) {
      setError(displayError(cause))
    } finally {
      setBusy(undefined)
    }
  }

  async function publish(plan: RaceCyclePreview) {
    setBusy('publish')
    setError('')
    let committed = false
    try {
      const { published } = await racePreparationsApi.publishCycle(id, {
        budget: plan.budget, start: plan.start, sessions: plan.sessions,
      })
      committed = true
      setPreview(undefined)
      setNotice(`${published} séances validées dans le calendrier.`)
      setLinked(await racePreparationsApi.listSessions(id))
    } catch (cause) {
      setError(displayError(cause))
      if (!committed) {
        try {
          const slots = await activitiesApi.getUnified({ start_date: plan.start, end_date: plan.end })
          setPreview(current => current && {
            ...current,
            slots,
            sessions: current.sessions.map(session => {
              const { attachment } = session
              return attachment && !slots.some(slot => slot.id === attachment.id && slot._source === attachment.source && slot.scheduled_date === session.scheduled_date)
                ? { ...session, attachment: undefined }
                : session
            }),
          })
        } catch (refreshError) {
          setError(`${displayError(cause)} Calendrier non actualisé : ${displayError(refreshError)}`)
        }
      }
    } finally {
      setBusy(undefined)
    }
  }

  function edit(index: number, patch: Partial<RaceCycleSession>) {
    setPreview(current => current && {
      ...current,
      sessions: current.sessions.map((session, position) => position === index ? { ...session, ...patch } : session),
    })
  }

  const hasConflict = preview?.sessions.some(session =>
    (!session.attachment && preview.slots.some(slot => slot.scheduled_date === session.scheduled_date)) ||
    preview.sessions.filter(other => other.scheduled_date === session.scheduled_date).length > 1
  )

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Programmer jusqu’à la compétition</h2>
      <p className="text-sm text-muted-foreground">
        Les jours spécifiques incluent la course. Les autres jours sont réservés au WOD CrossFit.
        Vérifie l’aperçu avant d’ajouter les séances au calendrier. Le cycle couvre jusqu’à 16 semaines calendaires.
      </p>
      <form className="space-y-3" onSubmit={generate}>
        <label className="block">
          Jours d’entraînement par semaine
          <Input name="total" type="number" defaultValue={4} min={1} max={7} required disabled={!!busy} />
        </label>
        <label className="block">
          Dont jours spécifiques à la compétition
          <Input name="specific" type="number" defaultValue={3} min={1} max={7} required disabled={!!busy} />
        </label>
        <Button type="submit" disabled={!!busy}>{busy === 'preview' ? 'Génération en cours…' : 'Générer le cycle avec l’IA'}</Button>
      </form>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {preview && (
        <div className="space-y-4">
          <h3 className="font-semibold">Aperçu du cycle — {preview.budget.specific}/{preview.budget.total} jours spécifiques</h3>
          {preview.priorities.length > 0 ? (
            <section>
              <h4 className="font-semibold">Priorités du premier bloc</h4>
              <ol className="list-decimal space-y-1 pl-5">
                {preview.priorities.map(priority => (
                  <li key={priority.kind}><strong>{priority.label}</strong> — {priority.evidence}</li>
                ))}
              </ol>
            </section>
          ) : <p>L’historique ne permet pas de dégager une priorité fiable. Le cycle reste généraliste.</p>}
          <p className="text-sm text-muted-foreground">Les semaines incomplètes sont ajustées. Aucun créneau n’est ajouté le jour J.</p>
          <fieldset disabled={!!busy} className="space-y-3">
            {preview.sessions.map((session, index) => {
              const daySlots = preview.slots.filter(slot => slot.scheduled_date === session.scheduled_date)
              const duplicate = preview.sessions.some((other, position) => position !== index && other.scheduled_date === session.scheduled_date)
              const candidates = daySlots.filter(slot => slot.session_type !== 'rest')
              const attachment = session.attachment
              return (
                <fieldset key={index} className="space-y-2 rounded-md border p-3">
                  <legend className="px-1 font-medium">{labels[session.kind]}</legend>
                  <label className="block">
                    Jour de la séance
                    <select className="block w-full rounded-md border bg-background p-2" value={session.scheduled_date} onChange={event => edit(index, { scheduled_date: event.target.value, attachment: undefined })}>
                      {weekDates(session.scheduled_date, preview.start, preview.end).map(date => (
                        <option key={date} value={date}>{date}{preview.slots.some(slot => slot.scheduled_date === date) ? ' — occupé' : ''}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    Consignes proposées
                    <textarea className="block w-full rounded-md border bg-background p-2" value={session.instructions} maxLength={485} disabled={!!attachment} onChange={event => edit(index, { instructions: event.target.value })} />
                  </label>
                  {duplicate && <p className="text-destructive">Deux séances du cycle sont prévues ce jour. Déplace l’une des deux.</p>}
                  {daySlots.length > 0 && (
                    <label className="block">
                      Jour occupé : déplace la séance ou rattache un créneau sans le modifier
                      <select className="block w-full rounded-md border bg-background p-2" value={attachment ? `${attachment.source}:${attachment.id}` : ''} onChange={event => {
                        const slot = candidates.find(candidate => slotKey(candidate) === event.target.value)
                        edit(index, { attachment: slot && { source: slot._source, id: slot.id } })
                      }}>
                        <option value="">Aucun créneau rattaché</option>
                        {candidates.map(slot => <option key={slotKey(slot)} value={slotKey(slot)}>{slot.title}</option>)}
                      </select>
                    </label>
                  )}
                </fieldset>
              )
            })}
          </fieldset>
          <Button type="button" disabled={!!busy || hasConflict || preview.sessions.some(session => !session.instructions.trim())} onClick={() => void publish(preview)}>
            Valider et ajouter au calendrier
          </Button>
        </div>
      )}
      <h3 className="font-semibold">Séances rattachées</h3>
      <Link href="/calendar" className="underline">Ouvrir le calendrier</Link>
      {linked.length > 0 && (
        <ul className="space-y-2">
          {linked.map(({ id: sessionId, activity }) => (
            <li key={sessionId}>
              <p>{activity.scheduled_date} — {activity.title}</p>
              {activity.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{activity.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { racePreparationsApi, type RaceCyclePreview, type RaceCycleSession, type RaceSession } from '@/services/race-preparations'
import { raceCalendarHref, raceCalendarOverviewHref } from '../calendar-link'
import { formatRaceDate } from '../format-date'
import { Loader2 } from 'lucide-react'
import { SessionProgram } from '@/components/race-kit/session-program'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'

const labels = { wod: 'WOD CrossFit', run: 'Course', stations: 'Ateliers', brick: 'Enchaînement', simulation: 'Simulation', crossfit_event: 'Prépa compétition CrossFit' }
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

export function PreparationSessions({
  id, published, emptyCycleAction,
}: { id: string; published: boolean; emptyCycleAction: ReactNode }) {
  const [cyclePublished, setCyclePublished] = useState(published)
  const [preview, setPreview] = useState<RaceCyclePreview>()
  const [publishedSessions, setPublishedSessions] = useState<RaceSession[]>()
  const [loadError, setLoadError] = useState('')
  const [panel, setPanel] = useState('overview')
  const [selectedSession, setSelectedSession] = useState<number>()
  const [busy, setBusy] = useState<'preview' | 'publish' | 'delete'>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const today = new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())

  useEffect(() => {
    if (!cyclePublished) return
    let active = true
    racePreparationsApi.listSessions(id).then(
      sessions => { if (active) setPublishedSessions(sessions) },
      cause => { if (active) setLoadError(displayError(cause)) },
    )
    return () => { active = false }
  }, [cyclePublished, id])

  const savedSessions = publishedSessions?.flatMap(({ activity, program }) => program ? [{
    scheduled_date: activity.scheduled_date,
    details: program,
    weekStart: program.week.start,
    instructions: program.instructions,
    label: activity.activity_type === 'wod' || activity._source === 'workout_schedule' ? 'WOD CrossFit' : 'Préparation spécifique',
  }] : []) ?? []
  const savedWeeks = [...new Map(savedSessions.map(({ details }) => [details.week.start, details.week])).values()]
    .sort((a, b) => a.start.localeCompare(b.start))
  const cycle = preview
    ? { weeks: preview.weeks, sessions: preview.sessions.map(session => ({ ...session, label: labels[session.kind], weekStart: undefined })) }
    : savedWeeks.length > 0
      ? { weeks: savedWeeks, sessions: savedSessions }
      : undefined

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
      setPanel('overview')
      setSelectedSession(undefined)
    } catch (cause) {
      setError(displayError(cause))
    } finally {
      setBusy(undefined)
    }
  }

  async function publish(plan: RaceCyclePreview) {
    setBusy('publish')
    setError('')
    try {
      const { published } = await racePreparationsApi.publishCycle(id, {
        budget: plan.budget, start: plan.start, sessions: plan.sessions, weeks: plan.weeks,
      })
      setPreview(undefined)
      setCyclePublished(true)
      setNotice(`${published} séances validées dans le calendrier.`)
    } catch (cause) {
      setError(displayError(cause))
    } finally {
      setBusy(undefined)
    }
  }

  function edit(index: number, patch: Pick<RaceCycleSession, 'instructions'>) {
    setPreview(current => current && {
      ...current,
      sessions: current.sessions.map((session, position) => position === index ? { ...session, ...patch } : session),
    })
  }

  async function removeCycle() {
    setBusy('delete')
    setError('')
    setNotice('')
    try {
      const { removed } = await racePreparationsApi.deleteCycle(id)
      setConfirmDelete(false)
      setCyclePublished(false)
      setPublishedSessions(undefined)
      setLoadError('')
      setNotice(`Programme supprimé. Créneaux retirés du calendrier : ${removed}.`)
    } catch (cause) {
      setError(displayError(cause))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <section className="space-y-4">
      <div className="space-y-4 rounded-lg border bg-card p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Programmation</h2>
      {cyclePublished ? (
        <>
          <p>
            Cycle publié.{' '}
            {publishedSessions && <Link className="underline" href={raceCalendarOverviewHref(
              publishedSessions.map(({ activity }) => activity.scheduled_date), today
            )}>Ouvrir le calendrier</Link>}
          </p>
          <Dialog open={confirmDelete} onOpenChange={open => { if (!busy) { setError(''); setConfirmDelete(open) } }}>
            <DialogTrigger asChild><Button variant="destructive">Supprimer le programme</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Supprimer le programme ?</DialogTitle>
                <DialogDescription>
                  Les créneaux non réalisés créés par ce programme seront retirés. Les séances réalisées,
                  leurs résultats et les créneaux déjà présents seront conservés.
                </DialogDescription>
              </DialogHeader>
              {error && <p role="alert" className="text-destructive">{error}</p>}
              <DialogFooter>
                <Button variant="outline" disabled={!!busy} onClick={() => setConfirmDelete(false)}>Annuler</Button>
                <Button variant="destructive" disabled={!!busy} onClick={() => void removeCycle()}>
                  {busy === 'delete' ? 'Suppression…' : 'Supprimer le programme'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : <>
      <p className="text-sm text-muted-foreground">
        Répartis tes jours entre préparation spécifique et WOD CrossFit. Tu valideras l’aperçu avant tout ajout au calendrier.
        Le cycle couvre jusqu’à 16 semaines calendaires.
      </p>
      <form className="space-y-3" onSubmit={generate}>
        <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col justify-end gap-1.5 text-sm font-medium">
          Jours d’entraînement par semaine
          <Input name="total" type="number" defaultValue={4} min={1} max={7} required disabled={!!busy} />
        </label>
        <label className="flex flex-col justify-end gap-1.5 text-sm font-medium">
          Dont jours dédiés à la compétition
          <Input name="specific" type="number" defaultValue={3} min={1} max={7} required disabled={!!busy} />
        </label>
        </div>
        <Button type="submit" className="w-full sm:w-auto" disabled={!!busy}>
          {busy === 'preview' && <Loader2 aria-hidden="true" className="mr-2 size-4 motion-safe:animate-spin" />}
          {busy === 'preview' ? 'Génération en cours…' : 'Générer le cycle avec l’IA'}
        </Button>
        <p role="status" className="sr-only">{busy === 'preview' ? 'Génération du cycle en cours.' : ''}</p>
      </form>
      </>}
      {error && !confirmDelete && <p role="alert" className="text-destructive">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      </div>
      {!cyclePublished && !preview && !busy && emptyCycleAction}
      {cyclePublished && !cycle && (loadError
        ? <p role="alert" className="text-destructive">{loadError}</p>
        : <p role="status">{publishedSessions ? 'Aucun détail de séance publié disponible.' : 'Chargement du programme…'}</p>)}
      {cycle && (
        <div className="space-y-4">
          <h3 className="font-semibold">{preview
            ? `Aperçu du cycle — ${preview.budget.specific}/${preview.budget.total} jours spécifiques`
            : 'Programme publié · Lecture seule'}</h3>
          <nav aria-label="Sections du cycle" className="flex flex-wrap gap-2 rounded-lg border bg-card p-3">
            {[{ id: 'overview', label: 'Vue d’ensemble' }, ...cycle.weeks.map((week, index) => ({
              id: week.start,
              label: `S${index + 1}`,
            }))].map(item => (
              <Button key={item.id} type="button" size="sm" variant={panel === item.id ? 'default' : 'outline'}
                aria-pressed={panel === item.id} onClick={() => setPanel(item.id)}>
                {item.label}
              </Button>
            ))}
          </nav>
          {panel === 'overview' && <div className="space-y-4 rounded-lg border bg-card p-4">
          {preview && (preview.priorities.length > 0 ? (
            <section>
              <h4 className="font-semibold">Priorités du premier bloc</h4>
              <ol className="list-decimal space-y-1 pl-5">
                {preview.priorities.map(priority => (
                  <li key={priority.kind}><strong>{priority.label}</strong> — {priority.evidence}</li>
                ))}
              </ol>
            </section>
          ) : <p>L’historique ne permet pas de dégager une priorité fiable. Le cycle reste généraliste.</p>)}
          {preview && <p className="text-sm text-muted-foreground">Les semaines incomplètes sont ajustées. Aucun créneau n’est ajouté le jour J.</p>}
          <ol className="grid gap-3 text-sm sm:grid-cols-2" aria-label="Vue d’ensemble du cycle">
            {cycle.weeks.map((week, index) => (
              <li key={week.start}>
                <button type="button" onClick={() => setPanel(week.start)}
                  className="h-full w-full space-y-1 rounded-md border p-3 text-left hover:bg-muted/50">
                  <span className="block font-medium">S{index + 1} · {week.phase}{week.lighter ? ' · Allégée' : ''}</span>
                  <span className="block text-muted-foreground">{formatRaceDate(week.start)} — {week.focus}</span>
                </button>
              </li>
            ))}
          </ol>
          </div>}
          <fieldset disabled={!!busy} className="space-y-3">
            {cycle.weeks.filter(week => week.start === panel).map(week => {
              const days = preview ? weekDates(week.start, preview.start, preview.end) : []
              const sessions = cycle.sessions
                .map((session, index) => ({ session, index }))
                .filter(({ session }) => session.weekStart
                  ? session.weekStart === week.start
                  : days.includes(session.scheduled_date))
                .sort((a, b) => a.session.scheduled_date.localeCompare(b.session.scheduled_date))
              const active = sessions.find(({ index }) => index === selectedSession)
                ?? sessions.find(({ session }) => session.scheduled_date === today)
                ?? sessions[0]
              return (
              <section key={week.start} className="space-y-3 rounded-lg border bg-card p-4">
                <h4 className="font-semibold">Semaine du {formatRaceDate(week.start)} · {week.phase}</h4>
                <p className="text-sm text-muted-foreground">{week.focus}</p>
                {preview && <p className="text-sm">Jours sans séance du cycle : {days.filter(day =>
                  !cycle.sessions.some(item => item.scheduled_date === day)
                ).map(formatRaceDate).join(', ') || 'aucun'}</p>}
            <div className="grid items-start gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
              <nav aria-label="Séances de la semaine" className="flex flex-wrap gap-2 md:flex-col">
                {sessions.map(({ session, index }) => (
                  <Button key={index} type="button" variant={active?.index === index ? 'default' : 'outline'}
                    aria-pressed={active?.index === index} onClick={() => setSelectedSession(index)}
                    className="h-auto min-h-11 max-w-full items-start justify-start whitespace-normal px-3 py-2 text-left">
                    <span>
                      <time dateTime={session.scheduled_date}>{formatRaceDate(session.scheduled_date)}</time>
                      <span className="block text-xs">{session.details.title}</span>
                    </span>
                  </Button>
                ))}
              </nav>
            {active ? (() => {
              const { session, index } = active
              return (
                <fieldset key={index} className="min-w-0 space-y-3 rounded-xl border p-3 sm:p-4">
                  <legend className="sr-only">{session.details.title}</legend>
                  <p className="font-semibold">{session.details.title}</p>
                  <p className="text-sm text-muted-foreground">{session.label} · {session.details.duration} min</p>
                  {!preview && <Link className="text-sm underline" href={raceCalendarHref(session.scheduled_date)}>
                    Voir cette séance dans le calendrier
                  </Link>}
                  <details open>
                    <summary className="cursor-pointer rounded-md bg-muted/50 px-3 py-3 text-sm font-semibold">Détail de la séance</summary>
                    <SessionProgram details={session.details}>
                      {preview ? <label className="block">
                        Consignes générales
                        <span className="grid rounded-md border bg-background">
                          <span aria-hidden="true" className="invisible col-start-1 row-start-1 min-w-0 whitespace-pre-wrap break-words p-2">{session.instructions}{' '}</span>
                          <textarea className="col-start-1 row-start-1 w-full resize-none overflow-hidden rounded-md bg-transparent p-2" value={session.instructions} maxLength={485} onChange={event => edit(index, { instructions: event.target.value })} />
                        </span>
                      </label> : <p className="whitespace-pre-wrap"><strong>Consignes générales</strong><br />{session.instructions}</p>}
                    </SessionProgram>
                  </details>
                </fieldset>
              )
            })() : <p className="text-sm text-muted-foreground">Aucune séance prévue cette semaine.</p>}
              </div>
              </section>
              )
            })}
          </fieldset>
          {preview && <Button type="button" disabled={!!busy || preview.sessions.some(session => !session.instructions.trim())} onClick={() => void publish(preview)}>
            Valider et ajouter au calendrier
          </Button>}
        </div>
      )}
    </section>
  )
}

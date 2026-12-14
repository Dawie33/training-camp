import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { toTimeParts } from '@/lib/fit-chrono'
import { racePreparationsApi, type RacePreparation } from '@/services/race-preparations'
import { useState, type FormEvent, type ReactNode } from 'react'
import { buildHyroxStrategyDraft, hyroxStations as stations } from '../hyrox-strategy-draft'

function EditSection({ title, children, save, preparing = false }: {
  title: string; children: ReactNode; save: (data: FormData) => Promise<void>; preparing?: boolean
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (preparing) return
    const data = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await save(data)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer les modifications.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <form className="mt-4 space-y-3" onSubmit={submit} onChange={() => setSaved(false)}>
        <fieldset className="space-y-3" disabled={saving}>
          {children}
          <Button type="submit" disabled={preparing}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && <p role="status" className="text-sm">Modifications enregistrées.</p>}
      </form>
    </details>
  )
}

const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim()

export function CompetitionDay({ preparation }: { preparation: RacePreparation }) {
  const { id, type, hyrox_format, review } = preparation
  const [strategy, setStrategy] = useState(preparation.strategy)
  const [draft, setDraft] = useState<{ fields: NonNullable<RacePreparation['strategy']>; version: number }>()
  const [generating, setGenerating] = useState(false)
  const [draftMessage, setDraftMessage] = useState('')
  const [draftError, setDraftError] = useState('')
  const hyrox = type === 'hyrox'
  const duo = hyrox_format === 'duo'
  const time = review?.timeSeconds ? toTimeParts(review.timeSeconds) : undefined
  const fields = draft?.fields ?? strategy

  async function generateDraft(form: HTMLFormElement) {
    setGenerating(true)
    setDraftMessage('')
    setDraftError('')
    try {
      const suggestion = buildHyroxStrategyDraft(await racePreparationsApi.listSessions(id))
      const data = new FormData(form)
      const pace = text(data, 'pace')
      const transitions = text(data, 'transitions')
      const recordedStations = stations.map((_, index) => text(data, `station-${index}`))
      if (!suggestion.pace && !suggestion.stations.some(Boolean)) {
        setDraftMessage('Pas de repère exploitable : rattache une séance avec une course FIT ou des résultats d’atelier structurés.')
        return
      }
      if ((!suggestion.pace || pace) && (!suggestion.transitions || transitions) &&
        !suggestion.stations.some((value, index) => value && !recordedStations[index])) {
        setDraftMessage('Aucun champ vide à compléter avec les repères disponibles. Tes consignes sont conservées.')
        return
      }
      setDraft(current => ({ version: (current?.version ?? 0) + 1, fields: {
        pace: pace || suggestion.pace,
        stations: recordedStations.map((value, index) => value || suggestion.stations[index]),
        transitions: transitions || suggestion.transitions,
        ...(duo ? { duoSplit: text(data, 'duoSplit') } : {}),
      } }))
      setDraftMessage('Brouillon complété dans les champs vides. Relis-le avant de l’enregistrer.')
    } catch (cause) {
      setDraftError(cause instanceof Error ? cause.message : 'Impossible de charger les séances loggées.')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <>
      {hyrox && <EditSection title="Stratégie HYROX" preparing={generating} save={async data => {
        const updated = await racePreparationsApi.saveStrategy(id, {
          pace: text(data, 'pace'),
          stations: stations.map((_, index) => text(data, `station-${index}`)),
          transitions: text(data, 'transitions'),
          ...(duo ? { duoSplit: text(data, 'duoSplit') } : {}),
        })
        setStrategy(updated.strategy)
      }}>
        <Button type="button" variant="outline" disabled={generating} onClick={event => {
          if (event.currentTarget.form) void generateDraft(event.currentTarget.form)
        }}>{generating ? 'Calcul en cours…' : 'Préparer un brouillon depuis mes séances'}</Button>
        {draftMessage && <p role="status" className="text-sm">{draftMessage}</p>}
        {draftError && <p role="alert" className="text-sm text-destructive">{draftError}</p>}
        <div key={draft?.version} className="space-y-3">
        <label className="block">Allure cible
          <Input name="pace" maxLength={120} placeholder="Ex. 5:00 min/km" defaultValue={fields?.pace} />
        </label>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="font-medium">Consignes par atelier</legend>
          {stations.map((station, index) => (
            <label key={station} className="block">{station}
              <Textarea name={`station-${index}`} maxLength={500} defaultValue={fields?.stations[index]} />
            </label>
          ))}
        </fieldset>
        <label className="block">Transitions
          <Textarea name="transitions" maxLength={2000} defaultValue={fields?.transitions} />
        </label>
        {duo && <label className="block">Répartition en duo
          <Textarea name="duoSplit" maxLength={2000} defaultValue={fields?.duoSplit} />
        </label>}
        </div>
      </EditSection>}
      <EditSection title="Bilan de la compétition" save={async data => {
        const result = hyrox
          ? { timeSeconds: Number(data.get('minutes')) * 60 + Number(data.get('seconds')) }
          : { result: text(data, 'result') }
        if ('timeSeconds' in result && !result.timeSeconds) throw new Error('Le chrono final doit être positif.')
        await racePreparationsApi.saveReview(id, {
          ...result, deviations: text(data, 'deviations'), lessons: text(data, 'lessons'),
        })
      }}>
        {strategy && <details className="rounded-md border p-3">
          <summary className="cursor-pointer">Consulter la stratégie enregistrée</summary>
          <dl className="mt-2 space-y-2 whitespace-pre-wrap break-words text-sm">
            {[
              ['Allure cible', strategy.pace],
              ...stations.map((station, index) => [station, strategy.stations[index]]),
              ['Transitions', strategy.transitions],
              ['Répartition en duo', strategy.duoSplit],
            ].map(([label, value]) => value && <div key={label}><dt className="font-medium">{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </details>}
        {hyrox ? <fieldset className="grid grid-cols-2 gap-3">
          <legend className="font-medium">Chrono final</legend>
          <label>Minutes<Input name="minutes" type="number" step={1} min={0} max={1440} required defaultValue={time?.minutes ?? 0} /></label>
          <label>Secondes<Input name="seconds" type="number" step={1} min={0} max={59} required defaultValue={time?.seconds ?? 0} /></label>
        </fieldset> : <label className="block">Résultat réel
          <Input name="result" required maxLength={500} defaultValue={review?.result} />
        </label>}
        <label className="block">Écarts avec la stratégie ou les attentes
          <Textarea name="deviations" maxLength={2000} defaultValue={review?.deviations} />
        </label>
        <label className="block">Enseignements
          <Textarea name="lessons" maxLength={2000} defaultValue={review?.lessons} />
        </label>
      </EditSection>
    </>
  )
}

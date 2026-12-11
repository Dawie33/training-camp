'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { racePreparationsApi, raceTypeLabels, type RacePreparation, type RaceType } from '@/services/race-preparations'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

const suggestedObjectives: Record<RaceType, string[]> = {
  hyrox: ['Terminer mon premier HYROX', 'Améliorer mon chrono'],
  crossfit: ['Terminer ma première compétition', 'Me préparer à la catégorie RX'],
  '5k': ['Terminer mon premier 5 km', 'Améliorer mon chrono sur 5 km'],
  '10k': ['Terminer mon premier 10 km', 'Tenir une allure régulière sur 10 km'],
}

function isRaceType(value: string): value is RaceType {
  return Object.hasOwn(raceTypeLabels, value)
}

export function PreparationForm({ preparation, onSaved }: {
  preparation?: RacePreparation
  onSaved?: (updated: RacePreparation) => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [competition, setCompetition] = useState<RaceType | ''>(preparation?.type ?? '')
  const [objective, setObjective] = useState(preparation?.objective ?? '')
  const today = new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const competitionPassed = preparation !== undefined && preparation.competition_date < today

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const fields = {
      name: String(form.get('name')).trim() || (!preparation && competition ? raceTypeLabels[competition] : ''),
      competition_date: String(form.get('competition_date')),
      objective: String(form.get('objective')).trim(),
    }
    const format = form.get('hyrox_format')
    setError('')
    setSaved(false)
    if (!fields.name || (!competitionPassed && !fields.objective)) {
      setError(competitionPassed ? 'Renseigne un nom.' : 'Renseigne un nom et un objectif.')
      return
    }
    setSaving(true)
    try {
      if (preparation) {
        const updated = await racePreparationsApi.update(preparation.id, competitionPassed ? { name: fields.name } : fields)
        onSaved?.(updated)
        setSaved(true)
      } else if (competition && (competition !== 'hyrox' || format === 'solo' || format === 'duo')) {
        const created = await racePreparationsApi.create({
          ...fields, type: competition,
          ...(competition === 'hyrox' && (format === 'solo' || format === 'duo') ? { hyrox_format: format } : {}),
        })
        router.replace(`/race-kit/${created.id}`)
      } else {
        setError(competition ? 'Choisis le format solo ou duo.' : 'Choisis un type de compétition.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer la préparation.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} onChange={() => setSaved(false)} className="space-y-4">
      {competitionPassed && <p className="text-muted-foreground">Compétition passée : seul le nom reste modifiable.</p>}
      {!preparation && (
        <div className="space-y-2">
          <Label htmlFor="race-event">Type de compétition</Label>
          <select id="race-event" required value={competition} disabled={saving}
            onChange={event => {
              const value = event.target.value
              if (isRaceType(value)) setCompetition(value)
            }} className="w-full rounded-md border bg-background p-2">
            <option value="" disabled>Choisir un type</option>
            {Object.entries(raceTypeLabels).map(([type, label]) => (
              <option key={type} value={type}>{label}</option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="race-name">{preparation ? 'Nom' : 'Nom (facultatif)'}</Label>
        <Input id="race-name" name="name" required={!!preparation} maxLength={120}
          defaultValue={preparation?.name} placeholder={competition ? raceTypeLabels[competition] : undefined} readOnly={saving} />
      </div>
      {competition === 'hyrox' && <div className="space-y-2">
        <Label htmlFor="race-format">Format HYROX</Label>
        {preparation ? (
          <Input id="race-format" value={preparation.hyrox_format === 'duo' ? 'Duo' : 'Solo'} readOnly />
        ) : (
          <select id="race-format" name="hyrox_format" required defaultValue="" disabled={saving} className="w-full rounded-md border bg-background p-2">
            <option value="" disabled>Choisir un format</option>
            <option value="solo">Solo</option>
            <option value="duo">Duo</option>
          </select>
        )}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="race-date">Date de compétition</Label>
        <Input id="race-date" name="competition_date" type="date" required
          min={competitionPassed ? undefined : today}
          defaultValue={preparation?.competition_date} readOnly={competitionPassed || saving} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-objective">Objectif</Label>
        {!preparation && competition && (
          <div className="flex flex-wrap gap-2">
            {suggestedObjectives[competition].map(suggestion => (
              <Button key={suggestion} type="button" variant="outline" size="sm" disabled={saving}
                onClick={() => setObjective(suggestion)}>{suggestion}</Button>
            ))}
          </div>
        )}
        <Textarea id="race-objective" name="objective" required maxLength={2000} value={objective}
          placeholder="Choisis une suggestion ou écris ton objectif"
          onChange={event => setObjective(event.target.value)}
          readOnly={competitionPassed || saving} />
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {saved && <p role="status">Préparation enregistrée.</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
    </form>
  )
}

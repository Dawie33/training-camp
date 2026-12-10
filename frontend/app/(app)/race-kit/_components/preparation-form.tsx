'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { racePreparationsApi, type RacePreparation } from '@/services/race-preparations'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

export function PreparationForm({ preparation }: { preparation?: RacePreparation }) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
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
      name: String(form.get('name')).trim(),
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
        await racePreparationsApi.update(preparation.id, competitionPassed ? { name: fields.name } : fields)
        setSaved(true)
      } else if (format === 'solo' || format === 'duo') {
        const created = await racePreparationsApi.create({ ...fields, type: 'hyrox', hyrox_format: format })
        router.replace(`/race-kit/${created.id}`)
      } else {
        setError('Choisis le format solo ou duo.')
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
      <div className="space-y-2">
        <Label htmlFor="race-name">Nom</Label>
        <Input id="race-name" name="name" required maxLength={120} defaultValue={preparation?.name} readOnly={saving} />
      </div>
      <div className="space-y-2">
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
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-date">Date de compétition</Label>
        <Input id="race-date" name="competition_date" type="date" required min={competitionPassed ? undefined : today}
          defaultValue={preparation?.competition_date} readOnly={competitionPassed || saving} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-objective">Objectif</Label>
        <Textarea id="race-objective" name="objective" required maxLength={2000} defaultValue={preparation?.objective}
          readOnly={competitionPassed || saving} />
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {saved && <p role="status">Préparation enregistrée.</p>}
      <Button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
    </form>
  )
}

'use client'

import { Button } from '@/components/ui/button'
import { racePreparationsApi, raceTypeLabels, type RacePreparation } from '@/services/race-preparations'
import Link from 'next/link'
import { useEffect, useState } from 'react'

export default function RaceKitPage() {
  const [preparations, setPreparations] = useState<RacePreparation[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    racePreparationsApi.list().then(
      rows => { if (active) setPreparations(rows) },
      cause => { if (active) setError(cause instanceof Error ? cause.message : 'Impossible de charger les préparations.') }
    )
    return () => { active = false }
  }, [])

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <h1 className="text-2xl font-bold">Préparations compétition</h1>
      <Button asChild><Link href="/race-kit/new">Nouvelle préparation</Link></Button>
      {error ? <p role="alert" className="text-destructive">{error}</p> : !preparations ? (
        <p role="status">Chargement des préparations…</p>
      ) : preparations.length === 0 ? (
        <p className="text-muted-foreground">Aucune préparation pour le moment.</p>
      ) : (
        <ul className="space-y-3">
          {preparations.map(preparation => (
            <li key={preparation.id}>
              <Link href={`/race-kit/${preparation.id}`} className="block rounded-lg border p-4 hover:bg-muted">
                <p className="font-semibold">{preparation.name}</p>
                <p className="text-sm text-muted-foreground">
                  {raceTypeLabels[preparation.type]}{preparation.hyrox_format ? ` ${preparation.hyrox_format}` : ''} ·{' '}
                  <time dateTime={preparation.competition_date}>{formatRaceDate(preparation.competition_date)}</time>
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
import { formatRaceDate } from './format-date'

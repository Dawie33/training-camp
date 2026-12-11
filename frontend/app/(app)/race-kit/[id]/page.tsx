'use client'

import { racePreparationsApi, raceTypeLabels, type RacePreparation } from '@/services/race-preparations'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { PreparationForm } from '../_components/preparation-form'
import { PreparationSessions } from '../_components/preparation-sessions'

function PreparationDetail({ id }: { id: string }) {
  const [preparation, setPreparation] = useState<RacePreparation>()
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    racePreparationsApi.get(id).then(
      row => { if (active) setPreparation(row) },
      cause => { if (active) setError(cause instanceof Error ? cause.message : 'Impossible de charger la préparation.') }
    )
    return () => { active = false }
  }, [id])

  if (error) return <p role="alert" className="text-destructive">{error}</p>
  if (!preparation) return <p role="status">Chargement de la préparation…</p>
  return (
    <>
      <div className="overflow-hidden rounded-lg border bg-card">
      <header className="space-y-3 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
            {raceTypeLabels[preparation.type]}{preparation.hyrox_format ? ` · ${preparation.hyrox_format === 'duo' ? 'Duo' : 'Solo'}` : ''}
          </span>
          <time dateTime={preparation.competition_date}>
            {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(
              new Date(preparation.competition_date)
            )}
          </time>
        </div>
        <h1 className="break-words text-2xl font-bold sm:text-3xl">{preparation.name}</h1>
        <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{preparation.objective}</p>
      </header>
      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium hover:bg-muted/50 sm:px-6 [&::-webkit-details-marker]:hidden">
          Modifier les infos de la compétition
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4 sm:px-6 sm:pb-6">
          <PreparationForm preparation={preparation} onSaved={setPreparation} />
        </div>
      </details>
      </div>
      <PreparationSessions id={id} competitionDate={preparation.competition_date} />
    </>
  )
}

export default function RacePreparationPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 sm:px-6 sm:py-8">
      <Link href="/race-kit" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" /> Retour aux préparations
      </Link>
      <PreparationDetail key={id} id={id} />
    </main>
  )
}

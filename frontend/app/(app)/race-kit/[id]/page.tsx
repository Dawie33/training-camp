'use client'

import { racePreparationsApi, type RacePreparation } from '@/services/race-preparations'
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
      <PreparationForm preparation={preparation} />
      <PreparationSessions id={id} />
    </>
  )
}

export default function RacePreparationPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <Link href="/race-kit" className="underline">Retour aux préparations</Link>
      <h1 className="text-2xl font-bold">Préparation à la compétition</h1>
      <PreparationDetail key={id} id={id} />
    </main>
  )
}

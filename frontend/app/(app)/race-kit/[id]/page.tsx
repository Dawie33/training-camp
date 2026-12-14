'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { racePreparationsApi, raceTypeLabels, type RacePreparation } from '@/services/race-preparations'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { PreparationForm } from '../_components/preparation-form'
import { PreparationSessions } from '../_components/preparation-sessions'
import { CompetitionDay } from '../_components/competition-day'

function PreparationDetail({ id }: { id: string }) {
  const router = useRouter()
  const [preparation, setPreparation] = useState<RacePreparation>()
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  async function removePreparation() {
    setDeleting(true)
    setDeleteError('')
    try {
      await racePreparationsApi.remove(id)
      router.replace('/race-kit')
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Impossible de supprimer la préparation.')
      setDeleting(false)
    }
  }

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
            {formatRaceDate(preparation.competition_date)}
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
      <PreparationSessions id={id} published={preparation.cycle_published} emptyCycleAction={
      <Dialog open={confirmDelete} onOpenChange={open => {
        if (!deleting) {
          setDeleteError('')
          setConfirmDelete(open)
        }
      }}>
        <DialogTrigger asChild><Button variant="outline">Supprimer la préparation</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer la préparation ?</DialogTitle>
            <DialogDescription>
              La fiche et son suivi compétition seront supprimés. Les séances et leurs résultats dans le journal
              restent en place. Si un programme est publié, supprime-le d’abord.
            </DialogDescription>
          </DialogHeader>
          {deleteError && <p role="alert" className="text-destructive">{deleteError}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setConfirmDelete(false)}>Annuler</Button>
            <Button variant="destructive" disabled={deleting} onClick={() => void removePreparation()}>
              {deleting ? 'Suppression…' : 'Supprimer la préparation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      } />
      <CompetitionDay preparation={preparation} />
    </>
  )
}

export default function RacePreparationPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <main className="mx-auto w-full max-w-5xl space-y-5 px-4 py-5 sm:px-6 sm:py-8">
      <Link href="/race-kit" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" /> Retour aux préparations
      </Link>
      <PreparationDetail key={id} id={id} />
    </main>
  )
}
import { formatRaceDate } from '../format-date'

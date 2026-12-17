import { SessionProgram } from '@/components/race-kit/session-program'
import { Button } from '@/components/ui/button'
import type { RaceProgramReference } from '@/services/activities'
import { racePreparationsApi, type RaceSessionProgram } from '@/services/race-preparations'
import { useId, useState } from 'react'

export function CalendarRaceProgram({
  reference,
  showPreparationName,
}: {
  reference: RaceProgramReference
  showPreparationName: boolean
}) {
  const contentId = useId()
  const [open, setOpen] = useState(false)
  const [program, setProgram] = useState<RaceSessionProgram>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const suffix = showPreparationName ? ` · ${reference.preparation_name}` : ''

  async function loadProgram() {
    setLoading(true)
    setError(false)
    try {
      setProgram(await racePreparationsApi.getSessionProgram(reference.preparation_id, reference.link_id))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  function toggle() {
    setOpen(!open)
    if (!open && !program && !loading && !error) void loadProgram()
  }

  return (
    <div className="space-y-3">
      <Button
        size="sm"
        variant="outline"
        className="h-auto min-h-8 max-w-full whitespace-normal text-left"
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={toggle}
      >
        {open ? 'Masquer la séance' : 'Voir la séance'}{suffix}
      </Button>
      <div id={contentId} hidden={!open}>
        {loading && <p role="status" className="text-sm">Chargement de la séance…</p>}
        {error && (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">Impossible de charger le détail de la séance.</p>
            <Button size="sm" variant="outline" type="button" onClick={() => void loadProgram()}>Réessayer</Button>
          </div>
        )}
        {program && (
          <>
            <p className="mb-2 text-sm font-semibold">{program.title} · {program.duration} min</p>
            <SessionProgram details={program}>
              <p className="whitespace-pre-wrap"><strong>Consignes générales</strong><br />{program.instructions}</p>
            </SessionProgram>
          </>
        )}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { racePreparationsApi, raceTypeLabels, type RacePreparation, type RaceSession } from '@/services/race-preparations'
import { PreparationProgress } from '../../race-kit/_components/preparation-progress'

function CompetitionProgress({ preparation }: { preparation: RacePreparation }) {
  const [sessions, setSessions] = useState<RaceSession[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    racePreparationsApi.listSessions(preparation.id).then(
      data => { if (active) setSessions(data) },
      cause => { if (active) setError(cause instanceof Error ? cause.message : 'Impossible de charger les séances.') },
    )
    return () => { active = false }
  }, [preparation.id])
  if (error) return <p role="alert" className="text-destructive">{error}</p>
  if (!sessions) return <p role="status">Chargement des séances…</p>
  return <PreparationProgress competitionDate={preparation.competition_date} sessions={sessions} />
}

export function CompetitionPanel() {
  const [preparations, setPreparations] = useState<RacePreparation[]>()
  const [selectedId, setSelectedId] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    racePreparationsApi.list().then(
      data => { if (active) setPreparations(data) },
      cause => { if (active) setError(cause instanceof Error ? cause.message : 'Impossible de charger les compétitions.') },
    )
    return () => { active = false }
  }, [])
  if (error) return <p role="alert" className="text-destructive">{error}</p>
  if (!preparations) return <p role="status">Chargement des compétitions…</p>
  const selected = preparations.find(preparation => preparation.id === selectedId) ?? preparations[0]
  if (!selected) return <p>Aucune préparation à suivre.</p>
  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <label className="block">
        Préparation
        <select className="block w-full rounded-md border bg-background p-2" value={selected.id} onChange={event => setSelectedId(event.target.value)}>
          {preparations.map(preparation => (
            <option key={preparation.id} value={preparation.id}>
              {preparation.name || raceTypeLabels[preparation.type]}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">Enregistre tes séances depuis le calendrier. Le suivi reprend les résultats liés à cette préparation.</p>
      <CompetitionProgress key={selected.id} preparation={selected} />
    </div>
  )
}

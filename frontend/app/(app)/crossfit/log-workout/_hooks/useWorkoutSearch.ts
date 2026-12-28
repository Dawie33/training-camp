import { Workouts } from '@/domain/entities/workout'
import { workoutsService } from '@/services'
import { useEffect, useState } from 'react'

const DEBOUNCE_MS = 300
const PAGE_SIZE = 100

interface SearchResult {
  query: string
  workouts: Workouts[]
  hasError: boolean
}

/**
 * Cherche les workouts par nom côté API, 300 ms après la dernière frappe.
 * Champ vide : les workouts les plus récents.
 *
 * @param search Texte saisi
 * @param enabled false quand aucune recherche n'est utile (un workout est déjà sélectionné)
 */
export function useWorkoutSearch(search: string, enabled: boolean) {
  const query = search.trim()
  const [result, setResult] = useState<SearchResult | null>(null)

  useEffect(() => {
    if (!enabled) return

    // Passe à true dès que la saisie change : une réponse en retard est alors ignorée
    let isStale = false
    const timer = setTimeout(
      async () => {
        try {
          const { rows } = await workoutsService.getAll({ limit: PAGE_SIZE, search: query || undefined })
          if (!isStale) setResult({ query, workouts: rows, hasError: false })
        } catch {
          if (!isStale) setResult({ query, workouts: [], hasError: true })
        }
      },
      query ? DEBOUNCE_MS : 0
    )

    return () => {
      isStale = true
      clearTimeout(timer)
    }
  }, [query, enabled])

  // Tant que le résultat ne correspond pas à la saisie, on est en cours de chargement
  const isLoading = result?.query !== query

  return {
    workouts: result?.workouts ?? [],
    isLoading,
    hasError: !isLoading && result?.hasError === true,
  }
}

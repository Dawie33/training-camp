import type { SessionResults } from '../schemas/session-results.schema'
import type { WodAnalysis } from '../schemas/wod-analysis.schema'

/** Ligne de la table `workout_sessions`. */
export interface WorkoutSession {
  id: string
  user_id: string
  workout_id: string | null
  scheduled_activity_id: string | null
  started_at: string
  completed_at: string | null
  notes: string | null
  results: SessionResults | null
  ai_analysis: WodAnalysis | null
  created_at: string
  updated_at: string
}

/** Séance de l'historique, avec le nom de son workout (null pour une séance libre). */
export interface WorkoutSessionListItem extends WorkoutSession {
  workout_name: string | null
}

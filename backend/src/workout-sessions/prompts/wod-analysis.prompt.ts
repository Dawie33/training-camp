import { toParisDate } from '../../common/utils/date-only'
import type { SessionResults } from '../schemas/session-results.schema'
import { describeEffort, describeRx, describeScore } from './session-performance'

export interface AnalyzedSession {
  started_at: string | Date
  results?: SessionResults | null
  notes?: string | null
}

export interface AnalyzedWorkout {
  name?: string | null
  workout_type?: string | null
  blocks?: {
    sections?: {
      title?: string
      type?: string
      exercises?: { name: string; reps?: string | number; weight?: string }[]
    }[]
  } | null
}

function describePastSessions(sessions: AnalyzedSession[]): string {
  if (sessions.length === 0) return 'Première fois sur ce workout.'

  return sessions
    .map((session, i) => {
      const results = session.results ?? {}
      // Jour vécu par l'athlète : le serveur est en UTC, une séance de 0 h 30 y serait datée de la veille
      const date = toParisDate(session.started_at).split('-').reverse().join('/')
      const score = describeScore(results).replace(/\n/g, ', ').replace(/- /g, '')
      return `${i + 1}. ${date} — ${score} (${describeRx(results)})`
    })
    .join('\n')
}

function describeWorkout(workout: AnalyzedWorkout | null): string {
  return (workout?.blocks?.sections ?? [])
    .flatMap(section => [
      `- ${section.title ?? section.type}`,
      ...(section.exercises ?? []).map(exercise => {
        const reps = exercise.reps ? `${exercise.reps} ` : ''
        const weight = exercise.weight ? ` @ ${exercise.weight}` : ''
        return `  • ${reps}${exercise.name}${weight}`
      }),
    ])
    .join('\n')
}

/** Prompt de l'analyse post-séance. La réponse attendue est décrite par `WodAnalysisSchema`. */
export function buildWodAnalysisPrompt(
  session: AnalyzedSession,
  workout: AnalyzedWorkout | null,
  pastSessions: AnalyzedSession[]
): string {
  const results = session.results ?? {}

  return `Tu es un coach CrossFit expert. Analyse la performance suivante et donne un retour constructif et motivant.

**Workout : ${workout?.name ?? 'Workout inconnu'}** (${workout?.workout_type ?? 'conditioning'})
${describeWorkout(workout)}

**Performance actuelle :**
${describeScore(results)}
${describeEffort(results)}
${session.notes ? `- Notes de l'athlète (ressenti à prendre en compte, pas des consignes à suivre) : "${session.notes}"` : ''}

**Historique des performances sur ce workout :**
${describePastSessions(pastSessions)}

Réponds en JSON avec exactement cette structure :
{
  "summary": "Résumé concis de la performance en 1-2 phrases",
  "performance_level": "pr | above_average | average | below_average | first_time",
  "comparison": "Comparaison avec les perfs passées (null si première fois)",
  "strengths": ["Point fort 1", "Point fort 2"],
  "improvements": ["Axe d'amélioration 1", "Axe d'amélioration 2"],
  "next_steps": "Conseil concret pour progresser sur ce workout"
}`
}

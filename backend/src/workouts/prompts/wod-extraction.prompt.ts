import { buildCrossFitSystemPrompt } from './crossfit-generator.prompt'

export interface WodExtractionPrompt {
  system: string
  user: string
}

/** Prompt qui structure un WOD décrit en texte libre (ex: légende Instagram). */
export function buildWodTextPrompt(text: string): WodExtractionPrompt {
  const system = `Tu es un expert CrossFit spécialisé dans l'extraction et la structuration de WODs depuis du texte brut.

Ta mission est d'EXTRAIRE fidèlement le workout décrit dans le texte fourni, sans inventer d'exercices non mentionnés.
${buildCrossFitSystemPrompt()}`

  const user = `Extrait et structure ce WOD au format JSON :

---
${text}
---

IMPORTANT :
- Extrait fidèlement les informations présentes dans le texte
- Si une information manque (durée estimée, difficulté), infère-la de manière cohérente avec le contenu
- Structure les exercices en sections (warmup si mentionné, metcon, etc.) selon la logique CrossFit
- Retourne UNIQUEMENT le JSON structuré, sans texte avant ou après

RÈGLE CRITIQUE — ROUNDS MULTIPLES AVEC CHARGES DIFFÉRENTES :
Si le workout comporte plusieurs groupes de rounds avec des charges différentes (ex: "3 rounds de X kg, puis 2 rounds de Y kg, puis 1 round de Z kg"), tu dois créer UNE section séparée par groupe, chacune avec son propre champ "rounds" et ses propres charges dans le champ "weight" de chaque exercice. Ne fusionne JAMAIS plusieurs groupes de rounds en une seule section.

Exemple : "3 rounds de 50 DU + 10 Deadlifts (100kg), 2 rounds de 50 DU + 10 Deadlifts (120kg), 1 round de 50 DU + 10 Deadlifts (140kg)" → 3 sections distinctes avec rounds: 3, rounds: 2, rounds: 1`

  return { system, user }
}

/**
 * Prompt qui retrouve un WOD officiel par son nom, ou structure les détails officiels
 * fournis par l'utilisateur quand l'IA ne peut pas le connaître.
 */
export function buildWodLookupPrompt(name: string, referenceData?: string): WodExtractionPrompt {
  const system = `Tu es un expert CrossFit avec une connaissance exhaustive des WODs officiels.
Ta mission est de retrouver et structurer avec précision un WOD de référence connu.
${buildCrossFitSystemPrompt()}`

  if (referenceData) {
    const user = `Voici les détails officiels du WOD "${name}" fournis par l'utilisateur :

${referenceData}

Structure ce WOD exactement tel que décrit ci-dessus. Respecte SCRUPULEUSEMENT les mouvements, répétitions et charges indiqués.

IMPORTANT : Retourne UNIQUEMENT le JSON structuré, sans texte avant ou après`
    return { system, user }
  }

  const user = `Retrouve le WOD officiel connu sous le nom : "${name}"

Il peut s'agir de :
- Un WOD CrossFit Open (ex: 18.1, 24.3, 11.4...)
- Un benchmark officiel (Fran, Helen, Cindy, Diane, Murph, DT, Grace, Isabel, Karen...)
- Un Hero WOD (Murph, DT, Badger, JT, Lumberjack 20...)
- Un WOD de compétition connu

Retrouve les détails EXACTS et OFFICIELS : mouvements, répétitions, charges (hommes/femmes si applicable), structure (AMRAP/For Time/EMOM...), time cap si applicable, scoring.
IMPORTANT : Si tu n'es pas certain à 100% du contenu exact et officiel de ce WOD, ne l'invente pas. Retourne une erreur JSON : {"error": "UNKNOWN_WOD"}
Note : ta connaissance s'arrête à début 2025, les Open récents (26.x) ne sont pas dans tes données.

IMPORTANT : Retourne UNIQUEMENT le JSON structuré, sans texte avant ou après`
  return { system, user }
}

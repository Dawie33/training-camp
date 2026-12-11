# RaceKit — contrat de la fiche de préparation

## Suivi hebdomadaire

La fiche affiche le compte à rebours en date civile de Paris et classe les
créneaux liés par semaine (lundi à dimanche). Une séance passée non réalisée
est affichée comme manquée sans modifier son statut en base. Pour les créneaux
sans journal dédié, enregistrer le réalisé et le ressenti marque la séance
comme réalisée dans le calendrier, dans la même transaction. Les résultats
CrossFit et compétences restent dans leurs journaux existants.

À la création, choisir HYROX, CrossFit, Course 5 km ou Course 10 km et saisir
le jour de passage. Le nom est facultatif et reprend le type par défaut.
Seul le HYROX demande un format Solo/Duo. L’objectif peut partir d’une
suggestion adaptée au type ou être saisi librement.
Après création, la fiche affiche un résumé et la programmation ; le formulaire
reste accessible via « Modifier les infos de la compétition ».

## Priorités du premier bloc

RaceKit exploite les séances récentes, les 1RM, les résultats de benchmarks
et le diagnostic de performance calculé du compte, sans bilan à remplir.
L’aperçu cite une donnée enregistrée ou calculée pour chaque priorité.
Le serveur vérifie la référence et la présence du type de séance dans les
deux premières semaines avec du travail spécifique. Si les données ne
justifient pas de priorité, le cycle reste généraliste.

## Séances clés et calendrier

Depuis la fiche, indiquer les jours d’entraînement par semaine, dont les jours
spécifiques à la compétition (course, ateliers, enchaînement ou simulation).
Le reste est réservé aux WODs CrossFit. L’IA propose les dates et les consignes
à partir du profil et de la compétition, jusqu’à la veille du jour J, sur
16 semaines calendaires maximum. Les semaines incomplètes sont proratisées.

L’aperçu ne modifie pas le calendrier. On peut déplacer une séance dans sa
semaine ou la rattacher à un créneau occupé sans le modifier. Les consignes
des nouvelles séances sont modifiables. À la validation, le serveur revérifie
les quotas et les créneaux, puis publie le cycle en une transaction. En cas de
conflit, aucune séance du cycle n’est publiée. Les nouvelles séances spécifiques
sont des créneaux `conditioning`, les autres des créneaux `wod`. La planification
existante synchronise Google après validation ; aucun nouvel événement Google
n’est créé pour un rattachement.

Pour #118, `GET /race-preparations/:id/sessions` expose l'identifiant stable
du lien (`race_preparation_sessions.id`) et l'activité unifiée. L'activité
est identifiée par le couple `activity._source` + `activity.id`, jamais par
son UUID seul. Les liens sont uniques par préparation et créneau, et supprimés
en cascade si le créneau ou la préparation disparaît. — contrat de la fiche de préparation

L’entrée **Compétitions**, sur mobile comme sur ordinateur, ouvre la liste
des préparations du compte connecté. HYROX est le seul type proposé en V1.

La ressource `/api/race-preparations` propose `GET` (liste), `POST` (création),
`GET /:id` (détail) et `PATCH /:id` (modification). Le JWT identifie le
propriétaire ; une fiche d'un autre compte est introuvable.

Une fiche expose `id` (UUID stable), `name`, `type`, `competition_date`
(`YYYY-MM-DD`, sans heure), `objective` et, pour HYROX, `hyrox_format`
(`solo` ou `duo`). Le type et le format sont fixés à la création. Seuls le
nom, la date et l'objectif sont modifiables jusqu'au jour J inclus.
Après la compétition, la fiche reste consultable et seul le nom peut être
corrigé. Un `PATCH` contenant la date ou l'objectif est alors refusé
(`409`), même s'il contient aussi un nom. Il n'est pas possible de créer
une fiche pour une compétition déjà passée. La comparaison se fait selon
la date civile à Paris.

Les issues #117 (calendrier) et #119 (stratégie) pourront rattacher leurs
données à l'UUID d'une fiche appartenant au compte courant. La création
d'une fiche ne crée ni créneau ni programme.

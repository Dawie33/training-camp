# RaceKit — contrat de la fiche de préparation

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

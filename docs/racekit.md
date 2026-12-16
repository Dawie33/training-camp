# RaceKit — contrat de la fiche de préparation

## Suivi hebdomadaire

**Suivi → Compétition** affiche le compte à rebours en date civile de Paris et classe les
créneaux liés par semaine (lundi à dimanche). Une séance passée non réalisée
est affichée comme manquée sans modifier son statut en base. La saisie se fait
depuis le calendrier dans le journal habituel. Le rapprochement utilise les liens
RaceKit et la référence du log au créneau, jamais la date seule. Le suivi est en
lecture seule et calcule le nombre de séances loggées, la durée et l’effort renseignés.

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

La fiche propose deux sections indépendantes. **Stratégie HYROX** contient
l’allure cible, les consignes pour les huit ateliers, les transitions et, en
duo uniquement, la répartition. **Bilan de la compétition** conserve le
résultat réel (un chrono positif pour HYROX), les écarts et les enseignements.
On peut consulter la stratégie enregistrée depuis le bilan sans la modifier,
et enregistrer un bilan sans stratégie. Ces données ne modifient pas les séances.

Le bouton de brouillon complète seulement les champs vides, sans enregistrer
ni appeler de service IA. Il utilise la médiane des allures de course FIT
observées par séance liée et le dernier résultat non scalé par atelier.
L’allure est un repère à confirmer en enchaînement, pas une prédiction.
Sans mesure exploitable, le champ reste vide ; la répartition en duo reste manuelle.

Dans **Suivi → Compétition**, la progression compare les deux derniers
chronos terminés du même WOD rattaché à la préparation. Les tentatives au
time cap ou avec un scaling renseigné sont exclues. La durée totale d’une
séance n’est pas utilisée comme chrono. Le suivi des séances reste accessible
par semaine, avec le détail replié par défaut.

L’aperçu propose une vue d’ensemble et une navigation par semaine et par séance,
séparées du suivi des séances publiées. Chaque séance affiche une carte
avec un détail à déplier : intention, blocs, conseils par mouvement, consignes générales, effort, récupération, variante et
repère à noter. Pour le HYROX, seules des simulations partielles sont
demandées. Le programme publié reste consultable dans RaceKit en lecture seule,
avec la même navigation par semaine et par séance ;
les nouveaux créneaux affichent le titre, la durée et l’intention. Un
créneau déjà existant conserve ses données. Depuis le calendrier, le bouton
**Voir la séance** ouvre le programme publié (blocs et consignes) dans le détail
du créneau, qu’il ait été créé par le cycle ou rattaché à un créneau existant.

Depuis la fiche, indiquer les jours d’entraînement par semaine, dont les jours
spécifiques à la compétition (course, ateliers, enchaînement ou simulation).
Le reste est réservé aux WODs CrossFit. Le serveur fixe les créneaux selon les quotas ;
l’IA propose le contenu de ces créneaux
à partir du profil et de la compétition, jusqu’à la veille du jour J, sur
16 semaines calendaires maximum. Les semaines incomplètes sont proratisées.
La génération reçoit les charges enregistrées dans les résultats structurés récents.
Elle demande un effort cible, une progression des séances clés et un critère de choix
de charge quand il n’existe pas de repère comparable.

L’aperçu ne modifie pas le calendrier. Les consignes sont modifiables, mais les
dates proposées sont publiées telles quelles. Après validation, le contenu de la
programmation est en lecture seule. Une séance non terminée peut être déplacée
dans le calendrier par glisser-déposer ou via le bouton **Déplacer**. Elle doit
rester avant le jour de la compétition et conserve ses consignes et sa semaine
d’origine dans le programme. Le suivi hebdomadaire utilise sa nouvelle date.
« Ouvrir le calendrier » affiche le mois de la prochaine séance, ou celui de la
dernière si elles sont toutes passées. Une séance publiée propose aussi un lien
vers sa propre date.

Si le frontend est déployé avant l'API qui expose les références de programme,
le calendrier reste accessible sans les programmes détaillés des séances de compétition.
À la validation, le serveur revérifie les quotas puis publie le cycle en une transaction.
L’occupation du calendrier ne bloque pas la publication. Les nouvelles séances spécifiques
sont des créneaux `conditioning`, les autres des créneaux `wod`. La planification
existante synchronise Google après validation ; aucun nouvel événement Google
n’est créé pour un rattachement.

**Migration des préparations existantes.** L’ancienne version enregistrait les
séances publiées et celles ajoutées manuellement de la même façon. Par précaution,
toute préparation existante ayant au moins une séance liée est considérée comme
déjà publiée, même si ses séances ont été ajoutées manuellement. Les séances et
les résultats sont conservés ; une préparation sans séance liée n’est pas verrouillée.

**Suppression du programme.** Depuis la préparation, « Supprimer le programme »
retire du calendrier les créneaux non réalisés créés par le cycle. Les séances
réalisées, leurs résultats, les créneaux partagés ou préexistants et les anciens
créneaux sans marqueur de provenance restent en place. La préparation est
conservée et un nouveau cycle peut être généré.

**Suppression de la préparation.** La fiche peut être supprimée sans générer de
programme. Si un programme est publié, il faut le supprimer d’abord. La
suppression de la fiche retire son suivi spécifique à la compétition, sans
supprimer les activités du calendrier ni les résultats du journal.

**Retour arrière.** Avant de revenir à l’ancienne version, arrêter les écritures
et vérifier qu’aucun utilisateur n’a plusieurs activités du même type à la même
date dans `scheduled_activities`. Si de telles activités existent, la migration
refuse de rétablir l’ancien index unique sans modifier les données. Ne pas supprimer
les séances ni leurs résultats pour forcer le rollback : conserver le schéma et
déployer un correctif en avant.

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

Les créneaux, la stratégie et le bilan sont rattachés à l’UUID d’une fiche
appartenant au compte courant. La création d’une fiche ne crée ni créneau
ni programme.

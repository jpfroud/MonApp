# Plan d’implémentation — Barème de vitesse des quiz de présentation

**Branche** `codex/quiz-vitesse`

**Date** 2026-12-03

**Base** `9df7bff`

**Spécification** [Barème de vitesse](spec.md)

## Synthèse

Étendre l’ouverture d’une manche, le calcul lors de l’écriture du bulletin et la publication du classement. Une option explicite active le calcul à partir de la durée confirmée et du temps serveur. Conserver le résultat par version de bulletin. L’absence de l’option garde le calcul fixe. La publication réutilise le même agrégat, les mêmes droits et la même pagination.

## Contexte technique

| Sujet | Choix |
| --- | --- |
| Exécution | Node 24, React, TypeScript, SQLite WAL, file et worker de publication existants. |
| Données | Migration SQLite additive et idempotente. Un indicateur de manche et une version de publication. Une table privée contient les points de vitesse de la dernière version des bulletins membres. |
| Interface | Formulaire existant de la présentation, commande clavier et indication de barème avant réponse. Le compte à rebours continue de projeter l’échéance confirmée. |
| Compatibilité | Même sauvegarde synthétique avant, pendant et après amorçage par un paquet antérieur exact. L’ancien paquet valide les manches fixes. La règle inscrite au volume interdit sa publication d’un classement bonus. |
| Capacité | Vingt manches, 2 000 répondants par activité et 40 000 scores, 192 lignes par bloc et deux publications simultanées. Le budget de 12 secondes couvre le nettoyage, le calcul et les écritures. |

## Constitution et portes

| Contrôle | Application prévue |
| --- | --- |
| Valeur et traçabilité | Histoires, FR et SC reliés aux [tâches](tasks.md). Une tranche réunit ouverture, réponse et publication. |
| Droits et confidentialité | Rejouer session active, compte épinglé, rôle, génération du cadre, SSO, consentement et publication. Limiter la trace durable aux réponses classées en mode bonus. Les échecs de cohérence n’exposent aucune ligne partielle. |
| Intégrité et exploitation | Tester migration, acceptation à T−1 ms, refus à T, version concurrente, worker interrompu, sauvegarde et retour sur des données synthétiques. Aucun changement de plateforme ou de prérequis opérationnel. |
| Revue et qualité | Faire relire ce plan indépendamment. Les tâches d’implémentation, de revue sécurité et de recette se poursuivent après validation du cadrage. La règle D-006 s’applique au mode consultatif de Codex. |

[Constitution](../../.specify/memory/constitution.md) · [Décisions du projet](../../docs/project/decisions.md) · [Cycle de développement](../../docs/engineering/workflow.md)

## Structure du changement

| Zone | Fichiers et portée |
| --- | --- |
| Ouverture et projection | `server/presentation-quiz.mjs`, `server/activities.mjs`, `src/PresentationQuiz.tsx` et `src/Activities.tsx`. Choix à l’ouverture chronométrée. Annonce confirmée en présentation et dans le panneau Activités. |
| Calcul à l’écriture et migration | `server/presentation-quiz.mjs`, `server/store.mjs` et écriture existante dans `server/activities.mjs`. Ajouter les déclencheurs après la migration des activités et l’initialisation de la durée. |
| Classement | `server/presentation-quiz-publication-store.mjs`, voie synchrone de `server/presentation-quiz.mjs` et lecture dans `server/presentation-quiz-rank-worker.mjs`. Garder le protocole de publication et le retrait des tentatives interrompues. |
| Validation | `tests/product/presentation-quiz.test.mjs`, `tests/product/presentation-quiz-storage.test.mjs`, `tests/product/oidc.test.mjs`, `tests/browser/presentation-quiz.spec.mjs`, `tests/browser/activity-audience-tls.spec.mjs`. |

### Contrat d’ouverture et projection

La demande accepte un booléen facultatif `speedBonus`. L’absence et `false` sont équivalentes. `true` exige une durée valide de 15 à 120 secondes. Champs inconnus et valeurs non booléennes restent invalides. Garder les contrôles du propriétaire et des éditeurs dans le contexte autorisé de l’hôte, avec cadre et génération confirmés. Attacher activité, durée et mode dans la même transaction. Comparer les trois valeurs au rejeu, même après retrait de l’activité lors d’un archivage. Ajouter le mode à la signature de tentative du formulaire `Activities.tsx`. Le projeter avant réponse dans la présentation et le panneau Activités.

Le formulaire utilise les contrôles de durée existants. Revenir au mode sans limite efface le choix local de bonus avant validation. La date de clôture et le passage au cadre suivant conservent leurs effets. L’affichage du calcul associe la plage de points au mode confirmé.

### Modèle et cycle des données

| Élément | Proposition et invariant |
| --- | --- |
| Manche | Ajouter `speed_bonus` entier 0 ou 1, non nul et par défaut 0. La valeur 1 exige une durée non nulle. Conserver la clé tableau, classement, cadre et génération et l’unicité tableau/activité. |
| Points de vitesse par bulletin | Une ligne par clé `(board_id, activity_id, user_id)` rattachée au bulletin membre et à l’adhésion par clés étrangères avec suppression en cascade. Elle stocke aussi `run_id`, la `version` positive et `speed_points` entre 500 et 1 000. L’heure de décision existe le temps de l’instruction de calcul. |
| Publication | Ajouter `score_version INTEGER NOT NULL DEFAULT 0`, limité à 0 ou 1. La valeur 1 désigne le barème de vitesse publié et exige le statut publié. |

Les deux déclencheurs calculent les points après insertion et après changement de version d’un bulletin membre, uniquement si la manche est à bonus, l’adhésion existe et le classement est en `draft`. Ils utilisent l’expression native en millisecondes du garde existant pour borner le temps restant et évaluer la formule entière. SQLite utilise le même instant pour un pas de l’instruction et ses déclencheurs. Les points suivent la transaction du bulletin. Préserver le garde avant la limite et le retour anticipé de `respond` pour les rejeux identiques et les réponses inchangées. Un bulletin encore autorisé dans une activité ouverte après l’abandon compte pour l’activité et ne recrée pas de points de classement.

Les droits sont relus avant une mutation ou la réponse à un rejeu, même après attente dans la file. Le nettoyage du bulletin, de l’activité, du compte ou de l’adhésion emporte les points de vitesse. Un déclencheur indexé par tableau et classement retire les points par bulletin dans la transaction qui publie ou abandonne, après la transition de statut. Le changement de visibilité et la purge survivent ou sont annulés ensemble. Un brouillon archivé garde ses points dérivés pour une éventuelle restauration. Les sauvegardes et le journal ont leurs propres durées de conservation.

### Calcul, concurrence et confidentialité

Utiliser le même agrégat SQL pour la voie synchrone et le worker. Joindre mode et points calculés par tableau, activité, classement, membre et version exacte. Une réponse juste vaut les points enregistrés en mode bonus ou 1 000 en mode fixe. Une réponse fausse vaut 0. Le total est borné à 20 000. Conserver le multiple de 1 000 pour un classement entièrement fixe. Garder somme, égalités et pagination existantes.

Inclure activité, cadre, génération, ouverture, durée, mode, solution et clôture dans les entrées vérifiées. L’insertion, la modification ou la suppression des points marque une tentative de brouillon comme périmée. Les lignes du worker passent la garde de tentative, de session, d’accès et de contexte avant chaque écriture et la publication. Vérifier la complétude pour tous les bulletins éligibles, y compris faux, dans le même instantané de lecture du worker ou la même transaction synchrone que l’agrégat. Si une valeur manque, retourner `presentation_quiz_score_unavailable` avec un message de reprise et garder le brouillon caché. Un classement légitimement vide reste publiable.

Les scores restent cachés jusqu’au statut publié. Le classement renvoie `rank`, `pseudonym` et `points`. Les points par bulletin, les identités et les réponses restent hors des traces publiques et des exports. Un score individuel publié peut donner une approximation de la durée de réponse.

### Migration, reprise et ancien paquet

Appliquer la migration dans la transaction de schéma existante après les activités et le chronométrage. Inspecter les colonnes avant ajout, puis créer la table privée et les gardes avec des noms stables. Les manches historiques reçoivent le mode fixe. Les anciens scores publiés conservent leur contenu.

Installer un déclencheur natif avant une transition `draft` vers `published`. Lire le mode sur la manche elle-même. Pour un classement qui contient une manche à bonus, refuser si `NEW.score_version IS NOT 1`. Une règle de ligne empêche de préparer la version 1 avant cette transition. Seule la nouvelle voie qui a validé le calcul et les gardes de publication écrit ensemble le statut et la version.

Un worker ancien peut avoir stocké des scores partiels dans un brouillon avant le refus final. Le nettoyage les retire avant le calcul du nouveau paquet. La voie synchrone ancienne annule ses écritures dans la transaction dont la transition échoue. L’ancien paquet peut relire les scores déjà publiés. Quand il confirme un bulletin encore autorisé d’une manche bonus, les déclencheurs d’échéance et de calcul du volume s’appliquent.

Prouver le worker par HTTP sur le volume synthétique avec le CMD exact du prédécesseur, un classement fixe et un classement mixte. Exercer la voie synchrone séparément par appel au store exact du prédécesseur sur une autre copie SQLite, avec le mode direct du domaine. Contrôler le redémarrage récent, la reprise après publication interrompue, les clés étrangères et l’intégrité après arrêt des écrivains.

## Recette et budget

Les tests de calcul utilisent des valeurs déterministes. Exercer le seuil exact, l’échéance dans la file, une correction concurrente et le rejeu après changement de droit. Comparer rangs, valeurs, pages et refus en mémoire et avec le worker. Tester l’interruption avant et après le commit de visibilité, un démarrage ancien immédiat après ce commit, une valeur manquante sur le seul bulletin classable même faux, un classement vide et le retrait SSO séparé de l’hôte et du publieur entre deux blocs. Vérifier les deux modes au clavier sur les trois moteurs et le parcours invité HTTPS.

Utiliser les index existants et la clé de la table privée. Comparer la publication fixe et bonus à 40 000 membres distincts sur vingt manches avec des écritures ordinaires concurrentes. Vérifier le budget de 12 secondes de bout en bout et le refus propre à la saturation des deux publications simultanées. Relever le plan de lecture et les mesures de mémoire et de durée.

## Suivi de complexité

Le besoin réutilise la présentation, les bulletins, la preuve de session et le worker. Les points de vitesse séparés préservent le format des bulletins historiques. La version de publication protège uniquement la visibilité du classement bonus. Une réforme de l’horloge, le classement invité et une pause nécessitent leur propre cadrage.

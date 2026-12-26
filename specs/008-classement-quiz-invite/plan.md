# Plan technique du classement invité des quiz

- **Base** `99a9878209b80b0dd4858722f6c183e9ff5df327`
- **Date** 2026-12-03
- **Périmètre** US1 à US3 au barème fixe. US4 reste le lot suivant.
- **Références** [Spécification](spec.md) · [Matrice de recette](matrice-recette.md) · [Recherche](research.md) · [Modèle de données](data-model.md) · [Contrat HTTP](contracts/api.md) · [Guide de recette](quickstart.md)

## Résumé

Une invitation existante peut être liée une seule fois à une exécution de quiz. Les invités s’inscrivent explicitement avant leur premier bulletin et conservent la session existante. Le propriétaire qui anime dispose d’une commande distincte au cadre final. Après confirmation atomique, l’invité inscrit retrouve une liste pseudonymisée et son résultat personnel sur une route réservée à sa portée. L’état du classement membre reste indépendant.

## Contexte technique

| Domaine | Choix |
| --- | --- |
| Stack | Node.js 24, `node:sqlite`, SQLite avec clés étrangères actives, TypeScript et React. Aucun nouveau service ni dépendance. |
| Points de raccord | Routeur et file d’écriture d’activité existants. Autorisation d’invitation native et contexte de présentation vivant. |
| Activation | Seule la valeur explicite `CANEVIF_AUDIENCE_QUIZ_RANKING=1` ouvre les nouveaux points d’entrée. L’origine HTTPS, la politique d’audience et les protections du tableau continuent de s’appliquer. La valeur est inactive par défaut. |
| Taille | 2 à 20 manches, 2 000 sièges simultanés par invitation et 2 000 répondants par activité selon les limites actuelles. Au plus 40 000 couples manche × inscrit et 2 000 lignes figées par résultat. |
| Performance | Vérifier les objectifs déjà applicables à la collecte, à la publication et à la coédition sur un état à capacité maximale. Mesurer attente de file, durée du calcul et du commit, contention, erreurs et latence de l’édition séparément. |
| Compatibilité | Schéma additif. Vues et classement membre inchangés. Le prédécesseur annoncé reste à identifier par commit et empreinte Linux, puis à exécuter sur des copies synthétiques. Choisir une image postérieure à la reconstruction des tables d’activité, sauf preuve explicite de compatibilité sur l’artefact exact. |

## Vérification de la constitution

| Contrôle | Conception et preuve attendue |
| --- | --- |
| Produit et traçabilité · I, VIII | Relier la première tranche aux cas A01 à A09. A10 vérifie l’indisponibilité explicite d’un classement invité mixte et préserve le bonus membre, puis qualifie le bonus invité dans US4. |
| Réversibilité · II, VI | Schéma additif, sauvegarde isolée, aller-retour sur deux états et reprise d’écriture sur les artefacts exacts. La porte d’activation peut couper immédiatement les nouveaux points d’entrée. |
| Accès et données · III, VII | Chaque lecture et écriture vérifie droits et portée côté serveur. Les trois décisions de la spec restent soumises aux responsables. Une revue sécurité indépendante couvre consentement, inférences, non-divulgation, rétention, reprises et logs. |
| Tests et livraison · IV, V | Recette Node/SQLite, HTTP HTTPS et Chromium/Firefox/WebKit. Le flux de livraison conserve les contrôles Entreprise déjà applicables et le reçu d’artefact avec provenance, SBOM et contrôle de l’image. |

Le périmètre permet de préparer une qualification synthétique. Le plan ne valide aucun traitement réel et ne remplit aucune des décisions d’activation. Les tâches d’implémentation et leurs preuves seront suivies dans Spec Kit.

## Structure

- `server/` · stockage invité distinct, raccord à [l’audience](../../server/activity-audience.mjs), au [routeur](../../server/index.mjs) et au [contexte de présentation](../../server/live.mjs). Réutiliser la [file d’écriture](../../server/activity-write-queue.mjs) et les [gardes d’organisation](../../server/organization-activity-audience.mjs).
- `src/` · choix d’inscription et résultat dans [AudienceParticipation](../../src/AudienceParticipation.tsx), commandes et états propriétaires dans [PresentationQuiz](../../src/PresentationQuiz.tsx).
- `tests/product/` et `tests/browser/` · prolonger les témoins d’audience, de file d’écriture, de stockage, de publication et de présentation recensés dans la matrice.
- `specs/008-classement-quiz-invite/` · plan, recherche, modèle, contrat HTTP, guide de recette et matrice. Les tâches restent le livrable de la phase suivante.

## Autorisation et flux

### Invitation et inscription

1. Lier le code courant depuis une commande authentifiée du propriétaire qui anime. Dans la même transaction, relire la session épinglée, le rôle et la présentation, l’exécution et la manche courante admissible, l’autorisation effective de l’invitation et sa portée. Réserver les deux côtés de la liaison ensemble. Un rejeu exact retrouve son état après ces vérifications.
2. À la lecture et à l’inscription, résoudre le cookie et l’en-tête de portée existants, puis la cohorte depuis l’invitation autorisée. Une activité courante située hors de l’exécution suspend la projection du classement. Le parcours ordinaire reste accessible selon ses droits.
3. La file d’activité ordonne inscription et réponse. La transaction d’inscription relit les droits, la version de manche, son ouverture et son échéance, puis cherche tout bulletin de cette session sur les manches liées. Le premier bulletin déjà confirmé invalide une nouvelle inscription. Un reçu déjà confirmé et encore autorisé conserve le pseudonyme lorsque la projection reste dans le bon contexte. L’écriture d’une nouvelle inscription porte une garde native SQLite sur sa manche ouverte et la même borne exclusive que la collecte. Reprendre le modèle de `migratePresentationQuizTiming()` et de `quizTiming.write()`. Un test force le passage d’un précontrôle à T−1 à l’insertion à T et exige un refus sans inscription. Le rejeu d’un reçu déjà présent, encore autorisé, reste une lecture.
4. L’ouverture d’une manche à bonus reste possible dans le parcours membre. Dès qu’une manche liée à bonus est connue, la version initiale indique que le classement invité de cette exécution ne peut pas être publié. Elle poursuit la collecte ordinaire et laisse fonctionner le classement membre. Le final exige que toutes les manches liées soient au barème fixe.

### Publication et lecture

1. La commande propriétaire relit les droits et identités dans la transaction qui fixe le résultat. Exiger le rôle propriétaire courant et la même session en tant qu’animateur, la portée de présentation exacte, le cadre final et sa génération, les générations des manches, leur fermeture explicite et une invitation toujours valable. Vérifier l’échéance effective juste avant de rendre la publication visible, après le calcul. Une lecture ou diffusion antérieure du navigateur n’autorise aucune mutation.
2. Le calcul porte sur les dernières versions confirmées des bulletins invités correspondant à une inscription encore présente au point de figement. Le total, le rang et la position sont écrits ensemble. Une confirmation distincte rend les lignes lisibles. Un rejeu réautorisé retrouve la publication unique alors qu’une transaction échouée ou interrompue garde l’état privé.
3. Le chemin proposé calcule et confirme dans une seule transaction de la file, avec un ensemble SQL borné et les index existants des bulletins. La preuve de charge est requise avant de retenir cette variante. Si la durée pénalise collecte ou coédition, étudier un instantané de lecture en worker en réutilisant la publication existante, puis vérifier un ancrage transactionnel des inscriptions, des manches, de la session et de l’invitation au commit. Une modification de cette approche demande une mise à jour du plan et les mêmes oracles d’atomicité.
4. La lecture invitée autorise et projette dans le même instantané. Le résultat contient le pseudonyme, le rang et les points. Une page de 25 lignes au plus est lue par position stable et accompagnée du résultat personnel, nul si l’inscrit n’a aucun bulletin. L’invité peut consulter la publication après la fin de la présentation tant que sa portée d’audience est valable. Le curseur authentifié et opaque est lié à la publication et à la portée invitée qui l’a reçu. Il ne contient pas d’identifiant interne en clair et n’accorde aucun accès par lui-même. La recette vérifie aussi que les journaux d’accès de la cible ne conservent pas le curseur ni les en-têtes de session.
5. Deux canaux HTTP isolés desservent le propriétaire authentifié et l’invité. La lecture propriétaire épingle l’exécution demandée en plus des coordonnées de présentation pour distinguer deux quiz qui réutilisent un cadre. Le propriétaire obtient les états et les actions, et l’invité inscrit obtient la liste de sa cohorte sous contrôle d’accès. Les routes ordinaires du tableau et de l’activité, leurs ETags, les scènes, l’historique, les exports et le WebSocket ne transportent aucune ligne du classement. Le client invité efface la vue au retrait constaté, à l’expiration locale dérivée du serveur et à chaque changement de session ou de portée. Les réponses d’un ancien chargement ne rétablissent pas une vue effacée.

## Réalisation par parcours

1. Ajouter les témoins négatifs sur la base de départ et les témoins SQLite avec horloge contrôlée. Vérifier défaut inactif, consentement et réponse concurrents, suppression de l’invitation puis tentative de réaffectation, et conservation du parcours ordinaire.
2. Construire liaison, consentement, publication fixe et lecture entre deux sessions synthétiques. Prouver score zéro, rang partagé, pagination, aucun rang après la seule publication membre et refus qui laisse les écritures intactes.
3. Relier la lecture et les commandes aux interfaces prévues. Exercer le parcours HTTPS au clavier, la largeur de 360 px, les trois moteurs, la fermeture hors contexte et les droits d’organisation.
4. Qualifier interruption avant commit, reprise après commit, arrêt avec image précédente, retour, restauration et charge au plafond. Conserver des reçus distincts des répétitions et de toute erreur. [Matrice](matrice-recette.md)
5. Traiter le bonus invité dans US4 avec sa seule preuve de points à l’acceptation. Le classement membre conserve la compatibilité définie par la spec 010.

## Revue technique et conditions de sortie

- Le prototype SQLite WAL `FULL` compare deux ordres de jointure sur 40 000 bulletins, avec 30 répétitions par variante. Le calcul démarré par les manches et leurs bulletins donne les mêmes lignes et passe de 209 à 76 ms au p95 pour figer 2 000 résultats. Utiliser cet ordre comme point de départ. Le prototype s’exécute seul sur un schéma synthétique et laisse à la recette l’arbitrage sur la file et le calcul en worker sous coédition. [Comparaison](../../.local/recette-classement-invite-plan/RECU-SQL-PROTOTYPE-AB.json)
- Les liaisons consommées ont une durée de vie différente des inscriptions et scores. Les marqueurs minimaux empêchent la réaffectation après effacement des données privées. Les scores figés restent soumis aux droits de lecture courants.
- L’essai de retour couvre une copie avant publication invitée et une copie après. Sur l’image précédente, exercer les réponses ordinaires, le classement membre compatible, une sortie ou un remplacement de session et une révocation ou expiration. Redémarrer le candidat sur ces états distincts et vérifier l’intégrité, le caractère terminal du lien retiré et les lignes ou l’absence de lignes attendues. Inclure un retour à l’image incapable de publier le bonus membre uniquement si cet artefact fait partie du périmètre pris en charge par la spec 010.
- La revue de l’activation ferme les choix sur la liste pseudonymisée, le consentement, les demandes de retrait, la rétention et les sauvegardes. Elle identifie aussi le responsable, la préproduction, l’origine HTTPS, les politiques et les images de l’installation cible. L’activation réelle reste distincte de la réussite des tests synthétiques.

## Qualification du calcul avec 20 manches à bonus

Le prototype groupé réduit la purge et passe le scénario mixte avec dix manches à bonus. Dans le scénario avec vingt manches à bonus, le calcul occupe encore le fil principal pendant environ 454–463 ms. Le repère de coédition autour de la publication reste 250 ms. Mesurer d’abord un calcul qui développe une seule fois les preuves de chaque invité et joint le bulletin à sa version exacte. Le compte des preuves valides doit correspondre aux bulletins éligibles, y compris les réponses fausses. La purge garde sa transaction de confirmation. [Reçu tout bonus](../../.local/recette-classement-invite-fixe/recu-capacite-groupe-bonus-6d25b38.json)

Si le calcul direct dépasse encore le repère, utiliser le modèle de [publication membre](../../server/presentation-quiz-publisher.mjs). Faire autoriser et épingler une tentative par le serveur, calculer dans un snapshot SQLite ouvert en lecture seule, puis vérifier les entrées avant d’insérer au plus 2 000 lignes et de sceller la cohorte dans une seule transaction. Une modification pertinente des inscriptions, versions ou preuves invalide la tentative. Le trafic d’édition indépendant ne doit pas invalider une publication. Le propriétaire, la session, l’invitation, le cadre final, les générations et l’échéance sont relus avant le commit. Tester l’arrêt en cours de calcul, le rejeu sous les droits actuels, la révocation avant la confirmation et la coédition au plafond.

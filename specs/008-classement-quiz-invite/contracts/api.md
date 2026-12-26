# Contrat du classement des invités

## Disponibilité

Le classement invité utilise un réglage d’instance `CANEVIF_AUDIENCE_QUIZ_RANKING=1`, désactivé par défaut. Il dépend de l’audience déjà configurée sur l’origine HTTPS de Canevif. L’accès à l’audience, son parrainage d’organisation, sa politique de confidentialité et ses plafonds existants continuent de s’appliquer. L’activation de recette utilise uniquement des données synthétiques. L’ouverture à des audiences réelles suit les validations de la spécification.

Réglage désactivé, les nouvelles routes répondent comme une route indisponible. Lorsque le réglage est actif, une réponse ordinaire de la manche porte `quizRankingEnabled: true` si l’invitation et sa manche sont liées à une exécution accessible. Cette indication suffit à afficher la commande de consentement même si la liaison a eu lieu après l’arrivée de l’invité. Pendant la collecte d’une manche liée, `activity.speedBonus` indique le barème en vigueur. Ce booléen ne comporte ni temps individuel ni points du bulletin. La lecture dédiée s’effectue à l’ouverture du volet, au retour au premier plan et lors d’une action volontaire. Le sondage de la publication reprend lorsque la collecte se ferme. La réponse ordinaire conserve ses agrégats, son cache conditionnel et son contrat de bulletin. Une réponse `304` de la manche ne donne aucun état du classement.

## Consultation et consentement de l’invité

| Requête | Entrée | Réponse `200` |
|---|---|---|
| `GET /api/audience/quiz-ranking` | Aucun paramètre ou un `cursor` opaque | État, durée restante de l’autorisation et, après publication, page des résultats. |
| `POST /api/audience/quiz-ranking` | Objet JSON exact `{ "consent": true }` | Inscription confirmée et projection courante pour le même invité. |

Les deux routes exigent le cookie `__Host-canevif_activity` et un en-tête unique `X-Canevif-Activity-Session`. L’écriture exige l’origine canonique HTTPS et le format JSON. Le serveur déduit le tableau, l’invitation, la manche courante et le participant de la session autorisée. Le corps et l’URL ne désignent ni participant ni tableau ni exécution. Le contrôle de portée, des droits présents et de l’échéance se fait dans la transaction avant la projection ou l’écriture. Les requêtes utilisent les limites de lecture et d’écriture de l’audience. Une session, une portée ou une autorisation absente, expirée ou retirée renvoie le même `401` que la lecture ordinaire de l’audience.

La lecture renvoie `state` et `expiresInMs`. Les états `unavailable`, `consent-available`, `consent-locked` et `joined` ne comportent aucune ligne individuelle. La manche hors du périmètre lié renvoie `unavailable`. L’inscription est autorisée pendant la collecte et avant le premier bulletin confirmé de l’exécution. Le rejeu d’une inscription déjà confirmée conserve le pseudonyme et exige encore la session et la portée courantes. Tant que l’invitation et sa session restent valides, une nouvelle inscription après un premier bulletin, la fermeture ou l’échéance de collecte de la manche est refusée par `409`. La réponse ordinaire reste accessible selon ses propres droits.

`state: "published"` exige un consentement et une invitation toujours valable dans l’exécution liée. La réponse ajoute `entries`, `mine` et `nextCursor`. Une ligne contient uniquement `pseudonym`, `rank` et `points`. Une page contient jusqu’à 25 lignes. `mine` désigne la ligne de l’invité même hors de la page, ou vaut `null` si aucun bulletin ne le classe. Les ex æquo partagent le rang. L’ordre par points décroissants puis pseudonyme stable fixe la position de pagination. `nextCursor` vaut `null` après la dernière page.

La lecture invitée suit l’autorisation d’audience. Elle reste possible après la fin de la présentation tant que l’invitation, la manche liée et la session sont valides. Une preuve de parrainage d’organisation retirée rend la session indisponible.

Le curseur authentifie la position dans la publication courante. Il ne révèle aucun identifiant interne de publication, d’invitation ou de participant. Le serveur valide le curseur avant de lire les lignes et refait tous les contrôles d’accès sur chaque page. Un curseur mal formé, d’une autre publication ou fourni sans publication accessible est refusé selon la portée courante. La route répond `Cache-Control: no-store` et n’utilise aucun ETag. La vue efface la liste à la perte de portée, à l’expiration locale ou au refus du serveur. L’invité peut continuer à répondre sans consentir au classement.

## Pilotage par le propriétaire

La route `GET` ou `POST /api/boards/:id/presentation-quiz/audience` utilise la session membre, un seul `X-Canevif-Account` égal au compte actif et les paramètres `presentation`, `frame` et `step` de la présentation commune. `GET` désigne l’exécution par un paramètre `run` unique. `POST` la désigne dans `id` et exige aussi l’origine canonique HTTPS. Les coordonnées de présentation sont vérifiées pour cette exécution précise, y compris si plusieurs exécutions ont repris les mêmes cadres. Le propriétaire courant doit animer cette présentation sur la même session que celle qui fait la demande. Les droits du tableau, la preuve SSO éventuelle, l’étape, la génération des cadres et l’identité de l’invitation sont revérifiés dans chaque transaction de la commande. Le serveur refuse la commande si la présentation a changé ou si un autre onglet dont la session est différente anime le tableau.

| Requête | Corps JSON exact | Effet |
|---|---|---|
| `GET` | Aucun | État de la liaison pour l’exécution du contexte, portée de diffusion et disponibilité de la publication. |
| `POST` | `{ "action": "bind", "id": "…", "invitationId": "…" }` | Lie l’invitation courante lorsque sa manche ouverte appartient à l’exécution sélectionnée. Le rejeu de la même liaison est idempotent après contrôle des droits. |
| `POST` | `{ "action": "publish", "id": "…" }` | Confirme séparément le classement invité depuis le cadre final. L’opération réussit seulement lorsque toutes les manches liées sont clôturées et que le barème est pris en charge. |

L’état propriétaire expose la disponibilité de la commande et la portée de l’invitation. Il ne contient pas la liste des invités, leurs pseudonymes ni leurs scores. La publication membre suit son endpoint existant et son propre état. Le classement invité peut être confirmé après la publication membre. L’abandon du classement membre écarte une préparation invitée non confirmée pour une exécution abandonnée. Un classement invité déjà confirmé suit ses propres droits jusqu’à la fin de l’invitation. Le retour après une avance ordinaire hors de l’exécution dépend de la manche courante et de l’invitation encore valable. Une invitation retirée ou renouvelée ferme sa cohorte de manière définitive.

Le classement peut réunir des manches au barème fixe et des manches à bonus. Si la dernière version d’un bulletin éligible sur une manche à bonus n’a pas sa preuve de points, la commande de publication renvoie `409 activity_audience_ranking_bonus_proof_missing`. La réponse ordinaire et le classement membre restent disponibles selon leurs droits. Une préparation interrompue garde la liste invisible aux invités. La confirmation atomique produit une seule publication. Le rejeu après confirmation relit son état sous les droits actuels sans créer un autre classement. Aucun résultat n’est envoyé dans un message du tableau, un export, un historique ordinaire ou une relecture publique.

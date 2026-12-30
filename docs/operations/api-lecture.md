# API de lecture d’un tableau

Dans le tableau, tapez `Ctrl+/` (`⌘/` sur Mac) et ouvrez **Jetons de lecture API** ; cette commande est aussi dans **Réglages du tableau**, sous **Accès et collaboration**. Choisissez un nom et une durée de 1 h ou 24 h. Copiez le secret à sa création et conservez-le dans le gestionnaire de secrets de votre script. La liste du tableau affiche ensuite le nom et la date d’expiration. Depuis cette même liste, le propriétaire peut confirmer une révocation.

Utilisez l’en-tête `Authorization: Bearer <jeton>`. Une installation partagée utilise l’origine HTTPS configurée. Avec Docker, l’API demande HTTPS et une adresse publique : démarrer avec `compose.https.yaml`. Sans eux, les jetons sont grisés et l’API répond 404. Lancé sans conteneur, pour un essai, Canevif l’ouvre aussi sur `http://127.0.0.1:4173`.

| Requête | Réponse |
| --- | --- |
| `GET /api/v1/boards` | Objet `boards` contenant le tableau autorisé. |
| `GET /api/v1/boards/{id}` | Objet `board` avec l’identité, le nom et la révision courante. Les champs description et statut sont présents lorsqu’ils sont renseignés. |
| `GET /api/v1/boards/{id}/items` | Objet `revision`, tableau `items` et `nextCursor`. |
| `GET /api/v1/boards/{id}/items/{itemId}` | Objet `revision` et projection `item`. |

Chaque page contient au plus 50 objets. Renvoyez `nextCursor` comme paramètre `cursor` tant que sa valeur est renseignée. Le curseur conserve la borne de création de la première page et reste lié au jeton. Chaque page indique sa révision courante. Les modifications d’objets existants peuvent apparaître sur les pages suivantes, les objets supprimés disparaissent, et une nouvelle lecture repart du premier objet.

Une projection d’objet donne son identifiant, son type, sa position et ses dimensions. Le texte, la rotation et les champs de planification sont inclus selon le type. Les images, vidéos et objets liés sont représentés par leurs objets de canevas, avec une géométrie exploitable. Le format conserve les champs de texte métier du tableau.

Un jeton expiré ou révoqué reçoit une réponse `401`. Une classification restrictive peut produire `403`. Un identifiant de tableau extérieur à la délégation reçoit `404`. Après `429`, utilisez la durée de l’en-tête `Retry-After`. Lors d’un changement de classification ou d’emplacement, le propriétaire vérifie les accès et crée un nouveau jeton si la délégation est autorisée.

## Suivre les changements d’un tableau

Appelez `GET /api/v1/boards/{id}/changes` avec le même jeton de lecture. Chaque entrée donne uniquement `revision`, `kind` (`create`, `update` ou `delete`) et `objectId`. Le flux couvre les opérations durables des objets du canevas, dont les contributions d’atelier après leur publication. Le texte, les champs modifiés, l’auteur, les brouillons, les commentaires et les événements de gestion du tableau restent hors du flux. Lisez `items` pour obtenir l’état actuel des objets autorisés.

Pour partir d’un état courant, lisez d’abord la révision du tableau, puis transmettez-la comme `after=<révision>`. Sans paramètre, la borne est la révision à l’émission du jeton. Pour un jeton émis avant l’ajout du flux, la borne est la révision au déploiement. Une demande antérieure à cette borne reçoit `409 board_change_feed_reset_required`. Relisez alors l’état courant pour établir un nouveau point de départ.

Une page contient `afterRevision`, `throughRevision`, `changes` et `nextCursor`. Les entrées sont dans l’ordre croissant des révisions et la page contient au plus 50 opérations. Renvoyez `nextCursor` dans le seul paramètre `cursor` jusqu’à ce qu’il vaille `null`. Le curseur reste lié au jeton et fixe `throughRevision` à la valeur de la première page. Après la dernière page, utilisez cette borne comme `after` pour le prochain passage. Enregistrez le point de reprise après traitement de la page pour pouvoir dédupliquer par révision si une réponse est rejouée.

Les droits, la classification, l’expiration et le retrait du jeton sont revérifiés à chaque page. Après restauration d’une sauvegarde susceptible d’avoir ramené le tableau à une ancienne révision, relisez son état et établissez un nouveau point de départ.

## Reprendre la lecture de l’audit d’une organisation

Le candidat R4 propose `GET /api/organizations/{orgId}/audit/changes`. Les essais locaux couvrent le rejeu, la rétention, les droits et la reprise depuis T269. [Vérification du journal](../interne/journal-des-essais.md#reprise-de-la-lecture-du-journal)

Utilisez une session de propriétaire active, son en-tête unique `X-Canevif-Account` égal à l’identifiant du compte connecté et, lorsque l’organisation l’exige, une preuve SSO fraîche. Le service vérifie ces droits à chaque ouverture et chaque page. Les réponses privées portent `Cache-Control: no-store`.

| Requête | Résultat |
| --- | --- |
| Sans paramètre | `start` et `through`, les UUID des événements conservés le plus ancien et le plus récent. Si le journal est vide, les deux valeurs sont nulles. |
| Avec seulement `after` | L’UUID `after` fourni et `through`, la borne haute actuelle. |
| Avec `start` ou `after`, puis `through` | `events` dans l’ordre d’écriture, `through` et `nextAfter`. `start` et `through` sont inclusifs. `after` est exclusif. `limit` fixe la taille de 1 à 100 événements, avec 50 par défaut. |

Renvoyez `nextAfter` dans `after` avec le même `through` jusqu’à ce que `nextAfter` soit nul. Gardez le dernier UUID avec les données que vous avez confirmées et dédupliquez par organisation et UUID. Une requête identique donne les mêmes événements tant que ses repères restent conservés. Lorsque la page finale est traitée, ouvrez une autre fenêtre avec le dernier UUID confirmé.

Un repère indisponible produit `409 audit_checkpoint_changed`. Conservez le point d’arrêt et signalez une lacune possible avant d’ouvrir explicitement une fenêtre sur le journal actuel. Le journal conserve par organisation les 10 000 dernières actions de chaque sorte : administration, partage, classification, contenus. Cette lecture suivie commence là où les quatre sont complètes : une première lecture peut donc omettre des actions d’administration plus anciennes, encore présentes à l’écran et dans l’export CSV. Depuis la 1.0.7, `classification.lifted` accompagne `board.restriction.lifted` et, s’il y a lieu, `board.moved_out` : `restrictions` (`copy`, `ai`, `visitors`), ou `automatic` quand l’analyse avait posé un niveau que ce lecteur ne peut pas connaître ; sur un départ, `at` et `actorId`. Les filtres de la liste d’audit s’utilisent sur la route historique et sur son export CSV. Le contrat porte sur une lecture nominative par le propriétaire. Une collecte de service et la destination SIEM relèvent d’un lot ultérieur.

## Lire un tableau depuis un client MCP local

Configurez votre client MCP pour lancer `node` avec le chemin du script `scripts/canevif-mcp.mjs` en argument. Le script utilise le transport `stdio` du protocole MCP 2025‑11‑25. Transmettez les variables suivantes dans l’environnement du processus.

| Variable | Valeur |
| --- | --- |
| `NODE_EXTRA_CA_CERTS` | Avec le certificat fabriqué par Canevif, que Node ne connaît pas : le chemin de ce certificat, exporté depuis le navigateur. Sans lui, « La lecture Canevif a échoué ou a expiré. » |
| `CANEVIF_MCP_ORIGIN` | L’origine HTTPS Canevif sans chemin. Pour une instance locale, utilisez l’adresse HTTP de boucle locale `127.0.0.1` ou `[::1]` avec son port. |
| `CANEVIF_MCP_BOARD_ID` | L’identifiant du tableau autorisé à la création du jeton. |
| `CANEVIF_MCP_READ_TOKEN` | Le jeton de lecture injecté depuis votre gestionnaire de secrets. |
| `CANEVIF_MCP_TEXT` | `1` pour autoriser les extraits textuels. Par défaut, la liste donne les types, la géométrie et les identifiants. |

`board_read` lit le nom et la révision du tableau. `board_list_items` lit une page et accepte `cursor`. `board_list_changes` accepte `after` ou `cursor` et renvoie la même fenêtre que le flux REST. Avec l’option de texte, la passerelle renvoie la description du tableau et jusqu’à 240 caractères par libellé d’objet simple. Les cellules de grille et les représentations internes des documents, blocs de code et graphiques restent hors des extraits.

Chaque appel relit l’API Canevif avec le même jeton. Le retrait du jeton et les restrictions de classification ou de SSO s’appliquent aux lectures suivantes. Le délai HTTP par appel est de cinq secondes, avec deux lectures simultanées au plus. Si le client cesse de lire les réponses, la passerelle se ferme après deux secondes de blocage. Les outils MCP lisent uniquement ce tableau et utilisent les mêmes curseurs que l’API. Le client qui lance le processus reçoit les résultats et peut les transmettre selon sa propre configuration. Autorisez les extraits seulement pour un client et un fournisseur approuvés pour ces données.

## Création de notes par un script

Sur un tableau personnel, le propriétaire peut ouvrir **Jetons de création de notes** si l’installation a activé cette fonction. Le jeton autorise une heure d’écriture sur ce tableau. La liste donne le nom et l’expiration et permet la révocation immédiate. Gardez le secret dans le gestionnaire de secrets du script.

Envoyez `POST /api/v1/boards/{id}/sticky-notes` avec `Authorization: Bearer <jeton>`, `Content-Type: application/json` et un `Idempotency-Key` distinct de type UUID v4 pour chaque note. Le corps contient `text`, `x` et `y`. Le texte brut peut contenir jusqu’à 2 000 caractères. La requête crée une note jaune de taille standard à la position donnée. L’historique attribue la publication au propriétaire qui a délégué l’accès.

La première réponse `201` contient `objectId` et `revision`. Réutilisez la même clé et les mêmes valeurs après une réponse perdue. Un rejeu renvoie le reçu d’origine avec `200`. Une demande différente sous la même clé renvoie `409`. Le reçu confirme l’écriture initiale même si un membre a modifié ou retiré la note depuis.

Chaque tableau peut avoir quatre jetons actifs. Un jeton peut créer 200 notes au total et effectuer douze tentatives par minute. Après `429`, respectez `Retry-After`. Une collecte privée active suspend les nouvelles créations. Un transfert de propriété, un archivage ou un placement dans une organisation révoque les jetons. La lecture utilise son propre jeton.

### Mettre à jour et retirer les notes du même jeton

À l’émission, choisissez **Ajouter et gérer les notes du jeton** pour autoriser la lecture, la modification du texte et la suppression des notes produites avec ce jeton. L’autorisation **Ajouter des notes** est proposée par défaut. Les jetons de gestion utilisent un format distinct. Un serveur antérieur peut continuer à traiter les jetons de création déjà délivrés.

La route de chaque note est `/api/v1/boards/{id}/sticky-notes/{objectId}`. Un `GET` renvoie son texte et une empreinte dans l’en-tête `ETag`. Pour modifier la note, envoyez `PATCH` avec un corps JSON contenant `text`. Pour la remettre à la corbeille du tableau, utilisez `DELETE`. Les deux méthodes exigent une clé `Idempotency-Key` distincte et l’empreinte de la note dans `If-Match`. Une demande réussie renvoie l’identifiant et la révision durable. Le `PATCH` renvoie aussi la nouvelle empreinte.

Si l’état courant de la note diffère de la version lue, le serveur répond `412`. Récupérez son état courant et comparez la contribution avant de préparer une nouvelle demande. Une note restaurée possède une nouvelle identité de création. Un jeton de gestion peut effectuer jusqu’à 400 modifications et suppressions au total. Les lectures, créations et modifications partagent la limite de tentatives par minute.

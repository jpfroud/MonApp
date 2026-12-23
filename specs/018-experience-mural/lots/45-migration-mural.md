# Lot 45 · Venir de Mural avec ses tableaux

**But.** Une personne, ou toute une organisation, retrouve ses tableaux Mural dans Canevif sans les refaire. Demande du propriétaire, 23 décembre 2026 : « ajouter aussi au lot de fin l’outillage nécessaire pour éventuellement migrer de Mural vers cet outil. Soit directement en masse depuis la base de données, soit en faisant des imports en lisant l’API si c’est possible, etc., pour faciliter le travail aux anciens utilisateurs de Mural. » Tâche T60. Dernier lot fonctionnel, avant la clôture (12) : il a besoin de tous les types d’objets.

## Ce que dit la documentation publique

Relue le 23 décembre 2026, pages datées du 29 mai 2026. Aucune demande n’a été envoyée à l’API. Sources : [contenu d’un tableau](https://developers.mural.co/public/reference/getmuralwidgets), [post-it](https://developers.mural.co/public/reference/createstickynote), [forme](https://developers.mural.co/public/reference/createshapewidget), [texte](https://developers.mural.co/public/reference/createtextbox), [image](https://developers.mural.co/public/reference/createimage), [connexion](https://developers.mural.co/public/docs/oauth), [débit](https://developers.mural.co/public/docs/rate-limiting), [rapport des tableaux](https://developers.mural.co/enterprise/docs/about-the-murals-report-api), [export PDF](https://developers.mural.co/enterprise/docs/export-endpoint).

### Qui peut lire quoi

| Accès | Ce qu’il donne | Ce qu’il ne donne pas |
|---|---|---|
| API publique, au nom d’une personne (OAuth, portées `workspaces`, `rooms`, `murals`, `users:read`) | Contenu modifiable. La liste d’un espace rend les tableaux dont la personne est **propriétaire ou membre** | Aucun droit particulier d’un administrateur n’est décrit. La documentation ne dit pas non plus qu’il est refusé : à confirmer |
| API Entreprise, clé d’administrateur | Liste de **tous** les tableaux avec l’adresse du propriétaire ; export PDF, 1 000 tableaux par demande, disponible 60 jours | Aucun contenu modifiable |

Un administrateur ne peut donc pas compter sur une copie modifiable des tableaux dont il n’est pas membre. L’outil lui en donne la liste, avec leur propriétaire (`unreachable` dans `export.json`). Deux issues : le propriétaire lance l’outil lui-même, ou il ajoute l’administrateur au tableau. À défaut, le PDF sert d’archive.

Débit : 25 demandes par seconde et par personne, 10 000 par minute et par application, 20 par seconde pour l’export Entreprise ; au-delà, réponse 429 avec `X-RateLimit-Reset`. L’accès OAuth expire après 15 minutes et se renouvelle.

### Correspondance

| Mural | Devient dans Canevif | Perdu ou simplifié |
|---|---|---|
| `sticky note` | Post-it : place, taille, couleur, texte enrichi, listes, étiquettes, lien, inclinaison ; `circle` devient rond | Police, bordure |
| `text` | Texte, même mise en forme | Police, fond, largeur automatique |
| « Titre » | Aucun type à part dans l’API : c’est un `text` | |
| `shape` (69 formes) | Forme identique pour les formes courantes, avec couleurs, contour et texte | Les autres deviennent une forme proche, signalée ; contour pointillé plein |
| `arrow` | Liaison attachée à ses deux objets, ou flèche libre : tracé, pointes, couleur, motif, libellé | Coudes intermédiaires ; plusieurs libellés réunis |
| `area` | Zone, zones imbriquées, titre, couleurs, contour | Rangement automatique ; contenu au-delà de 600 objets sorti de la zone, à la même place |
| `image` | Image, texte alternatif, lien, légende en texte | Sans fichier : cadre à sa place. 300 images au plus par tableau |
| `icon` | Cadre qui porte son nom | Dessin |
| `file` | Cadre qui porte son nom | Fichier et lien, qui pourrait ouvrir son contenu |
| `comment` | Post-it dans une zone « Repris de Mural », à droite : personnes, réponses, « résolu » | Place, fil de commentaires, notifications |
| Votes | Résultats, au même endroit | Qui a voté : non fourni |
| Étiquettes | Étiquettes du tableau et leur couleur | Au-delà de 32 caractères : raccourcies |
| Verrou | Verrou | Verrou réservé à l’animateur : verrou ordinaire |
| Ordre | Plans, une zone avant son contenu | |
| Personnes | Lues par tableau, avec le propriétaire (`users`), pour l’import en masse | Auteurs et dates des objets |
| Tableau (grille) | Rien : la documentation n’en décrit pas le type | Signalé « type inconnu » |
| Dessin | Rien : « Does not currently include drawings » | Rappelé dans chaque compte rendu |
| Élément `invisible` ou `hidden`, contenu d’une zone cachée, commentaire attaché | Rien, pour ne pas montrer ce qui était caché | Signalé, sans son texte |

### À confirmer au premier essai réel

- Points d’une liaison : comptés depuis l’élément (choix actuel) ou depuis le tableau ?
- `x`, `y` : coin haut gauche (choix actuel) ou centre ? Sens de `rotation` ? Unité de `fontSize` ?
- `tags` d’un post-it : identifiants (choix actuel) ou textes ? Sens exact de `invisible` et `hidden` : écarter ces éléments est un choix de prudence.
- `text` d’un élément texte : la réponse contient-elle des balises, comme à sa création ?
- Type et contenu d’une grille ; schéma complet de la liste des types, lu par résumé seulement.
- Adresses des images : une redirection est refusée aujourd’hui ; domaine utilisé ; durée de validité.
- `mask` d’une image recadrée : unité et origine. Un `parentId` qui désigne un élément absent fait écarter l’élément, par prudence : à revoir s’il est courant.
- `X-RateLimit-Reset` : secondes ou millisecondes (les deux sont lues) ; le renouvellement change-t-il le `refresh_token` ?

## À faire

1. **Relire la documentation** et noter, type par type, ce que l’API donne : post-it, texte, titre, forme, connecteur, zone, image, icône, tableau, fichier, commentaire, étiquette, vote, verrou, ordre, personnes. Une colonne « devient dans Canevif », une colonne « perdu ».
2. **Convertisseur** : une réponse de l’API devient un tableau Canevif modifiable, par le chemin d’import existant (`server/board-batch-import-*.mjs`), avec positions, tailles, couleurs, zones et liens. Compte rendu lisible : importé, simplifié, perdu, avec l’endroit.
3. **Outil d’extraction en masse**, à part de l’application : liste, télécharge les tableaux et leurs images dans un dossier, reprend après une coupure, respecte les limites de débit, ne télécharge que ce qui a changé. L’administrateur le lance chez lui avec son propre accès ; ni mot de passe ni jeton dans les fichiers produits, le journal ou Canevif.
4. **Import en masse** dans Canevif : espaces et salons recréés, propriétaire retrouvé par son adresse, tableaux sans propriétaire connu rangés à part ; essai à blanc avec bilan, relance sans doublon, annulation. Aucun droit accordé à une personne qui n’a pas de compte.
5. **Pour une personne seule** : « Importer depuis Mural » à l’accueil. Commencer par le dossier produit par l’outil et par le collage ou le PDF ; une connexion directe à son compte Mural seulement si elle est simple, et livrée éteinte.
6. **Guide** : pour l’administrateur et pour l’utilisateur, avec ce qui ne passera pas.

## Garde-fous

**Ne jamais se connecter à Mural, ni appeler son API**, même avec un compte d’essai : article 2.5 de ses conditions, rappelé dans [`reference-mural.md`](../reference-mural.md). Développer contre des réponses inventées, conformes à la documentation publique, et un faux serveur local. Le premier essai réel appartient au propriétaire, avec son accès et après lecture des conditions de Mural par son organisation : l’écrire dans le guide. Aucune donnée réelle dans le dépôt. Tout fichier importé est une donnée non fiable : tailles, types, adresses d’images et contenu vérifiés par le serveur. Relecture par `enterprise-security-reviewer`.

## Décisions prises en autonomie

- **Un dossier entre les deux.** L’outil écrit un dossier, Canevif le lit. Autre option : Canevif interroge Mural. Raison : aucun accès à Mural n’entre dans Canevif, et l’organisation peut vérifier avant d’importer. Retour : ajouter une connexion directe sans toucher au convertisseur.
- **La conversion donne une archive native** (`canevif-board`, version 2), importée par le chemin existant, plutôt qu’un import par lot qui ne garde ni mise en forme ni étiquettes. Le serveur revérifie tout.
- **Commentaires et votes en post-it à droite du tableau**, plutôt que de vrais fils : un fil aurait un auteur sans compte Canevif. Retour : changer la seule étape 5 de `convert.mjs`.
- **L’outil exige `--conditions-lues`** et n’accepte que l’adresse de Mural ou celle de cette machine.
- **Accès en mémoire seulement** : une relance redemande la connexion, l’avancement est gardé.
- **Aucun changement du schéma SQLite.** `board_import_requests` suffit à une relance sans doublon : l’identifiant du reçu vient de l’espace et du tableau Mural, son empreinte porte le passage et la version.
- **Import en masse réservé au propriétaire de l’espace**, pas aux administrateurs : il crée des tableaux au nom d’autrui. Retour : `requireOwner` dans `bulk-import.mjs`.
- **Un tableau revient seulement à un membre actif de l’espace.** Sinon il va à l’importateur, dans un salon à part. Personne n’est invité.
- **Un tableau modifié dans Mural après son import est signalé, jamais remplacé** : le remplacer effacerait le travail fait ici.
- **L’annulation archive**, et seulement ce que personne n’a utilisé. Toute table liée au tableau compte comme un usage, sauf une liste fermée. Une table future retient donc le tableau par défaut.
- **Un tableau annulé peut revenir de Mural.** Réimporter puis restaurer l’ancien donne deux tableaux, par deux gestes volontaires.
- **Personne seule : le même dossier**, sans connexion directe à Mural, qui demanderait un secret d’application côté serveur.

## Résultat

### Première session

Étapes 1 à 3, 23 décembre 2026.

- `server/mural/convert.mjs` et `html-text.mjs` : conversion pure et compte rendu (importé, simplifié, perdu, avec la place).
- `tools/mural-export/` : `client.mjs` (débit, reprises, images), `oauth.mjs`, `export.mjs` (dossier), `index.mjs` (commande). Hors de l’image Docker.
- Essais : `tests/product/mural-convert.test.mjs` et `mural-export.test.mjs`, contre un faux serveur local.

- Relecture par `enterprise-security-reviewer` : un point bloquant (contenu d’une zone cachée repris visible) et cinq importants (élément `hidden`, image qui arrêtait l’export, tableau incomplet jamais repris, champs non filtrés, valeurs qui faisaient refuser le tableau), tous corrigés avec leur essai. Mineurs corrigés aussi, sauf un : une adresse d’image dont le domaine public désignerait une machine interne reste possible, en HTTPS et sans l’accès ; fermé par la seconde session.

- Contrôles : `pnpm check`, `pnpm build`, suite produit sur l’arbre fusionné (2 883 essais : 2 818 réussis, 64 ignorés, 1 échec, l’essai de durée de ce lot, corrigé puis rejoué seul). Aucun essai navigateur : aucun écran n’a changé. Aucun essai contre le vrai Mural.

Limites connues : un tableau dont une image est durablement refusée est relu à chaque passage ; l’outil relit un tableau modifié en entier.

### Seconde session

- **Corrections relues, point ouvert de TM-066 fermé** (menace renumérotée TM-068, un autre lot ayant pris le même numéro). L’adresse d’une image est résolue, vérifiée puis imposée à la connexion (`public-image.mjs`) : une machine interne n’est jamais jointe, même par un domaine public. La relecture a aussi trouvé un masquage incomplet et une image refusée qui arrêtait l’export : corrigés.
- **Import en masse** : `server/mural/bulk-import.mjs`, routes `mural-import/{plan,boards,undo}`, écran « Administration › Venir de Mural » (`src/mural-import/`). Essai à blanc, propriétaires retrouvés, inconnus à part, relance sans doublon, annulation.
- **Personne seule** : accueil, « Importer », « Depuis Mural », avec compte rendu.
- **Guide** : [`migration-mural.md`](../../../docs/operations/migration-mural.md), et la rubrique « Importer » de l’aide.
- **Relecture de l’import en masse** par `enterprise-security-reviewer` : un bloquant (l’annulation pouvait effacer un vote ou une note privée) et trois importants (libellé d’une liaison vers un élément caché, reçu perdu après une annulation, membre d’un salon remplacé à nombre égal), corrigés avec leur essai. Ces dernières corrections n’ont pas été relues une nouvelle fois.

Limites : aucun essai contre le vrai Mural. Derrière un proxy obligatoire, les images manquent. Le dossier garde le texte des éléments cachés. Une image aux dimensions énormes peut ralentir le navigateur. **Firefox et Axe** : sur l’écran d’administration, les règles ARIA d’Axe font tomber le processus de Firefox, toujours à la même adresse de `libxul`. La cause est inconnue ; une page minimale avec le même champ ne le reproduit pas, et l’écran reste stable sans Axe. Axe y est donc joué sous Chromium et WebKit seulement, le parcours complet sous les trois moteurs.

## Reprise

Lot terminé. Idées non faites : icônes vers la bibliothèque de Canevif, fichiers en pièces jointes, demande des PDF par l’API Entreprise.

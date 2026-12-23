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
| `image` | Image, texte alternatif, lien, légende en texte | Sans fichier : cadre à sa place. Recadrage : à faire avant la conversion |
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
- **Aucun changement du schéma SQLite.** `board_import_requests` suffit à une relance sans doublon.

## Résultat

Étapes 1 à 3, 23 décembre 2026.

- `server/mural/convert.mjs` et `html-text.mjs` : conversion pure et compte rendu (importé, simplifié, perdu, avec la place). Rien n’est encore branché dans l’application.
- `tools/mural-export/` : `client.mjs` (débit, reprises, images), `oauth.mjs`, `export.mjs` (dossier), `index.mjs` (commande). Hors de l’image Docker.
- Essais : `tests/product/mural-convert.test.mjs` et `mural-export.test.mjs`, contre un faux serveur local.

- Relecture par `enterprise-security-reviewer` : un point bloquant (contenu d’une zone cachée repris visible) et cinq importants (élément `hidden`, image qui arrêtait l’export, tableau incomplet jamais repris, champs non filtrés, valeurs qui faisaient refuser le tableau), tous corrigés avec leur essai. Mineurs corrigés aussi, sauf un : une adresse d’image dont le domaine public désignerait une machine interne reste possible, en HTTPS et sans l’accès ; à limiter aux domaines de Mural après le premier essai réel. Les corrections n’ont pas été relues une seconde fois.

- Contrôles : `pnpm check`, `pnpm build`, suite produit sur l’arbre fusionné (2 883 essais : 2 818 réussis, 64 ignorés, 1 échec, l’essai de durée de ce lot, corrigé puis rejoué seul). Aucun essai navigateur : aucun écran n’a changé. Aucun essai contre le vrai Mural.

Limites connues : un tableau dont une image est durablement refusée est relu à chaque passage ; l’outil relit un tableau modifié en entier.

## Reprise

Reste : étapes 4, 5 et 6. Rien à appliquer, tout est poussé.

1. **Import en masse** (étape 4). Lire le dossier dans le navigateur, depuis l’administration d’un espace (`src/admin/`), convertir, réduire les images avec `imageFromFile` (`src/board-files.ts`, 750 000 caractères par image) et recadrer selon `mask` (`encodeImageCrop`) ; passer `{ url, cropped: true }` à `convertMural`. Garder une scène sous 6 Mio : au-delà de 8 Mio un tableau ne s’ouvre plus.
2. **Serveur** : une route par tableau, réservée au propriétaire de l’espace (`requireOrganizationOwnerWithSso`, en-tête `X-MonApp-Account`). Chercher le propriétaire par son adresse **parmi les membres de l’espace seulement** ; sinon, tableau rangé dans un salon à part, au nom de la personne qui importe. Reçu dans `board_import_requests` avec un identifiant tiré de celui du tableau Mural ; `importBoard` relit ce reçu par `requireBoard`, qui échoue si le propriétaire est quelqu’un d’autre : prévoir une lecture dédiée.
3. **Essai à blanc** : propriétaires trouvés et inconnus, salons à créer, déjà importés, modifiés depuis, trop grands. **Annulation** : seulement les tableaux de ce passage que personne n’a modifiés.
4. **Personne seule** (étape 5) : la même lecture de dossier à l’accueil, par `/api/boards/import`.
5. **Guide** administrateur et utilisateur, avec « Qui peut lire quoi » et la correspondance ci-dessus.
6. Idées non faites : icônes vers la bibliothèque de Canevif, fichiers en pièces jointes, demande des PDF par l’API Entreprise.

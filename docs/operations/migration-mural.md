# Venir de Mural : guide

| Vous êtes… | Chemin | Il faut |
|---|---|---|
| **une personne, avec ses tableaux** | [Le PDF](#pour-soi-en-une-minute) | Être membre du tableau dans Mural |
| **une organisation entière** | [Le dossier d’extraction](#pour-toute-lorganisation) | Une application Mural, Node.js et un administrateur |

La structure d’un vrai export PDF a été relevée, mais sa conversion n’a pas encore été comparée à l’original. Le reste n’a été essayé qu’avec des PDF inventés et un faux serveur. **Le premier essai réel se fait sur deux ou trois tableaux sans enjeu**, et se compare à l’original.

## Pour soi, en une minute

1. Dans Mural, ouvrez le tableau. Cliquez sur la flèche à droite de son titre, puis **Download mural**. Choisissez **PDF file**, gardez **All content**, puis **Download**.
2. Dans Canevif, à l’accueil, cliquez sur **Venir de Mural** et déposez le fichier. Vous pouvez aussi le lâcher n’importe où sur la page.
3. Regardez l’aperçu, corrigez le nom, puis **Créer mon tableau**. Vous seul le voyez tant que vous ne le partagez pas.

| Modifiable | Simplifié | Manquant |
|---|---|---|
| Post-it, textes, formes, flèches, zones | Images et dessins non reconnus : une image à leur place. Police. Tracé des flèches coudées | Commentaires, votes, auteurs, étiquettes en tant que telles, historique |

- **Pas le droit d’exporter ?** D’après l’aide de Mural, seuls les membres du tableau le peuvent. Demandez le fichier à l’un d’eux.
- **Très grand tableau** : 10 000 objets et 6 Mio au plus une fois converti, 100 Mio pour le fichier. Au-delà, « Selection », dans la fenêtre d’export de Mural, découpe le tableau.
- **Copier-coller, CSV** : ils ne reprennent que les textes des post-it. Une archive ZIP n’est utile que si elle contient un PDF ou un CSV.
- **Confidentialité** : le fichier est lu sur votre appareil et Canevif ne parle jamais à Mural. Un PDF contient tout ce que le tableau montre, **même sous un autre objet**. Relisez avant de partager.
- **Le résultat déçoit ?** « Le résultat ne ressemble pas à l’original ? » enregistre un diagnostic : des nombres sur la structure du fichier, sans texte, image ni nom. Relisez-le, puis joignez-le à un signalement. N’envoyez pas le PDF.

## Pour toute l’organisation

### Avant tout : les conditions de Mural

L’organisation lit ses conditions et son contrat avec Mural avant de lancer l’outil, puis décide. À vérifier au moins :

- l’usage de l’API pour copier ses propres tableaux est permis, y compris pour les importer dans un autre outil ; lire en particulier l’article 2.5 ;
- la création d’une application dans Mural et la clé Entreprise sont permises par l’administrateur de l’organisation ;
- les personnes dont les textes, noms et adresses seront copiés en sont informées si vos règles l’exigent.

L’option `--conditions-lues` atteste cette lecture. Ne l’ajoutez pas sans l’avoir faite. Canevif ne se connecte jamais à Mural : seul l’outil le fait, sur votre machine, avec votre accès.

### Qui peut lire quoi

L’outil lit les tableaux dont **la personne qui le lance** est propriétaire ou membre. Mural ne décrit aucun droit de plus pour un administrateur. Avec une clé Entreprise, l’outil compte en plus les tableaux qu’il n’a pas pu lire et note leur propriétaire dans `export.json`.

Pour ces tableaux :

1. leur propriétaire lance l’outil lui-même, puis importe son dossier ;
2. ou il ajoute à son tableau la personne qui lance l’outil ;
3. ou l’export PDF de Mural sert d’archive.

Un tableau dont plus personne n’est membre ne peut être repris que par cette dernière voie.

### 1. Extraire

Il faut Node.js 24 et une copie du dépôt, sur un poste de confiance.

1. Dans Mural, créez une application avec l’adresse de retour `http://localhost:8717/retour` et la lecture seule des espaces, salons, tableaux et de votre identité.
2. Placez son identifiant et son secret dans les variables `MURAL_CLIENT_ID` et `MURAL_CLIENT_SECRET`, sans les écrire dans un fichier partagé. `MURAL_ENTERPRISE_KEY` est facultative.
3. Lancez l’outil, puis ouvrez l’adresse qu’il affiche :

```sh
node tools/mural-export/index.mjs --dossier ~/export-mural --conditions-lues
```

`--espace <identifiant>` limite l’export à un espace Mural. Relancer avec le même dossier reprend où l’outil s’est arrêté et ne relit que ce qui a changé.

**Proxy obligatoire.** Mettre `NODE_USE_ENV_PROXY=1` et `HTTPS_PROXY` avant la commande, sinon la connexion à Mural échoue.

**Réseau.** Les images sont demandées directement à leur adresse, sans proxy ni redirection, et jamais à une machine interne. Derrière un proxy obligatoire, elles manquent : un cadre marque leur place.

**Le dossier est confidentiel.** Il contient les textes, les images, les noms et les adresses, et aussi **le texte des éléments cachés dans Mural**, que Canevif n’importe pas. Aucun jeton n’y est écrit. Gardez-le sur un disque chiffré, ne l’envoyez pas par courriel et supprimez-le une fois l’import vérifié. Les comptes rendus téléchargés citent eux aussi des textes.

### 2. Importer pour toute l’organisation

Réservé au propriétaire de l’espace : **Administration › Venir de Mural**.

1. Invitez d’abord les personnes dans l’espace, avec la même adresse que dans Mural. Un tableau ne revient qu’à une personne déjà membre : l’import ne crée ni compte, ni invitation, ni accès.
2. Choisissez le dossier. **L’essai à blanc n’écrit rien.** Il montre les tableaux à importer, déjà importés ou impossibles à reprendre, les propriétaires trouvés ou inconnus, et les salons prévus.
3. Choisissez le salon de chaque groupe. Un salon qui a déjà des membres leur montrera les tableaux : l’écran le dit.
4. Importez. Gardez la page ouverte ; « Arrêter » agit entre deux tableaux.

**Propriétaires inconnus.** Leurs tableaux vont dans le salon « Mural · propriétaire inconnu », au nom de la personne qui importe. Elle peut ensuite les transmettre.

**Partage à refaire.** Seul le propriétaire du tableau et les membres du salon choisi y ont accès. Les autres personnes de Mural ne sont pas réinvitées.

**Limites d’un espace.** 200 tableaux actifs, 20 salons, 100 tableaux par salon. Au-delà, répartissez l’import entre plusieurs espaces.

**Relancer.** Un tableau déjà importé n’est jamais recréé, même s’il a changé dans Mural : l’essai à blanc le signale. Pour reprendre la version récente, annulez ou archivez l’ancienne.

**Annuler.** « Imports précédents » archive les tableaux d’un import que personne n’a utilisés. Un tableau modifié, partagé, commenté, mis en favori ou ayant servi à un vote ou à une activité reste en place. Leur propriétaire peut restaurer un tableau archivé pendant 90 jours. Si vous réimportez après une annulation puis restaurez l’ancien tableau, vous aurez les deux.

### 3. Importer un dossier pour soi

À l’accueil, **Venir de Mural › Autres façons de faire › Importer ce dossier**. Choisissez le dossier, puis les tableaux. Ils sont créés à votre nom, sans accès pour personne d’autre. Un tableau déjà repris est signalé ; « Nouvelle copie » en crée un second exprès.

Sans dossier : [le PDF](#pour-soi-en-une-minute).

### Ce qui passe et ce qui ne passe pas

| Repris et modifiable | Simplifié | Non repris |
|---|---|---|
| Post-it, textes et leur mise en forme | Police, bordure des post-it | Dessins à main levée : Mural ne les fournit pas |
| Formes courantes | Formes rares, remplacées par une forme proche | Grilles : leur contenu n’est pas documenté |
| Liaisons et leur libellé | Coudes ; libellés multiples réunis | Éléments cachés dans Mural, et ce qui en dépend |
| Zones et leur contenu | Rangement automatique des zones | Contenu des fichiers joints : un cadre porte leur nom |
| Images, 300 au plus par tableau | Images réduites | Dessin des icônes : un cadre porte leur nom |
| Étiquettes, liens, verrous | Commentaires et résultats de vote, en post-it à droite du tableau | Qui a voté, qui a créé quoi et quand, l’historique |

Chaque import donne un compte rendu avec la place de chaque perte. Un tableau de plus de 6 Mio une fois converti est refusé : scindez-le dans Mural.

### Contrôle après le premier essai réel

Ouvrez le tableau à côté de l’original et vérifiez : la place et l’inclinaison des objets, les extrémités des flèches, la taille des textes, les étiquettes, le recadrage des images, et surtout **qu’aucun élément caché n’apparaît**. La liste des points que la documentation de Mural laisse ouverts est dans la [fiche du lot](../../specs/018-experience-mural/lots/45-migration-mural.md), « À confirmer au premier essai réel ». Au moindre doute, annulez l’import et gardez le dossier jusqu’à la correction.

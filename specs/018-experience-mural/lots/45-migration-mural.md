# Lot 45 · Venir de Mural avec ses tableaux

**But.** Une personne, ou toute une organisation, retrouve ses tableaux Mural dans Canevif sans les refaire. Demande du propriétaire, 23 décembre 2026 : « ajouter aussi au lot de fin l’outillage nécessaire pour éventuellement migrer de Mural vers cet outil. Soit directement en masse depuis la base de données, soit en faisant des imports en lisant l’API si c’est possible, etc., pour faciliter le travail aux anciens utilisateurs de Mural. » Tâche T60. Dernier lot fonctionnel, avant la clôture (12) : il a besoin de tous les types d’objets.

## Ce que dit la documentation publique, lue le 23 décembre par recherche, à relire en détail

- **Pas d’accès à la base de Mural** : c’est un service hébergé, rien de public n’en propose une copie. La voie de masse est l’API.
- **API publique** : tableaux d’un espace (`getworkspacemurals`) et d’un salon (`getroommurals`), contenu d’un tableau ([`getmuralwidgets`](https://developers.mural.co/public/reference/getmuralwidgets), portée `murals:read`). **Les dessins à main levée n’y sont pas.** La liste d’un espace ne rend que les tableaux dont la personne connectée est propriétaire ou membre.
- **API Entreprise** : une clé d’administrateur liste tous les tableaux ([rapport](https://developers.mural.co/enterprise/docs/about-the-murals-report-api)) ; l’[export](https://developers.mural.co/enterprise/docs/export-endpoint) rend des PDF, avec informations, personnes et journal en option, 1 000 tableaux par demande. Un PDF n’est pas modifiable : c’est une archive et un secours pour les dessins.
- Limites de débit : non trouvées.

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

## Reste à faire

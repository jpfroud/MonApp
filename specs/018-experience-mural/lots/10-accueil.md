# Lot 10 · Accueil

**But.** [Référence, section 12](../reference-mural.md#12-accueil). Tâche T20. C’est le premier écran que voit le propriétaire.

- Barre du haut avec recherche centrale, aide, notifications, compte. Colonne de gauche : nouveau tableau, accueil, récents, favoris, espace, tableaux, salons.
- Tuiles avec aperçu, titre, dernier auteur et date ; menu ⋮ complet. Salons avec filtres. Création par nom et emplacement.
- Le menu du titre d’un tableau gagne « Nouveau tableau ».
- Les modèles sont hors périmètre. Aucune fonction existante de l’accueil ne disparaît.
- L’accueil est `BoardLibrary` dans `src/App.tsx`, hors de `BoardEditor`. En sortir les composants dans `src/home/` : ce lot peut alors avancer en parallèle d’un lot du tableau.

**Résultat.** Livré le 22 décembre 2026.

- Barre du haut : recherche centrale (tableaux, salons, contenus, au clavier), aide, notifications, compte. À 390 px, la colonne s’ouvre par-dessus et l’aide passe dans « Mon compte ».
- Colonne : nouveau tableau et autres créations, accueil, récents, favoris, espace de travail, tableaux, salons, archives.
- Tuiles : image du contenu, titre, dernier auteur, date, salon. Menu ⋮ : ouvrir dans un onglet, favori, partager, copier le lien, informations, renommer, dupliquer, déplacer, archiver, selon les droits.
- Salons : page dédiée, filtres, création, accès et réglages. Création d’un tableau par nom et emplacement, aussi depuis le menu du titre d’un tableau.
- Relecture indépendante : 12 constats. Corrigés : auteur d’une note anonyme visible dans la liste, salon vide à tort après une recherche, réglages perdus après une panne, création non annulable, compte non vérifié avant d’enregistrer ou d’archiver, aide absente à 390 px, erreur périmée, retours du partage invisibles, emplacement changé en silence, aperçu jamais relu, tests manquants. Le poids des aperçus n’est corrigé qu’en partie (voir les écarts).

**Écarts.**

- Récents : gardés dans ce navigateur, par compte. Les partager entre appareils demande une donnée nouvelle.
- Salons : tous privés et sans favori dans le modèle actuel. Les filtres sont donc « Tous », « J’y crée », « Je consulte ».
- Menu ⋮ : pas de « Quitter le tableau », qui demande une commande de droits nouvelle ; pas de suppression définitive, seulement l’archivage réversible. Un tableau personnel ne se déplace pas vers un salon.
- Aperçus : le navigateur relit le tableau, deux à la fois, à l’approche de l’écran, et s’arrête à 4 Mo ou 1 200 objets. Le serveur prépare quand même la réponse entière ; une lecture allégée reste à faire.
- Pas de dernier auteur après un nouveau nom, un visiteur ou une manche anonyme.
- Les pages de l’accueil ne sont pas dans l’adresse. L’application n’a pas de thème sombre.

**Contrôles.** `pnpm check`, construction, suite produit : 1 975 tests, 1 917 réussis, 0 échec, 58 ignorés par leurs propres conditions. Parcours navigateur touchés par le lot rejoués avec Chromium, écrans vus à 1440 et 390 px avec 0, 3 et 50 tableaux. Suite navigateur complète, Firefox et WebKit non rejoués.

**Reste au lot 02.** Les parcours HTTPS se jouent ici avec un certificat jetable créé par `openssl`, sur le modèle de `tests/support/new-oidc-test-cert.ps1`, hors du dépôt. Deux échouent sur le tableau, pas sur l’accueil : `identity-invitation-oidc` cherche l’action « Grille », renommée « Tableau » ; `organization-visitor-policy` cherche la note dans `.outline-list`. `replication-exports` refuse encore tout bouton « Exporter », alors que c’est le titre d’un groupe du menu.

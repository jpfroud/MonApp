# Lot 96 · T116 : Tout ce qui entoure le tableau

**But.** Demande du propriétaire, 26 décembre 2026 : « Continue en autonomie cette nuit. Si tu n’as plus rien à faire, continue à chercher et corriger des défauts ». Comptes, accueil, administrations, notifications, IA, exploitation, avec le skill `qa`, des yeux et des captures. Rien n’est poussé avant le « Dégel » de la 1.0.1.

**État.** Replacé sur les lots 92 et 93 pour la 1.0.2. Tous les défauts ci-dessous sont déjà dans la 1.0.0.

## Conditions

Base PostgreSQL remplie de 5 000 comptes, 25 espaces et 6 000 tableaux, dont 2 000 pour une seule personne ; français et anglais ; 1440 et 390 px.

## Corrigé, du plus gênant au moins gênant

| Défaut | Cause | Essai |
|---|---|---|
| Session fermée ailleurs : l’accueil répétait « Connecte-toi pour continuer. Réessayer », sans issue | La liste des tableaux traitait un refus 401 comme une panne | `account-sessions.spec.mjs` |
| Administration générale : « Voir » et « Confier » semblaient sans effet en bas d’une longue liste | Le panneau s’ouvre au-dessus de la liste, hors de l’écran | `application-administration.spec.mjs` |
| Connexion d’organisation refusée : aucune trace de la cause | L’erreur était avalée. Le journal donne un code, sans nom, adresse ni jeton | `oidc-automatic.test.mjs` |
| Invitation créée dans un espace complet, puis refusée à la personne invitée | Le plafond n’était lu qu’à l’entrée | `organization-invites.test.mjs` |
| Réglage faux au démarrage : message noyé dans une trace ; `CANEVIF_VISITOR_LINKS=oui` ignoré en silence | Aucune lecture prévue pour la personne qui installe | `startup.test.mjs` |
| Disque plein : le journal disait seulement `ERR_SQLITE_ERROR` | Le code de PostgreSQL n’était pas écrit | `error-name.test.mjs` |
| « coeur » ne trouvait pas « cœur », ni l’inverse | Ligatures non prévues | `library-search.test.mjs`, `home-data.test.mjs` |
| Un nom long d’espace débordait de la colonne de l’accueil | Colonne de grille sans largeur minimale nulle | `home.spec.mjs` |
| « Suivants » laissait la page en bas de la nouvelle liste | Défilement gardé | `application-administration.spec.mjs` |
| Commentaire ouvert depuis la cloche, coupé en bas du volet | Défilement au plus près | `inbox.spec.mjs` |
| Initiales « Z� » pour un nom avec émoji | Un émoji coupé en deux | `home-data.test.mjs`, `home.spec.mjs` |
| Noms arabes ou hébreux coupés du mauvais côté | Sens d’écriture non déduit | `home.spec.mjs` |
| Salon dont on administre l’espace sans en être membre : « Ce salon est vide », même plein | L’absence de droit passait pour une absence de tableau | `home-rooms.spec.mjs` |
| Lien d’invitation rouvert par la personne déjà entrée : une erreur au lieu du tableau ou de l’espace | Le serveur efface l’invitation acceptée ; le navigateur retient maintenant où elle menait | `home-rooms.spec.mjs`, `invitation-after-sign-in.spec.mjs` |
| Membres d’un salon coupés à cinq, sans dire combien ils sont | Liste défilante sans nombre | `home-rooms.spec.mjs` |
| Page hors connexion en français seulement | Une seule langue | `installable-app.spec.mjs` |
| Quinze messages du serveur tutoyaient | Textes anciens | `langues` |

Vus à l’écran, sans essai propre : corbeille au lieu d’une boîte d’archives, titre collé dans les résultats vides, cadre du clavier qui barrait « Tableau actuel » dans l’historique, message technique du navigateur dans le journal d’audit et le classement du quiz.

## Regardé sans défaut trouvé

- Mot de passe, autres sessions, invitations fausses ou déjà utilisées, départ, archivage, tableau archivé ouvert par son adresse.
- IA imitée, douze pannes sur deux fonctions : refus 401, 413, 429 et 500, page HTML, réponse vide, absurde, géante, coupée ou muette. Chaque fois un message clair et un tableau intact.
- Base coupée puis rendue : pages « Hors ligne », reprise seule. Disque plein : la note écrite pendant la panne est enregistrée après.
- Sauvegarde et restauration réelles avec les scripts livrés : mêmes comptes, tableaux et objets ; archive abîmée ou base en service refusées sans rien changer.
- Publication et recherche d’un modèle, enregistrement dans la bibliothèque, tableau recréé depuis une version, dépôt de sept fichiers dont un vide, un trop gros et un interdit.
- Accessibilité automatique et parcours au clavier de neuf pages, aucun texte français resté en anglais, aucune adresse ni secret dans les journaux du serveur d’essai.

## Non corrigé

- Une invitation rouverte depuis un autre navigateur affiche encore l’erreur : le serveur ne garde pas l’invitation consommée.
- Page « Canevif est hors ligne » : « Réessayer » mène à l’accueil et perd une invitation portée par l’adresse.
- Plusieurs refus de démarrage restent en anglais, par exemple ceux des réglages OIDC et SCIM.
- Des espaces ordinaires avant « : » laissent parfois ce signe commencer une ligne ; les milliers s’écrivent « 2001 » dans la colonne.

## Pas essayé

Attribution d’un groupe d’annuaire à un salon et pose depuis la bibliothèque : non regardées, couvertes par `board-group-grants` et `content-library`. Vrai téléphone, lecteur d’écran, vrai fournisseur d’identité, vrai modèle d’IA.

## Contrôles

- `pnpm check` et `pnpm build` : réussis. Aucun secret trouvé.
- `account-sessions`, `home`, `inbox` et `application-administration` sous les trois moteurs, dernier état : 19 essais réussis par moteur.
- Quatorze autres fichiers de parcours voisins, Chromium seul : 49 essais réussis.
- Suite (salons, invitations, code de refus, page hors connexion) : parcours touchés sous les trois moteurs, réussis.
- Suite produit complète, rejouée après cette suite, avant l’intégration des lots 92 et 93 ; ensuite, neuf fichiers de parcours sous les trois moteurs, les nouveaux parcours des lots 92 et 93 sous Chromium et treize fichiers produit, réussis : 3 961 essais, 3 898 réussis, 58 ignorés, 5 écarts déjà connus du pont d’essai, aucun échec nouveau.

Relecture indépendante, orientée sécurité : rien de bloquant, un point important et sept mineurs, tous corrigés. Une seconde relecture couvre la suite : cinq points mineurs, corrigés. Le texte montré à un administrateur qui n’est pas propriétaire n’a pas d’essai propre. Une relecture humaine reste à faire.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Un interrupteur mal écrit est annoncé, sans arrêter le démarrage | Refuser de démarrer | Une installation qui marche ne doit pas s’arrêter à la mise à jour |
| Refus du fournisseur : la cause va au journal ; l’écran dit de contacter la personne qui gère Canevif, avec six signes tirés au sort qui retrouvent la ligne. Tranché par le pilotage | Écrire la cause à l’écran | Plus prudent. Les six signes passent par un témoin lu une fois, valable une minute |
| CSV du journal d’audit : identifiants seuls, comme avant. Tranché par le pilotage | Ajouter les noms | Aucune donnée personnelle de plus dans un fichier exporté |
| Une invitation déjà acceptée se reconnaît par la fin de son lien, gardée dans le navigateur | La garder au serveur | Le schéma est figé, et ce lien ne sert plus. Les droits restent vérifiés à l’ouverture |
| L’invitation est refusée dès que l’espace est plein | Avertir seulement | Le lien ne servirait à personne. Retour : retirer le contrôle dans `createInvite` |
| Un nom arabe ou hébreu s’aligne à droite dans sa tuile | Le garder à gauche | Son début reste lisible quand il est coupé |

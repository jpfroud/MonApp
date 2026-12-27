# Lot 96 · T118 : Tout ce qui entoure le tableau

**But.** Demande du propriétaire, 26 décembre 2026 : « Continue en autonomie cette nuit. Si tu n’as plus rien à faire, continue à chercher et corriger des défauts ». Comptes, accueil, administrations, notifications, IA, exploitation, avec le skill `qa`, des yeux et des captures. Rien n’est poussé avant le « Dégel » de la 1.0.1.

**État.** Fini en local, branche `lot-96-entourage`. Tous les défauts ci-dessous sont déjà dans la 1.0.0.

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
| Quinze messages du serveur tutoyaient | Textes anciens | `langues` |

Vus à l’écran, sans essai propre : corbeille au lieu d’une boîte d’archives, titre collé dans les résultats vides, cadre du clavier qui barrait « Tableau actuel » dans l’historique, message technique du navigateur dans le journal d’audit et le classement du quiz.

## Regardé sans défaut trouvé

- Mot de passe, autres sessions, invitations fausses ou déjà utilisées, départ, archivage, tableau archivé ouvert par son adresse.
- IA imitée, douze pannes sur deux fonctions : refus 401, 413, 429 et 500, page HTML, réponse vide, absurde, géante, coupée ou muette. Chaque fois un message clair et un tableau intact.
- Base coupée puis rendue : pages « Hors ligne », reprise seule. Disque plein : la note écrite pendant la panne est enregistrée après.
- Sauvegarde et restauration réelles avec les scripts livrés : mêmes comptes, tableaux et objets ; archive abîmée ou base en service refusées sans rien changer.
- Accessibilité automatique et parcours au clavier de neuf pages, aucun texte français resté en anglais, aucune adresse ni secret dans les journaux du serveur d’essai.

## Non corrigé

- Rouvrir un lien d’invitation déjà utilisé par soi-même affiche une erreur au lieu d’ouvrir le tableau : le serveur ne garde pas l’invitation consommée.
- Page « Canevif est hors ligne » : « Réessayer » mène à l’accueil et perd une invitation portée par l’adresse. En français seulement.
- L’écran d’une connexion d’organisation refusée ne dit pas la cause, même quand il suffit d’associer d’abord son compte.
- Le CSV du journal d’audit ne contient que des identifiants, sans nom de personne ni de salon.
- Plusieurs refus de démarrage restent en anglais, par exemple ceux des réglages OIDC et SCIM.
- Des espaces ordinaires avant « : » laissent parfois ce signe commencer une ligne ; les milliers s’écrivent « 2001 » dans la colonne.

## Pas essayé

Annuaire SCIM à l’écran, publication d’un modèle, bibliothèque de contenu, restauration d’une version jusqu’au bout, dépôt de vrais fichiers : couverts par les essais existants, non regardés ici. Vrai téléphone, lecteur d’écran, vrai fournisseur d’identité, vrai modèle d’IA.

## Contrôles

- `pnpm check` et `pnpm build` : réussis. Aucun secret trouvé.
- `account-sessions`, `home`, `inbox` et `application-administration` sous les trois moteurs, dernier état : 19 essais réussis par moteur.
- Quatorze autres fichiers de parcours voisins, Chromium seul : 49 essais réussis.
- Suite produit complète : 3 961 essais, 3 898 réussis, 58 ignorés, 5 écarts déjà connus du pont d’essai, aucun échec nouveau.

Relecture indépendante, orientée sécurité : rien de bloquant, un point important et sept mineurs, tous corrigés. Une relecture humaine reste à faire.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Un interrupteur mal écrit est annoncé, sans arrêter le démarrage | Refuser de démarrer | Une installation qui marche ne doit pas s’arrêter à la mise à jour |
| La cause d’un refus du fournisseur va au journal, pas à l’écran | L’écrire à l’écran | Elle ne sert qu’à l’exploitation, et l’écran resterait le même pour tous |
| L’invitation est refusée dès que l’espace est plein | Avertir seulement | Le lien ne servirait à personne. Retour : retirer le contrôle dans `createInvite` |
| Un nom arabe ou hébreu s’aligne à droite dans sa tuile | Le garder à gauche | Son début reste lisible quand il est coupé |

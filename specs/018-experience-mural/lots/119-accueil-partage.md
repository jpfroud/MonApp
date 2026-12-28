# Lot 119 · Accueil, espaces, partage, recherche, commentaires et suivi (T135)

Version visée : 1.0.5. Source : quatre enquêtes du 27 décembre 2026 sur `7ae1d12c` (K écarts avec Mural, D à plusieurs, C recherche et vue, H accessibilité et comptes). La fiche annoncée n’était pas sur la branche commune au départ du lot ; celle-ci la remplace et se réunit avec elle au besoin.

## Résultat : première tranche

| Numéro | Ce qui change |
|---|---|
| D12 | Les réponses d’un fil ont le même ordre partout, celui du serveur |
| D13 | Une réponse croisée avec la sienne paraît « non lue » |
| D14 | Une réponse écrite dans un fil résolu y affiche « Non lu » |
| D15 | « Activité » reste dépliée quand elle s’actualise |
| D16 | Une réponse reçue ne fait plus quitter le début d’un long fil |
| D17 | Au-delà de dix mentions d’une personne en dix minutes, le commentaire part, sans nouvel avis, et son auteur le lit |
| D18, D19 | « Non lu » et le nom d’un compte renommé suivent dans les pages ouvertes |
| D10 | Deux onglets du même compte : le message parle d’un autre onglet |
| D28 | La saisie retrouvée attend la fermeture de la fenêtre des textes rendus |
| D29 | « Répondre » ne se propose plus sur un fil entièrement supprimé |
| D39 | « Partager mon curseur » décoché tient par compte, dans ce navigateur et tous ses onglets |
| D9, D11 | La proposition de suivi s’efface quand on suit déjà ; le bandeau de suivi porte le nom à jour |
| K22 | « Rassembler » ne se refuse plus après « Demander à être suivi » |
| K37 | Au doigt, un avatar ouvre son menu au lieu de faire sauter la vue |
| A33, A34, C17 | Un seul pliage, `server/fold-text.mjs` : accents, œ, æ, apostrophes, espaces insécables, retours à la ligne |
| C18, C19 | Description, étiquettes et libellé de branche se cherchent dans tous les modes ; « Remplacer » ne compte plus ce qu’il ne réécrit pas |
| C20, C21, C22, K7, C58 | « Tout afficher » montre tout, y compris les étapes masquées ; réduire n’agrandit plus ; 100 % garde le centre de la vue |
| C23 | Ctrl et molette sur une barre ou un volet agrandit le tableau |
| K38 | Après un clic sur un filtre, les flèches passent d’un résultat à l’autre |
| H73 | Le propriétaire ou l’administrateur qui essaie son lien d’invitation ne le détruit plus |
| H74 | Créer un espace ou un salon une seconde fois après une réponse perdue ne crée rien en double |
| H45, H23, H53 | Nom du tableau ou de la page dans l’onglet ; menu d’une tuile qui défile ; adresse gardée à la création du compte |
| H99, en partie | Le bandeau d’échec ne suit plus d’une page à l’autre ; « Réessayer » ne refait pas encore le geste |

## Écarté

- D25 : non reproduit. La perte est réglée depuis le lot 102, et l’essai du message « gardée en brouillon » passe déjà sur le code d’avant ; la correction faite d’après la lecture est retirée.
- D20 : l’auteur d’« @tableau » reçoit l’avis. Un essai du dépôt le fixe (`notifications.test.mjs`) : comportement voulu.

## Reste à faire

- Accueil : K19, K20, K39, K51, K52, H97, H98, fin de H99, K55, K56.
- Visiteurs : K4, K73, K23.
- Recherche et vue : C56 (cause non établie), C57, C59.
- Suivi : D11 pour le bandeau de présentation.

## Décisions prises en autonomie

- D17 : laisser partir le commentaire plutôt que le refuser. La limite reste entière sur les avis. Retour en arrière : rendre l’erreur 429 dans `recipientsFor`.
- D14 : signaler dans l’onglet « Résolus » plutôt que rouvrir le fil, car rouvrir est réservé aux éditeurs et à l’auteur du fil.
- K7 et C22 : 100 % garde le centre de la vue ; CV2 est mise à jour. Dans une zone bornée, rien ne change.
- H73 : un simple membre consomme encore le lien qu’il ouvre. Le lui laisser l’aurait fait revenir après un retrait (revue de sécurité).
- D39 : le laser reste visible quand le curseur est masqué, car c’est un geste volontaire. À confirmer par le propriétaire.

## À trancher par le propriétaire, rien n’est changé

| Sujet | Recommandation | Effet |
|---|---|---|
| K5, qui invite sur un tableau | L’éditeur invite, avec au plus son propre droit, sauf réglage contraire du propriétaire | Comme Mural ; plus de personnes peuvent ouvrir un tableau. En attendant, masquer le bouton sans effet |
| K46, qui crée un salon | Tout membre, dans son espace, avec un réglage d’espace pour le réserver aux administrateurs | Plus d’espace de travail créé par surprise ; davantage de salons à administrer |
| H38 et K50, créateur d’un salon | Il en devient éditeur | Il y travaille aussitôt ; un administrateur voit alors les tableaux des salons qu’il crée. K50 demande la même chose que H38 : il attend donc aussi |
| K6, tableau vers un autre espace | Autoriser entre ses propres espaces, avec l’aperçu des accès perdus et gagnés | Grand travail, droits et classement à relire |
| K17, présents montrés à un visiteur en lecture | Seulement les personnes qui animent, avec un réglage éteint au départ | Leur nom devient visible à qui possède le lien |
| D21, auteur d’un fil prévenu | L’auteur suit d’office le fil qu’il ouvre, et peut l’arrêter | Plus d’avis ; personne ne manque une réponse à sa question |

## Contrôles

- `pnpm check` et `pnpm build` : passés. `pnpm check:texts` : deux défauts, `src/Canvas.tsx` « Égj », sur des lignes que ce lot ne touche pas.
- Suite produit entière sur le code final fusionné avec `7b15e130` : 4 106 essais, 4 042 passés, 58 ignorés, 5 écarts attendus de PostgreSQL et 1 échec, `pod-trials`, « mise à jour, pod 2 : 20 051 ms ». Rejouée seule, cette épreuve passe trois fois sur trois : dépassement de durée sous la charge de la suite, cause non établie au-delà.
- Navigateur, trois moteurs : treize fichiers, 83 parcours par moteur, tous passés ; `comment-situations` et `canvas-comment-threads` aussi, avant les corrections de la revue de sécurité.
- Revue `enterprise-security-reviewer` : ni critique ni élevé. Points 1 à 6 corrigés ; le laser reste à confirmer.
- Essais neufs : `invite-kept`, `fold-text`, `share-follow-search`, plus des cas ajoutés à `comment-reads`, `search-filters`, `notifications` et `canvas-view-controls`.
- Preuve rouge puis verte : `together-details` (D9, D10, D11, D12, D15, D18, D19, D28, D29, K22, K37) et `view-home-details` (C23, C58, K38, H23, H99). Leurs seize essais échouent sur `7b15e130`, chacun à la ligne qui décrit le défaut, et passent avec le lot sous les trois moteurs.
- Menaces TM-010 et TM-063 mises à jour, contrôles inscrits dans `docs/security/controls.md`.
- Après fusion avec la 1.0.4 (`7b15e130`) : compilation, 113 essais produit touchés (110 passés, 2 ignorés, 1 écart attendu) et 53 parcours Chromium passés. Firefox et WebKit n’ont pas été rejoués après cette fusion.
- Avant l’envoi, fusionné avec le lot 117 (`5043c35c`) : 267 essais produit touchés, 256 passés, 10 ignorés, 1 écart attendu ; seize fichiers de parcours sous les trois moteurs, 466 passés, 4 ignorés, 1 échec sous WebKit (`people-follow:261`, Échap sur un menu ouvert au survol). Rejoué seul, il passe huit fois sur huit avec le lot et autant sans lui : échec isolé sous charge. La suite produit entière n’a pas été rejouée après cette fusion.

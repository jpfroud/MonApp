# Lot 127 · T156 — Fin du chantier des textes

**But.** Version 1.0.6 : ce que les lots 116 et 123 laissaient, puis l’arabe et l’hébreu. Numéros A et D : enquêtes du 27 décembre 2026 sur `7ae1d12c`, repris un à un sur la tête.

## Corrigé

| Défaut | Maintenant |
|---|---|
| Brouillon mis en forme refusé, fermé par Échap ou son bouton (reste du lot 123) | Rendu par « Texte non ajouté » |
| Texte mis en gras sans liaison (D49) | Le champ se ferme, le texte reste à l’écran et sur l’appareil, et part seul au retour. Refusé, il est rendu |
| Légende, description, nom d’étiquette, lien, nom d’une branche (D52) | Rendus quand l’objet a disparu, est verrouillé ou a changé |
| Objet supprimé par quelqu’un (D24) | Le message le dit |
| Tab et Entrée dans une carte mentale, sans liaison (D44) | La branche suivante s’ouvre |
| Table des cartes, chronologie (A85, A86) | La fenêtre demande avant de jeter une saisie ; un collage coupé se dit |
| Texte plus long que son objet (A30) | Il défile pour montrer la ligne où l’on écrit |
| Texte refermé vide (A53) | Il part, sans étape d’historique ; un ancien ne bloque plus l’export PowerPoint |
| Gras, italique ou couleur sur plusieurs textes (A70) | Les mots déjà mis en forme suivent ; la barre dit « mixte » |
| « Appliquer le style » (A72) | Police, souligné et barré suivent, en une annulation |
| Bouton du lien sur les étiquettes (A58), texte indenté dans une cellule (A13), « 3.14 » en lien (A23), double-clic sur « Tout remplacer » (A44) | Corrigés |
| Coller sans liaison (D8) | Le message dit d’attendre la liaison |
| Lignes collées en mode privé (A64) | Un post-it privé par ligne, 100 au plus, et le message le dit |
| PowerPoint modifiable (A54) | Étiquettes et liens d’objet suivent |
| Entrée qui valide un mot japonais, sous Safari (A42) | Elle ne ferme plus le champ, partout |
| Tableau protégé par une organisation : texte commencé quand la preuve d’identité ou la session finit | Il attend sans se montrer, puis revient : voir ci-dessous |
| Arabe et hébreu (A3, A4, A14) | Voir ci-dessous |

Essais : `writing-losses`, `writing-details`, `right-to-left` (navigateur et produit), et des ajouts à `mind-map-style-selection`, `board-pptx-editable-scene`, `cell-clipboard`.

**Non reproduits sur la tête** : D47 (les deux objets gardent la bonne place, essai ajouté) ; A71 (corrigé par le lot 120, G4).
**A81** : confié au lot 134 par le pilotage.

## Texte commencé sur un tableau protégé (SSO)

Règle fixée par le pilotage : jamais montré sans preuve d’identité, jamais perdu en silence.

- **Il attend dans la mémoire de l’onglet**, avec son compte et son tableau. Rien n’est écrit sur l’appareil. L’écran dit qu’un texte attend, sans le montrer, et propose de l’oublier.
- **Il revient** dans « Texte non ajouté », sur ce tableau seulement, une fois que le serveur l’a rouvert à ce compte.
- **La vérification s’ouvre dans un autre onglet**, car une redirection viderait la page. L’onglet d’origine l’apprend et redemande le tableau. Onglet refusé par le navigateur : l’écran le dit. La connexion et l’association d’identité font de même.
- **Il se cache dès que la preuve expire**, même hors ligne : le serveur donne le temps restant à l’ouverture, compté depuis avant la demande.
- **Il s’efface** à la déconnexion voulue, même depuis un autre onglet, à l’entrée d’un autre compte, et si l’onglet se ferme ou se recharge ; le navigateur prévient avant. L’annonce d’un autre onglet ne prouve rien : le serveur est interrogé avant d’effacer.
- **Quitter le tableau** avec un texte rendu encore à l’écran est retenu : il reste à copier, ou à fermer.
- Couvert : champ ouvert, texte en gras gardé sans liaison, notes de présentation, commentaires, notes privées non envoyées, fenêtres ouvertes, réponse d’atelier.

Code : `lostWriting` (`src/unsaved-writing.ts`), `gatherWriting` et `endSession` (`src/App.tsx`), `useIdentityFlow` (`src/IdentityConnection.tsx`). Essais : `hidden-writing` (navigateur et produit), `organization-proof-live`, et `organization-sso-runtime` avec un vrai fournisseur et deux onglets.

## Arabe et hébreu

- `src/bidi.ts` : ordre d’affichage selon la norme Unicode (annexe 9), sans ses caractères de contrôle explicites, ignorés aussi à la peinture.
- `richCanvasLayout` coupe chaque ligne là où le sens change. Curseur, sélection, clic, liens, surlignage, puces et exports lisent les mêmes morceaux.
- Un mot arabe dont une partie est en gras garde ses lettres liées.
- Sans alignement choisi, une ligne lue de droite à gauche commence à droite, sauf dans un post-it, toujours centré. Un alignement choisi reste.
- Couvert : textes, formes, post-it, cartes, titres de zone, cellules simples ou avec liens, libellés, légendes, étiquettes, listes ; PNG, PDF, SVG, PowerPoint modifiable, Visio ; champs de saisie et commentaires.
- Un texte sans lettre arabe ou hébraïque garde l’ancien chemin.

### Mesures

- **Ordre** : 1 500 suites tirées au hasard (hébreu, arabe, latin, chiffres, ponctuation), comparées au navigateur : 0 écart sous Chromium et Firefox. WebKit en montrait 170 : sa mesure par lettre donne à une lettre la largeur de tout le groupe ; deux morceaux mesurés à part y sont dans le même ordre qu’ici.
- **Français et anglais** : 400 objets, dont des textes en gras, soulignés, surlignés et en liste, à quatre échelles, trois moteurs, avant et après : 0 pixel d’écart sur 12 images.
- **Vitesse**, 5 000 objets, trois passes alternées : 25,0 ms de calcul par image contre 26,7 avant, vu de loin ; 4,4 contre 4,2 de près. Dans le bruit.

## À essayer sur un vrai appareil

**Safari, Mac ou iPhone, clavier japonais (A42).** Cliquer sur le nom du tableau, taper `nihon`, choisir 日本 avec Entrée. Le nom doit rester ouvert ; une seconde Entrée l’enregistre. Même geste dans un titre de zone et dans le texte d’une flèche. Les essais imitent la touche de Safari (code 229), pas le vrai clavier.

## Décisions prises en autonomie

- **Un seul écouteur pour A42** (`src/typing/composition-end.ts`) marque la touche pour toute la page, plutôt qu’un contrôle dans chaque champ. Revenir : ôter `watchCompositionEnd` de `main.tsx`.
- **« Fermer le brouillon » rend aussi le texte**, comme Échap : son bouton voisin le faisait déjà.
- **Texte gardé sans liaison** : chiffré sur l’appareil, comme une saisie en cours. Page fermée avant le retour : chacun reprend son attente et part seul, pendant quatorze jours.
- **Style d’une sélection (A70, A72)** : une commande existante, celle de la police, étendue et annoncée par `richMarkBatches`. Aucun changement de schéma ; une page ou un serveur plus ancien garde l’ancien comportement.
- **Collage en mode privé** : il était refusé. Un essai le disait « public » ; ces post-it sont privés, vérifié côté serveur. L’essai est adapté.
- **Liens dans PowerPoint** : un essai voulait qu’ils n’y soient pas. Ils se voient déjà sur le tableau ; l’essai est adapté.
- **Sens de lecture** : celui de la première lettre de chaque paragraphe, sans réglage à l’écran.

## Limites

- La recherche dans un PDF ne trouve pas l’arabe ni l’hébreu : la police du texte invisible ne les connaît pas. L’image est juste.
- Une étape de texte gardée sans liaison entre dans l’historique à son départ : avant, Ctrl+Z vise le geste précédent.
- PowerPoint et Visio n’ont pas été ouverts dans les vrais logiciels.
- **Tableau protégé (SSO)** : un texte caché ne survit pas à la fermeture de l’onglet. Si l’accès au tableau est retiré entre-temps, il ne peut plus que s’oublier.
- Dans un atelier, une session finie cache la réponse commencée même si le tableau n’est pas protégé : la page ne le sait pas. Elle revient après la reconnexion.
- Vérification d’identité refusée au dernier moment par « Rester sur la page » pour une autre saisie : le bouton reste inactif jusqu’au rechargement. Déjà le cas avant ce lot.
- Accès retiré alors que la page est fermée : le texte gardé reste chiffré sur l’appareil jusqu’à quatorze jours, ou jusqu’à une déconnexion.

- Hors ligne, une réponse d’atelier reste visible après la fin de la preuve : cette page n’en connaît pas l’échéance.
- Navigateur qui refuse le stockage local : le tableau reste sur « Récupération des brouillons… ». Déjà le cas avant ce lot, voulu.
- Session finie pendant que le navigateur avait figé la page : le texte caché s’efface au retour, sans le dire. Le gel réel d’une page n’est qu’imité dans les essais.
- Collage privé refusé par le tableau après son départ, limite atteinte par exemple : sans essai.

## Relectures

Deux agents neufs, en lecture seule.

- **Première**, sur tout le lot : un bloquant (droit retiré pendant la coupure : texte jamais rendu, page impossible à quitter), six importants, quatre mineurs. Tous corrigés.
- **Seconde**, sur ces corrections : un bloquant (SSO, ci-dessus : seul le silence est corrigé), quatre importants et sept mineurs. Corrigés, sauf l’accès retiré page fermée (ci-dessus). 
- **Troisième**, deux relecteurs, dont un pour la sécurité : deux bloquants à la fin de session d’un tableau protégé (texte en gras perdu ; notes de présentation affichées sur l’écran de connexion), sept importants. Tous corrigés.
- **Contre-relecture** des corrections, par les mêmes : un important (réponse d’atelier affichée quand la session finit ou que le compte change) et des mineurs, corrigés avec leurs essais. 
- **Relecture de sécurité neuve**, limitée au texte gardé en mémoire : aucun bloquant, quatre importants, sept mineurs. Corrigés, sauf la réponse d’atelier hors ligne (limites). **Contre-relecture** : un important (quitter le tableau avec un commentaire commencé menait à un écran sans issue) et trois mineurs, corrigés. **Ces toutes dernières corrections n’ont pas été relues.**

L’essai « suppression annulée » a trouvé une vraie perte dans la première version de ces corrections : ma suppression, refusée parce qu’un collègue avait déjà supprimé l’objet, passait pour acceptée. Corrigé ; neuf passages sur neuf sous WebKit gardent le texte.

Les essais du droit retiré, de la page fermée, de la suppression refusée, de la suite d’un texte gardé, de la réponse perdue et du nœud de carte mentale sont rouges sans leur correctif. Celui du post-it créé sans liaison puis page rouverte reste vert sans lui : il vise une course.

Les quatre cas longtemps sans essai en ont un, rouge sans sa correction : manche privée qui finit pendant un collage retenu (**le texte y était vraiment perdu**), notes privées non envoyées sur un tableau protégé, appareil sans stockage, page figée puis rendue. Quinze parcours de `hidden-writing` deviennent rouges quand on retire les corrections de sécurité.

## Contrôles

**Avant l’envoi**, le 2026-12-29, après la fusion du lot 134 (`ba43379b`) :

- **Suite produit** : 4 353 verts, 58 ignorés, les 5 écarts attendus. `pod-relay` est vert : la branche l’a corrigé depuis, les deux codes de fermeture sont admis.
- **84 fichiers de parcours** (ce lot, tableaux, cellules) : Chromium 529 verts et 6 rouges ; Firefox 526 et 6 ; WebKit 526 et 7.
- **Six rouges communs aux trois moteurs** : `focus-table:121` (deux cas), `table-copies:147`, `table-fields-drafts:92`, `:93` et `:94`. Rejoués sous Chromium sur `ba43379b`, sans ce lot : les six mêmes échouent. Laissés au lot 134.
- **Septième rouge sous WebKit** : `private-workshop:1078`, temps dépassé en pleine charge ; vert trois fois sur trois seul.
- **Non rejoué** depuis cette fusion : la suite Chromium entière.

**Avant cette fusion**, après celle de la 1.0.5, chaque suite jouée seule :

- **Chromium, les 630 fichiers** : 3 557 verts, 2 rouges, 3 ignorés.
- **Firefox et WebKit, 26 fichiers touchés** : 271 verts, 1 rouge et 1 ignoré sur chacun.
- Ces rouges sont deux essais de commentaires (`comment-slow-answers`, `comment-unsaved-revision`). Ils voulaient que la page se quitte sans prévenir après un message supprimé ou un accès perdu. Le texte commencé est maintenant rendu à l’écran, et la page prévient tant qu’il y reste. Essais adaptés : ils vérifient le texte rendu, l’avertissement, puis sa fin. Verts sur les trois moteurs.
- **Suite produit** : 4 206 verts, 58 ignorés, les 5 écarts attendus et 1 rouge, `pod-relay` : une page retirée du tableau a été fermée avec le code « tableau déplacé » au lieu de « accès retiré ». Vert six fois sur six rejoué seul ; ce lot ne touche pas ce chemin.
- `private-workshop:1010` sous WebKit : **défaut de l’essai**. Il mesurait la note une image avant que la vue ait glissé. Reproduit à l’identique en retardant l’affichage de 400 ms ; l’essai attend maintenant la vue et reste vert avec ce retard.

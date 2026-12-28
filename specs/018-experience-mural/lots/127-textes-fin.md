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
| Arabe et hébreu (A3, A4, A14) | Voir ci-dessous |

Essais : `writing-losses`, `writing-details`, `right-to-left` (navigateur et produit), et des ajouts à `mind-map-style-selection`, `board-pptx-editable-scene`, `cell-clipboard`.

**Non reproduits sur la tête** : D47 (les deux objets gardent la bonne place, essai ajouté) ; A71 (corrigé par le lot 120, G4).
**A81** : confié au lot 134 par le pilotage.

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
- **Tableau protégé par une organisation (SSO), preuve d’identité expirée pendant la coupure** : un texte pas encore enregistré est perdu. Le tableau et la saisie se cachent alors exprès ; l’écran dit maintenant qu’un texte n’a pas été enregistré, sans le montrer. **À trancher par le propriétaire** : le montrer à copier sur cet écran, ou garder cette règle.
- Accès retiré alors que la page est fermée : le texte gardé reste chiffré sur l’appareil jusqu’à quatorze jours, ou jusqu’à une déconnexion.

## Relectures

Deux agents neufs, en lecture seule.

- **Première**, sur tout le lot : un bloquant (droit retiré pendant la coupure : texte jamais rendu, page impossible à quitter), six importants, quatre mineurs. Tous corrigés.
- **Seconde**, sur ces corrections : un bloquant (SSO, ci-dessus : seul le silence est corrigé), quatre importants et sept mineurs. Corrigés, sauf l’accès retiré page fermée (ci-dessus). **Ces dernières corrections n’ont pas été relues.**

L’essai « suppression annulée » a trouvé une vraie perte dans la première version de ces corrections : ma suppression, refusée parce qu’un collègue avait déjà supprimé l’objet, passait pour acceptée. Corrigé ; neuf passages sur neuf sous WebKit gardent le texte.

Les essais du droit retiré, de la page fermée, de la suppression refusée, de la suite d’un texte gardé, de la réponse perdue et du nœud de carte mentale sont rouges sans leur correctif. Celui du post-it créé sans liaison puis page rouverte reste vert sans lui : il vise une course. **Sans essai** : manche privée qui finit pendant un collage retenu.

## Contrôles

- Chromium, 226 fichiers de parcours, avant les corrections de relecture : 1 377 verts. Rouges expliqués : essais nouveaux joués sur l’ancien code, un essai adapté (`board-rich-text-confirmation` : l’envoi repart maintenant seul), et deux fichiers de la branche.
- Trois moteurs, 22 fichiers, après la première relecture : verts, sauf `sticky-quick-actions`.
- `sticky-quick-actions` : trois rouges qui viennent de la branche. Il attend « Le verrou d’animation se gère dans les propriétés. » alors que `workshop-details` exige l’inverse. `facilitator-lock:602` attend le même ancien texte.
- Suite produit : 4 194 verts, 58 ignorés, 6 rouges : les 5 écarts attendus, et `visio-image-budgets`, vert trois fois sur trois rejoué seul.
- Sur le code final : huit fichiers sous les trois moteurs, 74 verts chacun ; cinq fichiers produit, verts. Les suites larges n’ont pas été rejouées depuis les dernières corrections ni depuis la fusion du lot 117.

# Lot 40 · Barre d’objet, menus et verrous

**But.** Finir ce qui se fait sur un objet choisi : verrou, croquis, vidage, type, taille, couleur. Lignes « 40 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après les lots 13, 16 et 23, qui touchent les mêmes menus.

**Zone de l’interface.** Barre d’objet et clic droit. **Ce qui se voit le plus** : rien ne signale un objet verrouillé tant qu’on ne le choisit pas.

**Référence publique.** [Verrouiller](https://support.mural.co/s/article/lock-and-unlock-objects) : le cadenas reprend le dernier niveau et paraît en bas à droite de l’objet ; « Tout déverrouiller » au clic droit. [Agir sur des objets verrouillés](https://support.mural.co/s/article/select-and-edit-objects-even-if-they-re-locked). [Croquis](https://support.mural.co/s/article/draw-on-a-sticky-note) : changer de mode efface l’ancien contenu. [Vider](https://support.mural.co/s/article/delete-a-sticky-note). [Réagir](https://support.mural.co/s/article/React-to-a-sticky-note) : changer de type retire les réactions. [Agrandir](https://support.mural.co/s/article/pop-out-mural-objects). [Note du 28/10/2025](https://www.mural.co/blog/product-release-notes-2025) : passage surligné.

1. **Verrous.** Cadenas petit et gris en bas à droite de tout objet verrouillé, sans le choisir ; il reprend le dernier niveau employé. « Tout déverrouiller » au clic droit, pour tous les types. Un geste refusé le dit une fois, avec « Déverrouiller » à côté.
2. **Agir sur une sélection verrouillée**, au clic droit : déverrouiller, ranger dans une zone, ajouter au plan, supprimer ; l’animateur peut aussi déplacer, dupliquer et mettre en forme.
3. **Croquis.** Passer au croquis efface le texte, revenir au texte efface le dessin : on prévient une fois, une annulation rend tout. « Revenir au texte » dans le menu. En sortant, la vue revient où elle était.
4. **Vider** remet la taille et le style d’origine ; les réactions restent, en attendant l’accord sur la compensation V2 des réactions.
5. **Changer de type** toujours possible : réactions et étiquettes que le nouveau type ne porte pas s’en vont, après un message. L’annulation rend les étiquettes, pas les réactions ; le message le dit.
6. **Groupe** : « Dissocier » toujours présent. **Clic droit** : « Exporter » mène à la fenêtre du lot 35.
7. **Texte** : tailles jusqu’à 256 ; dégradé en bas d’une note qui déborde, avec « Taille automatique » dans la barre ; fond de couleur derrière quelques mots.
8. **Post-it** : zoomer sur la note, montrer le dernier éditeur, aussi dans le CSV ; icône de réaction au survol. **X maintenu** agrandit l’objet survolé sur place, légèrement transparent. **Opacité** dans le panneau des couleurs, pour le fond et le contour.

**Dans le code.** Verrous : `src/object-bar/LockControl.tsx`, `src/use-lock-level.ts`, `changeBoardLocks` (`src/App.tsx`, 13 887) ; sélection verrouillée : une commande du serveur qui déverrouille, agit et reverrouille dans une transaction. Type : refus dans `requirePortableNoteForConversion` (`server/store.mjs`, 3 835) ; la base efface les réactions dès que l’objet n’est plus un post-it (`server/sticky-reactions.mjs`, 18). Vider : `server/sticky-clear.mjs`. « Dissocier » : `grouping` (`src/App.tsx`, 14 903) compare par identité, cause probable à confirmer par un test. Taille : `server/validation.mjs` (178 et 840). Surlignage : `runStyleKeys` (`server/board-rich-text.mjs`, 15). Opacité : l’objet a déjà `opacity`. Drapeau de `snapshot` pour la taille au-delà de 128 et le surlignage, que la version précédente refuse. Version longue : `git show c27b175b:specs/018-experience-mural/lots/23-barre-menus-verrous.md`.

**À confirmer par le propriétaire.** Deux niveaux de verrou sur tout objet : aujourd’hui post-it, textes et ellipses hors d’une zone ; `sqlite-v3`, désactivé, n’ajoute que les rectangles.

**Décisions prises en autonomie.**
- Cadenas visible en permanence. Écarté : au survol. Sans marque, on croit à une panne.
- « Taille automatique » proposée quand le texte déborde. Écarté : agrandir la note. La taille choisie reste celle de la personne.

**Vérifier.** Verrous : membre, animateur, lecteur, visiteur, un refus testé côté serveur par action ; une personne déverrouille pendant l’action. Croquis, vidage, type : annuler, rétablir ; note en cours de vote ou privée. Taille 256 et surlignage : tous les exports, retour à la version précédente. Groupe déplacé puis dissocié, à deux navigateurs. 390 px, clavier. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour le point 2.

- « Dernier niveau employé » : gardé par compte dans le navigateur, et seul le bouton cadenas le reprend. Ctrl+Maj+L, annoncé « Tout membre peut déverrouiller », pose toujours ce niveau. Retour : `src/object-bar/last-lock-level.ts`.
- « Tout déverrouiller » agit tout de suite, sans fenêtre, comme dans Mural. Écarté : une confirmation. L’annulation rend les verrous, en plusieurs étapes au-delà de 32 objets réservés aux animateurs. L’ancienne commande « Déverrouiller tous les post-it » reste sur le fond.
- Une personne qui n’anime pas envoie chaque déverrouillage à part : le serveur refuse les verrous réservés aux animateurs et libère les autres. Écarté : un lot, refusé en entier pour un seul verrou réservé.
- Cadenas masqué pour qui ne peut pas modifier, pendant une présentation, et sur un objet de moins de 44 px à l’écran.
- Réactions : la confirmation vient avant, puisqu’elles ne reviennent pas. Étiquettes : un message après, puisque l’annulation les rend.
- Un objet du vote en cours ne prend pas un type que ce vote exclut : ses voix seraient perdues. Le serveur refuse (`object_conversion_voting_open`) et le message dit de terminer le vote.
- Annuler un changement de type que le serveur refuse retire cette étape de l’historique. Écarté : la garder, ce qui bloquait les étapes précédentes.

**Résultat (première tranche).** Points 1 et 5 livrés, point 6 vérifié. Restent les points 2, 3, 4, 7 et 8.

- **Fenêtres.** Constaté : un `autoFocus` dans `Dialog` restait sans effet, car React donnait le focus avant l’ouverture ; la fenêtre s’ouvrait sur « Fermer ». Corrigé une fois dans `src/ui.tsx` pour toutes les fenêtres. `initialFocus` marche comme avant. Essai commun : `tests/browser/dialog-first-field.spec.mjs`, douze fenêtres ouvertes deux fois ; il échoue avec l’ancien `Dialog`. Les autres fenêtres passent par le même composant sans essai propre.
- **Verrous.** Cadenas gris sur tout objet verrouillé ; « Tout déverrouiller » au clic droit, sur un objet verrouillé ou sur le fond ; glisser, supprimer ou ouvrir pour écrire dit que l’objet est verrouillé et propose « Déverrouiller » ; le cadenas reprend le dernier niveau. Essai : `tests/browser/locked-objects.spec.mjs`.
- **Régression corrigée.** Depuis le lot 24 (`latestLockToggle`), le cadenas verrouillait une note qu’un collègue modifiait pendant l’appui ; `sticky-quick-actions:132` échouait déjà sur la branche distante. Un objet seul, sans changement en attente, garde de nouveau l’état de l’appui. Le cas du lot 24 (déplacement confirmé pendant l’appui) reste couvert par `slow-results`.
- **Changer de type.** Un post-it étiqueté ou qui porte des réactions change de type. Champ `releases` de la conversion, drapeau `noteConversionReleases` ; sans ce champ, le serveur refuse comme avant. Essais : `tests/browser/note-type-change.spec.mjs`, `tests/product/object-conversion.test.mjs`.
- **« Dissocier »** était déjà présent après un déplacement ; un essai le garde. « Télécharger » mène déjà à la fenêtre du lot 35 : sur le fond directement, sur une sélection par « Autres formats ».
- **Relecture de sécurité** (`enterprise-security-reviewer`) : aucun point bloquant, deux importants (vote en cours, annulation bloquée) et cinq mineurs. Les deux importants et trois mineurs sont corrigés, avec un essai pour chacun des deux importants ; ces corrections n’ont pas été relues à leur tour.

**Limites.** Un post-it avec un croquis, une conversation d’invités, le badge du dernier éditeur, un jeton de notes actif ou une liaison d’invité ne change toujours pas de type ; le message dit lequel. Annuler un tel changement d’étiquettes demande ce serveur : la version précédente le refuse, sans rien perdre. Les flèches sur un objet verrouillé déplacent la vue, sans message. Le cadenas pose « Tout membre » sans le dire quand l’objet n’accepte pas le niveau réservé aux animateurs. Au-delà de 200 objets déverrouillés à part, il faut plusieurs annulations.

**Résultat (deuxième tranche, points 7 et 8).**

- **Taille du texte.** Jusqu’à 256, par la liste, la saisie, les boutons et les poignées d’un texte. Bornes communes : `server/text-size.mjs`. Drapeau `largeText` du `snapshot` : sans lui, un texte et un nœud de carte mentale restent à 128 au plus.
- **Texte trop long.** La dernière ligne visible d’un post-it se fond dans le papier (`src/note-overflow.ts`) et la barre propose « Taille automatique ».
- **Opacité.** Curseur dans la palette, pour le fond et le contour d’un post-it, d’une forme et d’une zone, seuls ou en sélection. Elle s’enregistre dans la couleur (`#rrggbbaa`), que la version précédente lit déjà. Une autre teinte garde l’opacité réglée.
- **Post-it.** « Zoomer sur le post-it » et « Afficher le dernier éditeur » dans la barre ; colonne « Dernier éditeur » dans le CSV, vide quand le nom n’est pas lisible.
- **X maintenu** agrandit l’objet sur place, légèrement transparent.
- Essai : `tests/browser/note-reading.spec.mjs`.
- **Relecture** (`enterprise-reviewer`) : aucun point bloquant ; les quatre importants et cinq mineurs sont corrigés, non relus à leur tour.

**Décisions prises en autonomie (deuxième tranche).**
- L’opacité appartient à chaque couleur, pas à l’objet entier. Écarté : le champ `opacity`, qui pâlirait aussi le texte. Retour : retirer `opacity` des `ColorControl`.
- Le curseur s’arrête à 5 % ; « Transparent » reste un choix à part.
- La transparence d’origine d’une zone sans couleur choisie ne passe pas à la couleur suivante (`plainAreaFill`).

**Limites (deuxième tranche).** Pas de dégradé sur un papier translucide, ni dans les exports. Pas de curseur d’opacité pour un trait ou une cellule, ni pour des objets de teintes différentes (chacun garde la sienne quand on change la teinte). Une note verrouillée se zoome par le clic droit ou Alt+2, pas par la barre. Le CSV nomme l’éditeur des post-it, textes, rectangles et ellipses, seuls types suivis ; il ne nomme personne pendant une manche privée, un sous-groupe ou une présentation partagée, et c’est la page qui s’en abstient : le serveur ne refuse pas cette lecture, déjà utilisée par la recherche. Le contrôle d’accessibilité ne mesure pas le contraste d’une forme translucide.

**Barre décalée d’une image, corrigé.** À la fermeture d’une saisie, le canevas se met à jour avant la page : « Lien du texte » manquait encore quand la barre était mesurée, et elle se plaçait 18 px à côté pendant une image. Le placement relit maintenant la taille dès que le contenu de la barre a changé. `object-bar-creation:70` sous Chromium : 3 échecs sur 8 avant ; après, un échec au premier essai, dont le journal est perdu et la cause inconnue, puis 152 réussites de suite.

**Résultat (troisième tranche, points 3, 4 et réaction au survol).**

- **Vider** rend aussi au post-it sa taille et son style d’origine, en une annulation. Drapeau `stickyClearLook` ; sans lui, seul le contenu s’efface.
- **Croquis ou texte.** « Passer au croquis » remplace le texte, « Revenir au texte » remplace le croquis, en une commande et une annulation. Drapeau `stickyContentSwap`. Un avertissement paraît une fois par compte et par sens.
- **Réagir au survol.** Un bouton au coin du post-it survolé ouvre les réactions sans le choisir ; la palette se place au-dessus de la note. Absent pour un lecteur, sur une note choisie et sous 56 px à l’écran.
- Essais : `sticky-clear-batch.test.mjs`, `sticky-clear`, `sticky-content-swap`, `note-reaction-hover`, `canvas-sticky-sketch` et `canvas-sticky-sketch-inline`.

**Décisions prises en autonomie (troisième tranche).**
- La taille revient depuis le coin haut gauche ; papier, contour et forme restent. Une note d’une zone en grille, ou qui sortirait du canevas, garde sa taille.
- Changer de contenu garde les étiquettes et le lien. Une ancienne note qui porte texte et croquis garde les deux.

**Limites (troisième tranche).** `sticky-clear:168` échoue parfois sous WebKit (1 fois sur 12), et 1 fois sur 15 sans ces changements.

**L’encre suit le papier** (demande du propriétaire, 23 décembre). Un post-it bleu nuit s’écrivait en violet foncé.

- Tant que personne n’a choisi la couleur du texte, l’encre est celle d’origine, sinon blanche, sinon noire : au moins 4,5 de contraste sur tout papier. Vaut pour post-it, forme, carte, nœud, titre de zone, cellule et trait de croquis, à l’écran, en saisie et dans les exports. Calcul : `textStyle` et `inkOnFill` (`src/canvas-object-style.ts`).
- Un papier translucide et un texte posé sur le tableau comptent aussi les zones qui se trouvent dessous (`paperUnder`).
- Le sélecteur propose « Automatique ».
- Aucun champ ni schéma nouveau. `#29263d`, absent ou écrit, veut dire « automatique » ; les objets existants en profitent. La version précédente lit les mêmes données et montre, comme avant, une encre foncée sur un papier sombre.
- Essais : `automatic-ink.test.mjs` (tous les papiers, tous les fonds), `automatic-ink.spec.mjs`.
- Relecture (`enterprise-reviewer`) : sept points importants, tous corrigés ; ces corrections n’ont pas été relues à leur tour.

**Décisions prises en autonomie (encre).**
- Les encres que l’application écrivait elle-même (fiches de lien, schémas importés, annulation sur fond sombre) comptent comme automatiques. Qui choisirait exactement une de ces teintes la verrait suivre le papier.
- « Ardoise », dans le format du texte, vaut maintenant `#33404b`, comme dans la palette : un choix explicite, qui reste.

**Limites (encre).** Un texte posé sur un post-it, une forme ou une image ne tient pas compte de cet objet. L’encre des zones se lit au centre de l’objet. L’opacité d’un objet entier et une couleur écrite en toutes lettres (`navy`) ne sont pas calculées. La mini-carte ne compte que le fond du tableau.

**« Taille du texte ».** Le champ n’annonce plus `aria-expanded`, refusé par axe sur un champ numérique ; il garde le lien vers sa liste. Essai : `label-quick-size`.

**Résultat (quatrième tranche, point 2 et reste du lot 38).**

- **Tableau.** Le verrouiller verrouille aussi les objets rangés dans ses cellules, le déverrouiller les rend, en une annulation.
- **Sélection mêlée.** Déplacer, mettre en forme et supprimer agissent sur les objets libres ; la page dit ce qui est resté et propose « Déverrouiller ». Si tout est verrouillé, l’action est refusée et la page le dit.
- **Sélection verrouillée, au clic droit.** Déverrouiller, ranger dans une nouvelle zone (drapeau `areaLockedPicks`), dupliquer, et « Supprimer malgré le verrou ». L’objet rangé garde sa place et son verrou.
- **Verrou réservé aux animateurs.** Le serveur refuse toute action d’un membre, seule ou en lot, et tout rangement dans une zone ; il ne lève jamais ce verrou de lui-même. La page montre sa raison, et non plus « Une modification n’a pas pu être enregistrée ».
- Essais : `locked-objects.spec.mjs`, `area-batch.test.mjs`, `facilitator-lock.test.mjs`.

**Décisions prises en autonomie (quatrième tranche).**
- Décision du pilotage : un objet au verrou réservé ne se range pas dans une zone ; le rangement est refusé en une phrase, le verrou n’est jamais abaissé. Vaut aussi pour une personne qui anime : ce verrou n’existe pas dans une zone, elle le lève d’abord. Une zone qu’on agrandit le laisse dehors et le dit.
- Pas de commande qui déverrouille, agit et reverrouille, contrairement à la première piste : un membre peut déjà lever un verrou de membre, et le verrou réservé reste refusé partout. Moins de code à protéger.
- Le contenu d’un tableau prend le niveau « tout membre ». Déverrouiller le tableau libère aussi un objet verrouillé seul auparavant ; l’annulation rend l’état exact. Un objet au verrou réservé garde le sien et la page le dit.
- La référence ne dit rien d’une sélection mêlée : agir sur le reste et le dire, comme la suppression le faisait déjà.

**Limites (quatrième tranche).** Une personne qui anime déverrouille avant de déplacer ou de mettre en forme. Pas d’alignement sur une sélection mêlée. « Supprimer malgré le verrou » ne vaut pas pour une zone, un groupe, une grille, une carte mentale, une fiche, un texte mis en forme, une copie liée ni un tableau qui porte des objets : déverrouiller d’abord. « Ajouter au plan » ne se propose que pour un objet verrouillé à la fois.

**Relectures des verrous et de l’encre (23 décembre).**

- Verrous (`enterprise-security-reviewer`, tout le lot) : aucun point bloquant ni important ; aucun chemin trouvé pour lever ou contourner un verrou réservé. Corrigé : une zone verrouillée ne se supprime plus par le lot qui en sort le contenu ; message exact quand un objet verrouillé reste hors d’une zone agrandie.
- Notés, non corrigés : un lot forgé qui change le texte d’un tableau peut placer ailleurs un objet au verrou de membre posé dessus (`server/table-followers.mjs`) ; ce verrou reste une protection contre les gestes maladroits, puisque tout éditeur peut le lever ; une réaction ajoutée entre la confirmation d’un changement de type et son envoi disparaît avec les autres. Sans essai propre : conversion d’un objet au verrou réservé, visiteur face à ce verrou.
- Encre (`enterprise-reviewer`) : un point bloquant, corrigé. Un texte exporté sans la zone sombre qui le porte sortait en blanc sur blanc ; l’export ne compte plus que les zones dessinées (SVG, PNG, PDF). Corrigés aussi : titre écrit au-dessus d’une zone, texte privé sur une zone sombre, recherche par couleur, couleur choisie rendue par l’annulation.
- Coût mesuré du calcul : 5 à 24 ms par image pour 5 000 objets, avec 50 à 500 zones, si tous se voient. Les vignettes d’accueil gardent des traits foncés pour un texte posé sur une zone sombre.

**Taper sur un croquis.** Sur un post-it choisi qui ne porte qu’un croquis, une lettre n’écrit rien et ne lance aucun raccourci ; la page le dit et propose « Revenir au texte ». Entrée rouvre le croquis, comme deux clics. Une ancienne note qui porte déjà texte et croquis se complète comme avant. Écarté : effacer le croquis à la première lettre, trop facile par mégarde. Essai : `sticky-content-swap.spec.mjs`. Relu avec la cinquième tranche.

**Résultat (cinquième tranche, point 7 : surligner une partie d’un texte).**

- **Barre et clavier.** « Format du texte » porte cinq couleurs et « Sans surlignage », sur le passage choisi ou sur tout le texte. Pendant la saisie, Ctrl ou ⌘ + Maj + H pose la dernière couleur, ou retire celle d’un passage déjà surligné.
- **Encre.** L’encre automatique se lit sur chaque fond (contraste de 4,5 au moins) ; une couleur choisie par une personne reste la sienne.
- **Où il suit le texte.** Annuler et rétablir, copier et coller, dupliquer, supprimer puis rendre, versions nommées et automatiques, archive, bibliothèque, copies liées, exports PNG, SVG, PDF et PowerPoint modifiable.
- **À plusieurs.** Qui écrit dans un texte surligné par un autre garde ses plages. Deux changements partis du même état : le second est refusé, rien n’est perdu.
- **Visiteur.** Il voit le surlignage, ne peut pas le changer ; ce qu’il efface puis annule revient surligné.
- **Stockage.** Lignes masquées `:highlight:<objet>` et `:highlights:version:<version>` de `board_objects`, sans texte : places, couleurs, empreinte. `server/board-text-highlights.mjs` ; aucun changement de schéma ; drapeau `richTextHighlights`, en-tête `X-Canevif-Text-Highlights`.
- **Retour en arrière.** Essayé contre les vrais serveurs de `63cd2828` et `e45dd7c` : le tableau se lit, se modifie et se copie sans le surlignage ; remis à niveau, il le retrouve partout où le texte est resté le même. Rejouer : `CANEVIF_HIGHLIGHT_PREVIOUS_SERVER=<ancien>/server/index.mjs node --test tests/product/text-highlight-transition.test.mjs` ; sans cette variable, l’essai s’annonce ignoré.
- Essais : `text-highlight.test.mjs`, `text-highlight-page.test.mjs`, `text-highlight-privacy.test.mjs`, `canvas-text-highlight.spec.mjs`.

**Décisions prises en autonomie (cinquième tranche).**
- Cinq couleurs claires fixes, sans palette libre : le geste reste rapide et l’encre lisible.
- Le raccourci n’agit que pendant la saisie, comme Ctrl+B ; il ne s’annonce que là.
- La ligne masquée garde aussi le surlignage du texte précédent : un visiteur ou une page d’avant, qui ne l’envoie pas, le retrouve en annulant.
- Si le report d’un surlignage dépasse les 128 plages ou 32 Kio d’un format, l’écriture de la personne passe et ces plages sont abandonnées : perdre du fluo vaut mieux que refuser un texte.

**Limites (cinquième tranche).**
- Pas de surlignage dans une cellule de tableau, ni dans l’ancienne barre de secours. Un visiteur qui copie un texte surligné le colle sans surlignage.
- Une archive qui porte un surlignage est refusée par une version précédente.
- Après un retour en arrière, une page récente restée ouverte peut voir refuser l’annulation d’une pose surlignée.
- Une page d’avant qui coupe une grille puis annule perd le surlignage si une version est enregistrée entre les deux.
- Rétablir le texte d’une ancienne version écarte sans prévenir un surlignage posé dans l’intervalle par quelqu’un d’autre.
- La couture entre ligne masquée et texte repose sur une empreinte sans clé : qui lit le fichier de la base peut vérifier un texte court supposé, déjà lisible à côté tant qu’il existe.

**Relectures (cinquième tranche, 23 décembre).** `enterprise-reviewer` (surlignage, corrections de l’encre, frappe sur un croquis) et `enterprise-security-reviewer` : aucun point bloquant, aucune fuite ni forge trouvée.
- Corrigés : surlignage perdu quand un visiteur ou une page d’avant effaçait puis annulait ; écriture refusée au-delà de 128 plages ; lecture d’un long texte surligné huit fois plus rapide (1,85 à 0,23 ms) ; nettoyage quadratique d’une suppression en lot ; lignes restantes de versions expirées ; vue d’un visiteur non rafraîchie après une bascule ; essais de confidentialité trop faibles.
- Encre : aucun défaut trouvé. Croquis : un seul, corrigé ; taper pendant l’enregistrement de la note précédente remplaçait l’explication par « Recommencez ».
- Contre-relecture de ces corrections : un point important, corrigé ; une plage retirée exprès pouvait revenir avec l’annulation d’un visiteur. Trouvé par un parcours existant et corrigé : les liens d’une cellule liée ne s’ouvraient plus. Ces deux dernières corrections ont leur essai, sans nouvelle relecture.

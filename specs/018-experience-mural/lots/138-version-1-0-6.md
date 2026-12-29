# Lot 138 · T161 — Préparer la 1.0.6

**But.** Relire ensemble les lots réunis pour la 1.0.6, corriger, éprouver, puis geler avec la rigueur de la [1.0.5](132-version-1-0-5.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** En cours. Sur la branche : lots 122, 125, 127, 133, 134, 135 et 136.

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.5, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

### Premier passage : lots 122, 125, 135 et 136, et leurs rencontres

Trois agents neufs en lecture seule, page et serveur, sécurité, puis lot 135 ; un quatrième sur les corrections.

| Corrigé | Déjà en 1.0.5 | Essai rouge sans le correctif |
|---|---|---|
| **Bloquant.** À plusieurs pods, l’étoile « favori » échouait sur tout tableau que ce pod ne tient pas | Non | `pod-relay` |
| Chaque export prenait le verrou d’écriture commun, même sans rien à inscrire au journal : le service pouvait attendre avec lui. Il lit d’abord ; s’il a écrit, les droits se relisent avant l’envoi | Non | `long-gestures` ; la relecture des droits est sans essai |
| Un visiteur supprime un texte puis annule : le fond et l’étape revenaient sans que les pages ouvertes l’apprennent | Non | `visitor-covers` |
| Un commentaire renvoyé seul après cinq secondes pouvait paraître sous un autre compte, connecté entre-temps dans un autre onglet | Non | `comment-account`, côté serveur |
| Lien visiteur protégé : le compte des essais se revoit juste avant chaque calcul | Non | `passphrase-tries` |
| Export JSON : la fenêtre ne disait plus qu’il contient les étapes masquées | Non | `hidden-step-exports` |

### Deuxième passage : lot 133, et ses rencontres avec 125, 135 et 136

Un agent neuf. **Aucun bloquant.**

| Corrigé | Déjà en 1.0.5 | Essai rouge sans le correctif |
|---|---|---|
| Texte collé avec une adresse : sa hauteur était estimée, puis corrigée plus tard. Après une reprise du texte, le collage ne s’annulait plus | Oui | `link-cards` |
| Le même, verrouillé puis déverrouillé : son annulation était refusée. Vu par le banc, graine 16031 | Oui | `link-cards` |
| Téléchargement que le journal ne peut pas noter : le refus dit pourquoi et invite à réessayer | Non | `board-export-audit` |

### Troisième passage : lot 134, visiteurs d’abord

Un agent neuf. **Aucun bloquant** : six importants, trois mineurs.

| Corrigé, nouveau depuis la 1.0.5 | Essai rouge sans le correctif |
|---|---|
| Tableau aux colonnes typées : ses mots mis en forme manquaient en SVG, et dataient en PDF, en PowerPoint et en présentation | `table-word-files` |
| Nom de choix ou filtre tapé, puis un clic hors du volet : perdu | `table-column-views` |
| Un visiteur coupait un tableau qui porte un lien sous un mot, et ne pouvait plus le coller | `visitor-table-links` |
| Tableau intégré : les adresses sous les mots, les vues et les choix absents des cellules ne sont plus publiés | `table-extras` |
| Modèle : les choix d’une colonne « Personne » n’y entrent plus | `table-extras` |
| Vue ajoutée : un mot en lien s’ouvrait sans montrer son adresse. Elle s’affiche en entier, puis un second geste l’ouvre, comme sur le tableau blanc ; visiteurs compris | `table-word-links` |
| Un geste de visiteur rétabli n’ajoute aucun lien | `visitor-table-links`, sur la règle seule |

Laissé : un très grand tableau aux réglages presque pleins peut dépasser 8 192 points et se faire refuser à la copie. Rare, non reproduit.

### Trouvé par la CI, nouveau, corrigé

- « Texte non ajouté » montrait du texte technique autour de la phrase à rendre (lot 133) : `board-facilitators`.
- Coller puis couper aussitôt retirait l’objet collé en laissant l’ancien contenu dans le presse-papiers (lot 136) : `undo-rest`.
- Brouillon de tableau rouvert après une coupure : il ne disait plus sur quels réglages il s’appuyait, et pouvait écraser les vues changées depuis par quelqu’un (lot 134) : `table-fields-drafts`.
- Ctrl+E ouvrait l’export pendant qu’on écrit un texte dans un volet (lot 133) : `board-frame-format-exports`.

### Laissé, sans perte

- Mise à jour pod par pod : après une connexion d’entreprise finie sur un pod en 1.0.6, une page servie par la 1.0.5 ouvre l’accueil au lieu du tableau demandé.
- Une lecture lente dont le second essai est refusé s’arrête à 17 secondes.
- La 1.0.5 ne connaît pas la ligne « fichier téléchargé » du journal : pendant la mise à jour ou après un retour, dans un journal plein, elle la range avec les modifications et en efface d’autant. Elle ignore aussi `CANEVIF_AI_SPACES`.
- Zone supprimée par « Zone seule » alors qu’une flèche rangée dedans est reliée à la zone : le premier essai peut demander d’attendre, le second passe. Lu, non reproduit.
- Un nœud de carte mentale allongé près d’une étape masquée, puis Tab : la relecture craignait une boîte trop petite. Non reproduit, même avec des réponses retardées ; un essai le surveille (`mind-map-neighbours`).
- Copier ou retirer plus de 200 objets : si quelqu’un change un seul d’entre eux avant « Annuler », toute l’étape se perd. Déjà en 1.0.5 jusqu’à 200.
- Modifier, déplacer ou résoudre un commentaire ne nomme pas le compte affiché. Déjà en 1.0.5.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `pod-relay`, 1012 au lieu de 1008 | L’essai. Une personne retirée du tableau : le pod qui porte sa page l’apprend aussi par la base et peut la couper (1012) avant que l’adieu du pod du tableau (1008) ne lui parvienne. Rejoué à coup sûr en retardant cet adieu de 40 ms. Relais inchangé depuis la 1.0.5. Dans les deux cas, plus rien n’arrive à la page et chaque pod refuse son retour ; l’essai vérifie maintenant ces deux points, qu’il ne regardait pas |
| Parcours arrêtés en masse par « 429 », `3a89bef1` | Le lot 135 limite les inscriptions par réseau, et un seul serveur de la CI sert tous les parcours. Le serveur d’essai en admet 10 000 ; le plafond livré passe de 100 à 300 |
| `outline-nesting:289`, `outline-navigation:425`, `presentation-outline:641` | Voulu, lot 136 : l’étape revient avec l’objet que le journal remet. Chaque essai vérifie ce retour, et qu’un autre objet du même identifiant n’en hérite pas. Un lien vers l’étape, copié avant la suppression, reste périmé |
| `organization-sso-runtime`, `scim-runtime` | Voulus, lot 122 : message de réglage en français ; retour de connexion marqué `/?oidc=signed`, adresse interne et fixe, sans droit ni jeton |
| `table-copies:147` | Voulu, lot 136 : « Couper » écrit dans le presse-papiers au moment de la touche, avant de rien retirer. L’essai regardait l’ancien chemin |
| `type-grid:118` | Voulu, lot 136 : l’objet qui reste s’annule, l’autre est laissé tel quel, et la page le dit |
| `handles-and-fields:71` | L’essai allait plus vite que la page ; même rouge avec la vraie 1.0.5 quand les réponses tardent de 250 ms |
| `table-everyday:56`, WebKit, une fois | Non reproduit : 20 verts sur 20 ici et autant avec la vraie 1.0.5, machine chargée comprise ; clics écartés de 0 à 250 ms, verts aussi. La trace de la CI montre un second clic pris par la poignée du trait du bas, qui n’a pas ouvert la cellule. Le code de cette poignée est celui de la 1.0.5 ; rien ne se perd, un autre double-clic ouvre la cellule. Déclencheur exact non établi |
| `focus-table:121`, vues « Colonnes » | Voulu, lot 134 : un menu remplace les boutons. L’essai y passe et vérifie toujours où va le clavier |
| `pod-trials`, suite entière chez le lot 134 | La charge. À charge égale, deux passages alternés avec la vraie 1.0.5 : tous verts, mêmes attentes ; la CI le passe |
| `board-plain-text` | Voulu, lot 133 : 2 000 objets au lieu de 200 |
| `live-health`, compte en dette, 370 ms | L’essai : sur une machine lente, il mesurait avant que la retenue commence. Il attend maintenant qu’elle ait commencé |

## Bancs à graines neuves

| Banc, lots 122, 125 et 136 (`724aca30`) | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 16001 à 16003 | Sans défaut |
| Croquis | 16021 et 16022 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 16031 à 16033 | 16031 rouge, par moments ; la vraie 1.0.5 aussi. Corrigé, voir le deuxième passage : 6 rouges sur 12 avant, 8 verts sur 8 après |
| Deux pods de versions différentes, avec la vraie 1.0.5 (lot 133 compris) | 16041 à 16043 | Sans défaut |

## Page d’une version, serveur de l’autre

- Vraie 1.0.5 (`1fe58579`) et tête (`724aca30`), lots 122, 125 et 136 : cinq parcours sur cinq, dans les deux sens. À rejouer sur l’ensemble.

## Failles, relevé du 29 décembre 2026, à refaire au gel

Image d’essai de `302bcd04` : EXC-06 seule. PostgreSQL : les 18 acceptées (EXC-07, EXC-08), aucune autre.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| 300 inscriptions par réseau en cinq minutes, accord du pilotage | 100 | Une salle de 120 personnes. Revenir : `CANEVIF_REGISTRATIONS_PER_NETWORK` |

## Reste

- Une relecture humaine de la sécurité reste à faire.

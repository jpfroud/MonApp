# Lot 94 · T115 — Se servir de Canevif comme une personne exigeante

**But.** Jouer de vrais ateliers, regarder chaque écran et ouvrir chaque fichier produit, puis corriger ce qui gêne. Nuit du 26 décembre 2026, pendant le gel de la 1.0.1 : commits locaux, rien de poussé avant le « Dégel ».

## Corrigé

Tout existait dans la 1.0.0 et existe dans la 1.0.1. Huit commits, un par défaut ; les deux lignes sur les fichiers en partagent un.

| Gêne | Ce qui se passait | Maintenant | Essai |
|---|---|---|---|
| Forte | Visiteur, zone en grille : écrire, `Tab`, écrire. La deuxième idée se perdait, ses lettres changeaient d’outil | `Tab` ouvre le post-it vide suivant. S’il n’y en a plus, un message le dit et la frappe reste au tableau | `visitor-sticky-tab` |
| Forte | Zone libre dont la rangée est pleine, cas des modèles de bilan : `Tab` posait la note deux colonnes plus loin, hors de la zone. Deux personnes s’y couvraient | La note passe dessous, dans la zone. Vaut aussi pour un visiteur et en mode privé | `next-sticky-place`, `sticky-tab-area` |
| Forte | « PowerPoint modifiable » refusait toute zone colorée : aucun des 25 modèles à zones ne passait | Le fond de la diapositive prend la couleur de la zone ; 14 modèles sur 25 passent, essayés un par un | `board-pptx-editable-scene` |
| Moyenne | Un CSV d’Excel en français (Windows-1252) ou en UTF-16 était refusé, dit « abîmé » au dépôt | Il se dépose et s’importe avec ses accents | `plain-text`, `damaged-files` |
| Moyenne | Double-clic dans une zone : note jaune, même à côté de post-it roses | Elle reprend la couleur et la forme de sa voisine, comme hors d’une zone | `sticky-proximity`, `canvas-sticky-proximity` |
| Moyenne | Fenêtre Actions : liste coupée au milieu, un tiers de blanc dessous | La fenêtre s’arrête sous sa liste | `actions-dialog` |
| Faible | Image abîmée : message du navigateur, en anglais | « Cette image est illisible… » | `damaged-files` |
| Faible | Douze petits textes gris sous le contraste de 4,5 | Au-dessus de 5 | `small-text-contrast` |
| Faible | Journal d’activité : le guillemet fermant partait seul à la ligne | Il suit son mot | Regardé à l’écran |

## Laissé

- **« Note » ou « Post-it ».** La liste de recherche, le journal et le CSV disent « Note », le reste « Post-it ». Le changer touche une quinzaine de lignes d’essais dans d’autres zones : à faire hors du gel.
- **PowerPoint modifiable** refuse encore une zone qui contient un tableau, une icône, une image, un connecteur ou un groupe. Le message nomme la zone.
- La flèche à côté du cadenas, dans la barre d’objet, fait 18 px de large ; la règle d’accessibilité en demande 24. L’élargir déplace toute la barre.
- Journal d’activité : « Révision 16 » et « #16 » sont des mots de travail.

- **`Tab` du visiteur, cas rares** (relectures) : si le post-it suivant est caché par une étape masquée, le clavier peut encore se perdre ; un post-it vide mais déjà mis en forme est choisi puis refusé ; un post-it vide placé avant n’est pas cherché.
- Un CSV en Windows-1252 dont presque tous les accents ressemblent à de l’UTF-8 abîmé est encore refusé.

## Correctif du visiteur et 1.0.1

Le pilotage et le lot 91 l’avaient accepté pour la 1.0.1 : un seul commit sur `b8e63e13`, essai rouge sans lui, 32 parcours sur 32 dans chaque moteur, relecture neuve bonne. L’envoi a été refusé par le contrôle automatique de la session, sans contournement. La 1.0.1 le note dans ses défauts connus ; le correctif est pour la version suivante.

## Choix du propriétaire

1. **`Tab` dans un modèle à remplir** : ajouter un post-it, comme aujourd’hui, ou passer au post-it vide suivant ? Aujourd’hui la grille grandit et peut couvrir la zone d’en dessous. Conseil : passer au suivant s’il est vide.
2. **Titres des modèles sur le fond « Nuit »** : leur bleu foncé ne s’y lit pas. Leur donner l’encre automatique, qui change un peu leur couleur sur fond clair ? Conseil : oui.
3. **Mode privé sur un modèle** : écrire dans un post-it vide du modèle est refusé, avec un message ; il faut créer le sien. Garder ?

| `Tab` dans une grille | Fond « Nuit » |
|---|---|
| ![La grille agrandie passe sous les pistes, contenu inventé](94-usage-exigeant/tab-grille.png) | ![Titre illisible sur fond Nuit, contenu inventé](94-usage-exigeant/nuit.png) |

## Regardé

- **Ateliers joués** : bilan à quatre (invitation, écriture ensemble, minuteur, mode privé, vote, plan, présentation suivie, commentaire, version, copie), remue-méninges avec deux visiteurs dont un sur téléphone, carte mentale au clavier.
- **Écrans** : les 28 modèles en français et en anglais ; chaque bouton du tableau à 1440, 390 et 820 px, et à 125 et 200 % ; accueil, réglages, barres de cinq objets. À 1920 px, le bilan seulement. Le zoom à 80 % n’a pas été regardé.
- **Fichiers** : PNG, SVG et PDF de six modèles comparés côte à côte, identiques ; PowerPoint, CSV et JSON du bilan ouverts. **Pas ouverts** : Mermaid, Visio, et les fichiers dans un vrai PowerPoint.
- **Imports** : 23 fichiers déposés, ordinaires, vides ou abîmés.
- **Clavier et lecteur d’écran** : créer, écrire, déplacer, doubler et supprimer sans souris ; axe sur une vingtaine d’écrans.
- **Pas joué** : le processus avec connecteurs dessinés à la souris, l’archivage, l’export pendant un atelier.

## Contrôles

- Parcours corrigés, sur le code final : 32 sur 32 sous Chromium, Firefox et WebKit. Dix parcours voisins, avant les retouches de la relecture : 75 sur 75, Chromium seul.
- Suite produit sur PostgreSQL : 3 897 réussis sur 3 961, 58 ignorés, 6 échecs. Cinq sont les écarts attendus. Le sixième, `pod-trials`, a dépassé son délai (19,5 s) pendant la suite ; rejoué seul, il passe avec et sans ce lot.
- Relecture indépendante : aucun bloquant ; le point important, une encre illisible sur une zone foncée en PowerPoint, est corrigé.
- Pas de passe complète des parcours : à faire au dégel.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| L’essai qui attendait le refus d’une zone colorée vérifie maintenant sa couleur | Garder le refus | Aucune spécification ne demandait ce refus | `background` dans `src/board-pptx-editable-scene.ts` |
| L’exemple d’octets refusés d’un CSV est maintenant de l’UTF-8 abîmé | Garder `C3 28` | Ces deux octets forment un texte Windows-1252 valable | `server/plain-text.mjs` |
| Une couleur de zone translucide devient pleine sur la diapositive | La refuser | Une diapositive n’a pas de fond translucide | Même fichier |

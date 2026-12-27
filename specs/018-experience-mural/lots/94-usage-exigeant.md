# Lot 94 · T118 — Se servir de Canevif comme une personne exigeante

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

### Seconde étape, choix tracés par le pilotage

| Gêne | Ce qui se passait | Maintenant | Essai |
|---|---|---|---|
| Forte | Tout objet ajouté dans un modèle passait derrière ce qui s’y trouvait. Une note privée pouvait disparaître sous un post-it vide à la révélation | Les modèles n’imposent plus de rang : ce que l’on ajoute se pose devant. Les tableaux déjà créés gardent l’ancien ordre | `template-ink`, `sticky-tab-area` |
| Forte | `Tab` dans un modèle ajoutait un post-it ; la grille grandissait et couvrait la zone du dessous | `Tab` ouvre le post-it vide suivant, s’il suit directement ; sinon il en ajoute un | `sticky-tab-area`, `next-sticky-place` |
| Moyenne | Mode privé, au téléphone : le bouton posait la note sur un post-it du modèle | Elle évite ce qui est là | `sticky-tab-area` |
| Moyenne | Titres et consignes des modèles illisibles sur le fond « Nuit » | Encre automatique ; les intitulés de colonne perdent leur couleur sur fond clair | `template-ink` |
| Moyenne | « Note » dans la recherche, le journal, le CSV et quelques commandes | « Post-it » | Essais existants adaptés |
| Faible | « Révision 16 » et « #16 » dans le journal | Retirés | `object-activity` |
| Faible | Flèche du cadenas large de 18 px | 24 px | – |
| Faible | Mode privé : le refus ne disait pas quoi faire | « … Pour écrire, ajoutez votre propre post-it. » | `private-workshop` |
| Faible | « Terminer le vote ? » répétait un refus précédent | Effacé | `voting-refusal` |
| Faible | « Restaurer » portait un autre nom pour un lecteur d’écran | Même nom | `archive-library` |

![Modèle sur le fond « Nuit », contenu inventé](94-usage-exigeant/nuit.png)

## Laissé

- **PowerPoint modifiable** refuse une zone qui contient un tableau, une icône, une image, un connecteur ou un groupe. Dans l’ordre d’utilité, il manque : tableaux (5 modèles), lignes et connecteurs (4), icônes et images, groupes. Aucun n’est simple : chacun demande un nouveau type d’objet dans le fichier.
- **Visio** refuse une liaison en tirets, avec un message. **Mermaid** et Visio veulent une sélection de formes seules : « tout sélectionner » sur un modèle échoue à cause des titres, avec un message.
- **Objet amené au premier plan** par une personne : ce que l’on ajoute ensuite passe encore derrière lui.
- Fond « Nuit » : les axes foncés de deux modèles (« Impact et effort », « Causes et effet ») s’y voient mal.
- `Tab` ne vise pas un post-it vide placé avant.
- Un CSV en Windows-1252 dont presque tous les accents ressemblent à de l’UTF-8 abîmé est encore refusé.

## Correctif du visiteur et 1.0.1

Le pilotage et le lot 91 l’avaient accepté pour la 1.0.1 : un seul commit sur `b8e63e13`, essai rouge sans lui, 32 parcours sur 32 dans chaque moteur, relecture neuve bonne. L’envoi a été refusé par le contrôle automatique de la session, sans contournement. La 1.0.1 le note dans ses défauts connus ; le correctif est pour la version suivante.

## Choix tracés au nom du propriétaire, par le pilotage

1. `Tab` passe au post-it vide suivant d’un modèle.
2. Encre automatique pour les textes des modèles.
3. En mode privé, écrire dans un post-it du modèle reste refusé, avec un message qui dit quoi faire. La référence ne dit pas l’inverse.

## Regardé

- **Ateliers joués** : bilan à quatre (invitation, écriture ensemble, minuteur, mode privé, vote, plan, présentation suivie, commentaire, version, copie), remue-méninges avec deux visiteurs dont un sur téléphone, carte mentale au clavier.
- **Écrans** : les 28 modèles en français et en anglais ; chaque bouton du tableau à 1440, 390 et 820 px, et à 125 et 200 % ; accueil, réglages, barres de cinq objets. À 1920 px, le bilan seulement ; à 80 %, six écrans.
- **Fichiers** : PNG, SVG et PDF de six modèles comparés côte à côte, identiques ; PowerPoint, CSV et JSON du bilan ouverts. Mermaid relu ; Visio ouvert avec LibreOffice. **Pas ouverts** : ces fichiers dans les vrais PowerPoint et Visio.
- **Imports** : 23 fichiers déposés, ordinaires, vides ou abîmés.
- **Clavier et lecteur d’écran** : créer, écrire, déplacer, doubler et supprimer sans souris ; axe sur une vingtaine d’écrans.
- **Seconde passe** : bilan en anglais, dont un téléphone (mode privé, minuteur, vote, plan, présentation), archivage puis restauration.
- **Pas joué** : un export lancé pendant un atelier, un vrai téléphone.

## Contrôles

- **Première étape** : 32 parcours sur 32 dans chaque moteur.
- **Seconde étape, trois moteurs**, quinze fichiers : 315 réussis, un échec sous Firefox dû à la sonde de l’essai, corrigé et rejoué sous les trois. Trente-huit fichiers touchés par le vocabulaire et `Tab`, sous Chromium : 318 réussis, deux échecs corrigés et rejoués.
- **Suite produit** sur PostgreSQL : 3 899 réussis sur 3 964, cinq écarts attendus. Un essai de vocabulaire oublié, corrigé et rejoué. `pod-trials` dépasse son délai dans la suite complète et passe joué seul ; avant ce lot, il n’a été rejoué que seul.
- **Trois relectures** : aucun bloquant dans le produit ; les points importants sont corrigés.
- **Pas de passe complète des parcours** : à faire au dégel.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| L’essai qui attendait le refus d’une zone colorée vérifie maintenant sa couleur | Garder le refus | Aucune spécification ne demandait ce refus | `background` dans `src/board-pptx-editable-scene.ts` |
| L’exemple d’octets refusés d’un CSV est maintenant de l’UTF-8 abîmé | Garder `C3 28` | Ces deux octets forment un texte Windows-1252 valable | `server/plain-text.mjs` |
| Une couleur de zone translucide devient pleine sur la diapositive | La refuser | Une diapositive n’a pas de fond translucide | Même fichier |

# Créer un titre ou un paragraphe depuis Texte

La [documentation de Mural](https://support.mural.co/s/article/add-text-to-your-canvas) décrit le clic et le dépôt direct des deux variantes. Dans Canevif, la saisie, le clic droit du fond et les raccourcis de création existent déjà. Ce complément les rend accessibles depuis l’outil Texte.

## Critères d’acceptation

- TP1. Sur un tableau membre éditable, **Texte** ouvre deux choix dont la présentation indique la hiérarchie. Cliquer ou toucher **Titre** ou **Paragraphe**, ou valider au clavier, place un seul objet au centre de la vue. L’éditeur natif reçoit le focus pour écrire immédiatement. Le titre commence en gras à 30, le paragraphe garde sa taille implicite.
- TP2. Un glisser depuis chaque choix affiche un aperçu et place l’objet au point visé selon le zoom et la grille. Le clic direct sur le fond avec l’outil Texte garde son comportement de saisie localisée. La palette n’intercepte aucun raccourci de saisie.
- TP3. Un lâcher hors canevas, la perte de focus, un second contact ou Échap annule le geste. Après fermeture explicite, le canevas récupère le focus. Une lecture seule ou une perte du droit d’édition interdit la création. Une visite sans compte conserve son propre outil de texte.
- TP4. Les post-it conservent leurs gestes, leurs formats et l’annulation des dépôts. Les outils de création temporaires ne doivent pas faire aboutir un dépôt abandonné.

## Plan

Réutiliser le flux de création membre du clic droit. Le canevas calcule la géométrie et les limites dans son repère, puis confie au tableau la validation de la demande et la création. La palette reste dans le conteneur des outils pour le positionnement et l’accessibilité. Extraire uniquement le suivi du pointeur commun avec les post-it. Aucun changement de stockage, de droits ni d’échange réseau. Le libellé et la typographie du texte restent modifiables comme sur les autres paragraphes du tableau.

## Tâches

- [x] TP1–TP3 · Vérifier la création, la position, le clavier et l’interruption par des tests de navigateur.
- [x] TP1–TP4 · Ajouter les deux choix, le dépôt et l’aperçu en utilisant les contrôles du canevas.
- [x] TP4 · Vérifier les parcours voisins des palettes, du texte et du maintien de C.

Les [cinq scénarios de création](../../tests/browser/text-palette.spec.mjs) passent sur Chromium, Firefox et WebKit. Ils couvrent aussi le changement de focus pendant un glisser, les raccourcis depuis la palette et le toucher sur une largeur de 390 pixels. Le deuxième contact tactile est simulé sous Chromium. Au total, 102 passages ont réussi avec les contrôles du menu, du redimensionnement et des post-it membres et invités.

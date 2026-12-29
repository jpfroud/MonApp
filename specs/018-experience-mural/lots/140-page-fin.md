# Lot 140 · Fin de la page : constats restants, limites connues, séances à deux (T163)

Version visée : 1.0.7. Base : `6afab041`, la 1.0.6 publiée. Voisin : lot 139 (serveur).

## Partie 1 : dix-neuf constats des enquêtes du 27 décembre 2026

Vérifiés sur le code publié : sept parcours des lots 133 et 136, 53 sur 53 sous chacun des trois moteurs.

| Constat | État | Preuve |
|---|---|---|
| B24, B35, B42, B51, C53, C79, G52 | Corrigé, lot 136 | `undo-rest` |
| C6, G47, G56 | Corrigé, lot 136 | `whole-return` (navigateur et serveur) |
| G24, G29, G53 | Corrigé, lot 136, après une suppression défaite | `whole-return` |
| G39, G43, G77 | Corrigé, lot 136 | `whole-return.test`, serveur |
| G76 | Voulu ; le message dit maintenant combien de suggestions s’effacent | `document-suggestions.test` |
| G29, second cas : « Remplacer l’image » puis Ctrl+Z | Voulu : l’original d’une image remplacée ne reste pas en base (`image-crop.md`, TM-029) | Dit dans le guide |
| C49 | Le nœud orphelin s’affiche comme une carte et ne se perd plus | `mind-map-neighbours`, lot 133 |
| A15 | Non reproduit : 12 essais sous chaque moteur, frappe à 0, 8 et 16 ms, après 24 pendant l’enquête. Aucune correction | |

## Partie 2 : limites connues

| Limite | Suite | Essai |
|---|---|---|
| Texte mis en forme changé par quelqu’un d’autre | Les deux textes et leurs styles se réunissent, deux onglets et saisie hors ligne compris. Le même mot récrit par les deux garde l’ancien comportement | `rich-together`, `rich-text-merge.test` |
| Firefox, X tenu | Déjà corrigé par le lot 130 ; retiré de la page et du guide | `unasked-close` |
| Fond d’un texte supprimé puis rendu | Déjà corrigé par le lot 136 ; retiré de la page. Une version enregistrée avant la 1.0.5 ne l’a jamais eu | `whole-return` |
| Tableaux dans « PowerPoint modifiable » | De vrais tableaux PowerPoint. Ouverts avec LibreOffice et relus par `python-pptx` | `board-pptx-editable-scene.test`, `presentation-pptx-editable` |
| Copie d’un tableau de cellules, supprimée puis remise | La duplication s’annule et se rétablit | `undo-rest` |
| « Grouper » au clic droit, 201 à 600 objets | Proposé, « Dissocier » aussi | `large-selection` |

### Ce qui reste, et pourquoi

- **Accent composé, dictée, clavier de téléphone** juste après la suppression de l’objet par quelqu’un d’autre : ces saisies n’annoncent pas leurs touches. Demande un vrai appareil.
- **Image, icône ou connecteur dans « PowerPoint modifiable »** : refus annoncé ; le PowerPoint en images les prend.
- **Page rechargée pendant la saisie d’un visiteur ou d’un commentaire** : le texte n’est pas gardé, choix de confidentialité.
- **Plus de 200 objets copiés ou retirés, dont un changé ensuite par quelqu’un** : l’étape entière quitte l’historique.
- **Journal de l’espace, export CSV** : une ligne gardée n’y est pas signalée. Côté serveur.
- **Limites de sécurité, de charge et d’installation** de la page : inchangées, hors de ce lot.

## Partie 3 : séances à deux et trois personnes

Post-it en série, carte mentale à deux, tableau dynamique, vote à trois dont un téléphone, mode privé, commentaire avec mention, export, téléphone de 390 px.

| Ce qui surprend | Suite | Essai |
|---|---|---|
| « tableau dynamique », « planificateur », « sondage », « émoji », « dessin », « imprimer » : rien dans la fenêtre Actions | Trois commandes ajoutées, dix-sept autres trouvées par des mots courants | `actions-everyday.test`, `actions-demand` |
| Deux personnes complètent la même cellule : la seconde doit tout reprendre | Les deux ajouts se réunissent ; jamais dans une date, un nombre, un choix, ni dans une cellule d’abord vide | `rich-together`, `merge-cell.test` |
| Double-clic sur un tableau dynamique qui pose sa question, puis frappe : la gomme s’ouvre | Le clavier va à la question | `dynamic-table` |

Rien de surprenant ailleurs : curseurs, texte vu pendant la frappe, branche déplacée puis annulée, avis du mode privé, vote au doigt.

## Décisions prises en autonomie

- **Même réglage changé par les deux sur le même mot** : le dernier l’emporte, comme pour un post-it entier. Retour : `mergeFields`, `src/rich-text-merge.ts`.
- **Mot mis en forme ici et récrit par l’autre** : pas de réunion, le brouillon reste. Un soulignement posé sur un bout de mot surprendrait davantage.
- **Cellule d’abord vide** : pas de réunion ; deux réponses à une même case ne sont pas une phrase.
- **Lignes et colonnes masquées** : absentes du PowerPoint, comme de l’image.
- **« Annuler » absent de la fenêtre Actions** : le bouton et Ctrl+Z suffisent.

## Relectures

- **Première**, `enterprise-reviewer` : un bloquant, deux importants, cinq mineurs, tous corrigés.
  - **Bloquant** : une réponse perdue juste après la réunion, puis le renvoi du texte gardé, effaçait les mots de l’autre. Reproduit, avec et sans texte gardé. Le même envoi repart maintenant sous son numéro ; s’il était arrivé, rien ne se renvoie (`rich-together`).
  - **Importants** : mots doublés quand un premier envoi était déjà arrivé (`text-edit-merge.test`, `rich-together`) ; lien ou style de l’autre perdu quand son mot est récrit ici (`rich-text-merge.test`).
  - **Mineurs** : cellule remplacée par l’un et complétée par l’autre ; avis de réunion absent après un refus du serveur, **sans essai** ; annulation en attente mal annoncée, **sans essai** ; taille des cases vides et fusions sur deux axes dans PowerPoint ; commande proposée dans un atelier limité à une zone, **sans essai**.

# Lot 32 · Fenêtre Actions

**But.** Taper une demande courante et la voir faite, comme avec l’éclair de Mural. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Indépendant : en parallèle de tous les lots.

**Référence publique.** [Actions](https://support.mural.co/s/article/Actions) : éclair ou Ctrl+/ ; on tape une commande, avec des propositions pendant la frappe, ou on filtre par catégorie d’un clic. Créer, jusqu’à cent objets à la fois ; ranger ; animer ; ouvrir un panneau ; apprendre.

**État vu**, 1440 px. La fenêtre s’ouvre et cherche une suite de lettres dans les noms des commandes. « ajouter 25 post-it », « ranger », « aligner », « répartir », « minuteur 5 minutes » : « Aucune action correspondante. », même avec trois notes choisies. « Rassembler » est introuvable. Les catégories s’affichent, sans pouvoir se cliquer.

## À livrer

1. **Créer.** « ajouter N » post-it, titres, textes, zones, formes, connecteurs ou commentaires : de 1 à 100, posés en grille au milieu de la vue, sélectionnés, en une annulation.
2. **Ranger**, sur la sélection : en ligne, en colonne, en grille, par type ; aligner à gauche, au centre, à droite, en haut, au milieu, en bas ; répartir en largeur ou en hauteur ; verrouiller ou déverrouiller la sélection, tout, ou tous les post-it.
3. **Animer**, pour qui en a le droit : minuteur de N minutes, pause, arrêt ; début et fin du mode privé ; vote, résultats ; rassembler ; laser ; confettis quand ils existent (lot 30).
4. **Ouvrir** : chaque panneau de la barre de gauche, bibliothèque, import, recherche et remplacement, mini-carte (ouvrir, fermer), réglages de navigation, raccourcis, guide, documentation.
5. **Comprendre.** Ordre des mots libre, accents et pluriels ignorés, synonymes courants (note, post-it, pense-bête ; minuteur, chrono, compte à rebours), nombres en chiffres ou en lettres. Propositions pendant la frappe, meilleur résultat en premier. Une commande qui demande une sélection le dit, au lieu de disparaître.
6. **Filtrer.** Les catégories sont des boutons : Fréquentes, Créer, Ranger, Animer, Ouvrir, Apprendre. « Fréquentes » reprend les dernières commandes de la personne.

## Où dans le code

- `CommandDialog` (`src/App.tsx`, 18 958) et la liste passée à la fenêtre (17 431). Sortir la fenêtre et l’analyse de la demande dans `src/actions/`, sans toucher aux commandes elles-mêmes.
- Une commande gagne des synonymes et, au besoin, un nombre. L’analyse est une fonction pure, testée sans navigateur.
- Créer en nombre : la fenêtre « Ajouter des notes en série » a déjà la voie d’ajout groupé. Ranger, aligner et répartir : commandes de la barre d’une sélection multiple. Verrouiller : `changeBoardLocks`.
- Dernières commandes gardées dans le navigateur, par compte.

Ni serveur, ni données.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Règles et synonymes écrits à la main | Comprendre par une IA | Mural ne réserve l’IA qu’à générer, résumer et regrouper par sujet. Des règles suffisent, sans compte ni dépense. |
| Garder les commandes propres à Canevif (Kanban, chronologie, jetons) | Les retirer | Utiles, et placées après les autres. |
| Français d’abord, quelques mots anglais acceptés | Français seul | Une personne qui vient de Mural tape « sticky » ou « timer ». |

## Vérifier

- Une centaine de demandes écrites dans un test : bonne commande, bon nombre, aucune fausse correspondance. 0, 101, « mille », nombre négatif.
- Rôles : un lecteur ne voit pas ce qu’il ne peut pas faire ; un participant n’a pas les commandes d’animation ; outils masqués par l’animation absents.
- Cent post-it en une seule annulation, hors ligne puis reconnecté, tableau proche de sa limite d’objets.
- Clavier seul, lecteur d’écran, 390 px. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.

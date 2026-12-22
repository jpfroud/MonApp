# Lot 32 · Fenêtre Actions

**But.** Taper une demande courante et la voir faite, comme avec l’éclair de Mural. Lignes « 32 » du [relevé](../../../docs/project/ecarts-mural.md). En parallèle de tous les lots, sauf le 35, qui refait la même fenêtre `CommandDialog` pour l’export. Commentaires en nombre : après le lot 08. Bibliothèque (19), guide et documentation (28) : une entrée chacun, quand ils existent.

**Zone de l’interface.** Éclair et Ctrl+/. **Ce qui se voit le plus** : « ajouter 10 post-it » ne trouve rien.

**Référence publique.** [Actions](https://support.mural.co/s/article/Actions) : on tape une commande, avec des propositions pendant la frappe, ou on filtre par catégorie ; créer jusqu’à cent objets, ranger, animer, ouvrir un panneau, apprendre.

1. **Créer** : « ajouter N » post-it, titres, textes, zones, formes, connecteurs ou commentaires, de 1 à 100, en grille au milieu de la vue, sélectionnés, une seule annulation.
2. **Ranger** la sélection : en ligne, en colonne, en grille, par type ; aligner sur six côtés ; répartir en largeur ou en hauteur ; verrouiller ou déverrouiller la sélection, tout, ou tous les post-it.
3. **Animer**, pour qui en a le droit : minuteur de N minutes, pause, arrêt ; mode privé ; vote et résultats ; rassembler ; laser ; confettis (lot 09).
4. **Ouvrir** : chaque panneau de la barre de gauche, import, recherche, mini-carte, réglages de navigation, raccourcis, aide.
5. **Comprendre** : ordre des mots libre, accents et pluriels ignorés, synonymes courants (note, post-it ; minuteur, chrono), nombres en chiffres ou en lettres, meilleur résultat en premier. Une commande qui demande une sélection le dit, au lieu de disparaître.
6. **Filtrer** : boutons Fréquentes, Créer, Ranger, Animer, Ouvrir, Apprendre ; « Fréquentes » reprend les dernières commandes de la personne.

**Dans le code.** `CommandDialog` (`src/App.tsx`, 18 958) et la liste passée à la fenêtre (17 431). Sortir la fenêtre et l’analyse de la demande dans `src/actions/`, sans toucher aux commandes ; l’analyse est une fonction pure, testée sans navigateur. Créer en nombre : voie de la fenêtre « Ajouter des notes en série ». Verrouiller : `changeBoardLocks`. Dernières commandes gardées dans le navigateur, par compte. Ni serveur, ni données.

**Décisions prises en autonomie.**
- Règles et synonymes écrits à la main. Écarté : une IA. Mural ne la réserve qu’à générer, résumer et regrouper par sujet.
- Garder les commandes propres à Canevif (Kanban, chronologie, jetons), après les autres. Écarté : les retirer.
- Français d’abord, quelques mots anglais acceptés (« sticky », « timer »). Écarté : français seul.

**Vérifier.** Une centaine de demandes écrites dans un test : bonne commande, bon nombre, aucune fausse correspondance ; 0, 101, « mille », nombre négatif. Un lecteur ne voit pas ce qu’il ne peut pas faire, un participant n’a pas les commandes d’animation, les outils masqués sont absents. Cent post-it en une annulation, hors ligne puis reconnecté, tableau proche de sa limite. Clavier seul, 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.

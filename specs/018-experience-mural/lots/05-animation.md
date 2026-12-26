# Lot 05 · Animer, minuteur, verrouillage, outils visibles

**But.** [Référence, section 9](../reference-mural.md#9-animation), hors vote et mode privé. Tâche T14.

- **Minuteur** : petite fenêtre depuis « Animer », compte à rebours visible de tous dans la barre du haut, clic pour ajouter du temps, changer le son, mettre en pause, arrêter ; fin en rouge avec message. Le serveur sait démarrer, prolonger de 60 s, mettre en pause, reprendre, arrêter (`server/workshop.mjs`, propriétaire seulement, 2 h au plus).
- **Verrouillage** : « Verrouiller des objets » (tous, ou par type) et « Déverrouiller ». Le niveau « animateurs seulement » reste limité par le contrat `sqlite-v2` : proposer ce choix quand tous les objets visés l’acceptent, l’expliquer sinon.
- **Outils visibles** : interrupteur et une case par outil, avec aperçu, à partir de `server/workshop-tools.mjs`.
- **Pointeur laser** : `H` maintenu.
- Les autres sections du volet « Atelier » gardent leurs fonctions, atteignables depuis « Animer ».

**Résultat.** Livré le 22 décembre 2026. Code : `src/facilitation/` ; commandes dans `src/App.tsx` (`openFacilitationTool`, `changeBoardLocks`, `queueWorkshopTools`).

- **Minuteur** : petite fenêtre sous « Animer » (− +, minutes et secondes, durées courantes, son et essai). Le compte à rebours est visible de tous en haut ; un clic l’ouvre pour ajouter une minute, mettre en pause, changer le son, arrêter. À la fin : rouge, « Temps écoulé », icône qui s’agite, son ; il s’efface après dix secondes ou d’un clic.
- **Verrouillage** : sous-menu « Verrouiller des objets » et « Déverrouiller des objets » : tout le tableau ou certains types, zones, images et contenu des zones compris. « Seulement les animateurs » s’offre quand tous les objets visés l’acceptent ; sinon la fenêtre nomme les types à retirer. Le résultat s’annonce après confirmation du serveur, avec le nombre réel.
- **Outils des participants** : interrupteur, cases enregistrées aussitôt, aperçu de la barre obtenue.
- **Pointeur laser** : `H` maintenu, déjà en place ; le raccourci s’affiche dans le menu.
- Mode privé, vote et activités gardent leur volet, ouvert depuis « Animer ». La protection des rectangles (`sqlite-v3`, désactivée) reste gérée dans « Déverrouiller des objets ».

**Contrôles sur le code final** : types et construction ; suite produit, 1 978 tests, 1 920 réussis, 0 échec, 58 ignorés par la suite ; 18 fichiers de parcours, 150 réussis, 1 échec. Cet échec, `shared-presentation:133` (branche repliée), se produit aussi sans ce lot et figure déjà dans la fiche du lot 02. Les autres parcours navigateur n’ont pas été rejoués. Écrans regardés à 1440 px (animatrice) et 390 px (animatrice et participant).

Relecture indépendante : dix constats, neuf corrigés, le dixième est l’écart « Annulation » ci-dessous. Le parcours `board` a ensuite révélé une page blanche à la perte d’accès, introduite par ce lot (un hook après un retour anticipé de `BoardEditor`) : corrigée.

**Écarts qui restent**

- **Son** : réglé par chacun sur son appareil. Le serveur n’a pas de champ pour un son commun choisi par l’animation.
- **Ajout de temps** : une minute à la fois, jamais en pause ; c’est ce que le serveur accepte.
- **Outils** : seuls formes et cartes mentales, images et icônes, dessin se retirent. Post-it, texte, tableaux et import restent visibles : une case par outil demanderait des champs nouveaux.
- **Annulation** : un geste de plus de 32 objets réservés, de plus de 200 verrous ordinaires, ou qui lève à la fois des verrous réservés et ordinaires, s’annule en plusieurs fois. À regrouper dans l’historique.
- **Ellipses** : la famille « Formes » réunit rectangles et ellipses ; pour réserver des ellipses seules, passer par la sélection.
- **Réponse perdue** : la confirmation reprend le lot en cours ; un message invite à relancer pour le reste.
- **Animateur** : seul le propriétaire anime. Plusieurs animateurs demanderaient un rôle nouveau.

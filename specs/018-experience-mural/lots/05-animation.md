# Lot 05 · Animer, minuteur, verrouillage, outils visibles

**But.** [Référence, section 9](../reference-mural.md#9-animation), hors vote et mode privé. Tâche T14.

- **Minuteur** : petite fenêtre depuis « Animer », compte à rebours visible de tous dans la barre du haut, clic pour ajouter du temps, changer le son, mettre en pause, arrêter ; fin en rouge avec message. Le serveur sait démarrer, prolonger de 60 s, mettre en pause, reprendre, arrêter (`server/workshop.mjs`, propriétaire seulement, 2 h au plus).
- **Verrouillage** : « Verrouiller des objets » (tous, ou par type) et « Déverrouiller ». Le niveau « animateurs seulement » reste limité par le contrat `sqlite-v2` : proposer ce choix quand tous les objets visés l’acceptent, l’expliquer sinon.
- **Outils visibles** : interrupteur et une case par outil, avec aperçu, à partir de `server/workshop-tools.mjs`.
- **Pointeur laser** : `H` maintenu.
- Les autres sections du volet « Atelier » gardent leurs fonctions, atteignables depuis « Animer ».

**Résultat.** À remplir par la sous-session.

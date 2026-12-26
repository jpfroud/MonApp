# Lot 55 · Voir bouger en direct, poser à côté

**But.** Travailler à plusieurs sans surprise. Rangs 2 et 4 de la [comparaison d’usage](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md).

1. **Objet déplacé, redimensionné ou tourné par une autre personne** : il bouge pendant le geste, pas seulement au lâcher. Message éphémère, jamais écrit en base ni dans l’historique ; la position enregistrée reste celle du lâcher. Geste abandonné ou connexion perdue : l’objet revient à sa place.
2. **Droits et secret** : le serveur vérifie le droit de modifier et le verrou, borne la taille et le débit, et ne diffuse qu’à ceux qui peuvent voir l’objet. Rien pendant une manche privée ni pour une étape masquée. Un lecteur ou un visiteur sans droit d’écrire ne peut rien émettre.
3. **Charge** : cible de 120 éditeurs sur un tableau. Regrouper et espacer les messages ; un grand choix d’objets envoie un déplacement commun, pas une liste. Mesurer avant et après avec le banc de charge du dépôt, à taille réduite ; la longue qualification vient après la recette.
4. **Place libre** : ce qui est ajouté sans viser (post-it en série, bouton du téléphone, liens et textes collés au clavier, contenus) se pose à côté de l’existant, dans la vue si possible, sinon la vue y va. Coller à l’endroit du pointeur reste inchangé.

**Vérifier.** Trois personnes, réseau lent, 200 objets choisis, zone et grille, annulation, page ancienne ouverte ; trois moteurs. Revue de sécurité du point 2. Aucun changement du schéma SQLite.

**Résultat.** Livré le 2026-12-23.

- **Direct.** Déplacer, redimensionner ou tourner se voit chez les autres pendant le geste, dix fois par seconde, membres et visiteurs qui contribuent. Rien ne s’enregistre avant le lâcher. Abandon, droit retiré ou connexion perdue : l’objet revient à sa place.
- **Droits.** Droit d’écrire, manche privée, étape masquée, suppression et verrou d’animation relus avant chaque envoi. Revue de sécurité : un point bloquant (relecture sans plafond sous une étape masquée) et deux importants (relances coûteuses, geste figé chez un visiteur au départ du dernier membre), corrigés avec leurs essais négatifs ; mineurs corrigés, sauf ceux des limites. Menace TM-073. Relecture de fin : six points importants et trois mineurs, corrigés.
- **Charge.** 120 personnes, 1 500 objets, 12 s, délai simulé de 80 ms, 4 processeurs. Avant, ancien code : accusé p95 111 ms. Après, 40 personnes déplacent sans arrêt, dont une 200 objets : 107 ms, geste vu en 134 ms (médiane) et 179 ms (p95), 4 Kio/s par lecteur, aucune erreur.
- **Place libre.** Post-it, textes, formes, tableaux, contenus, images, fichiers, collages au clavier : place demandée si elle est vide, sinon la plus proche, dans la zone, puis dans la vue, puis ailleurs, où la vue va. Même règle pour un visiteur, et dans une zone d’atelier imposée. Un fichier importé sans cible ne tombe jamais dans une cellule ni une zone (décision du pilotage), sauf la zone d’atelier imposée. « Coller ici » et le glisser ne changent pas.

**Décisions prises en autonomie**

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Message `object-motion` à part, sur le passage de 100 ms des curseurs | Ajouter le geste au message des curseurs | Un curseur peut être masqué, un geste non ; ses contrôles diffèrent | Retirer `objectMotions` du `snapshot` : tout redevient comme avant |
| Un objet refusé retient tout le geste | Montrer les autres | L’enregistrement refuse aussi l’ensemble | `movable` dans `motion-targets.mjs` |
| Ne pas dire qui déplace | Nom près de l’objet | Le curseur le montre déjà, et peut être masqué | Ajouter l’auteur au message |
| Un collage au clavier d’objets copiés cherche aussi une place libre | Seulement liens et textes | Même geste, même attente | `landing.land` dans `pasteBoardContent` |
| Une zone ou une grille posée d’un clic n’évite pas les post-it | Se poser à côté | Elle range déjà ceux qu’elle recouvre | `gathers` dans `placeFromPanel` |
| Une zone libre et un grand objet verrouillé servent de fond : on pose dessus | Les éviter | Un modèle se remplit | `unaimed-place.ts` |

**Limites.** Ne se voient qu’au lâcher : extrémité, étiquette ou courbure d’un trait ; plus de 400 objets, ou plus de 60 redimensionnés un à un ; au-delà d’une vingtaine d’objets pour un visiteur. Un lien en lecture ne voit pas les gestes. Deux visiteurs seuls, sans membre présent, non plus. Un verrou ordinaire posé pendant le geste agit en 250 ms environ, 5 s au pire ; sous une étape masquée, aussitôt. Un texte qui s’allonge après sa pose peut toucher l’objet du dessous. Les résultats d’une activité et les post-it ajoutés depuis la liste privée gardent leur ancienne place. Longue qualification de charge et connexion unique obligatoire non mesurées.

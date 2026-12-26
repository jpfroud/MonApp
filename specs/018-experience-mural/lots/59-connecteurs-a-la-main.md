# Lot 59 · Façonner un connecteur à la main

**But.** Demande du propriétaire en recette, 23 décembre 2026, vidéo à l’appui : « permettre l’édition des connecteurs aussi facilement que sur la vidéo Mural. » Tâche T74. Relevé des gestes : [référence](../reference-mural.md), section 18. Écart connu et non comblé : « tirer un segment ne change rien » ([écarts](../../../docs/interne/ecarts-fonctionnels.md)).

1. **Survol.** Le trait entier se colore, large à viser (au moins 12 px à tout zoom, 24 au doigt).
2. **Un clic** choisit le connecteur : une pastille pleine à chaque bout et sa barre d’objet. Pas de cadre.
3. **Tirer un segment**, du premier au dernier, sans poignée à trouver : au-dessus d’un segment, le curseur montre le sens permis ; le glisser déplace ce segment, les voisins s’allongent, les angles restent droits et arrondis. Un seul geste suffit, même sur un connecteur pas encore choisi si cela ne gêne pas la sélection ; sinon, au premier clic puis glisser.
4. **Segment de bout.** Tiré le long d’un côté, son point d’attache glisse sur ce côté. Tiré au-delà de l’objet, le connecteur change de côté : il part du dessous ou du dessus, avec un segment de plus. L’inverse le ramène. Le changement se voit pendant le geste.
5. **La barre s’efface pendant le geste** et revient à la fin.
6. **Bouts.** Tirer une pastille rattache à un autre objet, à un autre côté ou à un point du bord, ou laisse le bout libre.
7. **Ensuite.** Le tracé choisi à la main suit quand un objet bouge ou change de taille ; un segment devenu impossible reprend le tracé automatique. « Tracé automatique » dans la barre et au clic droit le remet à zéro. Un geste, une annulation.
8. **Tracé droit et courbe.** Tirer le milieu d’une ligne droite : proposer ce que dit la documentation publique de Mural, sinon garder l’actuel. La courbe se tire déjà.
9. **Départ.** Regarder quel tracé Mural donne à un connecteur neuf entre deux post-it, et suivre la préférence déjà choisie par la personne.

**Partout.** Visiteur qui peut modifier, téléphone, clavier (flèches sur un segment choisi), objets tournés, groupes, cellules de tableau, organigrammes, cartes mentales inchangées ; vu en direct par les autres pendant le geste ; exports PNG, SVG, PDF, PowerPoint et Visio, miniature, présentation, copie, duplication, style copié.

**Contraintes.** Aucun changement du schéma SQLite : un champ facultatif de l’objet, validé et borné par le serveur, absent tant que personne ne façonne. Retour à la troisième et à la quatrième préversion essayé : le connecteur y garde ses deux bouts et reprend le tracé automatique, sans perte ni refus. Fluidité mesurée avec 1 000 connecteurs façonnés. Verrou, mode privé, vote et rôles inchangés.

**Calendrier.** Préversion suivante : la quatrième se fige sans l’attendre.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Retour en arrière |
|---|---|---|---|
| Un connecteur attaché à un objet se façonne dès le premier glisser. Libre des deux bouts, il se déplace d’abord ; choisi, ses segments se tirent. | Toujours choisir d’abord | Le geste de la vidéo, sans perdre le déplacement d’une ligne libre | `lineSegmentAt`, `src/Canvas.tsx` |
| Au doigt, il faut choisir le connecteur avant de tirer un segment | Façonner du premier toucher | Un glisser du doigt déplace souvent la vue | Même fonction |
| L’attache change de côté 20 unités au-delà de l’objet ; près du bord, elle y reste | Au bord exact | La vidéo la montre stable près du bord | `sideReach`, `src/shape-connector.ts` |
| Un segment garde sa part du chemin entre les deux bouts ; au-delà d’un bout, sa distance à lui | Coordonnées fixes du tableau | Le tracé suit un objet déplacé, ou les deux ensemble | `routeTurns`, `src/hand-route.ts` |
| Quand un objet ne laisse plus la place de sortir ou d’arriver, tout le connecteur reprend le tracé automatique ; le réglage reste gardé et revient avec la place | Effacer le réglage | Rien ne se perd | `handRoutePoints` |
| Rattacher un bout ailleurs efface les segments façonnés ; sur le même côté, ils restent | Les garder toujours | Ils n’ont plus de sens vers un autre objet | `src/line-end.ts` |
| Tous les traits brisés ont des angles arrondis, même jamais façonnés | Seulement les façonnés | Deux dessins pour le même trajet surprendraient | `cornerRadius`, `src/connection-line.ts` |
| Le tracé retient les quarts de tour de ses deux objets et tourne avec eux, à l’affichage | Réécrire chaque connecteur pendant la rotation | Rien à enregistrer de plus : un connecteur verrouillé ne bloque pas la rotation, le direct et l’annulation suivent seuls | `quarters`, `turnedHandRoute` |
| Deux objets tournés différemment ne font pas tourner le tracé ; s’il n’a plus la place de sortir, il redevient automatique | Suivre l’objet de départ | Aucun des deux sens ne serait juste | Même fonction |
| À deux sur le même connecteur, le premier lâché l’emporte ; l’autre est averti. Annuler un tracé changé depuis par quelqu’un d’autre est refusé et le dit | Le dernier efface l’autre | Personne ne perd son tracé sans le savoir ; même règle que l’aspect des tableaux | `src/route-history.ts` |
| Un connecteur relié à des objets verrouillés se façonne ; verrouillé lui-même, non | L’interdire aussi | Règle actuelle des connecteurs | Sans objet |
| Au clavier, la flèche pousse le dernier segment touché, sinon celui du milieu | Une touche pour choisir le segment | Aucun réglage à apprendre | `steppedConnector` |
| La ligne droite et le trajet d’un connecteur neuf ne changent pas (points 8 et 9) | Couder une ligne droite en la tirant | L’[aide publique](https://support.mural.co/s/article/Edit-and-manage-connectors), relue le 23 décembre 2026, ne dit ni quel trajet prend un connecteur neuf, ni ce que fait le milieu d’une ligne droite | Sans objet |

## Résultat

Points 1 à 7 construits. Points 8 et 9 : comportement d’avant gardé, faute de réponse dans l’aide publique de Mural. Champ facultatif `handRoute`, validé et borné par le serveur ; schéma SQLite inchangé.

**Contrôles passés**

- Suite de gestes de la vidéo rejouée et chaque écran regardé, à 1280 × 720, et au doigt à 390 px.
- Dix parcours de navigateur touchant aux connecteurs, avant la fusion de la quatrième préversion : Chromium 49 passés ; Firefox et WebKit 48 chacun, plus l’essai tactile, réservé à Chromium.
- Après cette fusion : quatre parcours de connecteurs sous Chromium (33 passés) ; `hand-route` et `visitor-editing` sur les trois moteurs, dont un visiteur qui façonne puis annule ; 217 essais produit ciblés ; types et construction.
- Retour à la troisième préversion et à la quatrième (`7fd81eda`), puis remise à niveau : les deux bouts restent, le tracé façonné revient.
- 1 000 connecteurs façonnés recalculés en 27 ms environ sur la machine d’essai.
- Verrou : un connecteur verrouillé refuse le geste, à l’écran et au serveur, y compris verrouillé pendant le geste ; relié à des objets verrouillés, il se façonne sans les bouger.
- Mode privé : ni un tracé en cours ni un trait privé ne part vers les autres, même vers une personne qui arrive.
- Deux personnes sur le même connecteur, puis chacune annule : personne n’efface le tracé de l’autre.
- Groupe déplacé et tourné, en direct, enregistré et annulé ; zone en copie liée. La forme se perdait en rotation et en copie liée : corrigé. Les copies liées passent à la version 10 de leur lecture ; une page plus ancienne reçoit la même chose qu’avant.
- Suite produit entière : 3 297 passés, 0 échec, 67 ignorés, avant la dernière correction (lien ouvert depuis une copie liée) ; ses 84 essais proches rejoués ensuite.
- Quinze parcours de navigateur sur les trois moteurs ; les deux en échec (lien d’une copie liée, relevé des angles arrondis) corrigés et rejoués verts, avec les autres parcours de copies liées.
- Deux relectures indépendantes : huit défauts trouvés et corrigés.

**Limites**

- Sans essai dédié : cellule de tableau façonnée, export PDF et PowerPoint en images (même dessin que l’écran).
- Une copie liée ne reprend toujours pas la courbure, les bouts et les tirets ajoutés par les lots précédents.
- Agrandir un groupe garde les écarts du tracé sans les agrandir.
- Visio refuse toujours les traits coudés, comme avant ; le PowerPoint modifiable ne les contient pas.
- Entre deux objets distants de moins de 8 unités, le réglage s’enregistre sans se voir.
- Pendant le geste, la vue ne défile pas au bord de l’écran. Au doigt, un glisser à moins de 12 px d’un connecteur choisi le façonne au lieu de déplacer la vue.
- « Tracé automatique » efface aussi les côtés choisis auparavant.
- Suite de navigateur entière laissée à la CI.

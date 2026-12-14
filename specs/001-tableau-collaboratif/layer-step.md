# Avancer ou reculer d’un niveau

Ce complément du [tableau collaboratif](spec.md) reprend le [parcours d’ordre des objets](https://help.miro.com/hc/en-us/articles/360017730953-Working-with-objects#arranging-objects). Un membre peut faire passer un objet juste devant ou juste derrière son voisin sans le déplacer sur le canevas.

## Critères d’acceptation

- **CO1** Au clic droit et dans Propriétés, un membre en édition choisit **Avancer d’un niveau** ou **Reculer d’un niveau** pour un seul objet autonome. Les extrêmes existants restent disponibles. Une direction sans voisin ne produit aucune écriture. En attendant l’accusé, les quatre boutons de Propriétés gardent leur place et restent désactivés, même si seul le voisin change de rang. Les raccourcis d’ordre et le menu empêchent aussi une seconde commande.
- **CO2** Seule la paire voisine change d’ordre. Le tri est stable selon la création à rang égal. Les cadres restent derrière le contenu. Aucun changement de géométrie, de groupe ou de cadre parent. Une sélection multiple, groupée, contenue, liée, masquée ou verrouillée ne peut pas lancer la commande.
- **CO3** La commande privilégie le changement du seul rang de la cible. Un ex æquo peut imposer d’ajuster des rangs voisins sans changer leur ordre relatif. Un verrou peut être franchi sans être modifié. Lorsque deux rangs n’ont pas de valeur numérique intermédiaire, plusieurs objets peuvent partager une borne si leur ordre de création conserve exactement la permutation voulue. Si un groupe, un verrou, la borne de rang ou la limite du lot empêche ce résultat, aucune écriture partielle.
- **CO4** Un lecteur ou une connexion sans la capacité négociée ne peut pas envoyer le lot. Une modification simultanée avant validation entraîne un refus explicite. Rejouer le même lot accepté ne crée aucune révision.
- **CO5** Une seule annulation restaure les rangs précédents, y compris les rangs égaux. Le rétablissement est symétrique. Si la paire, ses générations ou les rangs à restaurer ont changé, la version confirmée prévaut.

## Plan revu avec GStack plan-eng-review

Le clic droit et Propriétés partagent le même calcul. Le tri suit celui du canevas et le nombre d’écritures reste borné à 200. Le client calcule l’ordre depuis les objets confirmés, avec un départage par ordre de création. Le service vérifie que le résultat proposé est exactement la permutation d’une paire voisine.

`Sélection → calcul des rangs → op-batch-layer-step → transaction SQLite → événements update → historique`

Le lot atomique habituel ne vérifie pas la révision du tableau. La capacité `layerStepBatches=1` et le nouveau type de lot empêchent son traitement accidentel par un ancien serveur. La transaction conserve les contrôles de session, de portée, de rôle et de verrou, ainsi que les reçus de rejeu. Une révision obsolète ou une génération remplacée provoque un refus de tout le lot. Les brouillons hors ligne ne reprennent pas cette commande. Aucun changement de schéma, de droit, de dépendance ou de raccourci.

## Tâches et vérifications

- [x] CO1–CO3 · Calculer et tester les rangs voisins, ex æquo, cadres, groupes, limites et refus.
- [x] CO3–CO5 · Vérifier en transaction les ordres et les révisions. Tester avec SQLite et plusieurs connexions les refus, le rejeu et les changements simultanés.
- [x] CO1–CO5 · Relier les deux commandes et l’historique à la confirmation. Vérifier le typage et les parcours navigateur ciblés.

Le 14 décembre 2026, les 14 essais produit ciblés et les 12 passages navigateur sur Chromium, Firefox et WebKit ont réussi. Les tests de rangs couvrent 10 000 configurations, avec validation serveur du sens initial et du retour. Les trois navigateurs confirment la conservation des valeurs exactes entre `1` et `1 + Number.EPSILON` et le maintien des boutons pendant une réponse WebSocket différée. Le scénario à deux éditeurs vérifie aussi l’absence d’écriture quand l’annulation est devenue obsolète. TypeScript et Vite ont réussi. La revue indépendante et la qualification complète restent séparées de ces essais locaux.

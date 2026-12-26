# Lot 54 · Une seule façon de présenter

**But.** Présenter seul ou à plusieurs suit le même plan, comme dans Mural. Rangs 1, 5 à 9 de la [comparaison d’usage](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md).

1. **Un seul ordre** : la présentation commune suit le plan quand il existe, sinon les zones. Un seul bouton « Présenter » ; faire suivre les autres est un choix fait là, pas une seconde commande ailleurs.
2. **Plan** : volet vide avec un bouton d’ajout ; « étape » partout au lieu de « repère ».
3. **Barre de présentation** : précédent, suivant, position, suivre, terminer ; le reste (quiz, passage de main) dans un menu.
4. **Menu Animer** : le ramener à l’essentiel du [relevé](../reference-mural.md), sans rien retirer de l’application.
5. **Confirmations** : « Annuler » et le nom de l’action, jamais « Continuer ».
6. **Menu de son propre avatar** : comparer à la section 17 et combler ce qui manque.

**Déjà fait par le lot 49 (point 10).** Barre comparée à Mural : ordre et contenu déjà bons, inchangés. Le bouton de fin dit « Terminer » pour sa propre présentation, « Arrêter » pour qui conduit une présentation commune et « Quitter » pour qui la suit (`src/Presentation.tsx`). Restent ici : le plan commun, le menu de la barre et le passage de main.

**Attention.** Une présentation en cours pendant la mise à jour, une page ancienne, un visiteur, un passage de main ; l’étape masquée reste masquée pour ceux qui n’y ont pas droit. Aucun changement du schéma SQLite.

**Vérifier.** Trois personnes, trois moteurs, 1440 et 390 px, clavier ; relecture indépendante.

**Résultat (23 décembre 2026).** Les six points sont faits, dans l’ordre 1, 2, 3, 5, puis 4 et 6 ensemble.

- **Un seul ordre** : la présentation commune suit les étapes du plan, avec leurs titres, leurs consignes et leurs rideaux ; sans plan, les zones. « Présenter » ouvre toujours sa propre présentation ; « Faire suivre », dans la barre, propose aux autres de la suivre depuis l’étape affichée, et s’arrête d’un second clic. Un plan modifié ou vidé pendant la présentation est suivi aussitôt ; un plan vide que l’on remplit prend le relais des zones une seconde après le dernier ajout, sans quitter la zone montrée.
- **Plan** : le volet a toujours un bouton d’ajout : « Ajouter la sélection » si un objet est choisi, sinon « Ajouter une étape » et la liste des zones absentes. « Étape » partout.
- **Barre** : ‹ position › · Faire suivre · laser · minuteur · confettis · plan · « … » · Terminer. Sur téléphone, une seule ligne : navigation, Faire suivre, « … », Terminer.
- **Confirmations** : « Annuler » et le nom de l’action pour le vote, le mode privé, les résultats, le quiz et le commentaire.
- **Animer** : Minuteur · Mode privé · Vote › · Verrouillage › · Pointeur laser (H) · Outils des participants.
- **Son avatar** : rôle rappelé (« Propriétaire · vous animez »), être suivi, rassembler, couper les réactions, confettis, curseurs, puis réagir et chat du curseur.

## Où est chaque commande

| Commande | Avant | Maintenant |
|---|---|---|
| Lancer une présentation commune | Animer ; Réglages › Atelier | Présenter, puis « Faire suivre » |
| Quiz de la présentation | bouton au-dessus de la barre | menu « … » pour qui peut modifier ; le bouton reste pour les autres quand un quiz est ouvert, et sur le panneau ouvert |
| Passer la main, ouvrir le canevas, plein écran, notes, commentaires des participants | barre | menu « … » |
| Réagir | barre | barre pour qui suit, menu « … » pour qui conduit |
| Voile de projection | barre | menu « … », « Mettre la projection en pause » ; « Révéler la projection » vient dans la barre tant qu’elle est en pause |
| Commentaires de la zone | barre | barre pour qui suit, menu « … » pour qui conduit |
| Laser, minuteur, confettis, plan sur écran étroit | barre, sur trois lignes | menu « … » |
| Activités, Groupes d’atelier, Enregistrer l’écran | Animer | Réglages du tableau › Atelier, comme pour les autres personnes, et « Trouver une action » |
| Rassembler les participants ici | Animer et son avatar | son avatar, « Personnes » et « Trouver une action » |

## Décisions prises en autonomie

- « Arrêter », venu du lot 49, devient « Terminer » pour qui conduit : un seul mot pour finir. Qui suit garde « Quitter ».
- Faire suivre reste ouvert aux éditeurs, comme avant ce lot ; le plan se prépare toujours quand on anime.
- Une étape masquée est présentée sous son rideau à tout le monde. Une zone masquée garde son titre, comme avant ; un post-it, un texte ou une forme dit « Étape masquée ».
- Une page ancienne suit un plan : une zone lui arrive comme avant, une autre étape comme un canevas ouvert et cadré. Elle ne peut pas en prendre la conduite.
- Le quiz et les commentaires de zone restent liés aux zones de premier niveau : une étape qui n’en est pas une ne les propose pas.
- « Couper les réactions » vaut pour son écran et jusqu’à la fermeture de la page ; les siennes s’affichent toujours.
- « Outils des participants » garde ce nom, plus clair que « Barre personnalisée ».

## Relecture indépendante

Aucun point bloquant, aucune fuite vers un lien en lecture, aucun droit contourné. Corrigés, avec un essai pour les quatre premiers :

- chaque objet créé ou effacé relisait tout le plan ; il n’est relu que si l’un de ses objets, un trait de croquis ou une grille change, ou si une étape masquée revient ;
- « Terminer » avant la réponse à « Faire suivre » rouvrait la présentation ;
- remplir le plan pendant une présentation des zones déplaçait tout le monde ;
- le classement de quiz proposait des étapes qui ne sont pas des zones ;
- une relecture du plan qui échoue ne fait plus passer pour refusée une modification enregistrée ;
- une étape sortie du canevas quitte la présentation ; les commentaires ne se rouvrent pas seuls ; la page qui prend la main suit aussitôt le plan ; un message propre dit que la page de l’autre personne est trop ancienne ;
- nom de qui présente gardé sur téléphone, clavier rendu après « Replier », bouton « Faire suivre » qui ne se grise plus avec son propre nom.

## Preuves (23 décembre 2026)

- Suite produit après la dernière fusion : 3208 réussis, 0 échec, 67 ignorés.
- 39 fichiers de parcours sur la version relue : Chromium 258 sur 258, Firefox 252 et WebKit 251, 6 ignorés sur chacun (réservés à Chromium). Un échec WebKit, « les gestes faits sur un contenu se rétablissent après lui » (`content-library`), non reproduit en trois rejeux et non expliqué.
- Après la dernière fusion : 10 fichiers sur Chromium, 122 sur 122 ; 5 fichiers sur Firefox, 46 sur 46, et sur WebKit, 45 sur 46. L’explication du mode privé, arrivée avec un autre lot, couvrait parfois le bouton suivant : l’essai la valide désormais.
- Rejoués seulement en partie après cette fusion : les 34 autres fichiers sur Firefox et WebKit.

## Limites

- L’aide publique de Mural refuse la lecture automatique : la comparaison suit le relevé du dépôt.
- Le coût d’un très long plan n’a pas été mesuré, seulement réduit.
- Avec « Voir hors limites », le plan montre à qui l’ouvre des étapes hors du canevas que la présentation commune ne contient pas ; en choisir une donne un message clair.
- Une page neuve face à un serveur d’avant suit le plan seule, puis les zones quand elle fait suivre, le temps de la mise à jour.
- Une zone du plan retirée de l’ordre des zones est refusée par le classement de quiz, avec un message.
- Quelques fenêtres d’administration gardent « Confirmer… » suivi du nom de l’action.
- « Couper les réactions » n’existe pas pour un visiteur.

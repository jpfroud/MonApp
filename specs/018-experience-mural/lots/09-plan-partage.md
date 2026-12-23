# Lot 09 · Plan, présentation, partage, versions

**But.** [Référence, sections 10 et 11](../reference-mural.md#11-partage-et-informations). Tâches T18 (fin) et T19.

- Volet Plan : cartes numérotées avec consignes, masquer une étape, menu ⋮, sous-étapes, bouton Présenter en bas. Supprimer l’objet retire l’étape ; retirer l’étape ne touche pas au canevas.
- Barre de présentation : précédent, suivant, laser, minuteur, célébrer, plein écran, plan, terminer. Mural a retiré « replier » en juin 2025 : la barre s’efface et revient au survol.
- Fenêtre Partager : inviter avec un rôle, accès existants, « toute autre personne avec le lien », réglages avancés, copier le lien. Les liens publics restent soumis à `docs/security/policy.md`.
- Versions, journal d’activité et informations accessibles depuis le menu du titre.
- Existant à reprendre dans `src/App.tsx` : `OutlineRow`, `ShareDialog`, `BoardDetailsDialog`, `HistoryPanel`, `VersionsList`.

## Ce que dit la documentation publique (relue le 22 décembre 2026)

Pages : `about-mural-outlines`, `add-content-to-a-mural-s-outline`, `presentation-mode`, `share-a-link-to-your-mural`, `invite-collaborators-to-your-mural`, `Remove-collaborators-from-your-mural`, `invite-a-visitor-to-your-mural`, `password-protect-visitor-links`, `visitor-link-expiration`, `reset-visitor-access`, `Version-History`, `use-the-activity-log-and-recover-content`.

- **Plan** : volet à droite, liste ou vignettes. Double-clic pour renommer ; ⋮ : renommer, consigne, copier le lien, retirer. L’œil pose un cache sur le canevas jusqu’à ce que l’animation révèle. Glisser pour ordonner ; deux niveaux de sous-étapes, obtenus en rangeant les zones l’une dans l’autre. Ajout par clic droit, « Ajouter à », « Plan », sur une zone, un objet isolé ou un groupe d’objets. Un clic sur une étape y mène.
- **Présentation** : suit le plan ; tout le monde peut présenter, même un tableau sans plan. Le plein écran s’ouvre d’office et la barre apparaît au survol ([notes de version de 2025](https://www.mural.co/blog/product-release-notes-2025)). Les barres du canevas disparaissent. Barre en bas au centre : précédent, position, suivant · laser · minuteur · célébrer · plein écran · plan (ouvre le volet à droite) · terminer. Les flèches gauche et haut reculent, droite et bas avancent.
- **Partager** : ajouter des personnes avec un droit, puis « Envoyer » ; accès du lien pour « toute autre personne » (aucun, voir, modifier), enregistré aussitôt ; « Copier le lien » ; « Réglages avancés » : mot de passe, expiration, réinitialiser le lien. Les droits d’une personne se changent dans une liste, sur sa ligne.
- **Versions** : frise en bas du canevas ; on fait glisser un repère d’une version à l’autre. Le canevas montre la version en lecture seule, avec un bandeau et « Revenir au tableau ». « Ajouter une version » (20 versions nommées au plus) ; sélectionner des objets, « Récupérer », placer : ils s’ajoutent au tableau actuel. ⋮ : créer un tableau depuis la version, renommer, supprimer (propriétaire).
- **Journal d’activité** : entrée du menu du titre ; qui, quoi, quand ; un clic mène à l’objet ; « Récupérer » devient « Récupéré ».

## Plan du lot

| Tranche | Contenu | Fichiers |
|---|---|---|
| 1 | Fenêtre Partager | `src/sharing/` ; `ShareDialog` retiré de `src/App.tsx` |
| 2 | Volet Plan et étape masquée | `src/outline/`, `server/presentation-outline.mjs`, `server/outline-covers.mjs` |
| 3 | Barre de présentation, présentation du plan | `src/Presentation.tsx`, `src/presentation/` |
| 4 | Frise des versions, récupérer, renommer, supprimer | `src/versions/`, `server/version-management.mjs` |
| 5 | Journal d’activité, informations | `src/activity-log/` |
| 6 | Présentation comme dans Mural : plein écran, barre au survol, consigne affichée | `src/presentation/`, `src/Presentation.tsx` |
| 7 | Contrôles, relectures, fiche | |

**Données.** Aucune table, colonne ni index. L’étape masquée est un champ facultatif `hidden` de l’étape dans le JSON `steps` existant : l’image `856a63a` l’ignore à la lecture et le perd si elle réécrit le plan. Renommer et supprimer une version touchent des lignes existantes.

**Droits, inchangés sauf mention.** Un animateur est un éditeur que le propriétaire a désigné (lot 14).

| Commande | Propriétaire | Animateur | Éditeur | Commentateur, lecteur | Visiteur |
|---|---|---|---|---|---|
| Lire le plan, présenter pour soi | oui | oui | oui | oui | non |
| Modifier le plan (réservé par le lot 14) | oui | oui | non | non | non |
| Masquer, révéler une étape (nouveau) | oui | oui | non | non | non |
| Supprimer une étape masquée, en sortir un contenu | oui | oui | non (nouveau refus) | non | non |
| Inviter, changer un rôle, désigner un animateur, retirer, lien visiteur | oui | non | non | non | non |
| Annuler les invitations qui n’ont pas encore servi (nouveau) | oui | non | non | non | non |
| Versions : lire, ajouter, récupérer, renommer, supprimer | oui | non | non | non | non |
| Journal d’activité | oui | oui | oui | lecture | non |

**Négociation.** Une commande nouvelle ne s’affiche que si le serveur l’annonce dans sa réponse (`outlineCovers` dans l’instantané du tableau, `manage` dans la liste des versions). Un serveur précédent ne l’annonce pas : l’interface la masque.

## Décisions prises en autonomie

**Plan et présentation**

1. **Présenter suit le plan.** Sans étape, les zones du tableau sont présentées ; sans zone, le tableau entier. Autre option : refuser de présenter sans plan. Raison : Mural présente même sans plan, et qui présentait ses zones ne perd rien. Retour : `startPresentation` dans `src/App.tsx`.
2. **Le cache d’une étape masquée se voit chez tout le monde, animation comprise.** C’est un rideau, pas un contrôle d’accès : les membres et les visiteurs contributeurs reçoivent le contenu. Il reste lisible dans les vues Kanban et chronologie, l’historique des versions, la recherche de l’espace de travail et l’export du tableau entier. Le volet Plan le dit. Autre option : retenir le contenu côté serveur, comme le mode privé ; il faudrait filtrer toutes ces lectures. Retour : ignorer `hidden`.
3. **Masquer et révéler : les personnes qui animent**, comme dans Mural. Le serveur relit ce rôle à chaque commande. Retour : `facilitates` dans `server/store.mjs`.
4. **Modifier le plan est réservé à l’animation** depuis la fusion du lot 14, comme dans Mural. Un éditeur lit le plan et présente pour lui.
5. **Règles du cache.** Est caché ce qui tient en entier sur l’étape ; un objet qui en dépasse reste visible.
   - **Une seule règle pour qui n’anime pas : ce qui est caché le reste, ce qui est visible aussi.** Le serveur refuse de sortir un contenu de dessous le cache, de l’y glisser ou de l’y effacer, quel que soit le geste : déplacement, taille, forme, zone détachée ou entourée d’une autre, grille, annulation, récupération. Retirer ou supprimer l’étape compte comme la révéler. Un geste se juge entre son début et sa fin : ce qui se passe au milieu d’un lot ne compte pas. Déplacer l’étape avec son cache reste possible tant qu’elle ne couvre rien de plus, et tout ce qui est accepté peut s’annuler. Autre option : ne refuser que ce qui découvre ; un éditeur pourrait alors cacher le reste du tableau sans pouvoir revenir en arrière. Retour : `guard` dans `server/outline-covers.mjs`.
   - Sur un tableau dont la classification réserve le plan au propriétaire, une personne désignée n’ouvre pas non plus un cache par un autre geste.
   - Créer un objet sous un cache, ou en glisser un dessous, est refusé à tout le monde avec un message : il disparaîtrait aussitôt. Annuler ou rétablir peut y renvoyer un objet ; un message le dit alors. C’est la page qui refuse de créer : le serveur accepterait une requête fabriquée. Révéler une zone laisse masquée sa sous-étape masquée. Une étape masquée supprimée revient derrière son cache, et seule une personne qui anime la rétablit.
   - **Deux cents étapes masquées au plus par plan.** Au-delà, masquer est refusé, avec la raison. Le serveur compare chaque objet à chaque cache : sans plafond, un plan de 10 000 caches l’occuperait près d’une seconde à chaque lecture. Mural n’annonce pas de limite. Retour : `hiddenStepLimit`.
   - **Déplacer une étape masquée fait relire tout le tableau.** Pour qui n’anime pas, le serveur compare au plus 40 000 objets par seconde ; au-delà il refuse un instant et la page recommence. Retour : `comparedPerSecond` dans `server/outline-covers.mjs`.
   - Masquer et révéler laissent une trace dans l’audit de l’organisation, avec les premiers caractères de l’étape. Une personne qui anime peut aussi découvrir un contenu en supprimant ou en déplaçant l’étape : l’audit ne le note pas.
   - Limites acceptées. Un objet simplement posé sur l’étape, supprimé par une personne qui anime, revient à découvert si un éditeur le récupère après que l’étape a bougé ou rétréci. À l’inverse, un éditeur ne récupère pas un objet supprimé à l’endroit d’une étape masquée elle-même supprimée, même s’il y a été posé après elle : une personne qui anime le peut. Un éditeur peut modifier par une requête fabriquée le texte d’un objet caché, et un visiteur qui contribue sortir ses propres objets. Un jeton d’intégration du type « gérer les notes », option fermée par défaut, relit pendant une heure les notes qu’il a créées, même cachées. Qui a reçu un contenu peut toujours le recopier.
   - Copier, dupliquer, distribuer aux sous-groupes, ajouter à la bibliothèque, exporter une sélection ou une zone et capturer l’aperçu laissent de côté ce qui est masqué ; couper est refusé, comme ranger en grille des post-it qui passeraient sous un cache. Seule l’interface fait ce tri, car un membre reçoit déjà le contenu. Dupliquer le tableau ne copie pas le plan, donc pas ses caches.
   - Un lecteur sans compte, une intégration publique et les vignettes de l’accueil reçoivent à la place une zone neutre, sous son propre identifiant, sans texte ni étiquette. Une vignette déjà affichée change à la modification suivante du tableau ou au rechargement de l’accueil.
   - Créer un jeton de lecture, partager ou publier une version avertit quand une étape est masquée. Dans l’autre sens, masquer avertit quand un jeton ou une publication ouverts plus tôt montrent encore l’étape.
6. **Présenter pour soi est ouvert aux lecteurs.** « Minuteur » est réservé aux animateurs, « Célébrer » demande le droit de commenter ; les confettis se voient chez tout le monde. Le volet Plan se ferme au départ, au téléphone aussi, et se rouvre depuis la barre. Sans étape, le tableau entier se recadre avec la fenêtre jusqu’à ce qu’on déplace la vue.
7. **Plein écran d’office pour qui présente**, comme Mural. Le navigateur garde pour lui le premier Échap : il quitte le plein écran et la présentation continue dans la fenêtre. L’Échap suivant range le laser, puis quitte. Si le navigateur refuse le plein écran, la présentation s’ouvre dans la fenêtre. La présentation commune, sans équivalent dans Mural, reste dans la fenêtre. Retour : `startFullscreen` dans `src/App.tsx`.
8. **La barre s’efface après quatre secondes** et revient au survol du bas, au toucher ou au clavier. Elle reste tant qu’on la parcourt au clavier, qu’un minuteur tourne, que les notes, les commentaires ou un menu sont ouverts, ou que le voile est posé. Le toucher qui la rappelle ne choisit rien. Sans survol possible, au téléphone, elle ne s’efface pas et garde son bouton de repli. Retour : `src/presentation/use-bar-reveal.ts`.
9. **La consigne de l’étape s’affiche en entier au-dessus de la barre** pour qui présente ; l’étape se cadre dans la place qui reste, à côté du volet Plan s’il est ouvert. Un bouton la masque jusqu’à l’étape suivante. La consigne d’une étape masquée se tait pour tous pendant la présentation, et dans le volet pour qui n’anime pas ; elle reste transmise aux membres. Autre option : la laisser dans le volet. Une vidéo dans la consigne demanderait un cadre externe : non fait.
10. **Présentation commune, PDF, PowerPoint et versions présentées gardent l’ordre des zones.** Autre option : leur donner l’ordre du plan ; il faudrait décider ce que devient un post-it isolé dans un PDF. La fenêtre « Ordre de présentation » le dit.
11. **Tout objet isolé fait une étape**, tableaux, documents, graphiques, vidéos et code compris ; changer le type de l’objet garde l’étape. Plusieurs objets, un groupe compris, donnent une zone autour d’eux. Les traits libres ne font pas d’étape ; une liaison attachée suit ses extrémités. Autre option : une zone même autour d’un seul objet ; elle ajouterait un objet au tableau. Retour : ne plus envoyer l’en-tête `X-MonApp-Outline-Objects`.
12. **Une consigne s’écrit dès l’ouverture**, sans attendre le serveur. Si quelqu’un d’autre en a écrit une entre-temps, un message le dit et l’enregistrement est refusé ; rien n’est remplacé en silence. Une étape ajoutée ou déplacée ailleurs n’empêche pas d’enregistrer. Si le rôle d’animateur est retiré pendant la saisie, le texte reste à l’écran en lecture seule, à copier. Si la consigne se ferme sans que l’auteur l’ait demandé (étape masquée ou retirée, accès réduit, connexion perdue), une fenêtre lui rend son texte.

**Partager**

13. **Deux adresses, deux boutons.** « Copier le lien » donne l’adresse réservée aux personnes qui ont accès. Avec un lien visiteur, le bouton principal devient « Copier le lien visiteur » et « Copier le lien privé » reste à côté. Mural n’a qu’une adresse. Raison : ne jamais diffuser un accès public en croyant copier un lien privé. Retour : garder le premier bouton dans `ShareDialog.tsx`.
14. **Un lien visiteur expire toujours** (24 heures par défaut, 7 jours au plus) et n’existe pas tant qu’on ne l’a pas choisi. Mural propose « jamais ». Raison : politique de sécurité.
15. **Changer les réglages d’un lien visiteur en service en crée un nouveau**, après confirmation. Mural les change sur place. Raison : le serveur ne garde qu’une empreinte de l’adresse (`server/visitor-links.mjs:94-103`) et le schéma est figé. L’ancienne adresse cesse aussitôt ; la nouvelle n’est connue que de l’onglet qui l’a créée. Un remplacement interrompu laisse le tableau fermé et le dit. Les réglages d’un lien retiré restent dans la fenêtre pour le suivant.
16. **Inviter par adresse sans serveur de courrier.** En production, le serveur refuse l’ajout direct : l’adresse et le rôle préparent une invitation à usage unique de 24 heures, à envoyer depuis sa messagerie ou à copier. Inviter de nouveau la même adresse, majuscules ou non, annule l’invitation précédente ; si elle avait déjà servi, la fenêtre le dit. Un bouton annule celle qui vient d’être créée, un autre toutes celles qui n’ont pas servi.
17. **Un rôle se change sur la ligne de la personne**, « Peut animer » compris : la liste séparée du lot 14 est retirée. Donner ce rôle à un lecteur lui donne d’abord le droit de modifier ; perdre ce droit retire l’animation du même coup. Si la seconde moitié d’un changement échoue, la fenêtre dit ce qui a déjà changé. La commande n’ajoute jamais personne et ne révèle pas si un compte existe. Au clavier, le choix ne s’applique qu’avec Entrée : parcourir la liste avec les flèches ne change aucun droit.

**Versions et journal**

18. **Versions réservées au propriétaire**, alors que Mural les ouvre aux éditeurs : une version contient des objets supprimés depuis. Ouvrir ce droit est une décision du propriétaire.
19. **Une version garde ses commandes derrière ⋮.** « Détails et partage de la version » mène à l’aperçu, à la comparaison, au lien de lecture et à la publication, qui n’existent pas dans Mural. « Créer un tableau depuis cette version » ouvre la fenêtre de copie privée. Seules les versions nommées se renomment et se suppriment.
20. **Renommer compare le nom lu** : si un autre onglet l’a changé, la demande est refusée et la liste relue. **Supprimer** est définitif, refusé sur un tableau gelé, et coupe le lien de lecture et la publication de la version. La confirmation le dit. L’historique de ses publications part avec elle ; le garder demanderait une évolution du schéma. Renommer, supprimer et annuler une invitation laissent une trace dans l’audit, pour un tableau d’organisation seulement : un tableau personnel n’a pas d’audit.
21. **Récupérer ajoute des objets neufs**, 200 au plus, posés d’un clic ; deux doigts déplacent la vue sans poser. « Annuler » les retire. Ne reviennent pas : le responsable d’une carte, le fichier d’une vidéo, les types de colonnes et la mise en forme des cellules d’une grille ; un message le dit. Indisponible en mode privé, en sous-groupe, pendant une présentation et hors ligne.
22. **« Historique » devient deux entrées du menu du titre**, comme dans Mural : « Historique des versions » pour le propriétaire, « Journal d’activité » pour tous les membres. L’ordre des autres entrées ne change pas.
23. **Le journal regroupe** les modifications de suite d’un même objet par une même personne. Il ne nomme ni ne cite le contenu d’une étape masquée. Une suppression se récupère pendant 30 minutes, règle existante du serveur ; le volet le dit. Changer de compte dans un autre onglet arrête la lecture.

## Résultat

À remplir par la sous-session.

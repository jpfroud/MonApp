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
   - **Déplacer une étape masquée fait relire tout le tableau.** Pour qui n’anime pas, le serveur compare au plus 40 000 objets par seconde ; au-delà il refuse un instant et la page recommence. Les visiteurs d’un même tableau partagent cette limite : ouvrir une visite de plus n’en donne pas d’autre. Retour : `comparedPerSecond` dans `server/outline-covers.mjs`.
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

Livré : T19 en entier et la moitié « plan et présentation » de T18. T18 reste ouverte pour les commentaires (lot 08).

### Ce qu’on voit de nouveau

- **Plan.** Cartes numérotées en liste ou en vignettes, double-clic pour renommer, menu ⋮ (renommer, consigne, copier le lien, monter, descendre, retirer), œil pour masquer sur le canevas, sous-étapes, « Présenter » en bas. ↑ et ↓ vont d’étape en étape et la vue suit. Clic droit, « Ajouter à », « Plan de présentation » : un objet, plusieurs ou un groupe.
- **Présentation.** Plein écran d’office. Barre en bas au centre : précédent, position, suivant, laser, minuteur, célébrer, plein écran, plan, quitter ; elle s’efface et revient au survol. La consigne de l’étape se lit au-dessus. L’étape et son titre se cadrent dans la place qui reste, au téléphone aussi. Sans plan ni zone, le tableau entier se présente.
- **Partager.** Une seule fenêtre : inviter une ou plusieurs adresses avec un rôle, changer ou retirer un accès sur la ligne de la personne, « Peut animer » compris, ouvrir ou fermer un lien pour « toute autre personne », régler son expiration et sa phrase secrète, copier le lien.
- **Versions.** Frise plein écran en bas du canevas, version en lecture seule, « Récupérer » des objets choisis, ⋮ pour créer un tableau, renommer, supprimer.
- **Journal d’activité et informations.** Deux entrées du menu du titre. Le journal dit qui a fait quoi et quand, mène à l’objet et récupère une suppression.

### Contrôles

Réellement passés, le 23 décembre 2026 :

- **Sur la fusion `78e54b56`** : types, construction, 143 essais produit sur le plan, le rideau, les grilles, les commentaires et les visiteurs, 140 réussis et 3 ignorés ; Chromium, 3 fichiers de parcours, 23 réussis et 1 échec, celui du visiteur, adapté au nouvel écran du lot 11 puis réussi. Fusion suivante, `11e8501a` : types, construction et 89 essais du rideau, de la bibliothèque et des visiteurs, tous réussis. Depuis, types et construction seulement.
- **Avant la fusion, sur `e81d56fa`**, 20 fichiers de parcours : Chromium 184 réussis et 1 échec corrigé (23 fichiers) ; Firefox 167 réussis, aucun échec ; WebKit 162 réussis et 5 échecs. Rejoués seuls, quatre des cinq passent, dont un essai corrigé ; `visitor-contribution:644` dépasse encore son délai à la fermeture des pages.
- **Suite produit complète** : 2 340 réussis sur 2 402 au premier envoi, 61 ignorés, 1 échec d’un autre lot corrigé depuis. Sur `bc2bc59a`, elle a été arrêtée par la pause à 1 577 réussis et aucun échec.
- **À la reprise, sur `e30fd31a`** : types, construction, `pnpm check`, 25 essais produit du rideau et des visiteurs, 8 fichiers de parcours du plan et de la bibliothèque sous Chromium, 105 réussis, aucun échec. Les deux parcours ajoutés passent aussi sous Firefox et WebKit, et échouent sans la correction qu’ils gardent.
- **Écrans regardés** : Partager à 1440 et 390 px, présentation à 1440, 1200 et 390, plan à 1440 et 390, versions, journal et rideau du visiteur à 1440. Au téléphone, la liste du plan remontait de 38 px sous le doigt quand on masquait une étape : corrigé.
- **Preuve de la garde** : la version précédente fait échouer six des nouveaux essais.

**Relectures.** Plan revu avec `plan-eng-review` avant le code. Deux relectures indépendantes, produit et sécurité, après chaque envoi ; leurs constats sont corrigés, ou écrits dans la décision 5. La garde réécrite ensuite n’a pas encore été relue par une autre session.

### Mesures

Conteneur de développement, base locale, tableau de 4 800 objets dont 200 zones au plan.

- Un éditeur qui n’anime pas déplace ou supprime un objet en 2 ms environ ; en 7 ms quand 200 étapes sont masquées, le plafond.
- Avec ces 200 rideaux, il déplace une étape masquée en 60 ms environ, et en 75 ms sur 10 000 objets. Au-delà de 40 000 objets comparés dans la seconde, le refus prend 8 ms au plus.
- Avant le plafond, 10 000 zones masquées occupaient le serveur 950 ms par lecture du tableau.

### Écarts connus

- La présentation commune ne liste que les zones : une étape faite d’un autre objet n’y figure pas (décision 10).
- La recherche de l’espace de travail montre à un membre le contenu d’une étape masquée.
- Le journal ne relève ni les arrivées, ni les exports, ni les commandes d’animation.
- Une invitation en attente ne se retrouve plus par adresse une fois la fenêtre fermée : le serveur n’en garde qu’une empreinte. Toutes s’annulent d’un coup.
- L’historique de publication d’une version disparaît avec elle ; sa suppression reste dans l’audit de l’organisation. Le garder demanderait une évolution du schéma.
- Les limites acceptées du rideau sont dans la décision 5.

### Retour arrière

L’image `856a63a` lit ces données. Elle ignore les étapes masquées et les perd à la première modification du plan : révéler ce qui doit l’être avant de revenir en arrière. Les versions renommées gardent leur nom, les versions supprimées ne reviennent pas. Voir `docs/operations/rolling.md`.

### Hors de la zone du lot

Branchements au minimum :

- lot 11 : `src/VisitorBoard.tsx` et `src/visitor-board-api.ts` (rideau et refus de création), repris depuis par ce lot dans son nouvel écran ;
- lot 14 : `src/facilitation/LiveTimer.tsx` (compte à rebours dans la barre), `MemberRole.tsx` retiré, règles mortes de `facilitation.css` retirées, commentaire de `RefusedText.tsx` ;
- lot 15 : `src/admin/audit-labels.ts` et `src/admin/AuditLog.tsx` (libellés des nouveaux événements), `server/board-preview.mjs` (rideau) ;
- bibliothèque : `src/content-library/SaveToLibrary.tsx` et `server/scene-placement.mjs` (contenu masqué laissé de côté) ;
- communs : `src/Canvas.tsx` (dépôt dans une zone masquée), `src/area-layout.ts` (grille sous un rideau), `src/error-text.ts` (message quand le serveur ne répond pas), `server/frame-hierarchy.mjs`, `server/note-cluster-layout.mjs` et `src/frame-layout.ts` (réunir autre chose que des post-it dans une zone), `src/export-coverage.ts` (`shownBox` exportée), `src/board-files.ts` (import qui cassait un essai Visio, venu d’un autre lot).

### À valider par une personne

- Le contenu d’une étape masquée reste transmis aux membres et aux visiteurs contributeurs.
- La suppression définitive d’une version nommée.
- L’ouverture des liens sans compte, toujours fermée par défaut.

## Reprise

Pause du 23 décembre 2026. Tout le code est poussé : aucun correctif à appliquer.

**Fait depuis `b22a670e`.** La garde du serveur juge un geste entre son début et sa fin, la relecture de grands tableaux est limitée, une étape masquée supprimée ne revient plus à découvert. Une consigne ou un titre s’enregistre même si le plan change ailleurs, et un texte non enregistré est rendu. Annuler sous un rideau et ranger une grille sous un rideau sont expliqués. Décisions 5, 12 et 20, TM-059 et contrôles sont à jour.

**Reste, dans l’ordre.**

1. Suite produit complète sur la tête de la branche.
2. Firefox et WebKit : `outline-covers`, `presentation-bar`, `board-sharing-dialog`, `presentation-outline`, `presentation-plan`, puis `visitor-contribution:644` sous WebKit s’il existe encore.
3. Relecture par `enterprise-security-reviewer` de la garde réécrite : `server/outline-covers.mjs`, `server/outline-covered-view.mjs` et leurs appels dans `server/store.mjs`, à côté de `objectThreads` du lot 08. Elle a été arrêtée avant tout résultat. À trancher avec elle : le nouvel écran du lot 11 appelle la garde sans identifiant (`behindCurtain` dans `server/visitor-board-edits.mjs`), donc tous les visiteurs partagent le même crédit de lecture (`credits` dans `outline-covers.mjs`) et l’un peut faire patienter les autres. Une clé par visite suffirait.
4. Un essai à ajouter : dans la bibliothèque, « Le contenu que le plan masque n’est pas enregistré. » reste affiché quand le premier envoi échoue et que l’étape est révélée avant le second (`src/content-library/SaveToLibrary.tsx`).
5. Écran à regarder à 1440 et 390 px : la ligne d’état du volet Plan, avec « Masquée ici. Un jeton ou une version publiée plus tôt la montre encore. ».
6. Compléter « Contrôles » et « Relectures » ci-dessus, puis envoyer le compte rendu à la session parente. T18 reste ouverte pour la moitié du lot 08.

**Prochaine action exacte.** Fusionner la branche, puis lancer `scripts/agent/product-suite.sh` et demander la relecture du point 3 pendant qu’elle tourne.

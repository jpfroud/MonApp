# Lot 09 · Plan, présentation, partage, versions

**But.** [Référence, sections 10 et 11](../reference-mural.md#11-partage-et-informations). Tâches T18 (fin) et T19.

- Volet Plan : cartes numérotées avec consignes, masquer une étape, menu ⋮, sous-étapes, bouton Présenter en bas. Supprimer l’objet retire l’étape ; retirer l’étape ne touche pas au canevas.
- Barre de présentation : précédent, suivant, laser, minuteur, replier, plan, terminer.
- Fenêtre Partager : inviter avec un rôle, accès existants, « toute autre personne avec le lien », réglages avancés, copier le lien. Les liens publics restent soumis à `docs/security/policy.md`.
- Versions, journal d’activité et informations accessibles depuis le menu du titre.
- Existant à reprendre dans `src/App.tsx` : `OutlineRow`, `ShareDialog`, `BoardDetailsDialog`, `HistoryPanel`, `VersionsList`.

## Ce que dit la documentation publique (relue le 22 décembre 2026)

Pages : `about-mural-outlines`, `add-content-to-a-mural-s-outline`, `presentation-mode`, `share-a-link-to-your-mural`, `invite-collaborators-to-your-mural`, `Remove-collaborators-from-your-mural`, `invite-a-visitor-to-your-mural`, `password-protect-visitor-links`, `visitor-link-expiration`, `reset-visitor-access`, `Version-History`, `use-the-activity-log-and-recover-content`.

- **Plan** : volet à droite, liste ou vignettes. Double-clic pour renommer ; ⋮ : renommer, consigne, copier le lien, retirer. L’œil pose un cache sur le canevas jusqu’à ce que l’animation révèle. Glisser pour ordonner ; deux niveaux de sous-étapes, obtenus en rangeant les zones l’une dans l’autre. Ajout par clic droit, « Ajouter à », « Plan ». Un clic sur une étape y mène.
- **Présentation** : suit le plan ; tout le monde peut présenter. Les barres du canevas disparaissent. Barre en bas au centre : précédent, position, suivant · laser · minuteur · célébrer · plein écran · plan (ouvre le volet à droite) · terminer. Les flèches gauche et haut reculent, droite et bas avancent.
- **Partager** : ajouter des personnes avec un droit, puis « Envoyer » ; accès du lien pour « toute autre personne » (aucun, voir, modifier), enregistré aussitôt ; « Copier le lien » ; « Réglages avancés » : mot de passe, expiration, réinitialiser le lien. Les droits d’une personne se changent dans une liste, sur sa ligne.
- **Versions** : frise en bas du canevas ; on fait glisser un repère d’une version à l’autre. Le canevas montre la version en lecture seule, avec un bandeau et « Revenir au tableau ». « Ajouter une version » (20 versions nommées au plus) ; sélectionner des objets, « Récupérer », placer : ils s’ajoutent au tableau actuel. ⋮ : créer un tableau depuis la version, renommer, supprimer (propriétaire).
- **Journal d’activité** : entrée du menu du titre ; qui, quoi, quand ; un clic mène à l’objet ; « Récupérer » devient « Récupéré ».

## Plan du lot

| Tranche | Contenu | Fichiers |
|---|---|---|
| 1 | Fenêtre Partager | `src/sharing/` ; `ShareDialog` retiré de `src/App.tsx` |
| 2 | Volet Plan et étape masquée | `src/outline/`, `server/presentation-outline.mjs`, `server/outline-covers.mjs` |
| 3 | Barre de présentation, présentation du plan | `src/Presentation.tsx`, `src/presentation/` |
| 4 | Frise des versions, récupérer, renommer, supprimer | `src/versions/`, `server/versions.mjs` |
| 5 | Journal d’activité, informations | `src/activity/`, `src/board-shell/` |
| 6 | Contrôles, relectures, fiche | |

**Données.** Aucune table, colonne ni index. L’étape masquée est un champ facultatif `hidden` de l’étape dans le JSON `steps` existant : l’image `856a63a` l’ignore à la lecture et le perd si elle réécrit le plan. Renommer et supprimer une version touchent des lignes existantes.

**Droits, inchangés sauf mention.**

| Commande | Propriétaire | Éditeur | Commentateur, lecteur | Visiteur |
|---|---|---|---|---|
| Lire le plan, présenter pour soi | oui | oui | oui | non |
| Modifier le plan | oui | oui | non | non |
| Masquer, révéler une étape (nouveau) | oui | non | non | non |
| Inviter, changer un rôle, retirer, lien visiteur | oui | non | non | non |
| Versions : lire, ajouter, récupérer, renommer, supprimer | oui | non | non | non |
| Journal d’activité | oui | oui | lecture | non |

**Négociation.** Une commande nouvelle ne s’affiche que si le serveur l’annonce dans sa réponse (`coversSupported` dans le plan, `manage` dans la liste des versions). Un serveur précédent ne l’annonce pas : l’interface la masque.

## Décisions prises en autonomie

1. **Présenter suit le plan.** Sans étape dans le plan, les zones du tableau sont présentées, comme avant. Autre option : refuser de présenter sans plan. Raison : même résultat que Mural avec un plan, rien de perdu sans. Retour : `presentationSteps` ne rend que les zones.
2. **Le cache d’une étape masquée se voit chez tout le monde, animation comprise.** C’est un rideau, pas un contrôle d’accès : le contenu reste dans les données reçues par les membres, et l’interface le dit. Autre option : retenir le contenu côté serveur, comme le mode privé ; il faudrait filtrer aussi exports, recherche, historique et commentaires. Retour : ignorer `hidden`.
3. **Masquer et révéler : propriétaire seul**, comme les autres commandes d’animation. Le lot 14 l’ouvrira aux animateurs.
4. **Modifier le plan reste ouvert aux éditeurs**, alors que Mural le réserve à l’animation : retirer un droit existant gênerait des équipes. À revoir avec le lot 14.
5. **Deux adresses, deux boutons.** « Copier le lien » donne l’adresse réservée aux personnes qui ont accès ; l’adresse visiteur se copie dans son propre bloc. Mural n’a qu’une adresse. Raison : ne jamais diffuser un accès public en croyant copier un lien privé.
6. **Un lien visiteur expire toujours** (24 heures par défaut, 7 jours au plus) et n’existe pas tant qu’on ne l’a pas choisi. Mural propose « jamais ». Raison : politique de sécurité.
7. **Versions réservées au propriétaire**, alors que Mural les ouvre aux éditeurs : une version contient des objets supprimés depuis. Ouvrir ce droit est une décision du propriétaire.
8. **Inviter par adresse sans serveur de courrier.** En production, le serveur refuse l’ajout direct : l’adresse et le rôle préparent une invitation à usage unique de 24 heures, à envoyer depuis sa messagerie ou à copier.

## Résultat

À remplir par la sous-session.

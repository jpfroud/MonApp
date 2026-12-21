# Consulter le plan à côté du tableau et partager une étape

Le [parcours de Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) place le plan sur le côté et propose un lien vers une étape. Canevif doit garder le contexte du canevas et limiter la répétition de grands boutons tout en conservant les commandes clavier et tactiles.

## Critères et plan technique

- **LP1** À partir de 900 px placer le dialogue du plan à droite. Conserver la commande de fermeture, Échap, le retour du focus et le cadrage au choix d’une étape. En liste, présenter les commandes courantes dans une rangée compacte. Conserver le nom accessible de chaque commande, une indication au survol et un focus visible. Sur écran étroit, permettre le retour à la ligne. Conserver la bascule liste et tuiles, ainsi que l’édition des titres et consignes.
- **LP2** Dans le plan local, proposer **Copier le lien** dans le menu du repère à une personne connectée autorisée à copier le contenu. Ajouter au lien interne du tableau uniquement le fragment `#step=<identifiant>&generation=<entier>`. Aucune invitation, consigne, donnée de session ou autorisation dans le lien. En cas de refus du presse-papiers, proposer le lien sélectionnable. Limiter le retour visuel au plan et au repère courants, sans fermeture du plan.
- **LP3** L’ouverture du lien par un membre autorisé cadre la version courante de la source épinglée, y compris une zone intérieure, en respectant les contrôles du tableau et du plan. Au retour d’une lecture du Plan avec le compte actif, vérifier l’identité du repère, sa génération et son admissibilité. Ne pas cadrer un objet à la suite d’un retrait, d’une réutilisation d’identifiant ou d’une navigation survenue pendant la lecture. Un membre sans accès ne reçoit aucun contenu et le lien ne permet pas de rejoindre la présentation. Le SSO automatique reste réservé à l’entrée principale. Les liens visiteurs, les liens d’objets et les invitations gardent leurs propres parcours.
- **LP4** Vérifier les commandes depuis la souris et le clavier, la largeur utile et la lisibilité, le lien ouvert depuis un deuxième compte, les retours du presse-papiers et le comportement si l’objet ou la session change. Pas de modification de rôle, d’API ou de stockage.

## Tâches

- [x] LP1 · Plan latéral et commandes compactes.
- [x] LP2 et LP3 · Copie et ouverture d’un repère de la bonne génération.
- [x] LP4 · Contrôles navigateur et revue.

## Choisir les étiquettes et types pendant une recherche

Le [panneau de recherche Mural](https://support.mural.co/s/article/find-content-in-a-mural) propose des filtres avec le nombre d’objets correspondants. Les filtres Canevif de type et d’étiquette doivent eux aussi permettre de choisir les valeurs présentes et d’en connaître le nombre avant de filtrer. Conserver la saisie exacte, notamment lorsqu’une étiquette ne figure plus dans le tableau.

- [x] RF1 · Afficher les comptes par type sur la scène visible et les comptes par étiquette pour le type actif. Compter une note une fois par clé insensible à la casse. Ne pas compter les copies dont l’original est indisponible. Les compteurs décrivent les valeurs de filtrage disponibles dans la scène et restent indépendants de la recherche textuelle et des autres filtres, comme pour les couleurs.
- [x] RF2 · Un membre, y compris lecteur, choisit une étiquette directement dans la liste. Une étiquette active reste accessible avec un compte nul si une modification distante ou un changement du type la retire des choix courants. Le changement de filtre reprend à la première page et ne modifie aucun objet. La remise à zéro efface également la saisie exacte.
- [x] RF3 · Limiter à 200 les choix d’étiquette affichés simultanément pour un grand tableau. La saisie exacte permet aussi de rechercher des choix par fragment et de sélectionner une étiquette située au-delà des premiers choix. Maintenir le choix actif dans la liste et conserver les résultats exacts déjà pris en charge.
- [x] RF4 · Vérifier les filtres combinés, la saisie libre, le lecteur, la confirmation d’une mutation depuis une seconde connexion et le retour à zéro sur les trois moteurs. Réutiliser la scène déjà projetée et les contrôles d’accès existants. Aucun changement de stockage, de droit ni de contrat réseau.

Le 21 décembre 2026, 72 scénarios navigateur ont réussi sous Chromium, Firefox et WebKit (`sticky-search-color`, `sticky-search-editor`, `board-outline-focus`, `sticky-tags`, `sticky-tags-selection`). Ils comprennent un catalogue de 208 étiquettes, les comptes insensibles à la casse, la disparition distante d’un choix actif, les filtres combinés, la réinitialisation tactile et la révocation de lecture sur une copie liée, dont les données d’origine restent hors des compteurs. TypeScript et Vite ont réussi.

La revue indépendante a vérifié la projection des copies liées et les droits. Le choix « Tous les objets » annonce maintenant le nombre de repères indisponibles inclus dans la vue générale. Les compteurs de types et d’étiquettes les excluent. Le tri du catalogue est mémorisé par scène et type, et la saisie parcourt la liste déjà ordonnée jusqu’aux 200 premiers choix correspondants, en conservant la sélection. Choisir la saisie exacte rend immédiatement son champ actif au clavier. Le typage, la compilation et les 57 passages de recherche, Plan et téléchargement sur les trois moteurs ont réussi après intégration de ces ajustements au candidat.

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

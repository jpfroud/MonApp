# Recette du classement invité

Cette procédure s’applique au candidat qui implémente le [contrat](contracts/api.md). La [matrice](matrice-recette.md) donne les résultats attendus et les preuves à conserver. Utiliser uniquement des comptes et des bulletins synthétiques.

## Préparer le bac

1. Utiliser le build figé et l’installation de recette HTTPS du projet avec une base SQLite éphémère. Vérifier la révision Git, le digest de l’image, l’heure et l’origine de la Route.
2. Créer un propriétaire de tableau, un membre ordinaire et les profils de navigateur invités de la matrice. Chaque invité garde ses propres cookies. Tester d’abord le réglage désactivé. Les parcours existants d’invitation, de réponse et de publication du classement membre doivent fonctionner. Les nouvelles commandes restent indisponibles.
3. Activer `CANEVIF_AUDIENCE_QUIZ_RANKING=1` dans ce bac et reprendre la vérification avec l’origine et les cookies sécurisés. Conserver la même base pour comparer le comportement après redémarrage. Vérifier les traces sans collecter code, cookie, portée de session ou identifiant interne d’invité. [Invitation d’organisation](../003-audience-activites-organisation/spec.md)

## Jouer les deux manches

1. Dans une présentation commune, ouvrir **Quiz de la présentation** et préparer deux manches au barème fixe et un cadre final. Démarrer la première manche. Ouvrir **Participation sans compte**, créer l’invitation, puis choisir **Lier l’invitation en cours**. Refaire la demande et vérifier qu’une autre invitation ou un autre compte ne peut changer la liaison.
2. Réaliser les inscriptions et bulletins du jeu de référence. Laisser un compte répondre sans consentement et essayer d’inscrire un autre après son premier bulletin. Vérifier que les résultats agrégés ordinaires incluent leurs réponses conformément à leurs règles.
3. Fermer la première manche, ouvrir la deuxième, puis choisir **Participation sans compte → Partager l’activité suivante** et confirmer le passage. Recharger un des navigateurs invités. Confirmer le maintien de la même participation et envoyer les derniers bulletins, y compris les corrections de la matrice.
4. Fermer la deuxième manche. Publier le classement membre depuis le cadre final et vérifier que cette action laisse le classement invité privé. Depuis la session du propriétaire qui anime, publier ensuite le classement invité. Les rangs attendus sont 1, 2, 2 et 4, pour les totaux 2 000, 1 000, 1 000 et 0.
5. Vérifier le résultat personnel, la pagination à partir de la deuxième page sur le jeu étendu, la stabilité après rechargement et les refus des curseurs hors cohorte. Jouer le parcours au clavier sur une largeur de 360 px dans Chromium, Firefox et WebKit.

## Vérifier les retraits et la reprise

1. Utiliser les cas de la matrice pour l’expiration, la sortie, l’avance hors de l’exécution, la rotation, la révocation, la classification et les changements de politique ou de preuve SSO. Vérifier que la vue efface les résultats et que les contrôles s’appliquent aussi à une demande ancienne et au rejeu.
2. Arrêter un bac avant la confirmation et un autre après publication. Récupérer la sauvegarde, vérifier son empreinte et restaurer chaque copie dans un PVC ou un volume distinct. Vérifier les scores, les bulletins et les droits en suivant les scénarios de retour d’image. Rejouer aussi une sauvegarde antérieure à un retrait. Réappliquer le retrait depuis la preuve prévue pour la reprise ou garder le classement désactivé tant que l’autorisation retrouvée peut servir. [Sauvegarde et restauration](../../docs/operations/runbook.md#sauvegarde-et-restauration)
3. Sur la tranche fixe, préparer aussi une manche à bonus. Jouer la participation ordinaire et le classement membre. La commande invitée doit indiquer que le barème complet n’est pas encore disponible. À la tranche US4, vérifier les cas de vitesse de la matrice avec l’horloge du serveur contrôlée.

Consigner le commit, le digest, l’origine, le moteur, les cas passés et les écarts. La recette au plafond d’audience vérifie la collecte, la publication et la coédition séparément. La configuration de recette avec des données synthétiques ne constitue pas une décision d’ouverture à des audiences réelles.

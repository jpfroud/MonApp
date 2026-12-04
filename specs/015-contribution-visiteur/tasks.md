# Tâches · Contribution visiteur

## I1 · Parcours de post-it

- [x] T001 [US1] Ajouter l’émission explicite et l’admission de contribution à la gestion des liens visiteurs. Préserver la lecture existante avec et sans phrase secrète et vérifier le refus du nouveau format sur l’ancien serveur. A01, A02, A04. [Tests produit](../../tests/product/visitor-links.test.mjs) · [Retour de version sur volume synthétique](../../.local/015-admission-retour.log)
- [x] T002 [US2] Ouvrir la commande bornée de post-it et persister scène, version et reçu dans une transaction. Vérifier rejeu, champs invalides, verrou, génération, autre lien, autre tableau, accès lecture seule, rejet du reçu après retrait et absence d’attribution membre. A03, A04, A05. [Recette HTTP](../../tests/product/visitor-links.test.mjs)
- [x] T003 [US2] Publier les révisions auprès des membres et dans la projection visiteur. Vérifier la diffusion membre et l’ordre du flux de lecture déléguée avec les deux journaux. Ajouter générations des post-it, filtrage, rattrapage, présence sans identité de compte et fermeture du canal en direct. A02, A04, A06. [Recette serveur](../../tests/product/visitor-live.test.mjs)
- [x] T004 [US1] Ajouter le choix du rôle dans **Partager**, décrire la portée du lien et identifier le rôle sur la page d’ouverture. A02. [Recette TLS](../../tests/browser/visitor-contribution.spec.mjs)
- [x] T005 [US2] Raccorder le double-clic, le texte et le déplacement au canevas visiteur. Rendre la file locale cohérente avec le reçu et avec les gardes de génération. Vérifier deux navigateurs simultanés et persistance. A02, A03. [Recette TLS](../../tests/browser/visitor-contribution.spec.mjs)
- [x] T006 [US3] Éprouver le parcours personnel sous TLS et les changements de cycle de vie sur le même volume. Les trois moteurs, le redémarrage, l’expiration, le placement, le retour au moteur historique avec révocation, l’aller-retour d’archivage, le transfert et la sauvegarde restaurée sont vérifiés. Le paquet immuable passe le contrôle conteneur standard et le témoin TLS d’admission, d’écriture, de redémarrage et de révocation. A01–A05. [Preuve du conteneur](../../.local/015-live-container-visitor-ac9fda64-3645-4e83-a99d-fc374bc6c3f7.json)

## I2 · Étendre les gestes et l’historique

- [x] T007 [US2] Raccorder l’attribution d’historique visiteur et l’annulation par auteur pour les commandes prises en charge. Les trois moteurs, la portée privée, les conflits, les dépendances, le redémarrage, la sauvegarde et le retour sur le binaire précédent passent. A03, A04. [Recette HTTPS](../../tests/browser/visitor-contribution.spec.mjs) · [Recette produit](../../tests/product/visitor-live.test.mjs) · [Retour de version](../../.local/015-t007-retour-sauvegarde.log)
- [ ] T008 [US2] Étendre l’édition à chaque famille d’objets que la politique autorise, avec commandes et projections propres. Éprouver les conflits, les objets liés, les formats riches, les commentaires et les contributions d’atelier selon leurs droits. A02–A05.

## I3 et I4 · Organisation et qualification

- [ ] T009 [US3] Raccorder l’activation dédiée à l’organisation. Vérifier la combinaison propriétaire, classification effective, posture SSO, durée et placement dans les transactions et pour les connexions ouvertes. A03–A05.
- [ ] T010 [US3] Vérifier la coupure de la politique, le changement de placement et de classification sur le volume sauvegardé et dans les deux versions de l’application. A01, A04, A05.
- [ ] T011 [US2] Porter la qualification d’atelier mixte au seuil du projet à 120 éditeurs en vérifiant capacité, fluidité, isolation et convergence. Mesurer un accès derrière ingress partagé, éviter une lecture complète par révision et éprouver les changements projetés et le rattrapage. Documenter et qualifier le déploiement OpenShift partagé. A02 et A06.

T001 précède les commandes et la projection. T002 et le format du reçu précèdent T003 et T005. T004 peut avancer une fois la réponse d’émission définie. T006 vérifie le premier parcours complet. T007 et T008 s’appuient sur les mêmes modèles d’attribution et d’autorisation. T009 précède T010. T011 exige les preuves des incréments précédents.

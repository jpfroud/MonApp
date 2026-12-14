# Verrouiller une sélection d’objets

Ce complément du [tableau collaboratif](spec.md) reprend le [verrouillage d’une sélection dans Mural](https://support.mural.co/s/article/lock-and-unlock-objects). Un membre en édition peut immobiliser le texte, les post-it et les formes d’une activité sans perdre sa sélection. Le verrou ordinaire reste accessible aux éditeurs. Le verrou d’animation reste réservé au propriétaire sur ses cibles actuelles.

## Critères d’acceptation

- **VS1** Un éditeur sélectionne de 2 à 32 objets autonomes parmi les post-it, paragraphes, rectangles et ellipses, y compris plusieurs objets d’une même famille. La barre et le clic droit proposent **Verrouiller la sélection** si un objet est ouvert et **Déverrouiller la sélection** si tous sont verrouillés. Les post-it seuls conservent leurs libellés, leurs groupes complets et leur compatibilité.
- **VS2** Sur le canevas, **Ctrl/⌘ + Maj + L** déverrouille les verrous ordinaires de la sélection si au moins un objet est verrouillé. Sinon le raccourci verrouille la sélection. **Maj + F10** donne aussi accès au menu. Un changement distant entre l’appui et le clic ne doit jamais inverser le geste.
- **VS3** Chaque geste validé produit une seule action d’historique. Annuler restaure les états individuels, rétablir les applique de nouveau. Seuls les objets dont l’état change reçoivent une modification de verrou. Le contenu, la position, les dimensions et les styles de chaque objet sont conservés. Quand les deux réponses se perdent après l’écriture, **Confirmer le changement de verrou** retrouve le reçu et l’historique, même après désélection.
- **VS4** La nouvelle sélection exige des objets confirmés, visibles, centrés dans les limites déclarées, hors groupe, cadre, carte mentale, copie liée et commandes de prototype. Un type incompatible, une cible remplacée, une conversion, un verrou modifié depuis l’observation ou un verrou d’animation bloque le lot entier, même pour le propriétaire et même sur un objet déjà dans l’état voulu. Le rejeu d’une commande enregistrée ou d’un conflit sur les objets ne doit jamais changer le résultat.
- **VS5** Seuls les membres en édition sur une connexion compatible accèdent à la commande hors présentation, tour privé ou sous-groupes. Une présentation commune démarrée après l’observation bloque l’écriture sur le serveur. Elle suspend aussi l’annulation et le rétablissement. Les deux commandes restent disponibles à la fin de la présentation. Un client antérieur reçoit les changements confirmés. Un serveur antérieur garde son parcours des post-it seuls. Si la connexion perd la capacité, l’éditeur retire les tentatives et entrées d’historique incompatibles sans les rejouer. Les commandes et entrées d’historique des post-it seuls restent utilisables. Le verrou d’animation groupé et la sélection automatique par famille restent hors de cette tranche.

## Plan et contrôle des exigences

Le parcours réutilise le lot ordinaire transactionnel et le reçu du premier changement. Des appels unitaires pourraient laisser une partie du tableau verrouillée. La capacité WebSocket `selectionLockBatches` annonce le contrat étendu. Le corps de `POST /object-lock` ajoute `selection: true` uniquement pour ce contrat, afin que le serveur précédent le refuse et que le reçu distingue les deux contrats. L’ancien contrat continue de refuser tout autre type que le post-it.

Le service vérifie le compte, la session, les droits courants et la portée, puis relit toutes les cibles dans la transaction avant la première écriture. La vérification de révision concerne le verrou, le type et la génération de chaque objet. Une modification indépendante du texte peut donc rester en place. Deux verrouillages successifs sur les mêmes objets ou sur des sélections qui se recoupent restent annulables et rétablissables. L’historique avance sa révision de référence seulement pour les changements reçus et confirmés dans cet onglet. Un aller-retour sur le verrou dans un autre onglet, même avec le même compte, laisse la vérification initiale au service. En cas de rupture du flux, l’historique conserve aussi cette vérification initiale. Aucun nouveau droit, schéma ou type d’événement. Les mises à jour diffusées contiennent uniquement la valeur booléenne du verrou ordinaire.

Les essais doivent distinguer la règle au clavier de celle de la barre quand les états diffèrent, observer le refus intégral y compris sur une cible inchangée et relire le résultat après annulation, rejeu et rétablissement.

## Tâches

- [x] T001 · VS3–VS5 · Étendre le contrat et le contrôle de toutes les cibles avant écriture. Vérifier les droits, la protection du propriétaire, la concurrence et les rejeux dans [les tests du service](../../tests/product/facilitator-lock.test.mjs).
- [x] T002 · VS1–VS3 · Intégrer la capacité, les trois gestes et l’historique dans [le tableau](../../src/App.tsx).
- [x] T003 · VS1–VS5 · Vérifier les gestes, les protections et le repli dans [les parcours navigateur](../../tests/browser/facilitator-lock.spec.mjs) et relancer les tests des post-it seuls.

## Vérifications du 14 décembre 2026

Les 9 tests du service de verrouillage ont réussi avec SQLite et des connexions membres. Le rejeu après redémarrage, la dissociation après un refus, le changement de verrou suivi d’un retour à la valeur de départ et la protection du propriétaire sont couverts. Une commande ordinaire qui restaure un état ouvert emploie le booléen `false`, y compris quand le champ était initialement absent.

Les 24 passages sur Chromium, Firefox et WebKit ont réussi. Ils couvrent les verrous, la perte de deux réponses après écriture et les [commandes de mise en forme](../../tests/browser/sticky-selection-text-size.spec.mjs) qui partagent le traitement du clic. Le repli navigateur est vérifié par retrait de la capacité dans l’instantané. Le service vérifie séparément le contrat historique. Le typage et la construction Vite ont réussi. La CI générale et la validation humaine restent distinctes de ces vérifications locales.

Après revue indépendante, la présentation partagée, les annulations successives et le retour sur un serveur antérieur ont chacun fait l’objet d’une reproduction puis d’une correction. Les 10 essais du service et les [2 tests de continuité de l’historique](../../tests/product/selection-lock-history.test.mjs) ont réussi. Les vérifications ciblées sur trois moteurs ont réussi pour la présentation, les sélections qui se recoupent et le retrait des commandes incompatibles à la reconnexion.

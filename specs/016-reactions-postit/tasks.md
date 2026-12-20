# Réactions visibles sur le canevas

- [x] TRC01 Projeter les totaux des notes visibles par connexion membre avec un lot borné et un signal après commit. Vérifier autorité, incarnation et client historique. [Tests produit](../../tests/product/sticky-reactions.test.mjs)
- [x] TRC02 Afficher les émojis et compteurs sur le canevas selon le cadrage et conserver le résumé accessible depuis les actions de la note. Vérifier les changements en direct et le retrait en tour privé. [Tests navigateur](../../tests/browser/sticky-reactions.spec.mjs)
- [x] TRC03 Basculer la réaction personnelle depuis un émoji déjà peint ou depuis le panneau clavier. Vérifier la concurrence du même compte, la protection de l’incarnation et les gestes ordinaires du canevas. [Tests produit](../../tests/product/sticky-reactions.test.mjs) · [Tests navigateur](../../tests/browser/sticky-reactions.spec.mjs)
- [x] TRC04 Ouvrir la palette d'émojis rapide depuis la sélection. Vérifier clavier, toucher, emprise dans la fenêtre, focus de retour, lecture seule et fermeture lors du changement de contexte dans les trois moteurs. [Tests navigateur](../../tests/browser/sticky-reactions.spec.mjs)

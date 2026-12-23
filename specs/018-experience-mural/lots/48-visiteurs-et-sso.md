# Lot 48 · Inviter une personne extérieure, sans compte, dans une organisation en SSO

**But.** Demande du propriétaire, 23 décembre 2026 : « il faut aussi, comme sur Mural, pouvoir créer un lien invité pour quelqu’un qui ne fait pas partie de l’organisation, qui n’est pas authentifié, juste qui peut y accéder. » [Référence](../reference-mural.md), sections « Partager » et 13.

**Existe déjà.** Le lien visiteur ([lot 11](11-visiteur.md), [lot 22](22-lien-niveaux-acces.md)) : fenêtre « Partager », « Toute autre personne avec le lien », lecture ou modification, sans compte. Éteint par défaut dans l’image (`MONAPP_VISITOR_LINKS`, `MONAPP_VISITOR_CONTRIBUTION`).

**Manque.** Sur un tableau d’organisation, `server/organization-visitor-policy.mjs` ferme tout lien visiteur dès que le SSO est obligatoire. L’organisation visée est justement en SSO obligatoire : elle n’aurait aucun visiteur.

1. **SSO obligatoire et visiteurs ensemble.** Le SSO s’impose aux membres ; un visiteur n’en est pas un. Un administrateur de l’organisation autorise les liens visiteurs sous SSO obligatoire par un réglage explicite, fermé au départ, avec confirmation et trace au journal. Le refermer coupe les visites ouvertes. Une organisation existante ne change pas sans ce geste.
2. **Mêmes limites.** Un visiteur n’atteint que le tableau du lien : ni espace, ni bibliothèque, ni annuaire, ni liste des membres au-delà de la présence. Classification, niveau restrictif et tableau archivé ferment toujours le lien.
3. **Parcours simple.** Propriétaire ou éditeur autorisé : « Partager », « Toute autre personne avec le lien », « Copier le lien », en trois gestes au plus. Si c’est fermé, la fenêtre dit par qui et où l’ouvrir, au lieu de cacher le choix. Le même réglage se trouve dans l’administration avancée et dans la gestion de l’organisation.
4. **Durée.** Vérifier les choix offerts (une heure, un jour, sept jours dans le guide d’exploitation) et la documentation publique de Mural ; proposer des durées longues, une date choisie et « sans date de fin » si Mural l’offre, avec une durée maximale réglable par l’administrateur.
5. **Entrée.** Nom facultatif, avatar, aucun compte ni passage par la page du SSO, même sans session et sur téléphone. Une personne de l’organisation non connectée qui ouvre le lien se voit proposer « Se connecter ».

**Sécurité.** Plan court avant le code, relecture `enterprise-security-reviewer`, menaces complétées ; la validation humaine reste au propriétaire. Un test négatif par refus : réglage fermé, lien d’un autre tableau, organisation passée au SSO obligatoire pendant une visite, administrateur non propriétaire. Aucun changement du schéma SQLite sans l’avoir signalé. Rien n’est activé par défaut.

**Vérifier.** En HTTPS avec le faux fournisseur d’identité des essais : organisation en SSO obligatoire, membre, invité, visiteur en lecture et en modification, trois moteurs, 390 px. Guide d’exploitation : les deux options à activer et leurs conséquences. Retour vers `e45dd7c` : le lien doit s’y fermer, pas s’y ouvrir plus largement.

**Résultat.** À remplir par la sous-session.

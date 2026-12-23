# Lot 48 · Partager simplement, y compris avec une personne sans compte

**But.** Demande du propriétaire, 23 décembre 2026 : « il faut aussi, comme sur Mural, pouvoir créer un lien invité pour quelqu’un qui ne fait pas partie de l’organisation, qui n’est pas authentifié, juste qui peut y accéder. » [Référence](../reference-mural.md), sections « Partager » et 13.

**Existe déjà.** Le lien visiteur ([lot 11](11-visiteur.md), [lot 22](22-lien-niveaux-acces.md)) : fenêtre « Partager », « Toute autre personne avec le lien », lecture ou modification, sans compte. Éteint par défaut dans l’image (`MONAPP_VISITOR_LINKS`, `MONAPP_VISITOR_CONTRIBUTION`).

**Manque.** Sur un tableau d’organisation, `server/organization-visitor-policy.mjs` ferme tout lien visiteur dès que le SSO est obligatoire. L’organisation visée est justement en SSO obligatoire : elle n’aurait aucun visiteur.

1. **SSO obligatoire et visiteurs ensemble.** Le SSO s’impose aux membres ; un visiteur n’en est pas un. Un administrateur de l’organisation autorise les liens visiteurs sous SSO obligatoire par un réglage explicite, fermé au départ, avec confirmation et trace au journal. Le refermer coupe les visites ouvertes. Une organisation existante ne change pas sans ce geste.
2. **Mêmes limites.** Un visiteur n’atteint que le tableau du lien : ni espace, ni bibliothèque, ni annuaire, ni liste des membres au-delà de la présence. Classification, niveau restrictif et tableau archivé ferment toujours le lien.
3. **Parcours simple.** Propriétaire ou éditeur autorisé : « Partager », « Toute autre personne avec le lien », « Copier le lien », en trois gestes au plus. Si c’est fermé, la fenêtre dit par qui et où l’ouvrir, au lieu de cacher le choix. Le même réglage se trouve dans l’administration avancée et dans la gestion de l’organisation.
4. **Durée.** Vérifier les choix offerts (une heure, un jour, sept jours dans le guide d’exploitation) et la documentation publique de Mural ; proposer des durées longues, une date choisie et « sans date de fin » si Mural l’offre, avec une durée maximale réglable par l’administrateur.
5. **Entrée.** Nom facultatif, avatar, aucun compte ni passage par la page du SSO, même sans session et sur téléphone. Une personne de l’organisation non connectée qui ouvre le lien se voit proposer « Se connecter ».
6. **Fenêtre « Partager » aussi simple que celle de Mural.** Demande du même jour, capture à l’appui : « quand on clique sur le bouton partager sur Mural, c’est vachement plus clair et simple. » Tout tient dans une petite fenêtre, sans défilement ni volet à ouvrir :
   - titre « Partager « {tableau} » » et fermeture ;
   - **Inviter par adresse** : un seul champ, actif à l’ouverture, adresse ou nom puis Entrée, avec le droit choisi dans le champ ; dessous, une ligne dit qui a déjà accès et où se trouve le tableau ;
   - **Accès par le lien**, un cadre de deux lignes : l’organisation ou l’espace (niveau au choix, une phrase d’explication) avec son droit à droite ; puis « Toute autre personne avec le lien » avec son droit à droite, « Aucun accès », « Peut voir » ou « Peut modifier » ;
   - en bas, « Réglages avancés » à gauche (mot de passe, expiration, capacité, retrait du lien) et « Copier le lien » à droite, un seul bouton principal.
   Le reste (liste des membres, demandes d’accès, transfert, publication) passe derrière la ligne « qui a accès » ou « Réglages avancés », sans rien perdre. « Copier le lien » donne un seul lien, qui marche pour chacun selon son droit : un membre entre avec son compte, une personne sans compte comme visiteur. Si l’adresse du lien visiteur doit rester distincte, dire pourquoi et ne jamais laisser copier le mauvais. Une ligne fermée reste visible et dit pourquoi. Dessin original, vocabulaire de Canevif, clavier et 390 px compris ; captures avant et après.

**Sécurité.** Plan court avant le code, relecture `enterprise-security-reviewer`, menaces complétées ; la validation humaine reste au propriétaire. Un test négatif par refus : réglage fermé, lien d’un autre tableau, organisation passée au SSO obligatoire pendant une visite, administrateur non propriétaire. Aucun changement du schéma SQLite sans l’avoir signalé. Rien n’est activé par défaut.

**Ordre.** Le point 6 d’abord, puis 1 à 5 : la fenêtre est ce que le propriétaire voit.

**Vérifier.** En HTTPS avec le faux fournisseur d’identité des essais : organisation en SSO obligatoire, membre, invité, visiteur en lecture et en modification, trois moteurs, 390 px. Guide d’exploitation : les deux options à activer et leurs conséquences. Retour vers `e45dd7c` : le lien doit s’y fermer, pas s’y ouvrir plus largement.

## Plan court des points 1 à 5

**Règle actuelle.** `ssoVersion` rend `null` dès que le SSO est obligatoire : plus aucun lien visiteur sur les tableaux de l’organisation, ni création, ni visite.

**Stockage, soumis à la session parente.** Contrat facultatif `organization_visitor_options`, une table, absente par défaut et installée par un script d’exploitation, sur le modèle du lot 18. Par organisation : la version du SSO pour laquelle les visiteurs ont été permis (vide : fermé) et la durée maximale d’un lien. Sans contrat ou sans ligne, rien ne change : fermé sous SSO obligatoire, sept jours au plus.

**Règles.**

- Seul le propriétaire de l’organisation change ces réglages, comme il est déjà seul à ouvrir les liens visiteurs ; un administrateur les lit. La fiche demandait « un administrateur » : le choix fermé est gardé.
- La permission vaut pour la version du SSO en vigueur au moment du geste. Une organisation passée au SSO obligatoire, ou dont le SSO est réglé de nouveau, redevient fermée.
- Chaque changement retire les liens déjà émis, coupe les visites et laisse une trace au journal.
- Classification, niveau restrictif, archivage, invité propriétaire et compte suspendu ferment le lien comme avant : `basis` garde tous ses refus.
- Les durées longues d’un tableau d’organisation demandent que le propriétaire de l’organisation relève le maximum. Un tableau personnel les offre directement.

**Mural, documentation publique lue le 23 décembre 2026.** Fin d’un lien visiteur : « jamais », une durée en heures ou en jours, ou une date ; l’administrateur de l’entreprise peut fixer une durée maximale, que chacun peut seulement raccourcir. [Fin d’un lien](https://support.mural.co/s/article/visitor-link-expiration), [réglages de l’entreprise](https://support.mural.co/s/article/general-settings-in-the-company-dashboard).

**Preuves prévues.** Un refus par essai : réglage fermé, contrat absent, lien d’un autre tableau, SSO rendu obligatoire pendant une visite, administrateur non propriétaire, durée au-dessus du maximum. Retour réel vers `e45dd7c` sur une base qui porte le réglage. Parcours HTTPS avec le faux fournisseur, sous les trois moteurs.

**Résultat.** À remplir par la sous-session.

**Ajout du 23 décembre 2026**, d’après la [comparaison d’usage](../../../docs/project/usage-compare.md), rang 3. Dans Mural, l’expiration est facultative et le droit du lien se change sans changer d’adresse.
- Durée au choix : un jour, une semaine, un mois, trois mois, un an, dans la limite fixée par l’administration ; un mois au départ. « Sans date de fin » n’est pas offert : le propriétaire en décidera à sa recette.
- Changer le droit garde l’adresse. Un droit élargi vaut tout de suite pour les visiteurs présents ; un droit réduit s’applique aussi tout de suite, côté serveur, sans les sortir s’ils peuvent encore voir. « Couper le lien » reste la façon de rendre l’adresse inutilisable.
- Les liens déjà créés gardent leur date et leur droit. Revue de sécurité indépendante.

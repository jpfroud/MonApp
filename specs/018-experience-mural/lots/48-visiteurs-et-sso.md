# Lot 48 · Partager simplement, y compris avec une personne sans compte

**But.** Demande du propriétaire, 23 décembre 2026 : « il faut aussi, comme sur Mural, pouvoir créer un lien invité pour quelqu’un qui ne fait pas partie de l’organisation, qui n’est pas authentifié, juste qui peut y accéder. » [Référence](../reference-mural.md), sections « Partager » et 13.

**Existe déjà.** Le lien visiteur ([lot 11](11-visiteur.md), [lot 22](22-lien-niveaux-acces.md)) : fenêtre « Partager », « Toute autre personne avec le lien », lecture ou modification, sans compte. Éteint par défaut dans l’image (`CANEVIF_VISITOR_LINKS`, `CANEVIF_VISITOR_CONTRIBUTION`).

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

**Ajout du 23 décembre 2026**, d’après la [comparaison d’usage](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md), rang 3. Dans Mural, l’expiration est facultative et le droit du lien se change sans changer d’adresse.
- Durée au choix : un jour, une semaine, un mois, trois mois, un an, dans la limite fixée par l’administration ; un mois au départ. « Sans date de fin » n’est pas offert : le propriétaire en décidera à sa recette.
- Changer le droit garde l’adresse. Un droit élargi vaut tout de suite pour les visiteurs présents ; un droit réduit s’applique aussi tout de suite, côté serveur, sans les sortir s’ils peuvent encore voir. « Couper le lien » reste la façon de rendre l’adresse inutilisable.
- Les liens déjà créés gardent leur date et leur droit. Revue de sécurité indépendante.

**Résultat.** Points 1 à 6 et ajout du 23 décembre écrits.

- **Fenêtre « Partager »** : inviter, qui a accès, deux droits par le lien, « Copier le lien ». Le reste est sous « Réglages avancés ». Un lien fermé dit pourquoi, qui peut l’ouvrir et où.
- **Copier sans question** : le propriétaire du tableau retrouve l’adresse à chaque ouverture. Elle se recalcule avec une clé gardée à côté de la base, hors des sauvegardes. La question reste dans un seul cas : une adresse donnée avant cette version, ou une clé perdue.
- **Visiteurs sous connexion obligatoire** : réglage dans **Administration › Partage et visiteurs**, fermé au départ, avec confirmation et journal. Il demande un contrat de base facultatif, installé par la commande du lot 18 et jamais au démarrage.
- **Durées** : de 1 heure à 1 an, ou une date ; un mois au départ. L’organisation fixe un maximum, sept jours tant qu’elle ne l’a pas changé. « Sans date de fin » n’est ni offert ni accepté par le serveur.
- **Droit du lien** : passer de « Peut voir » à « Peut modifier », ou l’inverse, garde l’adresse et les visiteurs présents. Le serveur relit le droit à chaque écriture. La page se relie seule ; un texte en cours est rendu au visiteur quand son droit est réduit, et un visiteur qui peut désormais modifier apprend que son nom devient visible. « Aucun accès » ou un nouveau lien rend l’adresse inutilisable.
- **Entrée** : aucun compte, aucune page d’identité, nom facultatif. « Se connecter » pour une personne de l’organisation.

Exploitation : [les trois gestes et leurs conséquences](../../../docs/operations/administration-avancee.md#ouvrir-les-visiteurs-sous-connexion-obligatoire). Menaces : TM-060 et TM-072.

**Preuves.** `tests/product/organization-visitor-options.test.mjs` porte un refus par essai, la durée maximale, l’installation en une commande et le retour vers `e45dd7c` et `21e63d8` : le lien s’y ferme en mode classique, et ces images refusent de démarrer en mode roulant. `tests/browser/organization-visitor-sso.spec.mjs` joue le parcours HTTPS avec le faux fournisseur : propriétaire, membre, invité, visiteur en écriture sur téléphone, visiteur en lecture, sous les trois moteurs.

Changement du droit : `tests/product/visitor-link-role.test.mjs` joue la réduction pendant des écritures, avec deux onglets, l’élargissement et l’aller-retour, le lien coupé, expiré ou d’une autre personne, la phrase secrète, la clé perdue, un second processus et le retour vers `21e63d8` et `e45dd7c`. `tests/browser/visitor-editing.spec.mjs` et `board-sharing-secure.spec.mjs` jouent la même chose à l’écran, avec un geste en route et une réponse perdue.

## Décisions prises en autonomie

- **Le propriétaire de l’organisation seul ouvre les visiteurs ; un administrateur lit.** La fiche disait « un administrateur » : le choix le plus fermé est retenu, comme pour les liens visiteurs jusqu’ici.
- **L’accord vaut pour la connexion réglée ce jour-là.** La régler de nouveau referme les liens. Il tombe aussi quand l’espace change de propriétaire.
- **Tout changement du réglage retire les liens déjà donnés**, même s’il élargit la durée : une seule règle, facile à annoncer.
- **Table séparée** : le contrat du lot 18 est déjà publié dans une image, il ne peut plus changer. Une image qui ne connaît que lui refuse ensuite le mode roulant.
- **Une visite dure sept jours au plus**, même par un lien d’un an : une place abandonnée se libère, et le visiteur rouvre le lien.
- **Un lien visiteur ne fait plus rejoindre le tableau sans geste.** Une personne connectée mais sans accès choisit « Entrer en visiteur » ou « Entrer avec mon compte ».
- **Un lien dont le droit a changé porte une marque dans son empreinte.** Aucun changement de schéma, et une image antérieure ne le reconnaît pas : elle le refuse au lieu de lui rendre l’ancien droit.
- **La liaison en direct se referme et se rouvre au changement de droit.** Un lecteur ne se montre pas aux autres, un contributeur si : les deux continuités restent séparées. Ce retour ne compte pas dans la limite de connexions de l’adresse.
- **L’entrée ne dit plus d’avance si le lien permet de modifier** : l’adresse est la même pour les deux droits. Elle annonce que le nom sera visible si c’est le cas.
- **Un lien donné avant la clé, ou une clé perdue, garde le remplacement avec sa question.**
- **Des vues avec « Retour »** plutôt que des onglets ou des volets dans la fenêtre.
- **Pas de clavier ouvert d’office** au doigt, pour voir la fenêtre entière.

## Relecture de sécurité

`enterprise-security-reviewer`, 23 décembre 2026, lecture du code sans essai : aucun point bloquant, un important, neuf mineurs. Corrigés : une prolongation ne dépasse plus le maximum, compté depuis la création du lien ; l’accord tombe à la cession ; un lien créé par une image antérieure est retiré au démarrage ; le journal distingue la durée ; l’adresse rendue est toujours celle du lien affiché ; la fenêtre ne garde pas une durée devenue interdite ; le réglage demande une relance si la connexion obligatoire vient d’être posée. La seconde relecture (`session_01MM9mMbHrpCRThMgpajBjDd`) a fait ajouter le geste avant de rejoindre un tableau.

Troisième relecture, 23 décembre 2026, sur le changement de droit et les durées, lecture du code sans essai : aucun point bloquant, un important, sept mineurs. Le code corrigé a été relu ensuite : rien de bloquant ni d’important, trois mineurs.

- Corrigé, important : après une réponse perdue, la fenêtre « Partager » montrait l’ancien droit. Elle demande maintenant d’actualiser.
- Corrigés, mineurs : un lien de contribution fermé avec l’option ne rouvre pas en lecture ; le retour des visiteurs ne se heurte plus à la limite de leur adresse ; une page muette est coupée après une seconde ; le visiteur est prévenu quand il devient visible ; la durée enregistrée dit sa date ; TM-072 est précisée.
- Corrigés aussi, restes des relectures précédentes : les liens donnés sous l’accord d’un propriétaire suspendu sont retirés ; une visite ouverte sous une image antérieure est ramenée à sept jours ; le relais entre deux processus est rejoué avec une visite en direct ouverte.

Restent, sans être corrigés :

- une image antérieure ignore la durée maximale pour les liens créés sous elle ;
- ni la création d’un lien ni le changement de son droit ne laissent de trace au journal ;
- une image antérieure laisse continuer une visite entrée avec le droit actuel d’un lien changé ; elle n’en ouvre aucune nouvelle ;
- autoriser les commentaires d’un lien déjà en contribution demande un nouveau lien ; le serveur ignore cette demande sans le dire ;
- si l’instance est pleine quand un visiteur se relie après un changement de droit, son essai suivant compte de nouveau dans la limite de l’adresse ;
- un visiteur dont l’onglet est caché quand son droit s’élargit devient visible avant d’avoir lu l’avis ;
- le retour vers une image antérieure après un aller-retour du droit n’est essayé que sur un tableau personnel, et la reconnexion d’une salle complète n’est pas mesurée.

## Réservé au propriétaire

- Accepter les risques de TM-072 : un lien se transmet, un lien oublié reste ouvert jusqu’à sa date, et élargir un droit l’élargit pour toute personne qui a l’adresse, et le journal n’en garde pas trace. Validation humaine : non faite.
- Décider si « Sans date de fin » doit être offert.
- Installer l’option, activer `CANEVIF_VISITOR_LINKS` et `CANEVIF_VISITOR_CONTRIBUTION`, puis ouvrir le réglage. Rien n’est activé.

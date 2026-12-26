# Lot 58 · Administration générale de l’application

**But.** Question du propriétaire à sa première recette, 23 décembre 2026 : « tu m’as dit admin par espace, mais pour tous les espaces, il n’y a pas une notion d’administrateur de l’application plus générale ? » Il voulait autoriser les liens visiteurs et n’a pas trouvé où. Tâche T73. Mural a un tableau de bord d’entreprise : [référence](../reference-mural.md), section 14, et sa documentation publique (`company-dashboard`, `general-settings-in-the-company-dashboard`, `workspace-management`).

**Aujourd’hui.** Aucun rôle au-dessus d’un espace. Les liens visiteurs demandent deux réglages d’installation, une commande sur la base si la connexion est obligatoire, un réglage par espace, une classification publiée, une classification sur le tableau, puis « Partager ».

1. **Rôle.** Quelques personnes désignées par l’exploitation (réglage ou commande, jamais depuis l’application la première fois), aucune au départ. Le serveur vérifie le rôle à chaque requête. Le rôle ne donne accès à **aucun contenu de tableau**, et la page le dit.
2. **Entrée.** « Administration générale » dans le menu du compte et dans celui des espaces, visible de ces seules personnes.
3. **Espaces.** Liste, recherche, propriétaire, nombre de membres et de tableaux, état ; confier un espace sans propriétaire présent ; créer un espace pour quelqu’un ; dire qui peut en créer.
4. **Comptes.** Recherche, état, dernière connexion, espaces ; suspendre, réactiver, fermer les sessions. Un compte géré par l’annuaire se lit seulement.
5. **Visiteurs, au même endroit.** Un réglage pour toute l’installation : fermé, lecture, modification ; durée maximale ; permis ou non sous connexion obligatoire. Chaque espace peut être plus strict, jamais plus large. La page montre chaque condition encore fermée, qui peut l’ouvrir, avec un lien direct.
6. **Moins d’étapes.** Un espace qui n’emploie pas les classifications ne devrait pas en exiger une pour un lien visiteur. Proposer la règle, avec ses conséquences ; ne rien élargir pour un espace existant sans geste de son propriétaire.
7. **Journal** propre à l’installation, et état de la connexion d’entreprise et de l’annuaire en lecture, sans secret.

**Contraintes.** Plan court avant le code, tests négatifs, relecture `enterprise-security-reviewer`, menace ajoutée, validation humaine laissée vide. Schéma SQLite inchangé, ou contrat facultatif jamais installé au démarrage. Éteint tant que personne n’est désigné. Retour à `63cd2828` essayé. Le lot 44 devra reprendre ce stockage.

**Calendrier.** Ne retarde pas la quatrième préversion : il va dans la suivante, sauf s’il est fini et relu avant le gel.

## Plan court

**Stockage.** Quatrième contrat facultatif, `sqlite-application-administration-v1`, après les espaces à rejoindre et par la même commande (`migrate-workspace-administration.mjs`), avec l’option `--application`. Aucune table existante ne change, aucun démarrage ne l’installe, un contrat partiel ou modifié refuse le démarrage. Quatre tables : administrateurs, réglage unique de l’installation, comptes suspendus, journal. Des déclencheurs tiennent même sous une image antérieure : pas de session pour un compte suspendu, retrait de ses jetons et intégrations, pas de lien visiteur au-delà du plafond.

**1. Rôle.** Seule l’exploitation désigne et retire, sur le serveur : `manage-accounts.mjs administrator --email … --add | --remove`, dix personnes au plus. Aucune route ne le fait. Chaque requête relit, dans la transaction, la session, l’activité du compte et le rôle, avec l’en-tête `X-Canevif-Account`. Sans rôle ou sans contrat : 404, comme une adresse inconnue. Si une connexion d’organisation est obligatoire quelque part, il faut la même preuve d’identité, liée au compte et récente, que pour entrer dans ces espaces ; registre illisible : refus.

**Aucun contenu.** Les réponses ne portent ni titre, ni identifiant de tableau, ni salon : des nombres. L’administrateur ne se confie pas d’espace, et ne se nomme nulle part.

**2. Entrée.** `/api/auth/me` dit `applicationAdministrator: true` à ces seules personnes. Page `#administration-generale`, habillage de la page d’un espace.

**5. Visiteurs.** Un plafond : fermé, lecture ou modification ; durée maximale ; permis ou non sous connexion obligatoire. Il s’ajoute aux variables de l’exploitation et au réglage de l’espace, sans jamais ouvrir ce que l’un d’eux ferme, tableaux personnels compris. Sans réglage enregistré, rien ne change. Il est relu à chaque usage d’un lien ; le resserrer supprime les liens qui le dépassent et coupe leurs visites, le desserrer n’en rouvre aucun. Au démarrage, les liens créés entre-temps par une image antérieure passent au même tri. Il reste en vigueur si plus personne n’est désigné : retirer un administrateur ne doit rien ouvrir. L’exploitation peut remettre les réglages à zéro. Il ne couvre ni les intégrations publiques, ni les activités : la page le dit.

**6. Sans classification.** Un espace qui n’a publié aucun niveau peut ouvrir ses liens visiteurs par une case, « Tableaux sans classification », que son propriétaire coche. Elle ne vaut que tant qu’aucun niveau n’est publié : en publier un referme et retire les liens. Dès qu’un espace a des niveaux, la règle actuelle reste entière. Stockée comme une valeur réservée, seule dans la liste des niveaux permis, qu’aucun identifiant de niveau ne peut prendre : pas de schéma, et une image antérieure, qui ne la reconnaît pas, garde le lien fermé. Le test porte sur l’absence de niveau publié dans l’espace, jamais sur un tableau non classé.

**3. Espaces.** Liste paginée, recherche, propriétaire, nombres, état. *Confier* : seulement si le compte du propriétaire est suspendu, par l’annuaire, ou ici depuis sept jours au moins : le geste reste visible au journal avant d’avoir un effet sur l’espace. Le cas urgent passe par la commande de l’exploitation ; mêmes refus que la commande de l’exploitation, jamais à soi-même, propriétaire affiché vérifié. *Créer pour quelqu’un* : un compte actif, autre que soi, sous la limite de 20. *Qui peut en créer* : tous (au départ) ou les seuls administrateurs. Le journal de l’espace garde aussi le geste.

**4. Comptes.** Recherche par nom ou adresse, état, session encore ouverte la plus récente, espaces. Suspendre ferme les sessions et le direct, et retire comme l’annuaire : liens visiteurs, invitations, jetons, intégrations, activités. Rien de cela ne revient à la réactivation. Refusés : soi-même, un autre administrateur, un compte géré par l’annuaire. Lever une suspension reste possible si l’annuaire a repris le compte depuis. Une suspension d’ici ne ferme pas l’espace en connexion obligatoire que la personne possède. `accountActive` devient la réunion des deux suspensions.

**7. Journal** de l’installation : chaque geste, avec une réserve de 10 000 lignes par famille pour qu’un réglage répété n’efface ni une suspension ni une cession ; désignations par l’exploitation comprises. État de la connexion et de l’annuaire en lecture : réglé ou non, obligatoire pour combien d’espaces ; aucun secret, aucune adresse de fournisseur.

**Essais négatifs.** Sans contrat, sans rôle, rôle retiré pendant la page, compte suspendu, en-tête d’un autre compte, session par mot de passe sous connexion obligatoire ; plafond contre variable, espace et tableau personnel ; niveau publié pendant une visite ; espace confié à soi, à un invité, sans propriétaire suspendu ; suspension de soi, d’un administrateur, d’un compte d’annuaire ; aucune réponse ne contient le titre d’un tableau ; retour à `63cd2828`.

**Ce qui reste.** Un administrateur peut suspendre un propriétaire, puis confier l’espace à une personne avec qui il s’entend : deux gestes au journal, aucun empêchement technique. Une image antérieure ignore le plafond sous connexion obligatoire ; ses liens sont triés au retour. En mode roulant elle refuse de démarrer. Elle ne peut pas non plus enregistrer le réglage d’un espace « sans classification » : ses liens y sont fermés de toute façon.

**Relecture du plan**, `enterprise-security-reviewer`, 23 décembre 2026 : quatre points bloquants (jetons et intégrations d’un compte suspendu, contrôles SQL directs, preuve d’identité trop faible, plafond absent des tableaux personnels), cinq importants, trois mineurs. Le plan ci-dessus les intègre.

## Décisions prises en autonomie

- **Un contrat installé par une option à part** (`--application`) : la commande existante n’ajoute rien de plus à qui ne le demande pas.
- **Un contrat abîmé refuse le démarrage**, comme les trois autres. La session parente demandait qu’une panne n’empêche pas les autres de se connecter. Servir sans ces déclencheurs laisserait entrer un compte suspendu ; `administrator --repair` remet le contrat en état sans restauration.
- **Dix personnes désignées au plus**, et jamais depuis la page.
- **Sept jours** entre la suspension d’un propriétaire et la cession de son espace depuis la page.
- **La règle des visiteurs vaut aussi pour les tableaux personnels**, et reste en vigueur sans personne désignée.
- **Sans classification** : une case du propriétaire de l’espace, éteinte partout, seulement si l’espace n’a publié aucun niveau.
- **« Dernière connexion »** est celle de la session encore ouverte la plus récente : garder un historique demanderait une donnée de plus sur chaque personne.

## Résultat

Les sept points sont livrés, éteints tant que l’exploitation n’a pas installé le contrat et désigné quelqu’un. Mode d’emploi et retour : [administration générale](../../../docs/operations/administration-generale.md). Décision : [ADR-0006](../../../docs/adr/0006-administration-generale.md). Menace : TM-079.

**Relecture du code**, `enterprise-security-reviewer`, 23 décembre 2026 : un point bloquant (réactivation impossible après un redémarrage), deux importants, trois mineurs. Les défauts confirmés sont corrigés et testés. Le parcours navigateur a trouvé un défaut de plus : la case « Tableaux sans classification » ne s’enregistrait pas depuis la page.

**Retour.** `63cd2828` et `e45dd7c` essayés en mode classique : le compte suspendu reste dehors et le plafond tient ; un retour à une image antérieure **ne lève pas** une suspension. En mode roulant, refus propre. Avec les verrous V3, ces images refusaient déjà de démarrer sans ce contrat.

**Essais, 23 décembre 2026.** Suite produit : 3270 réussis, 0 échec, 67 ignorés. Neuf fichiers navigateur : tout réussit sous Chromium et WebKit. Sous Firefox, trois scénarios s’arrêtent parce que la page plante pendant l’analyse d’accessibilité ; `administrators` et `administration` plantent de même sur la branche sans ce lot. Les deux parcours de ce lot réussissent sous Firefox sans cette analyse, qui n’y a donc pas été vérifiée.

**GStack.** Installé et vérifié. Ses skills de revue n’ont pas été lancés : l’agent `enterprise-security-reviewer` en a tenu lieu.

**Limites.** Une image antérieure ignore la partie « connexion obligatoire » du plafond. Les intégrations publiques et les activités restent hors de la règle. Les personnes désignées voient les noms et adresses de tous les comptes. Le parcours visiteur sous connexion obligatoire avec un plafond est couvert par les essais du serveur, pas dans un navigateur. Le lot 44 devra reprendre ces quatre tables et leurs déclencheurs.

**À valider par le propriétaire, non fait :** l’entente possible entre une personne désignée et un héritier, la visibilité des adresses, le délai de sept jours, le refus de démarrer d’un contrat abîmé. Validation humaine : non faite.

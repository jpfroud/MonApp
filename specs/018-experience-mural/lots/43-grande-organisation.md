# Lot 43 · Une organisation de milliers de personnes, en SSO

**But.** Canevif sert toute une organisation : des milliers de comptes venus de l’annuaire, connectés par SSO. Demande du propriétaire, 23 décembre 2026 : « l’outil sera utilisé par une organisation en mode sso avec des centaines / milliers d’utilisateurs, donc faut que ce soit prévu pour le supporter ». Tâche T58. Avant le lot 18, qui étend la même page Administration.

**Précision du propriétaire, même jour :** « C’est pas grave qu’un espace soit plafonné à 200 membres, c’est le nombre d’utilisateurs total dont je parlais. » Les plafonds d’un espace restent donc tels quels : c’est le total de l’installation qui doit grandir, réparti sur beaucoup d’espaces.

**Cible relevée le même jour :** le propriétaire cite l’État de Genève, 45 000 personnes. Mesurer donc aussi à 45 000 comptes et 200 000 tableaux, et chercher le nombre de personnes connectées où une seule instance ne suffit plus : le [lot 44](44-plusieurs-pods.md), plusieurs pods, en dépend. Les chiffres qui suivent sont le premier palier.

**Cible de travail, posée par la session parente, à confirmer par le propriétaire :** 5 000 comptes au total, répartis dans une centaine d’espaces de 200 membres au plus, 500 personnes connectées en même temps sur des tableaux différents, 120 éditeurs sur un même tableau, 20 000 tableaux, 9 h du matin avec 500 connexions SSO en cinq minutes.

## Point de départ, lu dans le code le 23 décembre

- Le SSO (OpenID Connect, un fournisseur par installation), la connexion automatique, la création du compte au premier accès, l’annuaire SCIM (comptes et groupes) et la suspension existent.
- Plafonds d’un espace, **à garder**, `server/organizations.mjs` : 200 membres, 200 tableaux actifs, 50 invitations, 20 salons, 100 tableaux par salon.
- **Annuaire** : 200 groupes de 200 membres (`server/scim-groups-protocol.mjs`, `scim-groups-directory.mjs`), 20 groupes par tableau et par salon, 16 tableaux par groupe.
- Les listes de membres, de salons et de tableaux sont lues entières, sans page.
- L’annuaire SCIM est lié à **un seul espace** (`MONAPP_SCIM_ORGANIZATION_ID`) et y ajoute chaque compte : vérifier si le plafond de cet espace limite alors à 200 le total des comptes importés.
- Un compte créé au premier accès SSO n’entre dans aucun espace ; il a ses tableaux personnels et ceux qu’on lui partage.
- Une seule instance, une base SQLite (WAL) sur un volume, 2 processeurs et 2 Gio au plus dans le modèle OpenShift. Les seuls essais de charge portent sur un tableau, avec des éditeurs simulés.

## À faire, dans cet ordre

1. **Mesurer d’abord.** Une base d’essai de 5 000 comptes, 100 espaces, leurs salons, 20 000 tableaux et 500 groupes, produite par un script rejouable. Relever le temps de l’accueil, de la recherche, de « Partager », de l’administration, de l’ouverture d’un tableau, et le retard infligé aux autres pendant ces lectures (tout passe par un seul fil).
2. **Aucun plafond sur le total des comptes.** Garder ceux d’un espace. Chercher ce qui limite ou ralentit l’installation entière : l’annuaire lié à un seul espace, ses 200 groupes, le corps des requêtes SCIM (32 Kio), les 1 024 connexions SSO en attente, les lectures qui parcourent tous les comptes ou tous les tableaux. L’annuaire doit pouvoir créer tous les comptes de l’organisation sans les mettre tous dans le même espace ; proposer le plus simple qui n’accorde aucun droit nouveau.
3. **Chercher côté serveur** ce qui peut grandir avec l’installation : tableaux partagés avec soi, comptes, groupes, choix d’une personne dans Partager, dans une mention et dans un transfert. Une liste bornée à 200 peut rester entière. Un membre ne découvre pas pour autant l’annuaire complet : garder les droits actuels sur la liste des membres.
4. **Annuaire en grand** : premier import de 5 000 comptes et de leurs groupes, puis relance complète. Rien ne bloque les ateliers en cours pendant plus de 100 ms : découper, sans jamais laisser un droit retiré actif.
5. **Premier accès SSO** : la personne arrive sur un accueil utile, avec ses tableaux et ceux qu’on lui a partagés, sans espace imposé. Partager avec un collègue qui a déjà un compte mais pas le même espace doit rester simple.
6. **Pic du matin** : 500 connexions SSO en cinq minutes, puis 500 personnes sur 100 tableaux et 120 sur un seul, avec `scripts/load.mjs` étendu. Relever la latence d’un geste (médiane, p95), le processeur, la mémoire et la taille de la base. Régler les demandes de ressources du modèle OpenShift selon la mesure.
7. **Dire la limite** : écrire dans `docs/operations/` ce qu’une instance supporte, mesuré, et ce qu’il faut au-delà. Plusieurs instances ou PostgreSQL changent l’architecture et l’exploitation : **ne pas les construire**, chiffrer le besoin et la décision pour le propriétaire dans un ADR proposé.

## Garde-fous

Aucune donnée réelle, aucun fournisseur réel : annuaire et SSO d’essai du dépôt. Tout index ou changement de schéma demande l’accord de la session parente, avec la preuve que `21e63d8` ouvre encore la base. Relecture par `enterprise-security-reviewer` : droits, énumération de l’annuaire, suspension. Une mesure faite ici ne vaut pas mesure sur l’OpenShift du propriétaire : le dire.

## Décisions prises en autonomie

## Reste à faire

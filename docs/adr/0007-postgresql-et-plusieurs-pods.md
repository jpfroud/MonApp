# ADR-0007 — PostgreSQL et plusieurs pods : un tableau ouvert appartient à un pod

Statut : accepté. Le propriétaire a donné son accord le 24 décembre 2026, par écrit : « je donne bien sûr mon accord pour PostgreSQL dès maintenant ». Le bail est retenu. Les durées de perte et de reprise restent des hypothèses
Date : 2026-12-24 ; auteur : agent de développement ; validateur : propriétaire du projet

> **Fait** : PostgreSQL est la seule base du service (étape B2). Les bases SQLite d’avant ne se reprennent pas. Le bail et plusieurs pods restent à faire (étape D).

## Contexte et contraintes

Canevif tient dans un processus et un fichier SQLite. Le propriétaire demande PostgreSQL dans son propre pod, des pods ajoutés ou retirés pendant l’usage, et des mises à jour sans coupure. Cible à confirmer : 3 000 personnes connectées, 500 tableaux ouverts, 120 éditeurs sur un tableau. Aucune modification confirmée ne doit se perdre.

## Options et compromis

- **A. Canal.** Tout pod sert tout tableau ; les pods s’annoncent leurs écritures.
- **B. Bail.** Un tableau ouvert appartient à un pod, pour quelques secondes renouvelées. Les autres pods lui relaient connexions et requêtes de ce tableau.

Dans les deux cas, la ligne du tableau est verrouillée pendant l’écriture, et un reçu par opération empêche les doublons.

Mesures sur une [maquette](../../specs/018-experience-mural/lots/44-maquette/README.md) : PostgreSQL 16 réel, 120 éditeurs, 240 écritures et 1 200 positions de curseur par seconde, 4 processeurs partagés avec le banc. **Elles ne valent pas mesure sur l’OpenShift du propriétaire.**

| Épreuve | A. Canal | B. Bail |
|---|---|---|
| Confirmation en régime, p95 | 18 ms | 20 ms |
| Pod tué | la moitié des personnes, 0,3 s | tout le tableau, 0,4 s ; 4,1 s s’il faut attendre la fin du bail |
| Pod figé 7 s | ses 81 à 91 personnes sur 117, confirmation max 3,8 s | tout le tableau, confirmation max 5,7 s |
| Un pod isolé de la base | il ferme ses connexions en 3,6 s | en 4,9 s au plus |
| Base arrêtée net 2 s | personne déconnecté, confirmation max 2,4 s | pareil, 2,3 s |
| Droit retiré ou compte suspendu depuis un autre pod | onglets fermés en 12 ms au plus | en 9 ms au plus |
| Mise à jour roulante de deux pods | reprise max 0,35 s | reprise max 0,38 s |
| Pod ajouté, 60 tableaux, 1 500 écritures/s | ne prend que les nouvelles connexions | ne prend que les nouveaux tableaux ; en céder décharge les autres, 0,4 s de reprise |
| Même charge, 3 pods | p95 54 ms, PostgreSQL 2,1 cœurs | p95 30 ms, PostgreSQL 1,4 cœur |
| Opérations confirmées perdues | 0 sur 21 343 | 0 sur 43 494 |

Le contrôle est lui-même éprouvé : une confirmation envoyée avant l’enregistrement lui fait signaler 6 pertes, et retirer une protection du bail le fait échouer.

## Décision proposée

**B, le bail, avec un petit canal** pour ce qui dépasse un tableau : droits, sessions, comptes, notifications.

A supporte mieux la perte d’un pod, et peut répartir un tableau géant. B l’emporte parce que l’atelier vit en mémoire : présentation, sous-groupes, manche privée, laser, suivi, appels, soit plus de 200 usages de l’état de la salle. A obligerait à répartir chacun entre pods. B les garde dans un seul processus et charge moins la base. En contrepartie, **un tableau ne dépasse jamais un processus**.

1. **Le verrou du tableau et le reçu protègent le journal** ; ils suffisent même sans bail. Le numéro du bail, vérifié dans la même transaction, empêche un ancien pod de continuer à écrire.
2. Bail de 5 s, renouvelé toutes les 1,5 s, rendu à l’arrêt, repris aussitôt si le pod refuse la connexion. **Un pod sans réponse de la base pendant 5 s ferme ses salles de lui-même.** Une transaction ouverte par un pod figé est coupée par PostgreSQL après 2 s.
3. Un pod chargé cède des tableaux à un pod ajouté. Sans cela, ajouter un pod ne soulage pas ce qui est déjà ouvert.
4. Vote, minuteur, présentation et manche privée s’enregistrent dans PostgreSQL ; le pod suivant les reprend. Curseurs et laser peuvent se perdre.
5. Une annonce n’est qu’un indice. Chaque pod relit droits et révisions toutes les 2 s : si l’annonce se perd, un onglet muet se ferme en 2 s environ, ou à l’échéance de 5 s si la base ne répond plus.
6. Appartenance, compte et session se lisent en partage (`FOR SHARE`) dans la transaction d’écriture : après la réponse au retrait, plus aucune écriture. Éprouvé pour un droit et un compte, pas encore pour une session ni le SSO.
7. Les annonces partent hors des transactions d’écriture : dedans, le débit de la base passe de 14 900 à 4 700 transactions par seconde.
8. Le relais entre pods passe par un port interne, fermé à la Route, avec authentification entre pods. Le pod du tableau revérifie la session lui-même.
9. À la fin, une seule base : PostgreSQL. Les petites installations la reçoivent dans `compose.yaml`. Deux dialectes entretenus pour toujours coûteraient plus.
10. **Le schéma s’étend pendant le service : ajouter, puis retirer deux versions plus tard.** Deux versions voisines servent toujours la même base. Une étape n’ajoute que ce que la version précédente peut ignorer ; ce qui ne sert plus se retire deux versions après, service arrêté. Règles exactes : [changer le schéma](../operations/postgresql.md#changer-le-schéma).

## Ce qui peut tout faire échouer

1. **Les transactions bavardes.** Déplacer un post-it fait 16 appels SQL ; un lot de 200 en fait 1 412. SQLite répond en 2 µs, PostgreSQL en 110 µs sur la même machine, sans réseau. Avec 14 appels par geste et 1 ms par appel, la maquette tombe à **40 à 45 écritures par seconde sur 240 demandées**. Regroupés, elle tient les 240. Il faut regrouper **avant** de basculer.
2. **Les attentes au milieu d’une règle.** Le code vérifie, écrit et diffuse sans que rien ne s’intercale, et range l’état de la transaction dans des variables communes à tout le processus. Avec des attentes, deux tableaux se mélangeraient. Remède : un contexte propre à chaque transaction, et une file par tableau.
3. **Les règles entre tableaux** (dernier propriétaire, quotas, admissions) comptent sur un écrivain unique. Hors tableau : transactions `SERIALIZABLE` rejouées en cas de conflit.
4. **Les 135 déclencheurs**, qui portent des règles de droits, se réécrivent à la main.
5. **Les droits relus pour chaque destinataire** quand la connexion d’entreprise est obligatoire : 120 lectures par message.
6. **Une écriture HTTP sans reçu.** Si la connexion tombe pendant `COMMIT`, rejouer peut écrire deux fois : chaque route est à vérifier.
7. **Le travail en parallèle.** Ces tranches touchent presque tout le serveur : aucun autre lot serveur en même temps.

## Reprise, sauvegarde et retour

- **Reprise** : service arrêté, sauvegarde SQLite vérifiée, copie table par table, puis comparaison des nombres, des empreintes et des révisions. Un texte contenant un caractère nul, refusé par PostgreSQL, arrête la reprise et se signale. Durée à mesurer sur la base d’essai de 2,1 Gio.
- **Sauvegarde** : `pg_dump` quotidien hors du volume, restauration rejouée. Elle perd jusqu’à un jour d’écritures ; l’archivage continu des journaux réduit cette perte et dépend de l’exploitation. RPO et RTO sont à fixer par le propriétaire.
- **Hypothèses de travail, à confirmer par le propriétaire** : aucune opération confirmée perdue si un pod tombe ; sauvegarde quotidienne plus journal continu, donc quelques minutes de perte au pire si la base est détruite ; reprise en moins d’une heure.
- **Retour** : le fichier SQLite d’origine reste intact. Tant que personne n’a écrit, relancer l’ancienne image suffit. Ensuite, un outil recopie PostgreSQL vers SQLite, essayé par un aller-retour sans différence. Il reste disponible une version après la bascule ; au-delà, plus de retour.
- **Limite** : un seul pod PostgreSQL reste un point de coupure, et sa propre mise à jour interrompt les écritures.

## Validation

Le propriétaire choisit entre A et B, accepte la fin de SQLite et fixe RPO et RTO. La tranche 2 décide ensuite de la poursuite : si la suite d’essais ne passe pas sur PostgreSQL, le lot s’arrête et SQLite reste.

[Fiche et tranches](../../specs/018-experience-mural/lots/44-plusieurs-pods.md) · [Capacité d’une instance](../operations/capacite.md) · [ADR-0002](0002-architecture-tableau-local.md), que celle-ci remplacera pour le stockage

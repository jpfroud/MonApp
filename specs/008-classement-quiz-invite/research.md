# Recherche technique du classement invité

## R1 · Le bulletin natif suffit au barème fixe

**Décision.** Lire une inscription volontaire et le dernier bulletin invité sur chaque manche liée. Le score de 1 000 pour une bonne réponse s’applique seulement si toutes les manches de l’exécution sont fixes dans cette tranche. Une manche bonus continue de recevoir les réponses ordinaires et garde son barème membre. La publication invitée signale explicitement l’incompatibilité de l’exécution.

**Motif.** Les réponses invitées conservent la valeur et la version de la dernière écriture. L’activité conserve l’heure d’ouverture et la clôture. L’horodatage individuel du dernier bulletin invité ne fait pas partie du stockage. À 20 manches de 2 000 sièges, la publication examine au plus 40 000 couples possibles, borne supérieure du calcul avant le filtre des répondants. Les points culminent à 20 000 par personne et au plus 2 000 lignes sont figées. Les bornes restent bien en deçà des entiers exacts JavaScript et SQLite. [Bulletins](../../server/activities.mjs) · [Spec 010](../010-quiz-vitesse/spec.md)

**Alternatives.** Un résultat partiel limité aux seules manches fixes ne rendrait pas compte du quiz complet. L’application du barème fixe aux manches à bonus ou la reconstruction par heure d’ouverture, révision ou heure de publication ne représente pas le bulletin confirmé. US4 doit enregistrer des points indépendants lors de l’acceptation exacte, à la version du bulletin et selon le chronomètre natif. Aucun temps individuel n’est exposé ni nécessaire à conserver.

## R2 · Inscription sous les droits actuels et borne de capacité

**Décision.** Réutiliser la session invitée et l’empreinte de sa portée. L’inscription est un enregistrement par session active dans cette cohorte, créé à la demande avant le premier bulletin confirmé. Son pseudonyme est opaque et propre à la cohorte. La suppression d’une session retire l’inscription au brouillon.

**Motif.** Rejoindre à nouveau le même code conserve l’identité de session actuelle. Quitter ou remplacer le cookie pour un autre code peut supprimer la session précédente. La capacité de 2 000 est une limite des sessions actives, et un cumul de consentements sans découpage suivrait toutes les places libérées puis réoccupées. La cascade de session borne l’ensemble d’inscriptions instantané tout en conservant les bulletins ordinaires. L’inscription et les réponses passent par la même file et leurs propres gardes sont relus dans les transactions. [Identité invitée](../../server/activity-audience.mjs) · [File des activités](../../server/activity-write-queue.mjs)

**Alternatives.** Un identifiant invité global, un nouveau compte ou un cookie de classement autonome élargirait la portée. Déduire le consentement d’un bulletin ferait rejoindre rétroactivement des répondants ordinaires. Une cascade jusque dans les résultats figés modifierait silencieusement les rangs après la publication.

## R3 · Deux usages consommés et un lien révocable

**Décision.** Conserver d’une part un marqueur d’utilisation de l’exécution sans identité d’invitation et d’autre part un marqueur d’utilisation privé de l’invitation sans référence à l’exécution. Le lien et toutes ses données privées dépendent de ces deux durées de vie. Le lien est créé avec les marqueurs dans une transaction, sous droits effectifs.

**Motif.** La suppression de l’invitation est déjà le mécanisme des rotations et de plusieurs retraits d’organisation. La cascade de l’invitation doit effacer les données privées et laisser l’exécution utilisée. Le code courant ne supprime pas séparément une exécution de quiz ordinaire, mais un éventuel retrait structurel ne doit pas rendre son invitation encore valide réaffectable. Le marqueur d’invitation se rattache à la concession seule pour préserver cette réciprocité avec une contrainte simple. [Suppressions natives](../../server/activity-audience.mjs) · [Déclencheurs d’organisation](../../server/organization-activity-audience.mjs)

**Alternatives.** Garder l’identifiant ou l’empreinte du code dans un marqueur historique prolongerait inutilement son lien sémantique. Effacer l’unique preuve de liaison en cascade permettrait à un nouveau code de consommer la même exécution.

## R4 · Une seule confirmation, dans la file et sous autorisation fraîche

**Décision.** Évaluer une requête SQL bornée, puis écrire lignes et état de publication invité dans la transaction qui vérifie la portée, la présentation et la validité de l’invitation. L’accès propriétaire au classement membre suit ses règles propres. La voie de publication membre ne touche aucun état de publication invité.

**Motif.** Le maximum de lignes figées d’un classement invité correspond à la capacité d’une invitation. Le worker membre traite jusqu’à 40 000 inscrits sur une exécution et possède sa propre préparation et reprise. La voie transactionnelle directe évite un journal de reprise supplémentaire tant que le banc montre un impact acceptable. Une autorisation vérifiée à la seule entrée HTTP devient obsolète dans la file. Le contrôle doit être synchrone avec la transaction et répété avant confirmation si une préparation asynchrone est introduite. [Contexte de présentation](../../server/live.mjs) · [Publication membre](../../server/presentation-quiz-publisher.mjs)

**Alternatives.** Un statut membre partagé permettrait potentiellement à un ancien binaire de rendre un classement invité visible. Un worker invité dédié serait à envisager seulement si le coût SQL ou la contention l’exige, avec instantané et ancrage de révision explicites. Le canal WSS ne délivre aucun résultat invité.

## R5 · Lecture, pagination et retour d’image

**Décision.** Autoriser et lire dans un même instantané via une nouvelle route HTTPS privée à la session. Employer un curseur opaque authentifié à durée et champ d’usage bornés. Contrôler toujours l’invitation, son propriétaire et la politique, même après figement. Qualifier uniquement l’aller-retour exécuté sur les artefacts épinglés.

**Motif.** Une consultation suivant l’ETag d’une activité fermée peut revenir avec `304` sans informer de la publication du classement. La désactivation du drapeau ou un binaire précédent peuvent masquer la projection en gardant la donnée intacte. Une révocation ou expiration actuelle ferme les droits indépendamment du drapeau. Un prédécesseur qui devrait reconstruire les tables d’activité peut refuser des dépendances étrangères au graphe connu. Une migration additive lue sur la base actuelle ne garantit pas la compatibilité de toutes les images historiques. [Lecture d’audience](../../server/activity-audience.mjs) · [Migration des activités](../../server/activity-poll-migration.mjs)

**Alternatives.** Un curseur signé qui expose un identifiant interne en clair est insuffisant. Un stockage de jetons par lecteur et par page introduirait un nouvel état. Retenir un jeton authentifié opaque sans stockage individuel, dont la perte permet de reprendre à la première page et ne change aucun résultat.

## R6 · Décisions réelles maintenues ouvertes

La preuve synthétique fixe un comportement testable à défaut de politique approuvée. Elle vérifie qu’une sortie coupe l’accès personnel immédiatement et qu’une publication figée garde un ordre stable jusqu’à la fin de l’invitation. La liste visible, le texte du consentement, la réponse aux demandes de retrait avant et après figement, la rétention et les sauvegardes sont soumis aux responsables identifiés dans la spécification. Aucun choix de durée, de taille minimale de cohorte ou d’activation sur des données réelles n’est ajouté. [Décisions à approuver](spec.md)

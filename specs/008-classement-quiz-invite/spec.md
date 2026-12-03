# Classement des invités d’un quiz de présentation

- **Branche** `codex/canevif-classement-invite-spec`
- **Base canonique** `4dfb75ef95d6bbba32e2b9ae98b3e741a6363bf1`
- **État** Le classement fixe et mixte est implémenté et désactivé par défaut. La recette de capacité du barème mixte, les vérifications sur l’installation partagée et les décisions d’ouverture restent en cours. [Suivi](tasks.md)

Un invité sans compte rejoint un quiz avec le code, le lien ou le QR de l’invitation. Il peut choisir d’être classé avant son premier bulletin et suivre plusieurs manches avec la même session. Après la clôture, le propriétaire qui anime la présentation peut publier les résultats de cette invitation. L’invité inscrit retrouve alors son score et les rangs de sa cohorte. Les membres gardent leur inscription, leur barème et leur propre classement.

## Parcours et scénarios d’acceptation

### US1 · Jouer plusieurs manches et retrouver son classement

Le propriétaire lie une invitation autorisée à une exécution de quiz. Avant de répondre, l’invité voit qui pourra consulter le classement et choisit de participer. Il peut répondre par le parcours ordinaire sans accepter d’être classé. La même session conserve son inscription quand le propriétaire avance l’invitation vers une autre manche de la même exécution.

Après clôture de deux manches au barème fixe, le propriétaire qui anime confirme la publication des invités depuis le cadre final. L’invité autorisé retrouve son score et la liste pseudonymisée, même si sa ligne se trouve hors de la page actuelle. La publication membre seule ne rend aucun score invité visible.

**Essai indépendant.** Utiliser les six participants synthétiques et les deux manches de la [matrice de recette](matrice-recette.md#jeu-de-référence-à-deux-manches) pour obtenir un total sur plusieurs manches, une égalité et un score à zéro. Ouvrir la liste depuis la page invitée et retrouver son propre résultat après rechargement.

### US2 · Garder le contrôle de l’invitation et de sa diffusion

L’accès au classement suit l’invitation et la session qui ont autorisé le participant. Une rotation de code ne transmet aucune inscription ni aucun pseudonyme. Le propriétaire peut avancer l’invitation vers une autre activité selon les règles actuelles. Si l’activité courante ne fait plus partie de l’exécution liée, le classement disparaît de la page invitée et l’activité ordinaire reste accessible selon ses propres droits.

**Essai indépendant.** Avec une invitation valide et un résultat publié, exercer l’expiration, la révocation, la rotation du code et les changements de droits d’organisation. Vérifier le refus des nouvelles lectures et l’effacement de la vue sans modifier le classement membre.

### US3 · Reprendre le quiz sans dévoiler une publication incomplète

Le résultat est visible uniquement après confirmation de la publication invitée. Une interruption avant cette confirmation laisse les résultats privés. La reprise conserve les bulletins et les résultats confirmés. Un retour à un artefact pris en charge conserve le parcours de l’activité. Si cet artefact prend en charge le barème membre des manches, il peut publier le classement membre. Le retour au candidat retrouve le classement invité si l’invitation reste valide.

**Essai indépendant.** Arrêter l’application avant la confirmation invitée puis après sur deux copies synthétiques. Rejouer l’ancienne publication membre et vérifier la reprise de chaque état et l’absence de visibilité prématurée.

### US4 · Appliquer le bonus de vitesse à une manche invitée

Après la première tranche au barème fixe, l’invité classé peut cumuler des manches fixes et des manches chronométrées à bonus. La règle confirmée de chaque manche est annoncée avant la réponse. Le calcul suit le barème de la [spécification 010](../010-quiz-vitesse/spec.md). Seul l’instant d’acceptation par Canevif de la dernière version confirmée décide des points par bulletin. Une correction tardive est refusée et un rejeu conserve les points de la version déjà confirmée.

**Essai indépendant.** Avec une manche de 30 secondes et une manche fixe, comparer les bonnes réponses confirmées à l’ouverture, après 15 secondes et après 29 999 ms. Vérifier 1 000, 750 et 500 points pour la manche à bonus et 1 000 pour la bonne réponse fixe. Une version éligible sans points utilisables garde la publication invitée privée.

## Exigences

- **FR-001.** Lier une seule invitation autorisée à une exécution comportant de deux à vingt manches. L’invitation ne peut servir qu’à un seul classement. Le lien est propre au tableau, à l’exécution et à l’invitation. Une nouvelle invitation ne récupère aucune place et ne permet pas de réaffecter le classement de cette exécution. Les invitations ordinaires continuent de fonctionner.
- **FR-002.** Enregistrer un consentement distinct de la réponse, dans la session invitée et avant le premier bulletin confirmé de l’exécution. Une personne peut rejoindre en cours d’exécution si elle remplit ces conditions. Une inscription déjà confirmée se retrouve sous les droits actuels et conserve un seul pseudonyme dans cette cohorte.
- **FR-003.** Exiger une manche liée encore en collecte et avant son échéance pour toute nouvelle inscription. Conserver la validation, la correction, le chronométrage, le rejeu sous les droits actuels et la clôture explicite des activités. Les réponses non inscrites continuent de compter dans l’agrégat ordinaire.
- **FR-004.** Figer le total sur les dernières réponses confirmées des manches liées. Au barème fixe, une bonne réponse rapporte 1 000 points. Une manche manquée ou une réponse fausse vaut zéro. Une personne inscrite ayant répondu figure même à zéro. Les ex æquo partagent le rang et une position stable permet de paginer.
- **FR-005.** Réserver la publication invitée distincte au propriétaire courant qui anime la présentation, depuis le cadre final valide. Toutes les manches liées doivent être clôturées. Confirmer les droits, la présentation, les générations et l’invitation à la demande et à la confirmation. Les tentatives concurrentes ou rejouées ne rendent visible qu’un seul résultat intégral.
- **FR-006.** Après la confirmation invitée, montrer aux inscrits encore autorisés les seules lignes de leur cohorte. Chaque ligne expose le pseudonyme, le rang et le total. La lecture paginée retrouve aussi le résultat personnel et contrôle que le curseur appartient à la publication courante. Avant confirmation, les rangs, les points individuels et les pseudonymes d’autrui restent privés.
- **FR-007.** Revalider chaque lecture, inscription et rejeu selon la session invitée, sa portée, le tableau et les règles existantes d’invitation. L’expiration, la révocation, le transfert, l’archivage, le placement, la classification et les changements de politique ou de SSO appliquent les retraits existants. La restauration de droits ne réactive pas la cohorte fermée. La vue efface les données lors de l’échéance ou du retrait constaté.
- **FR-008.** Garder les scores invités, pseudonymes classés, identifiants internes du classement, identifiants de session et temps individuels hors des scènes, exports, historiques ordinaires, reprises publiques, messages du tableau et journaux. Les agrégats déjà autorisés conservent leur contrat. Les données privées de reprise suivent les règles de sauvegarde et de rétention de l’instance.
- **FR-009.** Garder les classements membre et invité indépendants. Un artefact de retour pris en charge peut publier le classement membre lorsque son barème couvre les manches concernées. L’image antérieure à la vitesse refuse la publication de manches membres à bonus conformément à la [spec 010](../010-quiz-vitesse/spec.md). Dans chaque cas, la cohorte invitée en attente reste privée. Le retour au candidat retrouve le résultat invité figé uniquement si sa portée reste valide.
- **FR-010.** Préserver le choix du bonus et le résultat des membres. L’extension du bonus invité associe les points à la version confirmée sans conserver de temps individuel. Elle interdit de recalculer la vitesse des anciens bulletins qui n’ont pas ces données et refuse la publication invitée incomplète sans perturber le classement membre.
- **FR-011.** Permettre l’inscription volontaire, la réponse ordinaire et la consultation du classement au clavier sur une largeur de 360 px. Garder les limites actuelles d’invitation, de collecte et de charge. La première tranche classe au barème fixe. Une manche à bonus qui ne prend pas encore en charge le classement invité conserve son parcours ordinaire et ne produit aucun score invité au barème fixe.

### Entités

- **Cohorte invitée** · Invitation et exécution liées sur un tableau.
- **Inscription invitée** · Consentement et pseudonyme propres à une session et à la cohorte.
- **Bulletin confirmé** · Dernière valeur et version acceptées pour une manche.
- **Publication invitée** · Résultat figé, distinct du classement membre, avec rangs et positions de pagination.

## Critères de réussite

- **SC-001.** Une recette HTTPS de deux manches confirme les totaux 2 000, 1 000, 1 000 et 0, les rangs 1, 2, 2 et 4, ainsi que l’exclusion des personnes sans consentement ou sans bulletin.
- **SC-002.** La clôture, la publication membre et l’interruption d’une tentative invitée laissent les scores invités privés. L’action invitée publie une liste stable, paginée, retrouvée par la même session après rechargement.
- **SC-003.** Tout retrait prévu par les droits actuels ferme les nouvelles lectures et écritures. La rotation et la remise en place d’une politique antérieure ne rendent pas les données de l’ancienne cohorte accessibles.
- **SC-004.** Deux copies du même état valident le retour et la reprise avant et après publication invitée, avec des artefacts immuables identifiés. Le résultat confirmé et les reçus de bulletin restent intacts.
- **SC-005.** Les trois moteurs couvrent le parcours HTTPS au clavier et sur petit écran avec le contrôle de droits applicable. Au plafond existant, la recette vérifie séparément publication, collecte et coédition.
- **SC-006.** La tranche de vitesse vérifie les limites 1 000, 750 et 500, la correction et le rejeu, la donnée manquante et la coexistence avec la publication membre.

## Décisions à faire approuver avant l’ouverture à de vraies audiences

| Décision | Position documentée et validation attendue |
|---|---|
| Visibilité du résultat pseudonymisé | Le brouillon prévoit la liste de la cohorte pour les seuls inscrits encore autorisés. Faire approuver par le responsable produit et confidentialité cette liste, le texte du consentement et le risque de réidentification dans un petit groupe. Le barème de vitesse peut aussi donner une approximation du temps à partir d’un score. |
| Retrait et conservation | Le brouillon propose que quitter ferme la session et que l’expiration ou la révocation ferme l’accès au classement. Faire confirmer le traitement d’une demande de retrait avant et après le figement, la purge des inscriptions et scores dépendants de l’invitation, ainsi que le traitement des sauvegardes. Les bulletins ordinaires suivent leur politique existante. |
| Exploitation et retour d’image | Identifier la préproduction, le responsable du service et les artefacts effectivement pris en charge au retour. Vérifier l’origine HTTPS, les cookies sécurisés et la politique d’audience de l’installation cible. Faire approuver les risques résiduels et la promotion selon le profil Entreprise. La recette synthétique ne tient pas lieu de cette approbation. |

Cette reprise conserve les choix de cohorte et de publication du brouillon 008 et les raccorde à l’[audience d’organisation](../003-audience-activites-organisation/spec.md), au [classement membre](../002-classement-quiz-presentation/spec.md), au [chronométrage](../004-quiz-chronometre/spec.md) et au [barème de vitesse](../010-quiz-vitesse/spec.md). La [matrice de recette](matrice-recette.md) décrit les preuves à produire. Les prérequis d’installation sont ceux du [runbook](../../docs/operations/runbook.md).

# Matrice de recette du classement invité

Les contrôles ci-dessous utilisent des comptes, des réponses et des volumes synthétiques. Le [contrat des résultats](spec.md#exigences) fixe les droits et la visibilité. Le [suivi des tâches](tasks.md) indique les contrôles exécutés et les preuves encore attendues.

## Jeu de référence à deux manches

Utiliser une invitation autorisée, six sessions invitées distinctes, un propriétaire qui anime et un membre inscrit. Les deux manches utilisent le barème fixe. Après la clôture de la première, le propriétaire avance la même invitation vers la seconde. La liste ci-dessous se lit seulement après la publication dédiée.

| Invité | Première manche | Deuxième manche | Résultat attendu |
|---|---|---|---|
| A | Consent puis répond juste | Répond juste | 2 000 points, rang 1 |
| B | Consent puis corrige une erreur avant clôture | Pas de bulletin | 1 000 point, rang 2 |
| C | Pas de bulletin | Consent puis répond juste | 1 000 point, rang 2 |
| D | Consent puis répond faux | Pas de bulletin | 0 point, rang 4 |
| E | Répond juste sans consentir | L’inscription tardive est refusée, puis il répond juste | Ses réponses entrent dans les agrégats, aucune ligne classée |
| F | Consent et ne répond pas | Pas de bulletin | Aucune ligne classée |

Comparer la vue de A et celle de C. Leur résultat personnel diffère, tandis que les positions et les rangs du classement restent stables. Avec 26 personnes classées ou plus, vérifier le résultat personnel hors de la première page et un ex æquo à cheval sur deux pages. Les personnes du classement membre restent dans leur propre projection.

## Contrôles attendus

| Cas | Essai | Résultat observable |
|---|---|---|
| A01 · Cohorte et inscription · FR-001 à FR-004 · SC-001 | Même cookie et même portée sur deux manches liées, rechargement et deux inscriptions concurrentes | Une inscription et un pseudonyme. Résultats du jeu de référence. Les réponses sans consentement restent utilisables. |
| A02 · Visibilité et ordre · FR-004 à FR-006 · SC-001–002 | Lire avant clôture, après clôture, après la seule publication membre, puis après l’action invitée. Rejouer l’action et paginer | Aucun résultat individuel invité avant son action. Après, liste figée, rang partagé, position stable et résultat personnel accessible hors page. |
| A03 · Échéance et concurrence · FR-002–003, FR-010 · SC-001, SC-006 | Soumettre inscription, réponse et correction à T−1 ms, T et T+1 ms. Mettre une demande en file avant T et la traiter après T. Rejouer une version confirmée sous la même autorisation | Une nouvelle version n’est acceptée qu’avant T. Un rejeu autorisé retrouve l’inscription ou la version acquise et garde les points déjà calculés. Après retrait des droits, le rejeu est refusé. |
| A04 · Autorité de publication · FR-005, FR-007, FR-009 · SC-002–003 | Essayer comme éditeur, propriétaire qui ne présente pas, compte remplacé, animateur révoqué, mauvais cadre ou cadre masqué. Interrompre la préparation ou changer le cadre avant confirmation | Les tentatives n’ouvrent aucun accès. La seule confirmation du propriétaire-animateur autorisé au cadre final valide rend le résultat intégral visible. |
| A05 · Expiration et révocation · FR-006–008 · SC-003 | Après publication, conserver la page ouverte puis laisser expirer le code ou le retirer. Réessayer avec portée et cookie mémorisés, ancien curseur et lecture conditionnelle d’activité | La lecture classée et les écritures concernées sont refusées. La page efface les scores à l’échéance ou au retrait constaté. Le cache de manche ne rend aucun score. |
| A06 · Isolation · FR-001, FR-006–008 · SC-003 | Présenter un autre code, un autre tableau ou une autre exécution. Croiser le cookie et la portée de deux sessions. Faire avancer l’invitation vers une activité ordinaire | Aucun classement hors de la cohorte. Une rotation ne réattribue aucun pseudonyme. L’activité ordinaire conserve ses autorisations et suspend la vue du classement. |
| A07 · Droits d’organisation · FR-005, FR-007–008 · SC-003 | Retirer la politique ou la session qui parraine le code, transférer, archiver, déplacer ou classifier le tableau, puis changer la politique SSO. Rétablir les réglages antérieurs | Le contrôle d’éligibilité existant ferme les opérations concernées. L’ancienne cohorte reste fermée. Les routes de tableau, scènes, exports et journaux ne livrent aucun score invité individuel. |
| A08 · Reprise et images de retour · FR-005, FR-008–010 · SC-002, SC-004 | En attente et après publication, reprendre sur deux copies distinctes avec le prédécesseur Linux qualifié, puis le candidat. Faire publier le classement membre dans la copie en attente quand le prédécesseur prend en charge le barème. Vérifier séparément le refus prévu par la spec 010 pour un brouillon à bonus avec une image antérieure à cette règle | Aucune publication invitée acquise par héritage. Les bulletins et classements membre restent intacts. Le candidat retrouve le résultat invité publié quand l’invitation reste admissible. Vérifier intégrité SQLite, sauvegarde et restauration. |
| A09 · Accessibilité et charge · FR-006, FR-011 · SC-005 | Parcours HTTPS à 360 px au clavier sur Chromium, Firefox et WebKit. Au plafond existant de 20 manches et 2 000 répondants par activité, comparer un calcul avec collecte et coédition concurrentes | Le consentement, le refus et la lecture personnelle restent accessibles. Conserver les seuils de la recette de référence et distinguer résultats de publication, collecte et coédition. |
| A10 · Vitesse invitée · FR-004, FR-009–011 · SC-006 | Exécuter les exemples de 30 secondes de la spec 010, mêler une manche fixe, corriger à temps, rejouer la version et interrompre la publication. Retirer la donnée utile d’un bulletin éligible | Points déterminés à l’acceptation, sans temps individuel exposé. Une publication incomplète reste privée et le classement membre conserve sa propre règle. Dans la tranche au barème fixe, une manche bonus reste une réponse ordinaire côté invité. |

## Témoins existants à prolonger

- [Audience HTTPS](../../tests/browser/activity-audience-tls.spec.mjs) pour la portée, la participation sans compte et le parcours chronométré. La fixture utilise un certificat TLS local et des sessions synthétiques.
- [Audience serveur](../../tests/product/activity-audience-runtime.test.mjs) et [file d’écriture](../../tests/product/activity-write-queue.test.mjs) pour les changements de portée, la révocation et les demandes concurrentes.
- [Publication](../../tests/product/presentation-quiz.test.mjs) et [stockage](../../tests/product/presentation-quiz-storage.test.mjs) pour le rang stable, la reprise et la complétude des points. [Présentation navigateur](../../tests/browser/presentation-quiz.spec.mjs) pour la garde du cadre final et le parcours membre.

Le guide ancien nommait R5. La validation devra identifier les versions réellement prises en charge au moment de la livraison et conserver leurs reçus exacts. La compatibilité d’un artefact antérieur ne se déduit pas de l’ajout de tables à la base.

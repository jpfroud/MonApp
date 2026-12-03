# Modèle de données du classement invité

## Identités et périmètre

Les noms de tables ci-dessous décrivent le modèle logique. Les clés des tableaux, exécutions, invitations et sessions proviennent du stockage existant. Les identifiants de jointure, l’empreinte du cookie et la génération de publication restent dans le serveur. La projection invitée expose seulement le pseudonyme, le rang et les points pour les lignes d’une publication.

| Entité | Identité et contraintes | Durée de vie |
| --- | --- | --- |
| Utilisation de l’exécution | Clé `(board_id, run_id)`, référence composite vers l’exécution. Aucune référence au code, à l’invitation, à l’inscrit ou au résultat. | Survit à la révocation ou à l’expiration de l’invitation. Supprimée avec l’exécution ou le tableau. Son existence sans lien indique une exécution déjà utilisée. |
| Utilisation de l’invitation | Clé `grant_id`, FK vers l’invitation. Aucune identité de session, d’exécution ou de résultat. | Survit à une éventuelle suppression de l’exécution tant que l’invitation existe. Supprimée avec l’invitation. |
| Cohorte | Clé `(board_id, run_id)`, `grant_id` unique, FK vers les deux marqueurs. Le serveur vérifie que l’invitation et l’exécution appartiennent au même tableau dans la transaction. Génération opaque et état figé posé une seule fois au commit. | Dépend des deux marqueurs. À l’échéance, accès fermé même si les lignes attendent la purge native. La suppression effective de l’invitation retire la cohorte et ses enfants. |
| Inscription | Clé composée de la cohorte et du `participant_id` de la session existante, pseudonyme unique par cohorte. FK vers la cohorte et vers la session par l’identité déjà unique. L’insertion qualifie la session comme appartenant à l’invitation par la jointure d’autorisation, au moment du commit. | Suit la session. Une sortie ou un remplacement supprime l’inscription et coupe l’accès. Seuls les inscrits ayant confirmé un bulletin obtiennent une ligne au figement. Un inscrit sans bulletin garde le droit de lire sa cohorte tant que sa portée est valable et n’a aucun résultat personnel. Le cumul historique des sièges remplacés reste hors de l’état invité classable. |
| Ligne figée | Clé cohorte et pseudonyme, position unique croissante de 1 à 2 000, rang de 1 à la position et points entiers de 0 à 20 000. Le résultat personnel se retrouve par le pseudonyme de l’inscription actuelle. | FK vers la cohorte seule. Pas de clé de session ni de compte dans la ligne. Un départ après publication ne modifie ni l’ordre ni les lignes figées dans la recette prévue, sous réserve de la politique de retrait avant ouverture réelle. |
| Bulletin ordinaire | Dernière version du bulletin natif par tableau, activité et participant. La manche est déjà liée à l’exécution et possède sa fermeture, sa génération et son barème. | Gestion native, y compris agrégats, garde d’échéance et purge éventuelle. La suppression du classement ne supprime pas les bulletins ordinaires. |

L’implémentation peut utiliser des tables SQLite strictes et des clés étrangères en cascade, sous réserve de vérifier les index utilisés pour les suppressions et le calcul. La transaction de liaison crée les deux marqueurs et la cohorte ensemble. Une erreur laisse chaque côté intact. L’identité de l’invitation provenant de l’autorisation actuelle, les appels ne peuvent pas choisir une cohorte à partir d’un identifiant invité fourni par le client.

## Transitions

| Événement | Préconditions et résultat |
| --- | --- |
| Lier | Activation présente, propriétaire et animateur actuels, présence de l’invitation sous ses droits natifs, exécution et cadre de manche admissibles, deux marqueurs libres. Un rejeu exact sous les mêmes droits retrouve le lien. Un marqueur seul consommé interdit tout nouveau lien sur son côté. |
| S’inscrire | Session et portée présentes, invitation courante, manche liée ouverte, exécution encore valide et compatible, aucun bulletin antérieur sur les manches de l’exécution. L’insertion du pseudonyme vérifie la borne exclusive de cette manche à l’horloge SQLite. Un rejeu confirmé et réautorisé lit l’inscription et retrouve le même pseudonyme. |
| Répondre, corriger ou avancer | Les gardes et écritures natives s’appliquent. L’avancement vers une activité hors exécution suspend le classement sans effacer le lien. Une manche à bonus désactive le classement invité de cette exécution dans la version fixe, tout en conservant la réponse ordinaire et le parcours membre. |
| Publier | Les droits et la portée du propriétaire animateur, le cadre final et sa génération, les fermetures explicites et le barème de toutes les manches, ainsi que l’invitation valide sont lus dans la transaction qui confirme. Le résultat est unique et immuable après confirmation. |
| Quitter ou remplacer la session | Avant publication, la cascade retire l’inscription et exclut le participant du futur résultat. Après publication, la session perd immédiatement son autorisation et la ligne pseudonymisée reste figée pendant la durée de l’invitation en recette. |
| Abandon membre | Avant confirmation invitée, l’exécution abandonnée ne peut plus recevoir d’inscriptions ni être publiée. Après confirmation invitée, l’état membre ne force ni ne retire cette publication. Les lectures continuent de dépendre de l’invitation sous ses droits courants. |
| Expirer ou révoquer | L’expiration ferme immédiatement lectures, consentements et rejeux même avant la purge incrémentale. La révocation supprime l’invitation et les enfants dépendants. Les retraits natifs comme l’archivage, le transfert ou une modification de politique invalident l’invitation selon leurs gardes actuelles. Un code nouveau ne récupère pas l’ancien classement. |
| Arrêter, revenir, restaurer | L’état avant confirmation ne contient aucun résultat visible. L’état après confirmation garde ses lignes sur une image antérieure compatible. Une restauration suit la politique de conservation et repasse la vérification des droits actuels avant toute mise à disposition. |

## Calcul et pagination

Le calcul parcourt au plus 20 manches. Il croise chaque inscription active à la dernière version de son bulletin sur ces manches. Une inscription avec au moins un bulletin entre dans la liste même si son total vaut zéro. Une manche manquée vaut zéro. Chaque bonne réponse au barème fixe ajoute 1 000 points. Une égalité de points partage le rang, et l’ordre du pseudonyme figé départage la position de pagination. Le rang est celui de compétition, par exemple 1, 2, 2, 4.

La première page d’une publication figée et le résultat personnel sont lus sous les mêmes droits. Les lectures ultérieures vérifient un curseur opaque authentifié lié à cette publication, à l’invitation et à la session, sans encoder de clé interne en clair. Le tri est stable et le curseur ne confère aucun droit. Les pages dépassées ou les tampons d’interface d’une autre portée ne sont pas réutilisés. [Contrat HTTP](contracts/api.md)

## Restauration

Une sauvegarde antérieure à une révocation peut contenir l’ancienne invitation, ses sessions et ses résultats. La réouverture après restauration exige de réappliquer les retraits intervenus depuis la sauvegarde à partir d’une preuve d’exploitation, ou de conserver le classement invité désactivé tant que ces autorisations restaurées peuvent être utilisées. Un aller-retour sur une copie d’un même état vérifie la compatibilité des données. La reprise sur une sauvegarde plus ancienne vérifie aussi la prise en compte des retraits ultérieurs.

## Extension du bonus de vitesse

La preuve `board_presentation_quiz_guest_ballot_speed` se rattache à l’inscription et au dernier bulletin par tableau, exécution, activité, participant et version. L’écriture du bulletin et celle de sa preuve partagent la transaction. L’instruction du bulletin évalue l’horloge SQLite qui contrôle aussi la clôture. La preuve conserve les points et la version. Une réponse fausse reçoit zéro. Une correction remplace la preuve et un rejeu conserve celle de la version confirmée. Une preuve absente ou périmée sur un bulletin éligible empêche la confirmation, y compris si une image de retour a écrit ce bulletin. Le figement invité, l’abandon et la suppression du bulletin ou de l’inscription purgent les preuves concernées. La confirmation membre conserve les preuves invitées jusqu’au traitement de la cohorte. [Spécification 010](../010-quiz-vitesse/spec.md)

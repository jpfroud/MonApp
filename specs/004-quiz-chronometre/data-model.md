# Modèle de données de la manche de quiz

## Entités et portée

| Entité existante | Données et invariants |
|---|---|
| Manche de classement | La clé (board_id, run_id, frame_id) identifie le cadre et sa génération. La durée nullable duration_seconds, si définie, est entière de 15 à 120. Le rattachement activity_id et la durée sont enregistrés ensemble au premier démarrage. |
| Activité du tableau | La clé (board_id, id) identifie le quiz. opened_at est l’heure UTC de l’ouverture confirmée. L’échéance est opened_at + duration_seconds × 1 000, en millisecondes. Une activité reste formellement ouverte tant que closed_at et results sont tous deux absents. |
| Bulletin confirmé | Les tables membres et invités conservent une réponse et sa révision par identité et activité. Un rejeu exact de la dernière écriture confirmée retrouve la réponse sans exécuter un UPSERT. |
| Inscription membre | Une seule inscription (board_id, run_id, user_id), avec le pseudonyme existant du classement. La réponse invitée conserve le décompte d’activité sans inscription au classement. |
| Classement publié | Les écritures existantes fixent le rang et les points. L’expiration ne crée aucun résultat. La clôture de la manche fige les réponses et rend l’agrégat accessible aux personnes autorisées. |

La durée appartient à la manche et reste disponible si l’archivage supprime l’activité active. Le reçu existant de l’activité supprimée continue à vérifier sa question et son animateur. Le lien de manche continue à interdire la création d’une deuxième activité à partir du même identifiant.

## Transitions

| État de départ | Opération | Condition et état obtenu |
|---|---|---|
| Manche préparée | Ouvrir | Cadre, génération et modérateur encore valides. Une activité et son lien sont créés dans le même savepoint. |
| Manche ouverte | Accepter une réponse | Droits actuels et révision valides. Une manche chronométrée compare l’heure de décision à l’échéance. Le bulletin change uniquement avant la limite. |
| Manche ouverte | Inscription | Membre actuel, aucune réponse antérieure à ce classement et heure strictement antérieure à l’échéance. L’inscription et le compteur changent dans le même savepoint. |
| Manche ouverte chronométrée | Atteindre l’échéance | La lecture projette la fin de la collecte. La solution, les résultats et le classement restent privés. Aucune écriture de clôture. |
| Manche ouverte ou expirée | Clore | Modérateur courant. Le compteur, l’agrégat et l’heure de clôture suivent la transaction existante. |
| Manche clôturée | Publier | Cadre final et manches requises valides. La publication conserve le calcul existant et ses contrôles. |
| Activité active ou expirée | Archiver le tableau | Retirer l’accès et conserver le reçu de suppression dans la transaction existante. Le rejeu d’ouverture ne recrée pas l’activité. |

## Compatibilité du volume

L’ajout de la colonne est nullable et idempotent. Sur un fichier existant, créer d’abord les tables de classement si nécessaire, ajouter la colonne après inspection du schéma puis installer les gardes dans une opération transactionnelle. Les versions antérieures utilisent des listes de colonnes explicites. Une manche ancienne se lit comme une manche sans durée.

Les gardes de compatibilité décrites dans le contrat portent uniquement sur les nouvelles insertions et corrections des bulletins de manches chronométrées, et sur l’insertion d’une inscription dans une exécution dont la manche chronométrée active a expiré. Les gardes ne se déclenchent pas pour une lecture ou un rejeu sans écriture. Elles ne s’appuient que sur des fonctions SQLite intégrées et les index existants. L’essai des deux images antérieures doit vérifier leur conservation après amorçage effectif.

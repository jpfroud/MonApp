# Contrat · Éditer et suivre une règle

- La création accepte la définition complète après validation des trois objets du même tableau. Le patch de la règle utilise `expectedPrototypeBranch` avec la règle confirmée ou nul. Le passage entre modes modifie le lien et la règle ensemble et compare l’ancien lien direct.
- L’application refuse une règle avec un lien direct effectif dans la même définition. Une mise à jour concurrente rend la proposition obsolète. La sélection ou le déplacement de l’objet ne donne aucun droit additionnel.
- Dans l’inspecteur, **Ajouter une condition** déplie une case et deux destinations. **Appliquer** enregistre un seul changement. **Annuler** rend le focus à la commande. **Revenir au lien direct** propose la destination décochée, enregistre après confirmation et efface la règle dans la même opération.
- La scène et sa liste d’interactions utilisent la même logique. Sans case admissible, le hotspot ne navigue pas. Sans la destination du choix courant, il reste inerte pour ce choix. Une case autorisée jamais cochée dans la lecture exerce la branche décochée.
- Aucun identifiant de compte, état de lecture ni résultat anticipé ne figure dans les liens partagés ou dans les fichiers exportés.

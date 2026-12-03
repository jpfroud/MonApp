# Modèle de données — Export d’une carte mentale

| Entité | Source et contraintes |
| --- | --- |
| Nœud natif | `BoardObject` de type `rect` avec `mindMapParentId` présent. Un parent nul est une racine. Le texte et la silhouette viennent de la même projection que la sélection. |
| Sélection de nœuds | Identifiants explicitement choisis parmi les objets natifs du tableau courant. La topologie est validée contre la projection courante, y compris les nœuds repliés. Une sélection ne contient qu’une racine relative et la totalité de ses descendants. |
| Ordre des frères | Position verticale croissante, puis ordre dans la projection à position égale. Cet ordre n’est pas enregistré dans une nouvelle propriété. |
| Nœud de fichier | Identifiant temporaire ASCII, profondeur déduite des relations, silhouette et libellé portable. Le nœud supérieur d’un sous-arbre est sérialisé à profondeur zéro. |
| Artefact | Fichier texte UTF-8 borné. À l’import, le modèle natif reçoit de nouveaux identifiants et une disposition recalculée. |

L’export transforme une sélection en fichier ou en refus. Il ne crée ni révision ni historique d’annulation sur la source. Le réimport utilise les transitions, droits et règles existants du tableau destination.

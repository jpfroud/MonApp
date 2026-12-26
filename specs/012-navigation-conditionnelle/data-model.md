# Modèle · Navigation conditionnelle

## Objet de tableau

| Champ | Valeur |
| --- | --- |
| `prototypeTargetId` | Lien direct déjà pris en charge. Absent ou nul sur un bouton conditionnel. |
| `prototypeBranch` | Objet optionnel de trois identifiants `checkboxId`, `checkedTargetId` et `uncheckedTargetId`. Les destinations sont deux cadres distincts. Un patch nul efface la règle. |
| `expectedPrototypeBranch` | Comparaison portée par le patch avant écriture. Valeur canonique complète ou nul pour l’absence. Le client qui convertit un lien fournit également la comparaison de `prototypeTargetId`. |
| `expectedPrototypeRevision` | Révision du tableau au moment où l’éditeur ouvre le brouillon. Une révision de création plus récente indique que le bouton a été remplacé, même si sa définition n’a pas changé. |

Les références sont validées dans le tableau de l’opération. La case peut appartenir à un autre écran du tableau. Une case interactive, un cadre ou un autre objet inadmissible ne peut héberger la règle. Le contrôle n’ajoute aucune propriété exécutable.

Le brouillon d’édition appartient à la sélection et à la portée d’écriture courantes. L’enregistrement attend la confirmation du serveur avant de modifier la scène. Si la connexion se coupe, la liaison confirmée à la reconnexion permet de vérifier le résultat de la tentative. Le navigateur n’enregistre pas cette tentative dans la file hors ligne.

## Lecture et copies

La projection produit un hotspot déclaratif. Les références disponibles et leurs incarnations caractérisent la version de ce hotspot. Le lecteur compare avec la scène courante au moment d’agir. Il résout l’état coché par l’incarnation de la case, puis suit la destination correspondante si elle demeure admissible. L’incarnation n’est pas stockée dans la règle. Le dessin ne dépend jamais du choix local.

Une copie complète conserve les relations et remappe les identifiants selon la voie existante. Une sélection incomplète efface la règle, y compris dans une projection partielle de version. Les copies complètes internes peuvent conserver une référence temporairement absente sous forme inerte. La validation externe détache les règles partielles à l’export et rejette une entrée enrichie contradictoire.

## Ancienne image

Le prédécesseur ne projette aucune règle conditionnelle. Un nouvel import enrichi suit le validateur de format. Sur le même volume, l’ancienne image peut conserver le JSON au cours d’une édition ordinaire. Si elle ajoute un lien direct à un objet qui gardait une règle inconnue, l’objet est inerte au retour dans le lecteur moderne jusqu’à une édition de réparation. Cette limite doit être vérifiée avec les images réelles.

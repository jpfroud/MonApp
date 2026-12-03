# Modèle de données · Contrôles interactifs de prototype

## Définition d’objet

Nom de l’entité dans les tâches et le contrat · `BoardObject`.

| Champ | Contrat de la première tranche |
|---|---|
| `id` | Identifiant d’objet du tableau. Une copie reçoit un identifiant neuf selon la voie de copie existante. Une récupération peut réutiliser l’identifiant avec une incarnation neuve. |
| `type`, `shape` | `type: 'rect'` et forme rectangle ou rectangle arrondi. Une forme omise garde le rectangle arrondi par défaut. La palette génère un rectangle arrondi explicitement. Les bornes de géométrie restent celles des objets natifs. |
| `prototypeControl` | Champ optionnel. Valeur exacte `'checkbox'` pour cette tranche. L’absence représente un objet sans ce comportement. Une valeur inconnue, un objet dynamique ou `null` sont rejetés en entrée. La définition est établie à la création et conservée lors de la copie ou de la récupération. Un patch ne peut ajouter, retirer ni convertir ce marqueur. |
| `text` | Libellé éditable du tableau. Pour une case, le libellé normalisé doit rester non vide et tenir sur 120 points de code avant troncature. Réutiliser le nettoyage actuel des caractères de contrôle et des marques bidirectionnelles dans les libellés d’interaction. Le texte visible et le nom accessible reposent sur le même libellé. |
| `frameParentId` | Relation de cadre déjà validée. La géométrie existante décide de l’affichage lorsqu’un rattachement explicite est absent. Le contrôle n’ajoute aucun identifiant dépendant. |
| `prototypeTargetId` | Destination habituelle des liens. Sur la case, l’absence ou `null` représente l’absence de destination. Toute destination effective est incompatible avec le marqueur. |
| Autres propriétés | Styles et placement du rectangle par les commandes autorisées. Le rôle et les restrictions de cadre, de verrouillage et de copie synchronisée restent applicables. Un nœud de carte mentale ne sert pas de case interactive. Les liens ordinaires éventuellement présents sur un objet ne sont jamais exécutés par la case du lecteur. |

La définition est enregistrée dans le JSON d’objet existant. `boardObjectInput` valide les invariants d’un objet entrant. Pour le patch d’un objet déjà marqué, appliquer le patch au modèle actuel en mémoire puis vérifier les propriétés concernées avant l’écriture. Cette vérification protège notamment le cas d’un rectangle dont le libellé devient vide, la forme change ou une destination est ajoutée dans une opération séparée. Le chemin de validation des archives applique le même invariant sur la liste entière avant la création du tableau. [Validation](../../server/validation.mjs#L185) · [Archives](../../server/store.mjs#L1206)

## Projection dans le lecteur

Les tâches désignent la cible projetée par `PrototypeInteraction`, le rendu courant par `PrototypePreview` et l’ouverture du lecteur par `PrototypeReading`. Les valeurs ci-dessous sont internes au lecteur.

| Entité | Contenu et limite |
|---|---|
| Interaction projetée | `kind` distingue le bouton de navigation de la case. Les deux portent `id`, `label`, `left`, `top`, `width`, `height` et l’`incarnation` observée. La géométrie est exprimée en pourcentage du cadre courant. Le bouton porte `targetId`, correspondant à un cadre encore visible dans la scène autorisée. La valeur cochée provient uniquement de l’ouverture. |
| Travail de rendu | `job` identifie la scène d’un bitmap. Le cadre, sa visite, son incarnation et ses bornes délimitent la durée d’emploi du bitmap. Les zones d’une nouvelle image deviennent activables après le chargement et le décodage de l’élément qui l’affiche. Pendant une mise à jour, les zones du bitmap encore visible restent activables si leur libellé, leur géométrie, leur incarnation et leur ordre de recouvrement correspondent à la projection courante. |
| Ouverture du lecteur | Identité locale délimitée par le tableau, le compte et l’ouverture du dialogue. `history` contient la pile d’écrans et `checked` les cases cochées par incarnation. L’ouverture ne contient pas de commandes d’édition du tableau. |

Les deux types d’interaction se partagent la limite de 100 interactions de l’écran. La limite conserve les zones peintes au-dessus et suit l’ordre du tableau à couche égale. Le focus signale la zone active sans relever sa couche au pointeur. Un marqueur invalide reçu dans un instantané ne déclenche aucun contrôle. [Géométrie](../../src/prototype-layout.ts#L62) · [File de rendu](../../src/PrototypePlayer.tsx#L30)

### Transitions de lecture

| Événement | Conséquence |
|---|---|
| Nouvelle ouverture, fermeture puis ouverture ou rechargement | Toutes les cases commencent décochées. Le lien, s’il existe, fixe uniquement l’écran de départ. |
| Activation de la case présentée | Bascule locale de la case. Le focus reste sur le contrôle et le cadre courant ne change pas. |
| Changement de cadre ou retour dans l’historique de lecture | Les cases de l’ouverture conservent leurs valeurs malgré la disparition temporaire de l’écran. Une entrée d’historique désigne l’incarnation du cadre visité. Le retour ne retrouve pas un cadre effacé puis recréé avec le même identifiant. |
| Mise à jour confirmée du libellé, du placement, du lien ou du style | L’incarnation reste la même et l’état demeure attaché à l’objet. Le lecteur invalide les zones périmées dès la publication de la révision confirmée, même si le rafraîchissement du canevas attend. |
| Suppression confirmée, même suivie d’une recréation dans le lot | L’ancienne incarnation et son état local cessent d’exister. Une recréation, même avec le même identifiant, commence décochée. Les suppressions et créations ordonnées déjà reçues suffisent à indexer cette identité locale sans enrichir le transport. |
| **Recommencer le prototype** | Vide les choix et la pile d’écrans. Revient au cadre de départ de l’ouverture. |
| Copie du lien en cours puis changement de cadre | Le bouton reste indisponible jusqu’à la fin de la copie. Le résultat de cette copie appartient à la visite qui l’a demandée. |
| Perte de droits constatée ou démontage du lecteur | Libère les états, interactions et URL de raster. Un travail qui se termine après démontage n’a plus de projection valide. |

Un lien ouvert dans l’onglet du tableau démarre sa propre lecture, y compris si le lecteur jouait déjà le même écran. Si le dialogue perd son élément focalisé au remplacement, le titre de l’écran reprend le focus. Une copie de lien en cours conserve l’exclusivité du presse-papiers dans le tableau jusqu’à la fin de l’écriture. Son message d’état reste attaché à l’écran et à la lecture qui l’ont déclenchée.

## Contrats de transport et de compatibilité

- **Échanges du tableau.** Le champ d’objet optionnel suit la définition dans le JSON, les instantanés, les commandes de création, les copies, l’annulation et les versions autorisées. Les objets anciens sans champ conservent leur interprétation. L’import d’une définition mal formée ou contradictoire échoue avant application. Le rétablissement de la même définition respecte l’ordre et la transaction déjà utilisés pour les cadres et leurs enfants.
- **Échanges de lecture.** L’état coché ne figure ni dans les objets, ni dans le stockage local persistant, les journaux, les opérations WebSocket, les requêtes de tableau ou le lien. Le lien publié garde la destination de cadre existante et les mêmes contrôles de lecture. Les exports statiques excluent l’habillage interactif du lecteur. Ils gardent le rendu défini sur le tableau.
- **Compatibilité précédente.** Un retour sur un volume candidat et un import de fichier enrichi passent par des chemins différents. Le [plan de qualification](plan.md#qualification-du-prédécesseur) fixe l’image de retour et les preuves attendues. La définition inconnue ne doit pas être supprimée silencieusement pour rendre un import compatible.

## Indices d’implémentation

L’application conserve le choix hors de l’objet et du travail de rendu. La couche de synchronisation signale au lecteur les créations et suppressions de contrôles via les opérations confirmées qu’elle applique déjà. À la réception d’un instantané sans continuité démontrée, la lecture repart avec une identité locale fraîche. Aucun journal d’événements de lecteur ni suivi par compte durable n’est nécessaire. [Traitement des lots](../../src/App.tsx#L3419)

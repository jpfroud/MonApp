# Contrat · Contrôle et lecture de prototype

## Définition dans les échanges existants

Un objet qui contient `prototypeControl: "checkbox"` porte une définition interactive. Le type et la forme acceptés, le libellé, les bornes et l’absence de destination effective sont ceux du [modèle](../data-model.md#définition-dobjet). Les échanges d’objet sans marqueur restent valides.

| Chemin | Comportement observable |
|---|---|
| Création, import JSON, collage | Le contrôle est créé si son objet et le lot entier sont valides et si la session a le droit d’écrire. Une définition inconnue ou contradictoire empêche l’application du lot. |
| Mise à jour | Le marqueur est immuable. Le résultat de la modification du libellé, de la forme ou d’un champ d’invariant doit être valide après fusion. Les gardes du tableau, du cadre et du verrouillage s’appliquent aux modifications. |
| Copie, récupération, restauration de version | La définition survit aux opérations prises en charge sur le candidat. Une récupération réutilise éventuellement l’identifiant avec une nouvelle incarnation. Les versions restaurées utilisent la voie de copie existante. |
| Fichier exporté | Le JSON natif du tableau inclut la définition. Les rendus d’objets et les exports statiques dépendent des objets enregistrés. Aucun format ne transporte les valeurs cochées du lecteur. |

Les enveloppes de commandes, d’instantanés et d’historique gardent leur structure. Il n’y a pas de route de lecture ou d’écriture dédiée au choix coché.

## Actions propres au lecteur

- **Activer** bascule une fois un contrôle du rendu qui correspond encore à la scène courante. L’événement de saisie est local. Le libellé est du texte et la définition ne fournit ni destination d’action externe, ni script.
- **Naviguer** change de cadre dans le lecteur. Les valeurs sont attachées aux incarnations au sein de l’ouverture.
- **Recommencer** rétablit l’écran de départ, libère toutes les valeurs et vide l’historique de navigation.
- **Partager** conserve la destination de cadre dans le lien existant. Une ouverture repart décochée avec les droits de lecture déjà appliqués au tableau.
- **Retirer ou révoquer** invalide le contrôle ou ferme le lecteur dès application du changement autorisé. L’image courante peut rester affichée pendant le rendu du même cadre. Une zone retirée, recréée ou déplacée ne peut agir sur le bitmap précédent.

La qualification d’une image antérieure et l’entrée d’un JSON enrichi suivent des preuves indépendantes. [Procédure de qualification](../plan.md#qualification-du-prédécesseur)

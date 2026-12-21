# Transition de l’historique visiteur V13

## Périmètre et état

Le futur réglage individuel de l’apparence d’un post-it par un invité couvrira les étiquettes, la couleur et l’épaisseur de bordure, puis la silhouette. Les droits restent attachés à la visite, à la portée et à la génération d’une note autonome publiée. Les actions doivent retrouver leur ordre et leurs valeurs exactes à l’annulation ou au rétablissement.

Ce premier jalon prépare le schéma physique et la conservation de la pile d’actions existantes. Il ne propose aucun nouveau réglage, ne crée aucune ligne V13 pendant l’usage normal et ne constitue pas encore le paquet de retour complet capable de compenser les futures actions d’apparence. La qualification de ce paquet et sa publication seront nécessaires avant toute activation sur une installation réelle.

## Schémas compatibles

| Schéma | Palette | Verrou d’animation | Historique V13 |
|---|---|---|---|
| Historique | Absente | V2 | Absent |
| Palette | Présente | V2 | Absent |
| Verrou V3 | Présente | V3 | Absent |
| Visiteur V13 | Présente | V2 | Présent |
| Combiné | Présente | V3 | Présent |

Le service roulant construit ces cinq définitions exactes dans une base de référence privée en mémoire. La palette doit précéder les deux autres transitions. Une fois la palette connue, les activations physiques V3 et V13 peuvent être effectuées dans l'un ou l'autre ordre. Chaque transition attend sa propre observation de disponibilité avant la suivante. L’activation V13 crée exactement la table `board_visitor_note_history_v13` et le déclencheur `board_visitor_history_v13_receipt_checked`. La variation attendue de `schema_version` est de deux, comme pour le remplacement du déclencheur V3. La génération des capacités déjà installées est actualisée après chaque transition acceptée. Une modification inattendue de schéma, un saut de génération ou un `user_version` différent de zéro rendent le lien de base incompatible.

Le démarrage classique devant une base migrée V3 ou V13 vérifie également son empreinte exacte avant l’initialisation habituelle. Le service classique doit être arrêté avant une migration physique; une instance classique déjà ouverte refuse les lectures d’historique qui rencontrent une activation V13 non observée.

## Pile et protection de la coexistence

Les douze tables historiques conservent leurs noms, colonnes et données. La nouvelle table reprend leurs colonnes, leurs clés et références, ainsi que les contrôles de révision existants. Le service prépare les requêtes V13 à la première utilisation après reconnaissance du schéma, dans la transaction protégée. L’auteur sans action V13 conserve la plus ancienne génération de pile compatible avec ses actions. Tout auteur dont la pile courante est V13 continue à inscrire ses actions compatibles dans cette même génération, y compris les annulations et rétablissements de créations et de suppressions. Le reçu durable porte alors `visitorHistoryVersion: 13`. La projection rapide des actions déjà connues reconnaît ce marqueur sans élargir les opérations prises en charge.

Le déclencheur SQL protège la pile dès qu’un auteur possède une ligne V13 ou que son dernier reçu est marqué V13. Un reçu dépourvu du marqueur provoque l’annulation de la transaction d’écriture complète. Un binaire antérieur qui ne connaît que V12 échoue au démarrage roulant après la migration. En mode classique verrou V2, ce binaire peut ouvrir une base comportant des objets de schéma supplémentaires. Son écriture sur une pile V13 est néanmoins refusée par le déclencheur avant modification durable, même si les lignes d’historique ont été endommagées. Cet ancien binaire ne doit pas servir de repli. Seul un paquet compatible, capable de restaurer les actions V13 et qualifié sur le schéma actif, pourra être remis en service sans interruption.

La commande de migration reprend la sauvegarde vérifiée et l’attestation de retrait des processus incompatibles. La commande exige aussi un paquet de retour qualifié et publié. Pour ce jalon, le précontrôle géré refuse explicitement le schéma V13; l’attestation de contrat du paquet sera ajoutée avec la compensation complète. La préparation d’une copie de retour vers les anciens verrous V1 refuse également une base comportant des objets V13. Il ne faut pas activer la migration avant la qualification du paquet de retour complet.

## Contrat prévu pour les nouveaux champs

- Une commande individuelle identifie le champ d’apparence et compare les valeurs effectivement observées et la génération de la cible. `tags` respecte les limites 8/32, la normalisation NFC, la déduplication insensible à la casse et les valeurs héritées admissibles. Dissocier `stroke` de `strokeWidth`. La silhouette compare les dimensions et la forme puis conserve le point d'ancrage selon le comportement membre.
- Le reçu distingue explicitement le champ et sa génération d’historique. La première action V13 importe la pile active sans copie globale de données. Le code de reprise sait lire, annuler et rétablir les actions V13, même lorsque les commandes de pose sont désactivées. Toute préimage retrouve exactement la présence ou l'absence du champ. L’ordre des têtes d’historique, les idempotences et le rebinding de générations gardent leurs garanties. Le contrôle des écritures concurrentes s’applique aux champs touchés, y compris la géométrie partagée entre silhouette et redimensionnement.
- Le contrôle d’éligibilité et la mutation se font dans la transaction de contribution déjà autorisée. Les notes protégées, liées ou groupées, les notes dans une grille ou un cadre et les autres objets spéciaux restent exclus au premier incrément. Préserver les règles de portée et d’atelier, la protection des droits SSO, les contraintes de géométrie et les règles de verrouillage V2/V3.
- La négociation distingue la disponibilité de récupération et celle de pose. Les anciens clients masquent une tête d'historique qu’ils ne savent reprendre; les opérations compatibles ultérieures restent sur V13. Inclure les capacités et les têtes dans les métadonnées et le versionnement de projection sans exposer de secrets ni de contenu hors portée. Les membres qui ignorent la suppression explicite des champs `shape`, `stroke`, `strokeWidth` ou `tags` reçoivent une projection complète de rattrapage pour ces opérations. Le client compatible applique la suppression exacte. La pose ne sera annoncée qu’après vérification du schéma et de la capacité activée.

## Qualification du premier jalon

Le 21 décembre 2026, 54 tests produit ont passé sur SQLite synthétique. Ils couvrent les deux ordres d’activation, les empreintes exactes avec le registre SSO et le classement audience, la disponibilité de deux stores roulants, la sauvegarde antérieure, la reconnexion, les actions anciennes conservées dans une pile V13 synthétique, la génération après suppression et rétablissement, les reçus idempotents, la protection contre le binaire exact antérieur `9060b9a` en modes classique et roulant, le refus d'un journal endommagé, les schémas inconnus et le précontrôle des retours. Les 24 tests exécutés de la suite `visitor-live` réussissent également. Deux scénarios de versions historiques supplémentaires sont ignorés faute de références de binaires distinctes dans ce lancement. [Visiteurs en direct](../../.local/visitor-v13/visitor-live.log) Le prochain jalon doit qualifier la sauvegarde et restauration **avec véritables champs V13 confirmés**, les droits, SSO, la reconnexion interprocessus, les têtes des deux générations de client, la compensation et les trois moteurs avant publication. [Tests transition](../../tests/product/visitor-history-v13-transition.test.mjs) · [Résultat](../../.local/visitor-v13/final-transition.log)

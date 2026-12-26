# Exporter une carte mentale native en Mermaid

**Branche** `codex/mermaid-export-mindmap`

**Date** 2026-12-03

**Statut** Validé sur la dérivée locale sans SDK média

**Périmètre** Tranche d’export prévue dans la [inventaire produit](../../docs/interne/perimetre-fonctionnel.md) et la [spécification d’import de carte mentale](../001-tableau-collaboratif/spec.md#importer-une-carte-mentale-mermaid).

## Parcours et scénarios d’acceptation

### US1 · Exporter une carte ou une branche complète (P1)

Un membre déjà autorisé à exporter sélectionne tous les nœuds de la carte ou de la branche souhaitée et utilise **Exporter la sélection en Mermaid**. Le fichier est réimportable comme carte éditable. Le membre peut aussi l’ouvrir dans un lecteur Mermaid qui reconnaît cette syntaxe de carte mentale.

1. Une carte à trois niveaux comporte une racine, plusieurs frères dans un ordre visible, des étiquettes Unicode répétées et les trois silhouettes prises en charge. L’export puis le réimport conservent les textes exacts, les silhouettes, la racine, les relations parent-enfant et l’ordre des frères de haut en bas.
2. Tous les nœuds d’une seule branche sont sélectionnés. Le nœud supérieur de la branche devient la racine de la nouvelle carte. Le texte de la racine originale, les autres branches et les objets non sélectionnés ne sont pas inclus. Une feuille sélectionnée seule est une branche complète.
3. Le même fichier passe l’aperçu en bibliothèque et dans un tableau que le membre peut modifier. L’insertion produit des nœuds natifs liés. Une annulation retire la carte dans son ensemble et un rétablissement recrée ses branches. Le tableau d’origine garde sa révision.

### US2 · Comprendre un refus et recommencer (P1)

1. La sélection omet un descendant, même parce qu’une branche est repliée. La commande indique de sélectionner la branche complète après l’avoir dépliée si nécessaire. Aucun fichier ne se télécharge.
2. La sélection associe deux racines, des morceaux disjoints ou un nœud et un connecteur ou une forme ordinaire. Un message invite à sélectionner une seule carte ou branche complète. Aucun fichier ne se télécharge.
3. Un libellé vide, enrichi, multiligne, à espaces de bord, ou avec une syntaxe que les deux lecteurs interprètent différemment, une silhouette hors format, ou le dépassement d’une limite empêche tout téléchargement. Le message indique le motif sans reproduire le libellé. Une sélection corrigée permet de réessayer.

### US3 · Conserver les accès et les exports existants (P1)

1. Un lecteur qui peut déjà exporter télécharge une carte sans droit d’écriture. Après restriction de la réplication, le membre ne peut plus télécharger. Le propriétaire conserve les droits prévus.
2. Une sélection de formes et de connecteurs ordinaires produit le même fichier qu’avant. Une sélection interdite par le contexte, un contenu lié exclu par l’export actuel ou une autorisation devenue périmée ne donne aucun fichier.
3. La commande reste accessible au clavier dans le menu et la palette. Le motif d’échec suit le retour d’état existant.

### Cas limites

- Une branche peut être complète quelle que soit sa profondeur initiale. La limite de profondeur s’évalue à partir de la racine exportée.
- Si des frères se trouvent à la même hauteur, l’ordre existant du tableau départage leurs positions. L’ordre ne dépend pas du parcours de sélection.
- Une structure avec référence de parent absente, cycle ou doublon ne donne aucun fichier. Les branches dessinées par le tableau représentent les liens de parenté et ne constituent pas des objets à sélectionner.
- Les limites de 200 nœuds, 12 niveaux sous la racine, 240 caractères Unicode par texte et 64 Kio par fichier sont inclusives. Un seul dépassement suffit à refuser l’ensemble.

## Exigences

### Exigences fonctionnelles

- **FR-001.** La commande d’export de sélection produit un fichier texte Mermaid UTF-8 pour une seule carte mentale native complète ou un seul sous-arbre complet. Seuls les nœuds explicitement sélectionnés sont exportés.
- **FR-002.** Chaque nœud réimporté garde son texte exact, sa silhouette prise en charge et ses liens de parenté au sein de la sélection. Les frères gardent leur ordre vertical et le tableau fournit un ordre stable si leur hauteur est identique.
- **FR-003.** Le format commun accepte les rectangles, rectangles arrondis et ellipses, ainsi que des libellés Unicode simples sur une seule ligne. Les limites et le profil de texte dans le [contrat Mermaid](contracts/export-mermaid.md) s’appliquent avant le téléchargement.
- **FR-004.** Une sélection partielle, mixte, disjointe, incohérente ou impossible à réimporter fidèlement provoque un refus lisible et un téléchargement nul.
- **FR-005.** Les règles de réplication, les rôles, la classification et les modes qui interdisent l’export restent ceux de la commande existante. Les objets liés déjà exclus le restent.
- **FR-006.** Le fichier contient uniquement les libellés, les silhouettes, l’ordre et la parenté des nœuds sélectionnés. Les identifiants sont propres au fichier et la disposition est recalculée à l’import.
- **FR-007.** La commande continue d’utiliser le format Flowchart pour les sélections ordinaires prises en charge, avec ses mêmes libellés, liaisons, limites et refus. Le téléchargement conserve le nom `selection.mmd`.
- **FR-008.** L’export ne provoque aucune écriture du tableau et ne demande aucun transfert vers un service. L’utilisateur peut agir au clavier et lire le motif d’un refus.

### Entités

- **Nœud natif**. Un texte, une silhouette et un parent éventuel sur le tableau.
- **Sélection exportable**. Une seule racine accompagnée de tous ses descendants, dans l’ordre retenu pour les frères.
- **Fichier Mermaid**. Le texte d’une carte mentale lisible par l’import existant.

## Critères de réussite

- **SC-001.** Une carte et une branche de référence passent l’aller-retour avec égalité exacte des textes, silhouettes, parents et ordre des frères. La recette constate également les branches visibles après réimport.
- **SC-002.** Aucun fichier dans tous les cas de refus prévus. La preuve vérifie les valeurs limites admises et le premier dépassement selon chaque limite.
- **SC-003.** Sur Chromium, Firefox et WebKit, un lecteur autorisé exporte par la commande existante, un membre devenu restreint ne télécharge rien, le propriétaire reste autorisé et l’export Flowchart conserve son résultat.
- **SC-004.** La révision côté source reste identique après export. Aucun identifiant persistant, référence externe ou contenu hors sélection ne figure dans les octets du fichier.

## Hypothèses et limites

- La commande continue de signifier « la sélection ». La découverte d’un descendant sert à confirmer la complétude, sans l’ajouter au fichier. Le choix reste réversible et s’applique aussi aux branches repliées.
- La disposition, les dimensions, les couleurs, les liens d’objets et l’état de repli ne font pas partie du transfert de carte mentale. La silhouette d’ellipse sert à porter la catégorie cercle de Mermaid.
- Les libellés hors du profil commun restent un écart connu. La syntaxe d’import existante et la prise en charge générale d’autres variantes Mermaid suivent leur propre périmètre.
- La recette de référence utilise des données synthétiques dans Canevif et une vérification statique du format Mermaid versionné. [Documentation Mermaid](https://mermaid.js.org/syntax/mindmap.html)

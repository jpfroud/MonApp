# Contrat — Sélection et fichier Mermaid mindmap

## Action et réponse

Depuis le menu et la palette du tableau, **Exporter la sélection en Mermaid** télécharge `selection.mmd`, de type texte UTF-8. Un clic ou une activation clavier utilise le même chemin. Un refus conserve la sélection et affiche un motif. Le téléchargement est intégral ou absent. Le tableau source conserve sa révision.

## Arbre pris en charge

- Une seule racine sélectionnée, avec tous ses descendants, dans un arbre natif ou un sous-arbre complet. Chaque autre nœud sélectionné a un parent sélectionné et chaque enfant direct d’un nœud sélectionné est aussi sélectionné. Les nœuds forment une composante sans cycle et leurs identités sont uniques.
- Pour un sous-arbre, le parent du nœud supérieur se trouve dans la scène actuelle et en dehors de la sélection. La racine du fichier n’a pas de parent. Un nœud externe, un objet lié déjà exclu, une sélection mixte ou une référence absente ne sont jamais sérialisés.
- Les frères suivent leur position verticale dans la scène. À position identique, la scène départage l’ordre. Le choix au clavier ou au pointeur n’affecte pas l’ordre de sortie.

## Format de sortie

Le fichier commence par `mindmap`, puis contient une ligne par nœud, parent avant enfants, avec deux espaces d’indentation de plus à chaque niveau. Chaque nœud reçoit un identifiant ASCII unique dans le fichier. La racine est indentée de deux espaces. Tous les libellés sont encadrés par des guillemets ASCII servant de délimiteurs.

```mermaid
mindmap
  N1["Atelier d’été"]
    N2("Choix (A) [1]")
      N3(("Prêt ✅"))
    N4("Choix (A) [1]")
```

| Silhouette Canevif | Forme du fichier |
| --- | --- |
| Rectangle | `N1["Texte"]` |
| Rectangle arrondi, y compris la forme par défaut | `N1("Texte")` |
| Ellipse | `N1(("Texte"))` |

Le fichier préserve le texte exact, l’ordre, la parenté et la catégorie de silhouette. Il ne contient pas les identifiants d’origine, les coordonnées, le nom du tableau, les liens d’objet, le style, les droits ou l’état de repli.

## Libellés portables et refus

- Texte Unicode simple, non vide et sur une ligne, avec des accents, ponctuations ordinaires, apostrophes, guillemets typographiques, parenthèses, crochets et emoji. Le texte n’est ni normalisé ni rogné. La longueur inclut les caractères combinés individuellement et se compte en points de code.
- Refuser un bord qui changerait au rognage, les guillemets doubles ASCII, les barres obliques inverses, les accents graves, les chevrons, les contrôles, séparateurs de ligne et BOM, le texte enrichi, et les séquences que les moteurs traitent comme entité, directive ou marqueur de rendu. Le premier profil conserve une règle simple et refuse les caractères d’introduction d’entité `#` et `&`, les doubles signes de pourcentage et les liens de syntaxe Markdown. Ces refus sont des limites du profil d’export, même quand un moteur accepte isolément une variante.
- Le rendu Mermaid 12.4.1 applique Markdown même aux libellés cités. Le profil de texte simple exclut les astérisques, tirets bas et tildes, les amorces de liste, de séparateur horizontal ou de définition Markdown, les liens et images, les adresses reconnues comme liens et les raccourcis d’icônes. Les crochets ordinaires comme dans « Choix [1] » restent disponibles. [Rendu Mermaid](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/rendering-util/createText.ts#L323-L350)
- Limites inclusives de 200 nœuds, 12 niveaux sous la racine exportée, 240 points de code par libellé, 65 536 octets pour le fichier, fin de ligne incluse. Aucune conversion silencieuse. Les erreurs indiquent, selon le cas, de compléter ou réduire la sélection, de corriger un libellé ou de choisir une silhouette prise en charge.
- Une sélection sans nœud de carte mentale reste dans le format Flowchart existant. Ses règles de texte et son fichier ne changent pas.

[Syntaxe Mermaid](https://mermaid.js.org/syntax/mindmap.html) · [Lexer de référence](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/diagrams/mindmap/parser/mindmap.jison#L43-L58) · [Conditions de portabilité](../research.md#r3--profil-mermaid-commun-et-portable)

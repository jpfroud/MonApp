# Lot 120 · T144 — Exports, imports, copies et versions fidèles au tableau (1.0.5)

**But.** Ce qu’on exporte, importe, copie ou récupère est fidèle au tableau. Numéros G et K : enquêtes du 27 décembre 2026 sur `7ae1d12c`, repris un à un sur la tête `7b15e130`.

**État.** Livré en local, non poussé (gel de la 1.0.4). Reste ci-dessous.

## Corrigé

| Points | Ce qui change | Essai |
|---|---|---|
| G1, G40 (T021a en partie) | Le fond d’un texte suit l’archive JSON, seule ou en lot, la version nommée ou automatique, le tableau créé depuis elle et ce qu’on y récupère | `text-background-copies`, `faithful-files` |
| G3, G57 | Une version garde le fond du tableau, et les jalons même automatique | `board-copy-complete` |
| G26, G69, G81 | Dupliquer garde la vue de départ, la taille et la place du canevas, la couverture | `board-copy-complete` |
| G73, G89 | Même demande rejouée après une réponse perdue : une seule copie, une seule version | `board-copy-complete` |
| G5, G58 | CSV : le point-virgule l’emporte à égalité ; un classement coupé à cent objets le dit dans le fichier et en haut de la fenêtre | `table-csv`, `voting-csv` |
| K11 | « Dans l’ordre du plan » est vrai : PDF et PowerPoint suivent les étapes, post-it isolé compris, puis les zones hors du plan. PowerPoint modifiable : même ordre, zones seulement | `plan-pages`, `faithful-files` |
| K18, K25 | CSV : couleur et taille ; partie à cadrer | `board-text-csv`, `export-choice` |
| G4, G42, G50, G51, G63 | SVG : style dans les formes, espaces, transparences lisibles par LibreOffice, adresses d’une cellule | `board-svg` |
| G7, G8 | PowerPoint modifiable : libellé centré, marge du losange | `board-pptx-editable-scene` |
| G28, G70 | Visio : cadre et marges du texte, branches de carte mentale en liens | `board-visio-export` |
| G11, G12, G13, G33 | SVG en `style`, em ou rem ; PNG ou JPEG coupé refusé ; SVG hors UTF-8 ; image portée par du HTML | `whole-image`, `faithful-files` |
| G61 | Un PowerPoint avec graphique s’importe ; son classeur n’est jamais lu, et l’aperçu dit combien de graphiques manquent | `pptx-package`, `received-files` |
| G84, G41 | « Options de collage » survit à une coupure ; Ctrl+P garde les proportions, sans l’interface | `faithful-files` |
| G36, G59 | Message propre à un tableau Mural abîmé ; plus de bande foncée sous une opacité | `file-messages` |

| G10, G19, G20, G27, G38, G60, G65, G72, G74, G80 (Word), G88, G90 | Délais de l’archive JSON ; page à 600 points par pouce ; réponses d’un formulaire PDF ; marge d’un recadrage ; raison en mode privé ; gras imité ; nouvel essai après un 429 ; recadrage dont la réponse s’est perdue ; verrou posé pendant le choix d’une image ; fenêtre Word gardée ; adresse rendue ; message en français | `received-files`, un essai par numéro |
| G25 | Textes partagés d’un classeur jusqu’à 4 Mio | `excel-workbook-parser` |

Chaque essai de `received-files` et celui de G25 ont été joués sur `7b15e130`, rouges, puis ici, verts. **Une exception** : G88 dans la fenêtre « Lien associé » est déjà vert sur `7b15e130` (lot 102) ; seul le volet Propriétés perdait encore l’adresse.

**Retiré à la demande du pilotage** : G32, durée d’un envoi côté serveur, réglée par le lot 124. La page attend maintenant 120 s partout.

**En partie.** G80 : l’extraction des pages d’un PDF s’arrête encore à une coupure, mais le dit. G18 : la fenêtre annonce que les fichiers ne suivent pas une version ; la perte est voulue (lot 18).

**Déjà corrigés sur la tête**, relus dans le code et non rejoués : G6, G14, G16, G34, G35, G92.

## Format

- **Version** : une ligne réservée `:version-extras:<version>` de `board_objects`, comme les surlignages. Aucun changement de schéma. Essayé avec le code de la 1.0.3 sur la même base : il ouvre, montre et restaure la version, sans les fonds ; de retour au code courant, ils sont là.
- **Archive JSON** : clé `textBackgrounds` dans la scène des versions 2 et 3, écrite seulement s’il y a un fond. La 1.0.3 refuse alors le fichier avant toute création, comme pour les étiquettes : rien n’est abîmé, mais elle ne l’ouvre pas. Une archive d’avant s’ouvre comme avant.
- Les versions déjà enregistrées n’ont pas ces fonds.

## Décisions prises en autonomie

- **Refus plutôt que perte silencieuse** quand une ancienne version reçoit une archive à fonds. Les anciennes versions n’offrent aucune place où ces fonds passeraient inaperçus. Retour en arrière : ne plus écrire la clé.
- **Taille du canevas et vue de départ** : copiées par « Dupliquer » seulement. Une version ou une archive n’en portent pas.
- **Zones hors du plan** : gardées, à la fin, pour ne rien oublier. Mural ne sort que les étapes.
- **Formulaires PDF (G20)** : les réponses se dessinent, donc aussi les annotations du document.
- **CSV** : les colonnes nouvelles viennent après « Étiquettes », avant « Dernier éditeur ».

## Relecture

Un agent neuf, droits et compatibilité compris : aucun bloquant. Trois importants corrigés : un plan de plus de trente étapes faisait refuser l’export (il laisse la place aux zones, et l’avis dit ce qui manque) ; une zone écartée de la présentation revenait par le plan ; la fenêtre des fichiers coupait encore à 25 s. Corrigés aussi : titre d’un document sur sa page, jalons dans l’aperçu d’une version automatique. 

Seconde relecture, agent neuf, limitée aux dernières corrections : aucun bloquant. Trois importants corrigés : un recadrage dont la réponse s’est perdue garde son rang dans l’historique et ne se redemande qu’une fois ; ce qui est rangé dans une zone écartée ne sort pas par le plan. Quatrième, laissé au lot 124 : le serveur coupe encore à 20 s, la page attend 120 s. Mineurs corrigés : plan trop long sans zone, jalons montrés dans l’aperçu d’une version automatique, erreur effacée au verrou, graphiques récents ou groupés comptés. **Ces derniers correctifs n’ont pas été relus.**

G60 : sous WebKit, le canevas de l’écran et celui de l’export s’accordaient déjà ; le défaut n’existait que sous Chromium et Firefox.

## Contrôles

- Suite produit entière, avant les dernières corrections : 4 116 essais, 4 048 verts, 58 ignorés, 11 rouges dont 5 attendus. Deux venaient du lot, corrigés et rejoués. `pods` et `pod-trials` tournaient pendant d’autres travaux ; `pods` rejoué seul est vert, sauf une fois sur huit ; **`pod-trials` n’est pas rejoué**.
- **Défaut d’avant le lot, à traiter ailleurs** : `long-gestures`, « a source withdrawn meanwhile is not sent », échoue environ une fois sur trente sur `7b15e130` aussi : une personne retirée pendant la lecture d’une copie liée peut encore en recevoir le contenu, ou l’essai se croise. Le lot 110 a trouvé une course dans l’essai ; reste à confirmer que c’est la même.
- `languages-files:60` échouait déjà sur `7b15e130`.
- Navigateur : 25 fichiers sous Chromium ; `faithful-files`, `canvas-image-crop`, `board-visio-export` et `presentation-sequence` sous les trois moteurs.

## Reste

- Relecture, laissés : un classeur de plus de 9 000 textes distincts reste refusé (G25) ; « Restaurer » une version rejouée après une réponse perdue fait deux tableaux ; la palette exporte les zones sans l’avis « étapes masquées » ; la fenêtre d’export compte comme absent un post-it que le plan emporte.

- G80, pages d’un PDF : garder la fenêtre pendant la coupure.
- G19 au-delà de 36 millions de points par page : toujours blanc, sans message.
- T021a : le fond d’un texte supprimé puis rendu (G56) n’est pas de ce lot.
- Pas joué : vrai Excel, PowerPoint, Visio, LibreOffice, imprimante, Windows, Mac.

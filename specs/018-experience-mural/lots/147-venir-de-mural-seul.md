# Lot 147 · Venir de Mural, seul et en une minute

**But.** Demande du propriétaire, 31 décembre 2026 : « t'attaquer au problème de migrer depuis mural. Il faut vraiment que ce soit enfantin de récupérer les boards mural (sans devoir faire appel à un admin mural ou autre) ». Une personne exporte son tableau en PDF, le dépose dans Canevif et retrouve des objets modifiables. Le chemin de l’organisation ([lot 45](45-migration-mural.md)) reste, rangé à part.

> **Un vrai export converti, par la session de pilotage qui le garde privé** (31 décembre 2026, Chromium) : une centaine d’objets, aucun refusé, couleurs, places, zones et titres justes. Les écarts relevés sont corrigés ci-dessous et restent à rejouer sur ce fichier. Un seul tableau : les autres essais utilisent des PDF inventés.

## Ce que dit la documentation publique

Pages lues le 31 décembre 2026. Aucune connexion à Mural, aucun appel à son API.

| Question | Réponse | Source |
|---|---|---|
| Gestes | Flèche à droite du titre, « Download mural », « Format » : « PDF file », « All content » (par défaut), « Download ». Aussi : clic droit, « Download », ou Ctrl/⌘ + E | [Aide de Mural](https://support.mural.co/s/article/export-and-download-your-mural-s-content) |
| Qui | Les membres du tableau (« Full Members » avec la tarification par paliers). Ni invité ni visiteur. Le rôle d’un administrateur n’est pas mentionné | même page |
| Limites | 14 000 × 14 000 ; un tableau à la fois ; « Outline » donne une page par section | même page |
| Le PDF est-il vectoriel ? | **Mural ne l’écrit pas.** Quatre outils en tirent des objets modifiables | [Lucid](https://help.lucid.co/hc/en-us/articles/23326608846484), [Figma](https://help.figma.com/hc/en-us/articles/24196705785111), [Atlassian](https://support.atlassian.com/confluence-cloud/docs/import-mural-boards-in-confluence-whiteboards), [Zoom](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0080076) |
| Copier-coller | Possible vers Lucidspark, sans les images. **Format du presse-papiers non décrit** | Lucid |
| ZIP « HTML and data files » | Fichiers et champs **non décrits** | aide de Mural |
| CSV | Post-it seulement ; colonnes **non décrites** | aide de Mural |

Une page de formation de Mural, plus ancienne, annonce un envoi par courriel. L’aide, plus récente, dit que le fichier arrive dans les téléchargements.

## Ce qui est fait

- **Accueil** : bouton « Venir de Mural », aussi dans « Autres créations » et « Importer ». Trois étapes dessinées, dépôt de dix fichiers au plus, aperçu, nom, « Créer mon tableau », compte rendu en « Modifiable », « Simplifié », « Manquant ».
- **Rien à choisir** : les premiers octets du fichier décident, pas son extension. Un fichier se dépose n’importe où sur l’accueil ou dans la fenêtre. Sur un tableau ouvert, un PDF reste un fichier, comme avant ; s’il porte au moins trois post-it, la page propose en plus un nouveau tableau. Le tableau ouvert ne change pas.
- **Reconstruit** : post-it (couleur, texte, inclinaison, rond), formes courantes et leur contour, textes avec taille, couleur, gras, italique, souligné, liens web, flèches et liaisons attachées, tirets, tracés libres, zones et leur contenu, ordre des couches.
- **Gardé en image à sa place** : images, dégradés, dessins non reconnus, texte sans lettres lisibles.
- **Plusieurs pages** : côte à côte, une zone par page.
- **Diagnostic sans contenu** : structure et comptes, montré avant d’être enregistré, jamais envoyé.

Code : `src/mural-pdf/`. `marks.ts` lit les gestes de dessin donnés par pdf.js, `shapes.ts` et `text-lines.ts` reconnaissent, `rebuild.ts` assemble, `scene.ts` réunit les pages, `read-file.ts` pilote le tout dans le navigateur. Aucune dépendance nouvelle, aucun changement du serveur ni du schéma.

## Ce que montre un export réel

Décrit par la session de pilotage, sans contenu. Un seul fichier : d’autres tableaux peuvent différer.

- Vectoriel, produit par **PDFKit**, PDF 1.3, une page à la taille du tableau (ici plusieurs milliers de points de large). Texte lisible, police incorporée.
- L’arbre des objets se lit dans les blocs `q … Q` emboîtés : un objet est dans le bloc de son contenant.
- Un rectangle a quatre côtés et quatre courbes de coin, dégénérées quand le coin est droit. Fond et bordure ont chacun leur opacité ; une bordure peut suivre à part.
- Chaque texte est écrit morceau par morceau dans sa boîte de découpe : elle dit à quelle forme il est, et où il passe à la ligne. Aucune espace finale ne signale un retour automatique.
- Post-it sans bord ni ombre, de 138 × 138 ou 230 × 138, avec ou sans texte.
- **Non vus** : images, pointes de flèches, rotations, liens, tableaux, émojis. Ils restent couverts par des PDF inventés seulement.

`tests/support/pdfkit-board.mjs` refait cette grammaire avec des textes inventés et une police libre. Pour comparer un export sans en montrer le contenu : `node scripts/agent/mural-pdf.mjs <fichier.pdf> --squelette`.

### Écarts corrigés après l’essai réel

| Écart | Cause | Correction |
|---|---|---|
| Textes coupés et mots brisés dans les formes et post-it pleins | Seuls les textes libres étaient mesurés. Une taille fixe désactive l’ajustement de Canevif, dont la police et la marge sont plus grandes | Taille du PDF si elle tient avec 4 % de réserve ; sinon la plus grande qui montre tout sans briser un mot. « Auto », qui plafonne bas, ne sert que s’il n’est pas plus petit. Le compte rendu les compte |
| Guillemet seul en dernière ligne d’un texte libre, coupé en bas | Canevif garde « » » avec son mot, pas ” ni " | La boîte s’élargit jusqu’à ce que le signe rejoigne son mot, et garde la hauteur d’une ligne de plus si une police un peu plus large l’exigeait |
| Petit titre contre le grand nombre | Le haut d’une ligne ne tombe pas à la même place d’une police à l’autre | Chaque texte libre est calé sur la ligne d’écriture du PDF |
| Nombre de 216 devenu minuscule dans une carte | Une seule taille par objet | Au-delà d’un rapport de 1,6, la forme reste nue et chaque taille a son texte |
| Trait de longueur nulle | Présent dans le PDF, invisible | Ignoré, sauf s’il a des bouts ronds ou carrés |
| Nom « Mots_du_titre_AAAA-MM-JJ_HH-MM-SS » | Nom de fichier de Mural | Titre seul, avec ses espaces |
| Aperçu minuscule d’un tableau très large | Cadre fixe | À la forme du tableau, sur toute la largeur, agrandi au clic |
| Fichier choisi à l’instant où la fenêtre s’ouvre, « En attente… » sans fin | La lecture partait avant que la fenêtre soit prête ; vu une fois sous WebKit, puis provoqué | Reprise dès que la fenêtre est prête |

Une relecture neuve de ces corrections, sans point bloquant : bas des lettres compté, tailles minuscules, corps de plusieurs lignes au-dessus d’un nombre, ajustement qui rend la main à la page, bornes d’une archive piégée, coup d’œil plus court sur un PDF lâché sur un tableau ouvert. Tous corrigés avec un essai, sauf ce dernier et les langues sans espace d’Asie du Sud-Est, corrigés sans essai propre.

L’essai « tableau large et dense » compare chaque texte importé à ce que le dessin de Canevif en montre.

## Décisions prises en autonomie

| Choix | Autre option | Raison et retour |
|---|---|---|
| Lire les gestes de dessin de pdf.js, déjà présent | Une bibliothèque de conversion en SVG | Pas de dépendance de plus, couleurs et ordre exacts |
| Tout se passe dans le navigateur ; le serveur revérifie par l’import existant | Convertir sur le serveur | Aucun fichier hostile sur le serveur, rien n’est gardé |
| Ce qui n’est pas sûr reste une image | Deviner davantage | Une forme fausse se remarque moins qu’une image |
| Post-it : fond coloré sans contour, avec des mots, une ombre, ou les proportions 1:1 et 5:3 | Tout rendre en rectangles | Proportions mesurées sur un export réel (`isNote`) |
| Une ligne pleine est tenue pour coupée par la largeur | Garder chaque retour | Un PDF ne le dit pas ; le texte se remet en forme |
| ZIP : prendre le PDF, sinon le CSV | Interpréter le HTML | Contenu non documenté, et aucun HTML brut |
| Collage : textes seuls, en post-it | Promettre place et couleur | Format inconnu |
| Texte invisible, coupé ou dans un calque masqué : écarté et compté | Le reprendre | Ne pas montrer ce que la page cache |

## À confirmer au premier essai réel

1. Les corrections ci-dessus, rejouées sur ce fichier.
2. Images, pointes de flèches, rotations, grilles, étiquettes, émojis : quelle signature ?
3. « Outline » et « Selection » : une page ou plusieurs ?
4. Ce que « copier » met dans le presse-papiers ; colonnes du CSV ; contenu du ZIP.

**Pour essayer** : exporter un tableau sans enjeu, le déposer, comparer. Si le résultat déçoit, « Le résultat ne ressemble pas à l’original ? » enregistre le diagnostic, qui suffit pour corriger. Un export réel reste privé : jamais dans le dépôt, un commit, un essai ou une capture.

## Relectures et contrôles

- **Cinq passes neuves** : une de qualité et quatre de sécurité, chacune sur les corrections de la précédente. La dernière ne relève aucun point bloquant ; ses trois points importants sont corrigés avec leur essai, sans nouvelle relecture. Bloquants corrigés avec leur essai : texte caché sous un contour peint après lui, soulignement partiel perdu, texte trop long qui faisait refuser le tableau, texte caché par une découpe en lettres et visible dans l’image d’un reste. Importants corrigés aussi : bornes de calcul, moteur PDF muet, découpes irrégulières, ordre des couches des images, images hors de leur zone, réponse du serveur perdue, dépôt à côté du cadre, archive de plusieurs fichiers, accents d’un CSV de tableur.
- **Au gel de la 1.0.11**, trois passes neuves : l’ensemble des lots, les corrections ci-dessus, puis l’ouverture des archives. Aucun point bloquant ; les importants sont corrigés, tous des fichiers capables de figer l’onglet de la personne qui les dépose. Une archive s’ouvre maintenant par le décompresseur du navigateur, par petits morceaux ; la passe finale n’y relève plus rien d’important.
- **Essais** : `mural-pdf` (lecture, contenu caché, fichiers faits pour figer la page, grammaire réelle) et `mural-start` (parcours complet à 1440 et 390 px, anglais, Axe, annulation, 4 000 post-it, tableau ouvert intact).
- **Après la fusion de la 1.0.10 figée (`6374e17a`)** : suite produit, 4 610 essais, 4 547 réussis, 58 ignorés d’avance et les cinq écarts attendus sur PostgreSQL ; dix fichiers de parcours sous les trois moteurs, 166 réussis, aucun échec, un ignoré sous Firefox et un sous WebKit, comme avant ce lot. La CI n’a pas encore joué cette branche.

## Limites connues

- L’analyse se fait dans la page, avec un nombre borné de comparaisons, et non dans un fil à part : un fichier très chargé peut la retenir quelques secondes avant d’être refusé.
- Une fusion de couleurs devient une transparence. Un objet incliné hors des formes courantes devient une image droite. Les coins d’une zone arrondie deviennent droits.
- Fichier retiré puis déposé de nouveau : c’est un nouvel import, donc un second tableau.
- Sous WebKit sans carte graphique, chaque image prend environ 0,2 seconde.

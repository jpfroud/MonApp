# Lot 147 · Venir de Mural, seul et en une minute

**But.** Demande du propriétaire, 31 décembre 2026 : « t'attaquer au problème de migrer depuis mural. Il faut vraiment que ce soit enfantin de récupérer les boards mural (sans devoir faire appel à un admin mural ou autre) ». Une personne exporte son tableau en PDF, le dépose dans Canevif et retrouve des objets modifiables. Le chemin de l’organisation ([lot 45](45-migration-mural.md)) reste, rangé à part.

> **Rien n’a encore été essayé sur un vrai export de Mural.** Tous les essais utilisent des PDF inventés. Ils prouvent la lecture d’un PDF vectoriel, pas que celui de Mural leur ressemble.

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

## Décisions prises en autonomie

| Choix | Autre option | Raison et retour |
|---|---|---|
| Lire les gestes de dessin de pdf.js, déjà présent | Une bibliothèque de conversion en SVG | Pas de dépendance de plus, couleurs et ordre exacts |
| Tout se passe dans le navigateur ; le serveur revérifie par l’import existant | Convertir sur le serveur | Aucun fichier hostile sur le serveur, rien n’est gardé |
| Ce qui n’est pas sûr reste une image | Deviner davantage | Une forme fausse se remarque moins qu’une image |
| Post-it : fond coloré sans contour, avec des mots ou une ombre | Tout rendre en rectangles | À régler dès le premier vrai export (`isNote`) |
| Une ligne pleine est tenue pour coupée par la largeur | Garder chaque retour | Un PDF ne le dit pas ; le texte se remet en forme |
| ZIP : prendre le PDF, sinon le CSV | Interpréter le HTML | Contenu non documenté, et aucun HTML brut |
| Collage : textes seuls, en post-it | Promettre place et couleur | Format inconnu |
| Texte invisible, coupé ou dans un calque masqué : écarté et compté | Le reprendre | Ne pas montrer ce que la page cache |

## À confirmer au premier essai réel

1. Le PDF est-il vectoriel, avec des lettres lisibles ? Le diagnostic le dit : `marks.text`, `fonts`, `leftovers`.
2. Ombre et bord des post-it, zones, pointes de flèches, grilles, étiquettes : quelle signature ?
3. Une page unique ou plusieurs ? Quelle taille pour un post-it ordinaire ?
4. Ce que « copier » met dans le presse-papiers ; colonnes du CSV ; contenu du ZIP.

**Pour essayer** : exporter un tableau sans enjeu, le déposer, comparer. Si le résultat déçoit, « Le résultat ne ressemble pas à l’original ? » enregistre le diagnostic, qui suffit pour corriger. Un export réel reste privé : jamais dans le dépôt, un commit, un essai ou une capture.

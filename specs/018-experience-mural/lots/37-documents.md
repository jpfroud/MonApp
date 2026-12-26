# Lot 37 · Documents sur le tableau

**But.** Un document lâché sur le tableau y reste visible, à l’endroit choisi. Lignes « 37 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après le lot 25, qui touche le même dépôt de fichiers.

**Zone de l’interface.** Dépôt de fichiers, fenêtre « Fichiers du tableau ». **Ce qui se voit le plus** : un document Word lâché sur le tableau est refusé sans aucun message.

**Référence publique.** [Importer des fichiers](https://support.mural.co/s/article/import-files-onto-your-canvas) : Word, Excel, PowerPoint, PDF et texte donnent une vignette, double-clic pour ouvrir ; zip, son et vidéo, un objet fichier. [Extraire des pages](https://support.mural.co/s/article/extract-pages-from-an-imported-file) : un bouton sur le fichier, toutes les pages ou une plage.

1. **Tuile de fichier** : tout fichier accepté, lâché, collé ou choisi, se pose où on le lâche, avec icône du type, nom et taille ; progression, « Réessayer ». Elle se déplace, se copie et se range dans une zone comme un objet ordinaire. Plusieurs fichiers : côte à côte.
2. **Types** : PDF, Word, Excel, PowerPoint, OpenDocument, texte, CSV, Markdown, zip, MP3, WAV, M4A, MP4, WebM.
3. **PDF** : la tuile montre sa première page, le double-clic l’ouvre dans une fenêtre, « Extraire les pages » pose toutes les pages ou une plage à droite, et **une seule annulation les retire**, ce qui est impossible aujourd’hui.
4. **Son et vidéo** : lecture dans une fenêtre. **Autres** : le double-clic télécharge, après avoir montré nom et taille.
5. **Refus toujours expliqué**, avec le nom du fichier et la limite : type refusé, fichier trop lourd, tableau plein. Rien n’est refusé en silence.
6. « Fichiers du tableau » reste la liste complète et dit lesquels sont posés. Supprimer la tuile ne supprime pas le fichier ; la fenêtre le propose.

**Sécurité.** Type vérifié par le contenu, pas par l’extension. Programmes, scripts, HTML et documents à macros refusés. Téléchargement toujours en pièce jointe, avec `nosniff`. Une archive n’est jamais ouverte par le serveur. Aucun antivirus : le dire dans `docs/security/controls.md`. Visiteur : mêmes droits sur les fichiers qu’aujourd’hui.

**À confirmer par le propriétaire.** Limites plus hautes (8 Mo par fichier, 40 Mo par tableau ; 45 Mo par fichier chez Mural), qui grossiraient les sauvegardes d’autant. Vignettes de Word, Excel et PowerPoint, et PDF changé en objets modifiables : un convertisseur sur le serveur, à isoler.

**Dans le code.** Types, signatures et limites : `server/board-attachments.mjs` (51, 135 et 7). Dépôt : `onLocalFileDrop` (`src/Canvas.tsx`, 4 213), `dropLocalPdf` (`src/App.tsx`, 12 190). Objet : `video` porte déjà un `attachmentId` (`server/validation.mjs`, 566) et sert de modèle ; un type `file` est refusé par la version précédente, donc drapeau de `snapshot`. Pages : `publishAttachmentPages` (`server/store.mjs`, 7 685) crée les objets hors de l’historique du navigateur : y inscrire l’extraction.

**Décisions prises en autonomie.**
- Tuile avec icône pour les documents bureautiques. Écarté : attendre un convertisseur. Seule la vignette manque.
- L’objet `video`, déjà lié à un fichier, sert de tuile à tous les documents. Écarté : le nouveau type prévu ici, que la version précédente refuse de lire ; un retour en arrière aurait bloqué les tableaux.
- La première page d’un PDF est dessinée par le navigateur de qui l’ajoute ou l’ouvre, puis gardée avec le tableau. Écarté : un convertisseur sur le serveur ; un dessin de fond chez chaque éditeur, retiré après relecture.
- Anciens formats `.doc`, `.xls`, `.ppt` refusés, avec le conseil d’enregistrer en `.docx`… Leurs macros ne se détectent pas sans ouvrir le fichier.
- L’extraction passe par la pose de contenu commune : une étape d’historique. Trente pages au plus à la fois, limite déjà en place. Elle n’est pas proposée sur un canevas borné, comme avant.
- Une image et un document lâchés ensemble sont acceptés ; vingt documents au plus à la fois.
- Le presse-papiers ne porte pas le fichier : la tuile le retrouve sur son tableau, et un message le dit ailleurs. Écarté : copier le fichier d’un tableau à l’autre, qui demande de vérifier les droits des deux côtés.
- Déposer un PDF ne demande plus de confirmation : la tuile se pose, on extrait ensuite.
- Documents à macros refusés. Écarté : un avertissement. Un tableau ouvert à des visiteurs ne doit pas distribuer de programme.

**Vérifier.** Un vrai fichier par type, vide, abîmé, renommé (`.exe` en `.pdf`), nom de 200 caractères, 8 Mo pile et juste au-dessus, cinq d’un coup, coupure à mi-envoi. Copier la tuile ailleurs, dupliquer, archiver, restaurer : le fichier suit ou un message le dit. PDF de 1, 5 et 200 pages, protégé ; extraire, annuler, rétablir. Accès au fichier refusé à un membre retiré, adresse directe comprise. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat (2026-12-23).** Points 1 à 6 livrés, sans dépendance ni changement de schéma.

Contrôles :
- Un vrai fichier par type (Office et OpenDocument compris) déposé et reconnu ; document à macros, programme renommé en PDF, fichier vide et 8 Mio plus un octet refusés avec leur raison ; 8 Mio pile accepté.
- PDF de 1, 2, 5 et 200 pages, et protégé ; extraction de 30 pages ; annuler et rétablir en une fois.
- Envoi coupé puis « Réessayer », sans doublon. Dupliquer, couper, coller, coller ailleurs, dupliquer et restaurer le tableau.
- Fichier et vignette refusés à un membre retiré, adresse directe comprise.
- Vu à 1440 et 390 px.
- [Contenu et mise en page](../../../tests/product/file-tiles.test.mjs), [droits des vignettes](../../../tests/product/attachment-previews.test.mjs), [parcours](../../../tests/browser/board-files.spec.mjs).

- Suite produit : 2 737 réussis, 63 ignorés, 2 interrompus par leur délai dans `activity-audience-runtime`, machine chargée ; rejoué seul, ce fichier passe (18 sur 18). Parcours touchés : verts sous Chromium, Firefox et WebKit ; la suite navigateur complète est laissée à la CI.

Relectures : aucun point bloquant. Corrigé : annuaire d’archive falsifié, travail de fond sur les PDF, tuile qui perdait son fichier au collage, refus d’images muets, collage mixte, « absent » affiché à tort, absence d’antivirus non écrite.

Essais existants modifiés :
- `board-pdf-drop` et `attachment-pages` suivent le nouveau parcours ; l’ancien reçu d’extraction reste essayé côté serveur.
- `board-image-drop` n’attend plus le refus d’une image lâchée avec un PDF.
- `board-video-objects` : un fichier autre qu’une vidéo peut avoir sa tuile.
- `help-topics` : phrase des limites.

Limites :
- Aucun antivirus. Contenu d’un zip, objets incorporés et modèles distants non examinés.
- Un visiteur voit la tuile sans son fichier, comme pour les vidéos.
- Un éditeur peut, par l’API, donner une fausse première page au PDF d’un autre. Les vignettes ne comptent pas dans la place du tableau.
- Un PDF posé avant cette version, ou dont l’envoi de vignette a échoué, montre son icône jusqu’à sa première ouverture.
- M4A et MP3 : lecture selon le navigateur. Non essayé : téléphone réel, fichiers issus des logiciels Microsoft, archive `zip64` (refusée).

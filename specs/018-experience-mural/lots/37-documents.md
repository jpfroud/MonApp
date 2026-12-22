# Lot 37 · Documents sur le tableau

**But.** Un document lâché sur le tableau y reste visible, à l’endroit choisi. Lignes « 37 » du [relevé](../../../docs/project/ecarts-mural.md). Après le lot 25, qui touche le même dépôt de fichiers.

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
- Un nouveau type d’objet. Écarté : une image avec un lien, qui casserait à la copie et contournerait les droits.
- Documents à macros refusés. Écarté : un avertissement. Un tableau ouvert à des visiteurs ne doit pas distribuer de programme.

**Vérifier.** Un vrai fichier par type, vide, abîmé, renommé (`.exe` en `.pdf`), nom de 200 caractères, 8 Mo pile et juste au-dessus, cinq d’un coup, coupure à mi-envoi. Copier la tuile ailleurs, dupliquer, archiver, restaurer : le fichier suit ou un message le dit. PDF de 1, 5 et 200 pages, protégé ; extraire, annuler, rétablir. Accès au fichier refusé à un membre retiré, adresse directe comprise. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.

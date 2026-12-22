# Lot 37 · Documents sur le tableau

**But.** Un document lâché sur le tableau y reste visible, à l’endroit choisi. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après le lot 25, qui touche le même dépôt de fichiers.

**Zone.** `server/board-attachments.mjs`, `src/BoardAttachments.tsx`, `src/AttachmentPdfPages.tsx`, `src/pdf-import.ts`, dépôt dans `src/Canvas.tsx`. En parallèle de tous les lots sauf 25.

**Référence publique.** [Importer des fichiers](https://support.mural.co/s/article/import-files-onto-your-canvas) : Word, Excel, PowerPoint, PDF et texte donnent une vignette, double-clic pour ouvrir ; zip, son et vidéo, un objet fichier. [Extraire des pages](https://support.mural.co/s/article/extract-pages-from-an-imported-file) : un bouton sur le fichier, toutes les pages ou une plage.

**État vu**, 1440 px.

- Word, Excel, texte et zip lâchés sur le tableau : curseur d’interdiction, aucun message, rien ne se passe. PowerPoint et vidéo, de même.
- PDF : la fenêtre « Fichiers du tableau » s’ouvre avec le fichier choisi. Une fois ajouté, il est dans la liste, pas sur le tableau.
- Pages d’un PDF posées sur le tableau : Ctrl+Z ne les retire pas.

## À livrer

1. **Tuile de fichier.** Tout fichier accepté, lâché, collé ou choisi, se pose où on le lâche : icône du type, nom, taille. Progression pendant l’envoi, « Réessayer » en cas d’échec. On la déplace, la copie, la range dans une zone comme un objet ordinaire. Plusieurs fichiers : côte à côte.
2. **Types** : PDF, Word, Excel, PowerPoint, OpenDocument, texte, CSV, Markdown, zip, MP3, WAV, M4A, MP4, WebM.
3. **PDF** : la tuile montre sa première page. Double-clic : lecture dans une fenêtre. Bouton « Extraire les pages » : toutes ou une plage, posées à droite de la tuile, **une seule annulation les retire**.
4. **Son et vidéo** : lecture dans une fenêtre. **Autres** : le double-clic télécharge, après avoir montré nom et taille.
5. **Refus toujours expliqué** : type refusé, fichier trop lourd, tableau plein. Le message nomme le fichier et la limite. Rien n’est refusé en silence, au survol non plus.
6. La fenêtre « Fichiers du tableau » reste la liste complète et dit lesquels sont posés. Supprimer la tuile ne supprime pas le fichier ; la fenêtre le propose.

## Sécurité

- Le type se vérifie par le contenu, pas par l’extension. Refuser les programmes, les scripts, HTML, et les documents à macros (`.docm`, `.xlsm`, `.pptm`).
- Téléchargement toujours en pièce jointe, avec `nosniff`. Aucun document n’est ouvert dans la page, sauf PDF, son et vidéo, comme aujourd’hui.
- Une archive n’est jamais ouverte par le serveur. Aucun antivirus : le dire dans `docs/security/controls.md`.
- Visiteur : mêmes droits qu’aujourd’hui sur les fichiers, ni plus ni moins.

## Où dans le code

- Types et signatures : `server/board-attachments.mjs` (51 et 135). Limites : même fichier (7) : 8 Mo par fichier, 40 Mo et 50 fichiers par tableau, 512 Mo pour le service.
- Dépôt : `onLocalFileDragOver` et `onLocalFileDrop` (`src/Canvas.tsx`, 4 198 et 4 213), `dropLocalPdf` (`src/App.tsx`, 12 190).
- Objet : `video` porte déjà un `attachmentId` (`server/validation.mjs`, 566) et sert de modèle. Un type `file` est refusé par la version précédente : **contrat**, donc drapeau de `snapshot`. Sans lui, garder la fenêtre actuelle, mais avec le message du point 5.
- Pages : `publishAttachmentPages` (`server/store.mjs`, 7 685) crée les objets hors de l’historique du navigateur : y inscrire l’extraction.

## En attente d’accord

- **Limites plus hautes** : Mural conseille 45 Mo par fichier. Le volume du service et ses sauvegardes grossiraient d’autant.
- **Vignette et pages de Word, Excel et PowerPoint** : il faut un convertisseur sur le serveur, par exemple LibreOffice sans écran, soit plusieurs centaines de Mo d’image et une surface d’attaque à isoler.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Tuile avec icône pour les documents bureautiques | Attendre un convertisseur | Le document est déjà sur le tableau et s’ouvre ; seule la vignette manque. |
| Un nouveau type d’objet | Détourner une image avec un lien | Un lien vers un fichier casserait à la copie et dans les exports, et contournerait les droits. |
| Refuser les documents à macros | Les accepter avec un avertissement | Un tableau ouvert à des visiteurs ne doit pas distribuer de programme. |

## Vérifier

- Un vrai fichier par type, vide, abîmé, renommé (`.exe` en `.pdf`), nom de 200 caractères ou avec accents, 8 Mo pile et juste au-dessus, cinq d’un coup, coupure du réseau à mi-envoi.
- Copier la tuile dans un autre tableau, dupliquer le tableau, l’archiver, le restaurer : le fichier suit ou un message le dit.
- PDF de 1, 5 et 200 pages, protégé par mot de passe ; extraire, annuler, rétablir.
- Lecteur, commentateur, visiteur, membre retiré : accès au fichier refusé comme prévu, adresse directe comprise.
- Bascule avec une page ancienne ouverte. 390 px, clavier, écrans regardés. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.

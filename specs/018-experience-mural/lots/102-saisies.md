# Lot 102 · T125 — Plus aucune saisie jetée en silence

**But.** Une saisie se ferme parce que son auteur l’a voulu, ou elle lui revient. Version 1.0.4.

**État.** Fini et poussé le 28 décembre 2026, après fusion de la 1.0.3 publiée et des lots 101, 103 et 106.

## Résultat

Un garde commun, `src/unsaved-writing.ts`. Un composant déclare sa saisie avec `useUnsavedWriting(texte)` ; le reste suit.

| Quand | Ce qui se passe |
|---|---|
| Échap, clic à côté, croix | « Fermer sans enregistrer ? ». Continuer garde la saisie |
| Glisser commencé dans un champ, lâché dehors | La fenêtre reste ouverte |
| Nom court | Échap ferme sans question ; un clic à côté ne ferme plus rien de tapé |
| F5, bouton Précédent, quitter le tableau | La page prévient |
| Objet supprimé, droit ou accès retiré, manche privée commencée | « Texte non ajouté », suite de la frappe comprise |
| Objet verrouillé, ou passage en lecture | Code, document et graphique gardent le brouillon à l’écran ; les volets le rendent |
| Enregistré, fenêtre fermée, puis refusé par le serveur | Le texte revient |
| Session finie dans un autre onglet | Le texte attend sur l’écran de connexion, puis s’oublie dès qu’un compte entre |

- **Propriétés > Texte** : un changement venu d’ailleurs ne vide plus le champ. Le texte part comme depuis le canevas : deux textes se réunissent, ou le vôtre revient, sans écraser l’autre. La description du tableau demande aussi avant d’écraser.
- **Canevas** : carte et ligne supprimées ou verrouillées pendant la frappe.
- **Commentaires** : la réponse revient si son fil est supprimé. Une réponse ou un commentaire du volet s’enchaîne sans attendre le serveur.
- **Archiver pendant un mode privé** : le nombre d’objets perdus s’affiche et se coche ; il est relu juste avant. L’effacement au serveur n’a pas changé.
- **Page de participation** : la réponse commencée revient si l’activité se ferme.

## Contrôles

- `unsaved-writing`, nouveau. Les vingt premiers essais échouaient tous sur la construction de `38503828`. Les six suivants viennent de la relecture ou du regard.
- Relecture de sécurité par un agent neuf : un bloquant et six importants, corrigés. Une seconde relecture, neuve, de ces seules corrections : aucun bloquant, trois importants et trois mineurs, tous corrigés. Les trois importants ont chacun un essai rouge avant : session finie par un 401, envoi sans texte refusé, réponse abandonnée en participation. Les trois mineurs n’ont pas d’essai propre. Ces dernières corrections n’ont pas été relues.
- Après elles, `unsaved-writing` et cinq fichiers voisins sous les trois moteurs : 162 sur 162.
- Écrans regardés à 1440 et 390 px. Ce regard a trouvé un défaut que les essais ne voyaient pas : « Fermer sans enregistrer » rendait quand même le texte d’une description. Corrigé, avec son essai.
- `board-document-merge:185` échouait déjà sur `38503828` ; le correctif du lot 100 (`a01c70f6`) est repris par fusion.
- Code fusionné avec `53624617`, trois moteurs, `unsaved-writing` et huit fichiers voisins : 287 verts, un rouge. `undo-keeps-others:147`, WebKit, message attendu absent ; six reprises vertes. **Cause non établie.**
- Suite produit entière, avant la fusion : cinq échecs. Quatre passent rejoués seuls. `access-matrix`, rouge depuis le lot 100, est vert après la fusion de la 1.0.3.
- Le 28 décembre, après la 1.0.3 et le lot 101 : 600 essais sur 600 sous les trois moteurs. Après les lots 103 et 106 : 126 sur 126 sous les trois moteurs, puis 89 sur 89 sous Chromium. La suite entière revient à la CI.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| Une question à la fermeture, pas de brouillon gardé par objet | Brouillon retrouvé à la réouverture, comme les notes du présentateur | Un brouillon caché bloquerait le départ du tableau sans se voir. Revenir : garder le texte par objet dans `useUnsavedWriting` |
| Bibliothèque, modèle et étiquette : la fenêtre se ferme quand une manche commence, et le nom revient | La garder ouverte et refuser l’enregistrement | Rien ne se lit du tableau pendant la manche |
| Copie interdite : un bloc de code ne rend que les lignes de la personne | Tout rendre | Le bloc contient le texte des autres. Les autres objets rendent le texte entier, comme le canevas le faisait déjà |
| Session finie : le texte se montre sur l’écran de connexion | L’oublier | Il était à l’écran un instant plus tôt. Une déconnexion voulue l’oublie |

## Reste

- **C74**, étape masquée pendant la frappe : le texte revient au lieu de s’enregistrer. Essai sous les trois moteurs.
- Entre la dernière lecture du nombre d’objets privés et l’archivage, un objet peut encore s’ajouter : le fermer demande le serveur.
- Un choix qui n’est pas du texte (type de graphique, nombre de votes) ne se rend pas ; seules les fenêtres de réglages demandent.
- Bouton Précédent avec une fenêtre ouverte : la page reste, mais son message passe derrière la fenêtre.

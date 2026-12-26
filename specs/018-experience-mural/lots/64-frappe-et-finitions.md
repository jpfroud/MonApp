# Lot 64 · Frappe jamais perdue et finitions du tableau

**But.** Corriger ce que la recette du [lot 60](60-recette-tableau.md) a noté sans le corriger, puis finir ce qu’elle n’a pas joué. Tâche T79.

1. **Rien ne se perd à la frappe.** Un accent composé (`^` puis `e`), une dictée, un emoji ou une suite rapide `Ctrl+A`, `G`, `C`, `V`, `V`, commencés pendant l’enregistrement du post-it précédent, arrivent en entier. Ouvrir le champ suivant sans attendre le serveur ; si le serveur refuse ensuite, garder le texte et le dire. À jouer avec 250 ms de délai et au clavier français. L’accent composé est quotidien en français : c’est la priorité.
2. **Liaison en coude** : son tracé automatique contourne une forme placée entre les deux quand un chemin simple existe ; un tracé façonné à la main ne change jamais. Fluidité tenue avec 1 000 liaisons.
3. **Taille « Auto »** pour les formes, comme sur les post-it.
4. **Planificateur** : une seule étape dans la présentation ; la barre d’objet ne couvre pas la place de la carte suivante.
5. **« ? », « ! », « : » et « ; »** ne restent pas seuls sur une ligne, à l’écran et dans les exports.
6. **Fin de la recette** : ouvrir un document Word, masquer et révéler dans le plan, puis relevé ligne à ligne des sections 15 à 18 de la [référence](../reference-mural.md) : tenu, en partie, absent. Corriger ce qui est petit.

## Résultat

**Les six points sont livrés.** Schéma SQLite inchangé.

- **Point 1, frappe.** Pendant un enregistrement, un champ d’attente invisible, propre à la page, prend le curseur. Accents composés, dictées, émojis et collages y arrivent dans l’ordre, puis passent dans la note qui s’ouvre. Rien n’est créé ni envoyé aux autres avant la réponse. Si aucun texte ne peut les recevoir, ils reviennent dans la fenêtre « Texte non ajouté ». `Ctrl+A`, `G`, `C`, `V`, `V` donne deux copies groupées, côte à côte.
- **Point 2, liaison en coude.** Le tracé automatique contourne une forme placée sur son chemin et reprend sa place quand elle s’en va. Calcul à l’affichage seulement : la liaison enregistrée et les tracés façonnés ne changent pas. Avec 1 000 liaisons détournées, déplacer une forme coûte environ 4 ms ; le premier affichage, 0,24 s ; déplacer les 1 000 obstacles d’un coup, 0,12 s par image.
- **Point 3, « Auto ».** Proposé pour une forme ou plusieurs, membres et visiteurs, avec annulation.
- **Point 4, planificateur.** Une seule étape à la présentation, à l’écran et sur le serveur. La barre d’une carte laisse voir les titres et la place de la carte suivante.
- **Point 5, signes.** « ? », « ! », « : » et « ; » suivent leur mot à l’écran, en image, en PDF, en SVG et dans le PDF d’un document. PowerPoint reçoit une espace insécable. En taille « Auto », le texte rétrécit d’un cinquième au plus pour garder le signe. Si le mot et son signe ne tiennent toujours pas ensemble, ou si le mot est lui-même coupé, la coupure d’avant reste.
- **Point 6, recette.** Un document Word lâché sur le tableau donne sa vignette ; l’ouvrir montre son nom et « Télécharger », sans aperçu des pages. Masquer puis révéler une étape du plan fonctionne à 1440 et 390 px.

### Relevé des sections 15 à 18

Lu dans le code et les essais, ligne par ligne ; tout n’a pas été rejoué à l’écran. **31 lignes tenues, 10 en partie, 1 absente**, corrections de ce lot comprises.

Corrigé ici : le journal d’activité se coche dans le menu du titre ; « Ajouter un post-it » ouvre la barre d’une cellule ; la barre du connecteur suit l’ordre du relevé ; le fichier de l’ordinateur vient en tête d’« Importer » ; des cadres gris tiennent la place des modèles pendant le chargement.

| Section | Ligne en partie ou absente | Ce qui manque |
|---|---|---|
| 15 | Consignes d’une étape | Texte simple dans le volet : ni fenêtre, ni gras, italique, souligné ou listes |
| 15 | Partager | Expiration du lien obligatoire (un an au plus) ; question ouverte au lot 48 |
| 15 | Compte | Pas de courriel de notification ; intégrations et applications écartées au lot 50 |
| 16 | Modèles | Pas de roue de réglages ni de « Pour vous » ; vignettes sur fond blanc ; catalogue réservé au lot 52 |
| 16 | Icônes | Chiffres en carré absents ; cinq colonnes par catégorie au lieu d’une grille unique |
| 16 | Images | Ni GIF ni photos : fournisseur externe, réservé au propriétaire |
| 16 | Plusieurs objets | Thèmes de couleurs et dernier éditeur pour les post-it seulement |
| 16 | IA sur la sélection | Absente alors, demandée depuis : [lot 68](68-ia.md) |
| 17 | Tableau dynamique, usage | Il faut un troisième clic, ou un double-clic, pour la petite barre de texte ; une seule autre vue |
| 17 | Bibliothèque | Message d’enregistrement ardoise au lieu de bleu |
| 17 | Importer | Ni recherche, ni onglets, ni services reliés |

### Preuves

- **Essais nouveaux** : `composed-typing`, `connector-detour` (écran et calcul), `french-signs`, et des cas ajoutés à `planner`, `shape-text-size`, `visitor-appearance`, `presentation-sequence`, `presentation-pptx-editable-endpoint`, `board-pptx-editable`.
- **Trois moteurs, fichiers touchés** : point 1, 79 sur 79 chacun avant l’envoi. Points 2 à 6, 18 fichiers rejoués à la fin : Chromium 129 réussis, Firefox 121 et un ignoré, WebKit 120, un ignoré et un échec décrit plus bas. `visitor-live` n’a passé que sous Chromium. Les suites entières restent à la CI.
- **Suite produit** : 3 365 réussis et aucun échec avant les dernières corrections. Rejouée ensuite pendant deux suites de navigateur, elle a donné six échecs ou annulations ; les six fichiers passent seuls, 89 sur 89 (l’essai de fluidité a été refait, car il mesurait surtout le cache).
- **Même tracé qu’avant l’accélération du détour** sur 4 000 scènes tirées au hasard.
- **Relectures** : une pour le point 1, une pour le reste. Aucun défaut bloquant ; les défauts importants sont corrigés.
- **Écrans regardés** à 1440 et 390 px : coude, barres du trait, d’une cellule, d’une carte et d’une forme, présentation, document Word, plan.

**Défaut d’un autre lot.** `table-contents:218`, sous WebKit et avec des réponses retardées de 250 ms sur une machine chargée : `Ctrl+Z` juste après avoir lâché deux post-it sur un tableau ne les rend pas. Même échec, quatre fois sur quatre, sur `c83f07ba`, sans ce lot.

**Limites.**

- La frappe gardée ne s’affiche qu’une fois la réponse arrivée : le champ d’attente est invisible.
- Après un texte sans mise en forme, une touche morte frappée dans l’instant même du clic ou d’Échap peut encore se perdre ; 400 ms plus tard, elle est gardée.
- La vraie composition est jouée sous Chromium seulement. Sous Firefox et Safari, le texte arrive déjà composé ou par des évènements simulés. Dictée réelle, clavier français réel et téléphone réel : non essayés.
- `Ctrl+G` puis `Ctrl+Z` et `Ctrl+C` pendant une attente peut copier un groupe annulé.
- Une liaison attachée à une zone en grille à titre intérieur recalcule son détour à chaque image ; coût non mesuré.
- Le détour reste simple : entre des formes serrées, la liaison garde son tracé d’origine. Un trait qui frôle une forme sans la traverser ne bouge pas.
- Un planificateur ne s’exporte pas en PowerPoint modifiable : le serveur le refuse avec un message. Il n’y parvenait déjà pas avant, à cause du fond coloré de ses colonnes.
- Les colonnes d’un planificateur ne sont plus proposées comme zones de sous-groupe.

## Décisions prises en autonomie

- **Champ d’attente invisible.** Autre option : peindre la frappe d’avance sur le tableau. Raison : rien ne doit ressembler à un objet que le serveur peut refuser. Retour : retirer `canvas-next-field` et `awaitNext` dans `use-typing-field.ts`.
- **Texte sans destination rendu dans « Texte non ajouté »**, même si la fenêtre interrompt un autre champ. Autre option : un simple message, qui perdait le texte. Retour : `refuse` dans `src/Canvas.tsx`.
- **Détour simple, calculé à l’affichage.** Autres options : recherche de chemin complète, ou tracé enregistré. Raison : fluidité, et aucune écriture chez les autres. Les zones et les textes libres ne détournent pas une liaison. Retour : retirer l’appel à `detouredRoute` dans `connection-line.ts`.
- **« Auto » pour les formes dont le texte est à l’intérieur**, pas pour les nœuds de carte mentale ni les libellés posés sous une forme. Retour : `takesAutomaticSize`.
- **Une colonne restée seule, sans son planificateur, garde son étape.** Autre option : l’écarter toujours, au risque de la perdre à la présentation. Retour : `heldColumns`.
- **Barre d’une carte au-dessus du planificateur, sinon sous la carte suivante.** Autre option : la laisser contre la carte. Retour : `plannerObstacles`.
- **Espace insécable dans PowerPoint**, dont la coupure des lignes nous échappe. Retour : `withFixedSigns`.
- **Écarts laissés** : chiffres en carré (fichiers générés), message bleu et fond des vignettes (apparence, A-001), saisie au deuxième clic dans un tableau dynamique (contraire à A-31.8).

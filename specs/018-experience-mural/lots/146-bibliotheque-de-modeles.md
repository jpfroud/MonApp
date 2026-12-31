# Lot 146 · Une vraie bibliothèque de modèles

**But.** Le propriétaire, 31 décembre 2026 : « ajouter beaucoup de templates inspirés de ceux de mural pour avoir une bonne bibliothèque aussi, multilangue bien sûr français et anglais comme tout ce qu’on fait ». Suite des lots [52](52-modeles.md) et [71](71-modeles-populaires.md).

1. Une centaine de modèles utiles dès l’ouverture, par familles, faits de vrais objets modifiables. Un modèle médiocre ne compte pas.
2. Sur chacun : titre, consigne, zones, exemples, durée et nombre de personnes.
3. Français et anglais écrits chacun dans sa langue : nom, description, mots de recherche, contenu.
4. Une fenêtre qui reste facile avec cent entrées, sans alourdir le premier chargement.
5. Trois moteurs, contrôle automatique des débordements et des chevauchements, un regard sur chaque modèle dans chaque langue.

**Résultat.** 118 modèles : les 28 d’avant et 90 nouveaux.

| But dans la fenêtre | Nouveaux modèles |
|---|---|
| Fixer un cap | PESTEL · Cinq forces · Vision, mission, valeurs · Du moyen à l’effet · Matrice de croissance · Une activité en une page · D’aujourd’hui à demain · Carte de positionnement · Arbre des objectifs |
| Organiser le travail | Fiche de lancement · Découpage d’un projet · Pré-mortem · État d’avancement · Plan de communication · Plan sur 30, 60 et 90 jours · Trimestre à plusieurs équipes · Estimer en tailles · Calendrier du mois |
| Concevoir un produit | Carte des récits utilisateur · Fiche produit · Arbre des opportunités · Notre offre face aux attentes · Carte des hypothèses · Plan de lancement · Entonnoir d’usage · Attentes et satisfaction (Kano) |
| Comprendre les usagers | Plan de recherche · Guide d’entretien · De l’observation à l’idée · Test d’utilisabilité · Ce que l’usager cherche à accomplir · Tri de cartes · Carte de l’écosystème · Scénario en images |
| Trouver des idées | Comment pourrions-nous… ? · Huit esquisses · SCAMPER · Fleur de lotus · Écriture tournante · Le problème à l’envers · Regards croisés · Regrouper par affinités |
| Choisir par où commencer | Urgent ou important · Pour et contre · Matrice de décision · Fiche de décision · Vote par gommettes · Score RICE |
| Résoudre un problème | Boucle d’amélioration (PDCA) · Processus en une vue (SIPOC) · Chaîne de valeur · Les sept questions · Pareto · Champ de forces · Revue après incident |
| Faire fonctionner l’équipe | Contrat d’équipe · Matrice des compétences · Organigramme · Baromètre d’équipe · Accueillir un nouveau collègue · Qui décide de quoi ? |
| Réussir une réunion | Réunion sans ordre du jour · Entretien individuel · Tables tournantes · Forum ouvert · Déroulé d’atelier |
| Faire le bilan | Aimé, appris, manqué, souhaité · Étoile de mer · Content, frustré, déçu · Le jardin de l’équipe · Montgolfière · Frise · Leçons d’un projet |
| Créer du lien | Deux vérités, une invention · Nos points communs · Mon mode d’emploi · Bingo des rencontres · Mur de mercis |
| Former et transmettre | Je sais, je me demande, j’ai appris · Séance de formation · Carte d’une notion · Parcours d’apprentissage |
| Dessiner un schéma | Arbre de décision · Logigramme · Carte de concepts · Cercles croisés (Venn) · Diagramme de séquence · Modèle de données · Schéma d’architecture · Frise chronologique |

- **Fenêtre.** Trois catégories de plus : Produit, Organisation des équipes, Schémas. « Résolution de problèmes » s’appelle « Amélioration et processus ». Chaque catégorie dit combien elle contient, chaque vignette la durée et le nombre de personnes. Une recherche met d’abord les modèles dont le nom répond, dans les deux langues ; une catégorie, ceux faits pour elle.
- **Durée et nombre de personnes** aussi sur les 28 modèles d’avant.
- **Limite des lectures lourdes** : parcourir les 118 vignettes, puis recommencer, l’aurait atteinte (120 par minute). Les modèles livrés, déjà en mémoire, ont la leur (900 par minute).
- **Contrôle neuf** : `scripts/templates/overlaps.mjs` refuse un texte caché, un post-it à cheval sur le bord d’une zone ou qui ne la suit pas, un trait ou une branche qui passe sur des mots, un titre de zone ou une case écrite, un mot de liaison coupé. Il a trouvé des défauts que l’œil avait laissés.
- **Code** : `scripts/templates/drawings/7` à `18`, `scripts/templates/captures.mjs` ; [marche à suivre](../../../server/templates/README.md).

## Sources et droits

La galerie publique de Mural ([pages 1 et 2](https://www.mural.co/templates), lues le 31 décembre 2026, sans compte) a servi à savoir quels besoins couvrir : ateliers, bilans, décisions, plans, recherche, produit, processus, schémas, projets. Aucun texte, visuel ni mise en page n’en est repris ; aucune connexion à Mural. Compositions, exemples et textes sont originaux ; « Forum ouvert » suit l’idée de Harrison Owen, avec des repères écrits pour Canevif et non ses principes.

Noms écartés, avec ce qui a été lu le même jour :

| Méthode | Ce qui la protège | Ce que Canevif propose |
|---|---|---|
| Lean Coffee | [marque américaine](https://trademark.justia.com/856/37/lean-85637917.html) | « Réunion sans ordre du jour » |
| World Café | [marque américaine](https://trademark.justia.com/770/72/the-world-77072505.html) | « Tables tournantes » |
| Six Thinking Hats | [marque et contenu protégés](https://www.debono.com/ip-policy) | « Regards croisés » : six personnes concernées, choisies pour Canevif, et non les six modes de pensée |
| Business Model Canvas, Value Proposition Canvas | [conditions de Strategyzer](https://www.strategyzer.com/legal/usage-of-our-tools), accord demandé pour un logiciel | « Une activité en une page », « Notre offre face aux attentes » : autres rubriques, autre disposition |
| Delegation Poker | [produit de Management 3.0](https://management30.com/product/delegation-poker) | « Qui décide de quoi ? » : cinq niveaux écrits pour Canevif |
| Mandalart | [marques américaines radiées](https://trademarks.justia.com/owners/imaizumi-hiroaki-795364) | « Fleur de lotus » |
| Crazy 8s, Team Canvas, C4, Design Sprint | noms propres à leurs auteurs, licences variées | « Huit esquisses en huit minutes », « Contrat d’équipe », « Schéma d’architecture » |

Noms gardés, sans marque trouvée sur le nom seul : PESTEL, SIPOC (seul « SIPOC for Success » est déposé), SCAMPER, RICE ([publié par Intercom](https://www.intercom.com/blog/rice-simple-prioritization-for-product-managers/)), Kano, Pareto, PDCA, Eisenhower, Venn. BPMN et UML, [marques de l’OMG](https://omg.org/legal/tm_list.htm), ne sont pas nommés. **Ceci n’est pas un avis juridique :** les registres INPI, EUIPO et USPTO n’ont pas été consultés directement ; cette recherche revient à une personne avant une diffusion commerciale.

## Décisions prises en autonomie

| Choix | Écarté | Raison | Revenir |
|---|---|---|---|
| 118 modèles, dont 115 dessinés par script | Atteindre un nombre rond ; tableaux faits à la main | Chaque famille a de quoi servir ; les deux langues et les alignements se contrôlent ensemble | Supprimer un dessin et ses deux fichiers |
| `guide`, texte facultatif dans le fichier d’un modèle | Deux nombres traduits par la page | Le même texte sur le tableau et dans la fenêtre ; une version précédente l’ignore | Retirer le champ |
| Un exemple rempli par zone, le reste vide | Tout remplir, ou tout laisser vide | On comprend sans lire de mode d’emploi, et rien à effacer en masse | Modifier le dessin |
| Espaces insécables ajoutées au français par le script | Les écrire à la main | « ? », « % » ou « € » ne passent plus seuls à la ligne | `unbroken` dans `kit.mjs` |
| Trois clés de catégorie ajoutées | Renommer des clés | Une clé s’enregistre avec chaque modèle publié | Un modèle publié dans une catégorie neuve, lu par une version précédente, reste dans « Mes modèles », sans catégorie |
| Marge de 6 % sur la largeur des textes, dans le script et dans l’essai | Croire la largeur mesurée | Sous Firefox, sans la police Inter, sept textes perdaient leur dernière ligne à l’export | `widthMargin` dans `kit.mjs` |
| Vignettes toujours dessinées par la page, à l’approche de l’écran | Images préparées | Aucune image à livrer ni à tenir à jour | — |

## Limites

- « Pareto » : l’objet graphique fixe la taille de ses étiquettes, petites à côté des autres textes du modèle.
- Dans un tableau, les cases s’écrivent en haut à gauche (lot 71).
- Pas de relecture par une personne dont l’anglais est la langue.

## Preuves, le 31 décembre 2026

- **Regard.** Chaque modèle ouvert sur un vrai tableau, en français et en anglais : les 118 dans les deux langues. Une trentaine ont été repris après ce regard. La fenêtre regardée à 1440 et 390 px, dans les deux langues.
- **Suite produit entière**, PostgreSQL 16.16 jetable : 4 588 essais, 4 521 passés, 58 ignorés d’office, 9 échecs : les 5 écarts attendus de PostgreSQL, 3 essais de durée ou à plusieurs pods qui passent rejoués seuls, et l’essai qui ouvrait toute la bibliothèque avec un seul compte, corrigé puis passé.
- **Navigateur** : 333 essais passés sur 333, 111 par moteur, sous Chromium, Firefox et WebKit : modèles, fenêtre, bibliothèque et langues. Chaque modèle s’ouvre, change de titre et s’exporte en SVG avec tous ses textes, dans les deux langues ; il se crée aussi depuis l’accueil, se pose et s’annule en une fois. Ces fichiers prennent 4 à 5 minutes de plus par moteur ; ils se partagent maintenant entre les machines de la CI, dont la durée réelle reste à voir.
- **Poids au premier chargement**, compressé : 0,4 Ko de plus (521,2 à 521,4 Ko de code, 18,6 à 18,8 Ko de styles). La liste des modèles, 65 Ko, ne se lit qu’à l’ouverture de la fenêtre ; chaque dessin, quand il approche de l’écran.
- **Ouverture de la fenêtre**, serveur local : liste en 0,3 s, premières vignettes en 0,7 s.
- **Démarrage du serveur** : 0,2 s de plus pour lire 118 modèles dans deux langues, et 2 Mo de mémoire.
- **Deux relectures indépendantes.** La première : aucun point bloquant, trois importants, vingt-trois mineurs. La seconde, par un agent neuf : aucun point bloquant, un important, onze mineurs. Tous corrigés.

**Après intégration de la 1.0.10 et des lots 147 et 148.** Rejoués : 54 essais produit, 61 parcours sous Chromium, 20 sous Firefox et 20 sous WebKit, tous passés.

**Reste à faire.** Lire la CI, qui n’a pas encore joué ce lot. La 1.0.11 le publie, avec les lots 147 et 148.

# Lot 71 · Des modèles utiles dès l’installation

**But.** Le propriétaire, 24 décembre 2026 : ajouter quelques modèles, en choisissant « ceux qui sont les plus populaires et ceux qui ont le plus de chances d’être utilisés/demandés », sans viser le nombre de Mural. Cette demande remplace celle du 23 décembre (« prévoir juste l’emplacement », [lot 52](52-modeles.md)).

1. Choisir d’après des sources publiques, pour une grande administration : réunions, projets, ateliers, services aux usagers.
2. Une vingtaine de modèles originaux, faits de vrais objets modifiables, en français et en anglais, 200 objets et 6 Mo au plus.
3. Une fenêtre rangée par cas d’usage et façon de travailler, avec des sections par but et des vignettes nettes sur fond de couleur.
4. Une recherche par nom, description et mots voisins, dans les deux langues.
5. Ni changement de schéma, ni ouverture ralentie.

**Résultat.** 28 modèles : les trois du lot 52 et vingt-cinq nouveaux.

| But | Modèles |
|---|---|
| Fixer un cap | Feuille de route · Analyse SWOT · Objectifs et résultats clés (OKR) · Carte des parties prenantes |
| Organiser le travail | Tableau Kanban · Planning de projet · Planifier une itération · Qui fait quoi (RACI) · Registre des risques · Processus par couloirs · Semaine de l’équipe |
| Comprendre les usagers | Parcours usager · Carte d’empathie · Persona · Les coulisses d’un service |
| Trouver des idées | Remue-méninges · Carte mentale · Des idées à l’essai |
| Choisir par où commencer | Impact et effort · Priorités MoSCoW |
| Résoudre un problème | Cinq pourquoi · Causes et effet |
| Réussir une réunion | Ordre du jour et compte rendu · Point quotidien |
| Faire le bilan | Bilan d’équipe · Commencer, arrêter, continuer · Bilan en voilier |
| Créer du lien | Brise-glace : météo et questions |

- Façons de travailler : Agile, Design thinking, Gestion de projet, Services aux usagers. Un modèle se trouve dans plusieurs catégories ; une catégorie vide ne se montre pas.
- Les trois anciens modèles ont été repris : titre rogné, flèche qui traversait les post-it, deux titres trop longs.
- La vignette d’une zone en grille montre maintenant son titre, dans la bibliothèque aussi.
- Changer de catégorie ou de recherche ramène en haut des résultats. Une recherche regarde dans tous les modèles, et dit combien elle en trouve.
- Au clavier, les flèches haut et bas passent d’une rangée et d’une section à l’autre, ici et dans la bibliothèque : elles ne bougeaient pas.
- Code : `scripts/templates/` (dessins), `server/templates/` (fichiers livrés, [marche à suivre](../../../server/templates/README.md)), `server/template-catalog.mjs`, `src/templates/`.

## Comment les modèles ont été choisis

Pages publiques lues le 24 décembre 2026. Seul Miro publie un nombre d’utilisations par modèle, arrondi ; les autres montrent ce qu’ils mettent en avant.

| Source | Ce qu’elle apporte |
|---|---|
| [Miro, modèles populaires](https://miro.com/templates/popular/), pages 1 à 4 sur 5 | Voilier 50 000, brise-glace 24 000, Ishikawa 13 000, planning de projet 8 900, parcours usager 8 100, carte d’empathie 6 100, coulisses d’un service 5 800, processus 4 600, réunion efficace 4 200, Kanban 3 700, persona 3 600, risques 3 500, priorités 2 900, SWOT 2 500, remue-méninges 2 300 |
| Mural : [premiers modèles](https://mural.co/blog/new-to-mural-templates), [idées](https://www.mural.co/use-case/brainstorming-and-ideation), [catalogue](https://www.mural.co/templates), première page | Remue-méninges, bilans, planification, cartes d’empathie et de parcours ; aucun classement publié |
| [GOV.UK, outils agiles](https://www.gov.uk/service-manual/agile-delivery/agile-tools-techniques), [ateliers](https://gov.uk/service-manual/user-research/research-small-group-workshops) ; [18F](https://guides.18f.org/methods/) ; [Services Publics +](https://plus.transformation.gouv.fr) | Usage dans l’administration : point quotidien, bilans, tableau de suivi, parcours, personas, parties prenantes |
| [Figma](https://www.figma.com/templates/), [Lucid](https://lucid.co/templates), [Klaxoon](https://klaxoon.com/template), [Microsoft Whiteboard](https://support.microsoft.com/en-us/whiteboard/insert-templates-in-whiteboard) | Mêmes familles, sans chiffre |

Pages refusées à la lecture : communauté de Figma, Apie.

**Corrections de la liste de départ.** Ajouté : « Les coulisses d’un service ». Écartés : matrice d’hypothèses et business model canvas, sans usage visible dans ces sources ; le second est aussi sous licence CC BY-SA 3.0. OKR, RACI, MoSCoW, parties prenantes et planification d’itération viennent de la demande, non d’un chiffre.

**Droits.** Dessins et textes sont originaux ; aucun visuel ni texte de Mural ou de Miro n’est repris. Une méthode, un nom courant et une grille vide ne sont pas couverts par le droit d’auteur américain ([circulaire 33](https://www.copyright.gov/circs/circ33.pdf)). LUMA n’est pas nommé. La carte d’empathie a sa propre disposition, sans le dessin de tête de XPLANE. « Planifier une itération » évite le vocabulaire et le texte du guide Scrum. **Ceci n’est pas un avis juridique :** aucun registre de marques n’a pu être consulté ; une recherche INPI, EUIPO et USPTO revient à une personne avant une diffusion commerciale.

## Décisions prises en autonomie

| Choix | Écarté | Raison | Revenir |
|---|---|---|---|
| Rien n’est verrouillé | Fonds et cadres verrouillés | Une pose qui contient un objet verrouillé ne s’annule pas ; les zones servent de fond et gardent leurs post-it | Permettre d’annuler une pose verrouillée, puis ajouter `locked` |
| Grilles là où l’on accumule, zones libres là où la place compte | Grilles partout | Une grille referait l’ordre dans une matrice ou un voilier | Changer `zone` en `grid` dans le dessin |
| Pas de « Rôles » | Coach agile, design, produit… | Avec 28 modèles, chaque rôle montrerait presque la même liste | Ajouter des clés à `template-categories.mjs` et un groupe |
| Dessins écrits par script, fichiers livrés dans le dépôt | Tableaux dessinés à la main | Alignements exacts, deux langues contrôlées ensemble, corrections relisibles | Exporter un tableau et supprimer son dessin |
| Mots voisins de toutes les langues dans chaque réponse | Mots de la langue de la page seule | On cherche « gantt » ou « stakeholder » même en français | `readTemplateCatalog` |
| Titre d’une section d’après la première catégorie du modèle | Le montrer dans chaque section | Un modèle se voit une fois dans « Tous les modèles » | `sections` dans `TemplatesWindow.tsx` |
| La publication propose aussi les façons de travailler | Cas d’usage seuls | Une équipe peut ranger là son modèle ; les anciennes clés sont gardées | `TemplateFields.tsx` |

## Limites

- Mise en forme partielle et champs de tableau restent refusés dans un modèle traduit : aucun de ces modèles n’en a besoin.
- Dans un tableau, les cases s’écrivent en haut à gauche ; Canevif n’a pas de centrage vertical.
- Catégorie d’un modèle publié par une version précédente : inchangée. Un modèle publié dans une catégorie nouvelle, lu après un retour en arrière, reste dans « Mes modèles », sans catégorie.

## Preuves, le 24 décembre 2026

- **Regard.** Chaque modèle ouvert à 1440 px, en français et en anglais ; une vingtaine ont été repris après ce premier regard. La fenêtre a été regardée à 1440 px dans les deux langues et à 390 px en français.
- **Suite produit.** 3 608 essais passés, 67 ignorés, aucun échec. Après les corrections de la relecture, seuls les essais des modèles et de la bibliothèque ont été rejoués.
- **Navigateur.** Modèles, bibliothèque, icônes et langues, treize fichiers : 106 essais passés sur 106 sous Chromium et WebKit. Firefox : 104, puis les deux restants après correction de l’essai, trois passes de suite. L’un lisait les vignettes d’attente ; l’autre rencontrait le défaut du Firefox d’essai décrit au [lot 63](63-tenue-en-charge.md).
- **Ce que ces essais prouvent.** Chaque modèle se crée depuis l’accueil, se pose et s’annule en une fois. Une tâche glisse d’une grille à l’autre, change de colonne et d’étiquette, ou reste où on la pose. Aucun texte ne déborde, dans aucune langue, et chacun a un contraste de 4,5 au moins.
- **Vitesse**, médiane, versions alternées, même machine :

| Mesure | Avant (3 modèles) | Après (28 modèles) |
|---|---|---|
| Démarrage du serveur, 11 fois | 438 ms | 467 ms |
| Liste affichée, 6 ouvertures | 71 ms | 66 ms |
| Trois premières vignettes, 6 ouvertures | 186 ms | 157 ms |

« Après » comprend aussi les changements du lot 44 arrivés entre-temps.

- **Relecture indépendante.** Aucun point bloquant, deux importants, neuf mineurs, tous corrigés. Les corrections n’ont pas eu de seconde relecture. Pas de relecture par une personne dont l’anglais est la langue.

# Lot 113 · Connecteurs, cartes mentales et entrée dans les zones (T134)

Version visée : 1.0.5. Base : `17f95e76`. Première tranche faite ; le reste est listé en bas.
Source : trois enquêtes jouées sur `7ae1d12c`, numéros K (écarts avec Mural), B (formes) et C (cartes et zones).

## Résultat

| Numéro | Ce qui change |
|---|---|
| K57, K66 | Plus de crochet entre deux objets proches. Le premier et le dernier segment se partagent l’écart, le coude se place au milieu, et un décalage de 15 unités au plus donne un trait droit |
| K76 | Aller et retour entre deux objets s’écartent de 24 unités, leurs textes aussi. Vaut pour un trait droit, coudé ou courbe |
| K67, C25, B16 | Texte d’une liaison sur trois lignes au plus. Trop grand, il rapetisse jusqu’à 15 avant d’être coupé. Le champ de saisie part plus étroit et grandit |
| K65 | Un second objet créé du même côté se range à côté du premier |
| K71 | La pointe suit la courbe quand celle-ci arrive de biais |
| K43 | Plusieurs connecteurs choisis : style, bouts et trajet d’un seul geste |
| B7 | Objet relié supprimé : le bout de la flèche reste où on le voyait. Annuler le rattache |
| B8, B9 | Connecteur copié seul : mêmes bouts, même chemin, boucle comprise |
| B36 | Maj redresse aussi un connecteur tracé dans le vide |
| C7, B53, C12, C16, C46 | Une branche repliée se copie, se double, s’agrandit, se cherche et se remplace avec sa carte |
| C24 | Un nœud grandit quand son texte grandit |
| C36 | Branche dont une étape masquée retient des nœuds : tout part ou rien ne part |
| B45, B6 | Aligner et ranger emmènent la branche d’une idée, et mesurent un objet tourné comme on le voit |
| K53, K44, K70 | Note suivante d’une zone pleine tout à fait dehors ; même contour gris pour une grille ; le contour de sélection ne coupe plus le titre |

Vingt liaisons, puis dix aller-retour : [avant](113/avant.png), [après](113/apres.png). Ces planches dessinent le tracé calculé par `connectionGeometry`, sans passer par l’écran de l’application.

## Comparaison avec Mural et Miro

L’aide de Mural (« Edit and manage connectors », 23/02/2026) nomme quatre types, dont un à angles droits, et dit qu’un texte glisse le long du trait. Elle ne décrit ni la place du coude, ni les objets proches ou presque alignés, ni l’aller-retour, ni un texte long. Miro : seule la page pour développeurs s’est laissé lire, et elle n’en parle pas non plus ; son aide refuse la lecture automatique. Ces choix corrigent donc des défauts d’usage : ils ne copient pas un comportement constaté.

## Décisions prises en autonomie

- **Trait droit jusqu’à 15 unités de décalage** : chaque attache glisse de la moitié. Une attache choisie à la main ne bouge pas. Retour : `nearlyLevel`, `src/connector-route.ts`.
- **Le coude passe au milieu**, aussi sur les tableaux existants : il était collé à la pointe. Les chemins façonnés à la main restent.
- **Second objet à côté** (K65) : remplace le choix du lot 70. L’essai `connector-drop` qui attendait la superposition a changé avec lui.
- **Copier un nœud replié emporte sa branche.** Le lot 41 disait « le nœud choisi » ; il reste vrai pour une branche dépliée.
- **Contour des grilles** : les anciennes sans couleur choisie passent aussi du vert d’eau au gris.
- **K26, type « Bézier » : écarté.** Une courbe se tire déjà par son milieu ; un quatrième type demanderait une valeur enregistrée de plus.

## Reste

- Cartes mentales : C43 (verrouiller une branche repliée), C48 et C49 (nœuds sans parent, au serveur), C72 (ranger ou allonger avec une étape masquée), C40, C41, K64, C26.
- Zones : K61 (zone emboîtée au plan, refusée aussi par le serveur), K63 (zone passée en grille pendant le glissement).
- B7 : pas encore quand l’objet part avec une zone, un tableau garni, un texte mis en forme ou depuis une page de visiteur.
- C36 : corrigé d’après la lecture du code, pas rejoué à deux personnes.

## Contrôles

CONTROLES

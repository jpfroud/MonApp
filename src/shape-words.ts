import type { DrawnShape } from './model';

/** Autres noms d’une forme, en français et en anglais : la recherche les lit dans toutes les langues, l’écran ne les montre pas. */
// hors traduction : mots cherchés, jamais affichés.
const listed = `
rectangle: carré rectangle square cadre boîte box
rounded-rectangle: rectangle arrondi rounded rectangle square carré bouton button pilule pill
ellipse: cercle rond ellipse ovale circle oval round disque
triangle: triangle pyramide pyramid
diamond: losange diamond rhombus décision
hexagon: hexagone hexagon
star: étoile star
parallelogram: parallélogramme parallelogram
trapezoid: trapèze trapezoid trapezium
pentagon: pentagone pentagon
chevron: chevron étape step flèche arrow
octagon: octogone octagon stop
block-arrow: flèche pleine block arrow
cylinder: cylindre cylinder base de données database stockage disque
cloud: nuage cloud
bubble-round-left: bulle bd dialogue parole ronde speech bubble callout
bubble-round-right: bulle bd dialogue parole ronde speech bubble callout
bubble-square-left: bulle bd dialogue parole carrée speech bubble callout
bubble-square-right: bulle bd dialogue parole carrée speech bubble callout
bubble-thought-left: bulle bd pensée idée nuage thought bubble cloud
bubble-thought-right: bulle bd pensée idée nuage thought bubble cloud
terminator: début fin départ arrivée terminal start end terminator pilule pill
document: document rapport fichier papier report file
documents: documents multiples pile fichiers multiple documents files
internal-storage: stockage interne mémoire internal storage memory
subprocess: sous-processus sous-programme prédéfini predefined process subroutine
manual-operation: opération manuelle manual operation trapèze
manual-input: saisie manuelle clavier entrée manual input keyboard
display: affichage écran display screen
off-page: renvoi de page connecteur autre page off-page connector link
delay: délai attente pause delay wait
or: ou logique or cercle croix circle
junction: jonction somme et summing junction and cercle circle
merge: fusion fusionner merge triangle entonnoir funnel
sort: tri trier sort losange diamond
collate: interclassement assembler collate sablier hourglass
stored-data: données stockées stored data stockage storage
direct-data: accès direct disque direct data access cylindre cylinder tambour
brackets: crochets annotation commentaire note texte brackets comment
braces: accolades annotation commentaire note texte braces curly comment
arrow-left: flèche gauche arrow left précédent
arrow-up: flèche haut monter arrow up
arrow-down: flèche bas descendre arrow down
arrow-both: flèche double horizontale échange arrow both left right
arrow-up-down: flèche double verticale arrow up down both
arrow-turn: flèche coudée virage tourner arrow bent turn
arrow-return: flèche retour demi-tour boucle arrow return u-turn
arrow-tag: flèche étiquette étape panneau arrow tag step signpost
ribbon: ruban bannière titre récompense ribbon banner
banner-wave: bannière drapeau vague ondulée banner flag wave
banner-notched: bannière étendard drapeau banner`;
export const shapeWords = Object.fromEntries(listed.trim().split(/\r?\n/u).map(line => line.split(': '))) as Partial<Record<DrawnShape, string>>;

// hors traduction : mots cherchés.
export const connectorWords = 'connecteur liaison lien relier trait ligne connector line link';
// hors traduction : mots cherchés.
export const arrowWords = 'flèche arrow';

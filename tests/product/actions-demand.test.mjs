import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findActions } from '../../src/actions/understand.ts';
import { commentAction, createManyActions, lockActions, timerActions } from '../../src/actions/board-actions.ts';
import { placeInGrid } from '../../src/actions/create-many.ts';

const nothing = () => {};
const some = { locked: 1, free: 2 };
const plain = (group, labels) => labels.map(label => ({ icon: 'more', group, label, action: nothing }));
const items = [
  ...createManyActions(['sticky', 'heading', 'text', 'frame', 'shape', 'connector'], nothing), commentAction(nothing),
  ...plain('Créer', ['Post-it', 'Texte', 'Commentaire', 'Rectangle', 'Connecteur', 'Zone libre', 'Ligne', 'Flèche', 'Carte', 'Tableau', 'Gomme', 'Ajouter des notes en série',
    'Créer une carte mentale', 'Importer un CSV', 'Importer une image', 'Icônes']),
  ...plain('Ranger', ['Ranger en rangée', 'Ranger en colonne', 'Ranger en grille', 'Ranger par type', 'Aligner à gauche', 'Aligner au centre', 'Aligner à droite', 'Aligner en haut',
    'Aligner au milieu', 'Aligner en bas', 'Espacer horizontalement', 'Espacer verticalement', 'Dupliquer la sélection']),
  ...lockActions({ selection: some, board: { all: some, sticky: some }, run: nothing }),
  ...timerActions('idle', 7200, nothing),
  ...plain('Animer', ['Minuteur', 'Mode privé', 'Lancer un vote', 'Résultats des votes', 'Rassembler les participants ici', 'Lancer des confettis', 'Pointeur laser']),
  ...plain('Ouvrir', ['Commentaires', 'Personnes', 'Partager', 'Présenter', 'Tout afficher', 'Afficher la vue d’ensemble', 'Rechercher un objet', 'Notifications du tableau', 'Vue Kanban']),
  ...plain('Exporter', ['Exporter en PNG', 'Exporter en PDF']),
  ...plain('Apprendre', ['Guide de démarrage', 'Raccourcis clavier', 'Documentation']),
];
const first = query => findActions(items, query)[0]?.label;

const expected = {
  'ajouter 10 post-it': 'Ajouter 10 post-it',
  'Ajouter 25 post-its': 'Ajouter 25 post-it',
  'ajouter 25 post it': 'Ajouter 25 post-it',
  '25 postit': 'Ajouter 25 post-it',
  '10 notes': 'Ajouter 10 post-it',
  'post-it 12': 'Ajouter 12 post-it',
  'créer vingt-cinq notes': 'Ajouter 25 post-it',
  'creer vingt et un post-it': 'Ajouter 21 post-it',
  'ajoute': 'Ajouter 10 post-it',
  'add 5 sticky notes': 'Ajouter 5 post-it',
  'ajouter dix stickies': 'Ajouter 10 post-it',
  'je veux 3 post-it': 'Ajouter 3 post-it',
  'une douzaine de post-it': 'Ajouter 12 post-it',
  'quatre-vingt-dix-neuf notes': 'Ajouter 99 post-it',
  'soixante-quinze post-it': 'Ajouter 75 post-it',
  'quatre-vingts post-it': 'Ajouter 80 post-it',
  'cent post-it': 'Ajouter 100 post-it',
  '100 post-it': 'Ajouter 100 post-it',
  '1 post-it': 'Ajouter 1 post-it',
  'ajouter un post-it': 'Ajouter 1 post-it',
  'ajouter 5 titres': 'Ajouter 5 titres',
  'cinq titres': 'Ajouter 5 titres',
  '1 titre': 'Ajouter 1 titre',
  'ajouter 4 textes': 'Ajouter 4 textes',
  '6 zones de texte': 'Ajouter 6 textes',
  'ajouter 3 zones': 'Ajouter 3 zones',
  'trois cadres': 'Ajouter 3 zones',
  'insérer 8 formes': 'Ajouter 8 formes',
  '4 rectangles': 'Ajouter 4 formes',
  '7 connecteurs': 'Ajouter 7 connecteurs',
  '7 flèches': 'Ajouter 7 connecteurs',
  'ajouter un commentaire': 'Ajouter un commentaire',
  'post-it': 'Post-it',
  'note': 'Post-it',
  'texte': 'Texte',
  'flèche': 'Flèche',
  'commentaire': 'Commentaire',
  'commentaires': 'Commentaires',
  'gomme': 'Gomme',
  'carte mentale': 'Créer une carte mentale',
  'nouvelle carte mentale': 'Créer une carte mentale',
  'notes en série': 'Ajouter des notes en série',
  'csv': 'Importer un CSV',
  'ranger en ligne': 'Ranger en rangée',
  'en ligne': 'Ranger en rangée',
  'organiser en colonne': 'Ranger en colonne',
  'colonnes': 'Ranger en colonne',
  'grille': 'Ranger en grille',
  'ranger': 'Ranger en rangée',
  'ranger par type': 'Ranger par type',
  'aligner à gauche': 'Aligner à gauche',
  'gauche aligner': 'Aligner à gauche',
  'aligner droite': 'Aligner à droite',
  'aligner en haut': 'Aligner en haut',
  'aligner bas': 'Aligner en bas',
  'aligner au centre': 'Aligner au centre',
  'milieu': 'Aligner au milieu',
  'répartir horizontalement': 'Espacer horizontalement',
  'distribuer verticalement': 'Espacer verticalement',
  'verrouiller la sélection': 'Verrouiller la sélection',
  'déverrouiller la sélection': 'Déverrouiller la sélection',
  'tout verrouiller': 'Tout verrouiller',
  'verrouiller tout': 'Tout verrouiller',
  'TOUT DEVERROUILLER': 'Tout déverrouiller',
  'bloquer tous les post-it': 'Verrouiller tous les post-it',
  'verrouiller toutes les notes': 'Verrouiller tous les post-it',
  'déverrouiller les post-it': 'Déverrouiller tous les post-it',
  'lock all': 'Tout verrouiller',
  'dupliquer': 'Dupliquer la sélection',
  'minuteur': 'Minuteur',
  'minuteur 5 minutes': 'Lancer un minuteur de 5 minutes',
  'minuteur de 5 min': 'Lancer un minuteur de 5 minutes',
  'minuteur 5': 'Lancer un minuteur de 5 minutes',
  'chrono 3 min': 'Lancer un minuteur de 3 minutes',
  'lancer un chrono de dix minutes': 'Lancer un minuteur de 10 minutes',
  'timer 10m': 'Lancer un minuteur de 10 minutes',
  '5 minutes': 'Lancer un minuteur de 5 minutes',
  'une minute': 'Lancer un minuteur de 1 minute',
  'compte à rebours 90 secondes': 'Lancer un minuteur de 1 minute 30 secondes',
  'minuteur 2 min 30': 'Lancer un minuteur de 2 minutes 30 secondes',
  'minuteur 1h30': 'Lancer un minuteur de 1 heure 30 minutes',
  'minuteur une heure et demie': 'Lancer un minuteur de 1 heure 30 minutes',
  'minuteur une demi-heure': 'Lancer un minuteur de 30 minutes',
  'minuteur 2,5 minutes': 'Lancer un minuteur de 2 minutes 30 secondes',
  'ajouter 2 minutes au minuteur': 'Ajouter 2 minutes au minuteur',
  'pause': 'Mettre le minuteur en pause',
  'stop timer': 'Arrêter le minuteur',
  'arrêter le chronomètre': 'Arrêter le minuteur',
  'reprendre': 'Reprendre le minuteur',
  'mode privé': 'Mode privé',
  'private': 'Mode privé',
  'vote': 'Lancer un vote',
  'résultat vote': 'Résultats des votes',
  'rassembler': 'Rassembler les participants ici',
  'réunir tout le monde': undefined,
  'confetti': 'Lancer des confettis',
  'laser': 'Pointeur laser',
  'mini-carte': 'Afficher la vue d’ensemble',
  'chercher': 'Rechercher un objet',
  'kanban': 'Vue Kanban',
  'pdf': 'Exporter en PDF',
  'télécharger pdf': 'Exporter en PDF',
  'raccourcis': 'Raccourcis clavier',
  'documentation': 'Documentation',
  'ajouter dix-sept post-it': 'Ajouter 17 post-it',
  'minuteur dix-huit minutes': 'Lancer un minuteur de 18 minutes',
  'ajouter un minuteur de 5 minutes': 'Lancer un minuteur de 5 minutes',
  'mettre un chrono de 3 minutes': 'Lancer un minuteur de 3 minutes',
  'ajouter 5 minutes au minuteur': 'Ajouter 5 minutes au minuteur',
  'mettre le minuteur en pause': 'Mettre le minuteur en pause',
  'verrouiller ce post-it': 'Verrouiller la sélection',
  'verrouiller un post-it': 'Verrouiller la sélection',
  'déverrouiller le post-it': 'Déverrouiller la sélection',
  'verrouiller l’objet': 'Verrouiller la sélection',
  'verrouiller tout le tableau': 'Tout verrouiller',
  'partager le tableau': 'Partager',
  'exporter le tableau en pdf': 'Exporter en PDF',
  'tableau': 'Tableau',
  'voter': 'Lancer un vote',
};

test('une demande courante trouve d’abord sa commande et son nombre', () => {
  const wrong = Object.entries(expected).filter(([query, label]) => first(query) !== label).map(([query, label]) => `${query} : ${first(query)} au lieu de ${label}`);
  assert.deepEqual(wrong, []);
});

test('tous les nombres de 1 à 100 se lisent en lettres', () => {
  const units = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  const written = number => {
    if (number === 100) return 'cent';
    if (number < 20) return units[number];
    const ten = Math.floor(number / 10);
    const rest = number - (ten === 7 || ten === 9 ? ten - 1 : ten) * 10;
    return `${tens[ten]}${!rest ? number === 80 ? 's' : '' : ten < 8 && (rest === 1 || rest === 11) ? ` et ${units[rest]}` : `-${units[rest]}`}`;
  };
  for (let number = 1; number <= 100; number++) assert.equal(first(`ajouter ${written(number)} post-it`), `Ajouter ${number} post-it`, written(number));
});

test('une demande sans commande ne trouve rien', () => {
  for (const query of ['supprimer 5 post-it', 'pizza', 'ajouter 5 pizzas', '5 kanban', 'verrouiller 10 post-it', '10 20 post-it', '3 minutes 4 post-it', 'exporter en Word', 'art',
    'traduire', 'ajouter 5 cartes mentales', 'ne', '???']) {
    assert.deepEqual(findActions(items, query).map(({ label }) => label), [], query);
  }
});

test('un nombre qui ne convient pas est refusé, sans rien lancer d’autre', () => {
  for (const query of ['ajouter 0 post-it', 'ajouter 101 post-it', 'mille post-it', '1 000 post-it', 'ajouter -5 post-it', 'ajouter moins 5 post-it', 'ajouter 2,5 post-it',
    'deux cents notes', 'zéro post-it', '99999999999999999999999 post-it']) {
    const [found, ...others] = findActions(items, query);
    assert.equal(found?.label, 'Ajouter des post-it', query);
    assert.equal(found.unavailable, 'Choisissez un nombre entier de 1 à 100.', query);
    assert.equal(found.amount, undefined, query);
    assert.deepEqual(others, [], query);
  }
  for (const query of ['minuteur 0', 'minuteur 3 heures', 'minuteur 121 minutes', 'minuteur -5']) {
    assert.equal(findActions(items, query)[0]?.unavailable, 'Choisissez une durée de 1 seconde à 2 heures.', query);
  }
  assert.equal(findActions(items, 'ajouter 5 commentaires')[0]?.unavailable, 'Un commentaire a besoin de son texte : ajoutez-les un par un.');
});

test('une commande sans objet reste proposée et dit ce qui manque', () => {
  const empty = { locked: 0, free: 0 };
  const locks = lockActions({ selection: empty, run: nothing });
  assert.deepEqual(findActions(locks, 'verrouiller').map(({ label, unavailable }) => [label, unavailable]), [['Verrouiller la sélection', 'Sélectionnez d’abord un objet.']]);
  assert.equal(findActions(timerActions('idle', 7200, nothing), 'pause')[0].unavailable, 'Aucun minuteur en cours.');
  assert.equal(findActions(timerActions('paused', 7200, nothing), 'reprendre')[0].unavailable, undefined);
  assert.match(findActions(timerActions('running', 7200, nothing), 'minuteur 5 minutes')[0].unavailable, /déjà en cours/u);
});

test('la grille reste dans la place donnée, sans chevauchement', () => {
  const objects = Array.from({ length: 100 }, (_, index) => ({ id: String(index), type: 'sticky', x: 0, y: 0, w: 160, h: 160 }));
  const free = placeInGrid(objects, { x: 0, y: 0 });
  assert.deepEqual(free.bounds, { x: -908, y: -908, w: 1816, h: 1816 });
  assert.equal(new Set(free.objects.map(({ x, y }) => `${x}:${y}`)).size, 100);
  const room = { x: 0, y: 0, w: 2000, h: 2000 };
  const held = placeInGrid(objects, { x: 10, y: 1990 }, room, 'zone');
  assert.deepEqual([held.bounds.x, held.bounds.y], [0, 184]);
  assert.ok(held.objects.every(({ x, y, frameParentId }) => x >= 0 && y >= 0 && x + 160 <= 2000 && y + 160 <= 2000 && frameParentId === 'zone'));
  assert.throws(() => placeInGrid(objects, { x: 0, y: 0 }, { x: 0, y: 0, w: 500, h: 500 }), /pas assez de place/u);
});

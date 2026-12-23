import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const { findShortcuts, shortcutSections } = await import('../../src/help/shortcuts.ts');
const { keyName } = await import('../../src/help/key-names.ts');

const everything = { edit: true, voting: false, board: true, notesOnly: false, copy: true, style: true, clearNotes: true, lock: true, notes: true, text: true, mindMaps: true, shapes: true, images: true,
  drawing: true, laser: true,
  chat: true, animatorLock: true };
const nothing = Object.fromEntries(Object.keys(everything).map(right => [right, false]));
const reader = { ...nothing, board: true, copy: true };
const viewTools = [{ id: 'select', label: 'Sélection', shortcut: 'V' }, { id: 'hand', label: 'Déplacer la vue', shortcut: 'H' }];
const sticky = { id: 'sticky', label: 'Post-it', shortcut: 'N' };
const tools = [...viewTools, sticky, { id: 'pen', label: 'Dessiner', shortcut: 'P' }, { id: 'stamp', label: 'Sans touche' }];

const titles = sections => sections.map(({ title }) => title);
const labels = sections => sections.flatMap(({ shortcuts }) => shortcuts.map(({ label }) => label));
const find = (query, { can = everything, mac = false } = {}) => labels(findShortcuts(shortcutSections(can, tools), query, mac));

test('an editor gets every section, and only tools that have a key', () => {
  const sections = shortcutSections(everything, tools);
  assert.deepEqual(titles(sections), ['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier', 'Se déplacer et zoomer', 'Présenter',
    'Au clavier et avec un lecteur d’écran']);
  assert.ok(labels(sections).includes('Dessiner'));
  assert.ok(!labels(sections).includes('Sans touche'));
  assert.ok(sections[1].hint);
  for (const { shortcuts } of sections) for (const { keys } of shortcuts) assert.equal(keys.split('`').length % 2, 1, `accents graves appariés : ${keys}`);
});

test('a reader sees no command that changes the board', () => {
  const sections = shortcutSections(reader, viewTools);
  assert.deepEqual(titles(sections), ['Général', 'Outils', 'Sélectionner', 'Modifier', 'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  assert.deepEqual(labels(sections.filter(({ id }) => id === 'edit')), ['Copier la sélection']);
  assert.equal(sections.find(({ id }) => id === 'tools').hint, undefined);
  const list = labels(sections);
  for (const label of ['Annuler', 'Dupliquer', 'Supprimer', 'Écrire à côté de son curseur, sans rien de sélectionné', 'Pointer au laser', 'Passer de la flèche au crayon, et retour']) {
    assert.ok(!list.includes(label), label);
  }
  assert.ok(list.includes('Déplacer la vue'));
  // Une classification qui interdit la copie retire aussi la copie et l’export.
  const closed = shortcutSections({ ...nothing, board: true }, viewTools);
  assert.ok(!titles(closed).includes('Modifier'));
  assert.ok(!labels(closed).includes('Exporter le tableau'));
});

test('a private round keeps the notes and drops what waits for its end', () => {
  const list = labels(shortcutSections({ ...everything, notesOnly: true, style: false, clearNotes: false, lock: false, animatorLock: false }, [...viewTools, sticky]));
  for (const label of ['Post-it carré', 'Post-it à l’endroit voulu', 'Écrire dans l’objet sélectionné', 'Dupliquer', 'Copier, couper, coller', 'Grouper', 'Supprimer']) {
    assert.ok(list.includes(label), label);
  }
  for (const label of ['Rectangle', 'Titre', 'Image de l’ordinateur', 'Tirer une copie', 'Copier le style', 'Verrouiller ou déverrouiller', 'Verrou d’animateur',
    'Vider les post-it sélectionnés', 'Gras, italique, souligné', 'Commencer une liste', 'Changer le niveau d’une liste', 'Post-it suivant, hors d’une liste', 'Entrer dans une zone ou un groupe', 'Passer de la flèche au crayon, et retour']) assert.ok(!list.includes(label), label);
});

test('someone who votes finds the gestures of the vote, and nothing that would stay without effect', () => {
  const sections = shortcutSections({ ...everything, edit: false, voting: true, style: false, clearNotes: false, lock: false, laser: false, chat: false, animatorLock: false }, viewTools);
  assert.deepEqual(titles(sections), ['Général', 'Voter', 'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  assert.deepEqual(labels(sections.filter(({ id }) => id === 'vote' || id === 'reader')),
    ['Voter pour un objet', 'Retirer un vote', 'Déplacer la vue pendant le vote', 'Revenir au tableau', 'Résumer le tableau']);
  assert.ok(!labels(sections).includes('Voir la sélection de près'));
  assert.ok(!titles(shortcutSections(everything, tools)).includes('Voter'));
});

test('the canvas of a shared presentation announces only the keys it keeps', () => {
  const list = labels(shortcutSections({ ...everything, board: false, clearNotes: false, lock: false, animatorLock: false }, tools));
  for (const label of ['Exporter le tableau', 'Passer de la flèche à la main, et retour', 'Passer de la flèche au crayon, et retour', 'Post-it carré', 'Titre', 'Relier plusieurs objets à la suite',
    'Menu de la sélection ou du tableau', 'Agrandir ou réduire', 'Mettre au premier plan', 'Ajouter ou modifier un lien', 'Déplacer la vue, sans rien de sélectionné',
    'Revenir au tableau', 'Objet suivant ou précédent', 'Résumer le tableau']) assert.ok(!list.includes(label), label);
  for (const label of ['Post-it', 'Post-it à l’endroit voulu', 'Écrire dans l’objet sélectionné', 'Annuler', 'Dupliquer', 'Grouper', 'Supprimer', 'Zoomer, dézoomer', 'Voir tout le contenu']) assert.ok(list.includes(label), label);
});

test('what a workshop removed leaves the list with it', () => {
  const list = labels(shortcutSections({ ...everything, shapes: false, images: false, drawing: false }, [...viewTools, sticky]));
  for (const label of ['Rectangle', 'Ellipse', 'Ligne', 'Relier plusieurs objets à la suite', 'Image de l’ordinateur', 'Passer de la flèche au crayon, et retour']) {
    assert.ok(!list.includes(label), label);
  }
  assert.ok(list.includes('Titre'));

  const without = right => labels(shortcutSections({ ...everything, [right]: false }, viewTools));
  for (const [right, removed] of [
    ['notes', ['Post-it à l’endroit voulu', 'Post-it carré', 'Post-it large', 'Post-it rond', 'Post-it suivant, hors d’une liste']],
    ['text', ['Titre', 'Paragraphe']],
    ['mindMaps', ['Carte mentale : sous-idée', 'Carte mentale : idée au même niveau']],
  ]) assert.deepEqual(labels(shortcutSections(everything, viewTools)).filter(label => !without(right).includes(label)), removed, right);
});

test('a word finds an action by its name, its synonyms, its section or its keys', () => {
  assert.deepEqual(find('grouper'), ['Grouper', 'Dissocier']);
  assert.deepEqual(find('STYLE'), ['Copier le style', 'Appliquer le style']);
  assert.ok(find('defaire').includes('Annuler'));
  assert.ok(find('presenter').includes('Première ou dernière étape'));
  assert.deepEqual(find('origine'), ['Première ou dernière étape', 'Premier ou dernier objet']);
  // Une lettre au milieu d’une phrase n’est pas une touche.
  assert.deepEqual(find('revenir à 100 %'), ['Revenir à 100 %']);
  assert.deepEqual(find('voir l’objet'), []);
  assert.deepEqual(find('regarder un objet'), ['Regarder un objet de près']);
  assert.deepEqual(find('rien de tel'), []);
  assert.equal(find('   ').length, labels(shortcutSections(everything, tools)).length);
});

test('one letter or sign looks for a key, alone or combined', () => {
  assert.deepEqual(find('d'), ['Passer de la flèche au crayon, et retour', 'Dupliquer', 'Dire l’objet sélectionné']);
  assert.deepEqual(find('ctrl d'), ['Dupliquer']);
  assert.deepEqual(find('ctrl+d'), ['Dupliquer']);
  assert.deepEqual(find('shift ctrl g'), ['Dissocier']);
  assert.deepEqual(find('?'), ['Ouvrir ou fermer cette liste']);
  assert.deepEqual(find('+'), ['Agrandir ou réduire', 'Zoomer, dézoomer']);
});

test('keys carry the names of the computer in use', () => {
  assert.deepEqual(['Mod', 'Alt', 'Maj', 'Z'].map(key => keyName(key, false)), ['Ctrl', 'Alt', 'Maj', 'Z']);
  assert.deepEqual(['Mod', 'Alt', 'Maj', 'Z'].map(key => keyName(key, true)), ['⌘', 'Option', 'Maj', 'Z']);
  assert.deepEqual(find('cmd d', { mac: true }), ['Dupliquer']);
  assert.deepEqual(find('ctrl d', { mac: true }), []);
  // Les créations gardent Ctrl partout.
  assert.ok(find('ctrl n', { mac: true }).includes('Post-it carré'));
});

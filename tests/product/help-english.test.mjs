import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { installTexts, textKey } from '../../src/i18n/text.ts';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const folder = new URL('../../src/i18n/en/', import.meta.url);
const catalogues = readdirSync(folder).filter(name => name.endsWith('.json') && name !== 'language.json').map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8')));
const help = JSON.parse(readFileSync(new URL('help.json', folder), 'utf8'));
installTexts({ language: 'en', locale: 'en-US', catalogues });
const { helpTopics, namesShown } = await import('../../src/help/topics.ts');
const { findTopics, highlighted } = await import('../../src/help/find-topics.ts');
const { keyName, mac } = await import('../../src/help/key-names.ts');
const { searchable, searchWords } = await import('../../src/help/search-words.ts');
const { readWhole } = await import('../../src/keyboard/describe-object.ts');
const { findShortcuts, shortcutSections } = await import('../../src/help/shortcuts.ts');
after(() => installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] }));

const textOf = topic => [topic.title, topic.summary, ...topic.parts.flatMap(part => [part.title, ...part.lines]), topic.who ?? ''];
const found = query => findTopics(helpTopics, query).map(({ topic }) => topic.id);
const everything = Object.assign({ voting: false, notesOnly: false }, Object.fromEntries(['edit', 'board', 'live', 'copy', 'rich', 'replicate', 'anyStyle', 'dragCopy', 'clearNotes', 'lock', 'animatorLock', 'notes', 'text', 'mindMaps', 'shapes', 'images',
  'drawing', 'laser', 'chat', 'move', 'present'].map(right => [right, true])));
const find = query => findShortcuts(shortcutSections(everything, []), query, false).flatMap(({ shortcuts }) => shortcuts.map(({ label }) => label));

test('chaque phrase anglaise de l’aide cite les mêmes commandes et montre autant de touches que la française', () => {
  const names = text => [...text.matchAll(/«\s*([^»]+?)\s*»/gu)].map(([, name]) => textKey(name).replace(/ ⟦.*⟧$/u, '')).sort();
  const topics = readFileSync(new URL('../../src/help/topics.ts', import.meta.url), 'utf8');
  const faults = [];
  for (const [french, english] of Object.entries(help)) {
    if (typeof english !== 'string' || !/[«`]/u.test(french + english)) continue;
    if (topics.includes(french) && names(french).join() !== names(english).join()) faults.push(`noms : ${french}`);
    if (french.split('`').length !== english.split('`').length) faults.push(`touches : ${french}`);
    if (/`[^`]*(Maj|Échap|Entrée|Suppr|Espace|Retour arrière|Origine|Fin|Page (suiv|préc)\.)`/u.test(english)) faults.push(`touche française : ${english}`);
  }
  assert.deepEqual(faults, []);
});

test('un nom cité s’affiche comme dans l’application, avec son contexte s’il en a un', () => {
  assert.equal(namesShown('Open «Formes et connecteurs», then «Tableau ⟦à cases⟧».'), 'Open “Shapes and connectors”, then “Table”.');
  assert.equal(namesShown('« Un nom qui n’existe pas »'), '“Un nom qui n’existe pas”');
  for (const topic of helpTopics) for (const line of textOf(topic)) assert.doesNotMatch(line, /[«»⟦⟧]/u, topic.id);
});

test('la recherche de l’aide répond à des questions posées en anglais', () => {
  const read = helpTopics.map(topic => searchable(textOf(topic).join(' '), mac));
  assert.deepEqual(searchWords('How do I add sticky notes?', read), ['add', 'sticky', 'notes']);
  assert.deepEqual(searchWords('I can’t find it', read), ['find']);
  assert.deepEqual(searchWords('Alt+Shift+Z', read), ['alt', 'shift', 'z']);
  assert.deepEqual(searchWords('D key', read), ['d']);
  for (const [query, first] of Object.entries({
    'sticky note': 'post-it', 'connect two sticky notes': 'fleches', 'how do I vote?': 'vote', 'comments': 'commentaires', 'tags': 'etiquettes', 'zoom': 'vue', 'mini-map': 'vue', 'invite someone': 'partage',
    'eraser': 'dessin', 'flowchart': 'formes', 'screen reader': 'accessibilite', 'undo': 'historique', 'photo': 'images', 'phone': 'telephone', 'timer': 'minuteur', 'poll': 'activites',
    'templates': 'modeles', 'padlock': 'verrou', 'how do I delete an object?': 'selection', 'I’m lost': 'vue', 'backup': 'historique', 'unlock': 'verrou', 'chat': 'commentaires', 'node': 'carte-mentale',
    'heart': 'reactions', 'where are my boards?': 'tableaux', 'leave a board': 'tableaux', 'sign out': 'tableaux', 'log out': 'tableaux', 'change owner': 'partage', 'who can facilitate?': 'atelier',
    'magnifier': 'vue', 'I can’t edit': 'ecran', 'ctrl+z': 'clavier', 'ctrl + shift + z': 'historique', 'ctrl+g': 'selection', '?': 'clavier', 'copy-paste': 'selection', 'drag-and-drop': 'images',
    'bold': 'texte', 'content library': 'bibliotheque', 'areas': 'zones', 'table': 'lignes-colonnes', 'private mode': 'mode-prive', 'laser': 'laser', 'follow someone': 'personnes', 'emojis': 'images',
  })) assert.equal(found(query)[0], first, `${query} : ${found(query).slice(0, 4).join(', ')}`);
  assert.deepEqual(new Set(found('powerpoint').slice(0, 2)), new Set(['importer', 'exporter']));
  assert.deepEqual(found('xylophone'), []);
  // « categories » et « category », « boxes » et « box » sont le même mot ; « canvas » n’est pas un pluriel.
  assert.deepEqual(highlighted('One category, two boxes, a canvas', ['categories', 'box', 'canvas']).filter(({ hit }) => hit).map(({ text }) => text), ['category', 'box', 'canvas']);
});

test('la liste des raccourcis se cherche en anglais, par l’action, le geste ou la touche', () => {
  assert.deepEqual(find('group'), ['Group', 'Ungroup', 'Enter an area or a group', 'Leave it']);
  assert.deepEqual(find('undo'), ['Undo']);
  assert.deepEqual(find('ctrl d'), ['Duplicate']);
  assert.deepEqual(find('shift ctrl g'), ['Ungroup']);
  assert.deepEqual(find('mouse wheel'), ['Zoom in, zoom out']);
  assert.deepEqual(find('space key'), ['Start a list', 'Move the view with the mouse']);
  assert.ok(find('del').includes('Delete') && find('return').includes('Write in the selected object') && find('escape').includes('Finish'));
  assert.deepEqual(find('keys'), ['Open or close this list']);
  assert.deepEqual(['Mod', 'Alt', 'Shift'].map(key => keyName(key, true)), ['⌘', 'Option', 'Shift']);
});

test('la lecture d’un graphique écrit ses nombres comme la langue', () => {
  const text = encodeBoardChart({ kind: 'bar', title: 'Sales', series: 'Year', unit: 'km', rows: [{ label: 'A', value: 1234.5 }] });
  assert.equal(readWhole({ id: 'a', type: 'chart', x: 0, y: 0, w: 10, h: 10, text }, 'Chart', 'Sales'), 'Chart. Sales; Year; A: 1234.5 km');
});

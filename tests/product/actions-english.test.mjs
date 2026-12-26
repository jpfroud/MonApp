import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { frenchSources, installTexts, t, tc } from '../../src/i18n/text.ts';

const folder = new URL('../../src/i18n/en/', import.meta.url);
const catalogues = readdirSync(folder).filter(name => name.endsWith('.json') && name !== 'language.json').map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8')));
const english = () => installTexts({ language: 'en', locale: 'en-US', catalogues });
const french = () => installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] });
// Les libellés se lisent au chargement des modules, comme dans la page.
english();
const { findActions } = await import('../../src/actions/understand.ts?en');
const { commentAction, createdNotice, createManyActions, lockActions, timerActions } = await import('../../src/actions/board-actions.ts?en');
const { recentActions, rememberAction } = await import('../../src/actions/recent-actions.ts?en');
after(french);

const nothing = () => {};
const some = { locked: 1, free: 2 };
const kinds = ['sticky', 'heading', 'text', 'frame', 'shape', 'connector'];
const plain = (group, labels) => labels.map(label => ({ icon: 'more', group, label, action: nothing }));
const build = () => [
  ...createManyActions(kinds, nothing), commentAction(nothing),
  ...plain('Créer', [t('Post-it'), t('Texte'), t('Commentaire'), t('Rectangle'), t('Connecteur'), t('Zone'), t('Ligne'), t('Flèche'), t('Carte'), tc('à cases', 'Tableau'), t('Gomme'),
    t('Créer une carte mentale'), t('Importer un CSV'), t('Importer une image'), t('Icônes')]),
  ...plain('Ranger', [t('Dupliquer la sélection'), t('Dupliquer le tableau'), t('Renommer le tableau'), t('Grouper'), t('Dissocier'), t('Mettre au premier plan')]),
  ...lockActions({ selection: some, board: { all: some, sticky: some }, run: nothing }),
  ...timerActions('idle', 7200, nothing),
  ...plain('Animer', [t('Rassembler les participants ici'), t('Lancer des confettis'), t('Pointeur laser')]),
  ...plain('Ouvrir', [t('Commentaires'), t('Personnes'), t('Partager'), t('Présenter'), t('Tout afficher'), t('Afficher la vue d’ensemble'), t('Rechercher un objet'),
    t('Vue Kanban'), t('Panneau {label}', { label: t('Texte') })]),
  ...plain('Apprendre', [t('Guide de démarrage'), t('Raccourcis clavier')]),
];
const items = build();

const expected = {
  'add 10 sticky notes': 'Add 10 sticky notes',
  'Add 25 stickies': 'Add 25 sticky notes',
  '25 notes': 'Add 25 sticky notes',
  'create twenty-five sticky notes': 'Add 25 sticky notes',
  'create forty two notes': 'Add 42 sticky notes',
  'make a dozen sticky notes': 'Add 12 sticky notes',
  'two dozen sticky notes': 'Add 24 sticky notes',
  'one hundred sticky notes': 'Add 100 sticky notes',
  'a hundred notes': 'Add 100 sticky notes',
  'add a sticky note': 'Add 1 sticky note',
  'add one sticky note': 'Add 1 sticky note',
  'I want 3 sticky notes please': 'Add 3 sticky notes',
  'I’d like 3 sticky notes': 'Add 3 sticky notes',
  'add': 'Add 10 sticky notes',
  'add 5 headings': 'Add 5 headings',
  'insert 8 shapes': 'Add 8 shapes',
  '4 rectangles': 'Add 4 shapes',
  '6 text boxes': 'Add 6 text blocks',
  'three areas': 'Add 3 areas',
  '3 frames': 'Add 3 areas',
  '7 arrows': 'Add 7 connectors',
  'add a comment': 'Add a comment',
  'sticky note': 'Sticky note',
  'arrow': 'Arrow',
  'mind map': 'Create a mind map',
  'csv': 'Import a CSV',
  'start a timer': 'Start a timer for 5 minutes',
  'set a timer for 5 minutes': 'Start a timer for 5 minutes',
  '5-minute timer': 'Start a timer for 5 minutes',
  'five-minute timer': 'Start a timer for 5 minutes',
  'add a 3 minute timer': 'Start a timer for 3 minutes',
  'timer 10m': 'Start a timer for 10 minutes',
  'timer 10': 'Start a timer for 10 minutes',
  'countdown 90 seconds': 'Start a timer for 1 minute 30 seconds',
  'timer for half an hour': 'Start a timer for 30 minutes',
  'timer for an hour and a half': 'Start a timer for 1 hour 30 minutes',
  'timer for 1 hour and 15 minutes': 'Start a timer for 1 hour 15 minutes',
  'timer for two and a half minutes': 'Start a timer for 2 minutes 30 seconds',
  'timer 2.5 minutes': 'Start a timer for 2 minutes 30 seconds',
  'add 5 minutes to the timer': 'Add 5 minutes to the timer',
  'pause': 'Pause the timer',
  'pause timer': 'Pause the timer',
  'resume timer': 'Resume the timer',
  'stop the timer': 'Stop the timer',
  'lock': 'Lock the selection',
  'lock this sticky note': 'Lock the selection',
  'lock the sticky notes': 'Lock all sticky notes',
  'lock the board': 'Lock everything',
  'lock all': 'Lock everything',
  'unlock everything': 'Unlock everything',
  'duplicate': 'Duplicate the selection',
  'duplicate the board': 'Duplicate board',
  'duplicate board': 'Duplicate board',
  'clone this board': 'Duplicate board',
  'rename the board': 'Rename board',
  'freeze the board': 'Lock everything',
  'add 5 more minutes to the timer': 'Add 5 minutes to the timer',
  'gather everyone': 'Summon participants here',
  'share the board': 'Share',
  'kanban': 'Kanban view',
  'minimap': 'Show the overview',
  'keyboard shortcuts': 'Keyboard shortcuts',
  // Les mots français trouvent encore.
  'ajouter 10 post-it': 'Add 10 sticky notes',
  'minuteur 5 minutes': 'Start a timer for 5 minutes',
  'verrouiller la sélection': 'Lock the selection',
  'carte mentale': 'Create a mind map',
};

test('une demande en anglais trouve d’abord sa commande et son nombre, et le français répond encore', () => {
  const wrong = Object.entries(expected).map(([query, label]) => [query, findActions(items, query)[0]?.label, label]).filter(([, found, label]) => found !== label);
  assert.deepEqual(wrong, []);
});

test('les nombres anglais de 1 à 100 se lisent en lettres', () => {
  const units = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const written = number => number === 100 ? 'one hundred' : number < 20 ? units[number] : [tens[Math.floor(number / 10)], units[number % 10]].filter(Boolean).join('-');
  for (let number = 2; number <= 100; number++) assert.equal(findActions(items, `add ${written(number)} sticky notes`)[0]?.label, `Add ${number} sticky notes`, written(number));
});

test('un nombre anglais qui ne convient pas est refusé, et une demande sans commande ne trouve rien', () => {
  for (const query of ['add 0 sticky notes', 'add 101 sticky notes', 'two hundred sticky notes', '1,000 sticky notes', 'add 2.5 sticky notes']) {
    const [found, ...others] = findActions(items, query);
    assert.deepEqual([found?.unavailable, others], ['Choose a whole number from 1 to 100.', []], query);
  }
  for (const query of ['timer 0', 'timer 3 hours']) assert.equal(findActions(items, query)[0]?.unavailable, 'Choose a duration from 1 second to 2 hours.', query);
  for (const query of ['pizza', 'add 5 pizzas', '3 minutes 4 sticky notes']) assert.deepEqual(findActions(items, query), [], query);
});

test('le compte rendu suit le nombre', () => {
  assert.deepEqual([createdNotice('sticky', 1), createdNotice('frame', 3)], ['1 sticky note added.', '3 areas added.']);
});

test('une phrase affichée retrouve sa phrase française', () => {
  assert.deepEqual(frenchSources(t('Tout afficher')), ['Tout afficher']);
  assert.ok(frenchSources(t('Grouper')).includes('Grouper'));
  assert.ok(frenchSources(t('Panneau {label}', { label: t('Texte') })).includes('Panneau Texte'));
  assert.deepEqual(frenchSources('Rien de connu'), []);
});

test('les actions récentes survivent au changement de langue, celles retenues avant aussi', async context => {
  const kept = new Map();
  globalThis.window = { localStorage: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) } };
  context.after(() => { delete globalThis.window; });
  // Ce qu’une version sans langues a enregistré.
  const before = ['Panneau Texte', 'Grouper', 'Tableau', 'Tout afficher', 'Verrouiller la sélection'];
  kept.set('canevif.actions:ana', JSON.stringify([{ label: 'Ajouter des post-it', amount: 25 }, ...before.map(label => ({ label }))]));
  const labels = () => recentActions(items, 'ana').map(({ label }) => label);
  assert.deepEqual(labels(), ['Add 25 sticky notes', 'Text panel', 'Group', 'Table', 'Show everything', 'Lock the selection']);
  // Relancée en anglais : elle passe devant sans se répéter.
  rememberAction(recentActions(items, 'ana')[2], 'ana');
  assert.deepEqual(labels(), ['Group', 'Add 25 sticky notes', 'Text panel', 'Table', 'Show everything', 'Lock the selection']);
  // Un libellé encore français en anglais se retrouve quand il sera traduit.
  const later = { icon: 'more', group: 'Ranger', label: 'Libellé en attente', action: nothing };
  rememberAction({ item: later, label: later.label }, 'bob');
  assert.deepEqual(JSON.parse(kept.get('canevif.actions:bob'))[0].names, ['Libellé en attente']);
  french();
  try {
    const boardActions = await import('../../src/actions/board-actions.ts?fr');
    const recent = await import('../../src/actions/recent-actions.ts?fr');
    const inFrench = [...boardActions.createManyActions(kinds, nothing), ...boardActions.lockActions({ selection: some, run: nothing }), ...plain('Ouvrir', ['Groupe', ...before.slice(0, 4)])];
    assert.deepEqual(recent.recentActions(inFrench, 'ana').map(({ label }) => label), ['Grouper', 'Ajouter 25 post-it', 'Panneau Texte', 'Tableau', 'Tout afficher', 'Verrouiller la sélection']);
  } finally { english(); }
});

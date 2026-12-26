import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const { describeObject, describeSelection, readWhole, spokenColor } = await import('../../src/keyboard/describe-object.ts');
const { nextKind, walkTo } = await import('../../src/keyboard/kind-walk.ts');

let made = 0;
const object = (type, fields = {}) => ({ id: `o${made++}`, type, x: 0, y: 0, w: 160, h: 160, ...fields });

test('a color is said with the nearest name of the palette', () => {
  assert.equal(spokenColor('#fff1a5'), 'jaune');
  assert.equal(spokenColor('#FFF1A8'), 'jaune');
  assert.equal(spokenColor('#010203'), 'noir');
  assert.equal(spokenColor('#000'), 'noir');
  assert.equal(spokenColor('#00000000'), undefined);
  assert.equal(spokenColor('transparent'), undefined);
  assert.equal(spokenColor(undefined), undefined);
});

test('a note says its type, its color, its text, its position and its place in the walk', () => {
  const note = object('sticky', { x: 119.6, y: -40, color: '#fff1a5' });
  assert.equal(describeObject(note, { type: 'Post-it', label: ' Une\n idée ', rank: { at: 3, of: 12 } }), 'Post-it, couleur jaune. Une idée. Position 120, -40. 3 sur 12.');
  assert.equal(describeObject({ ...note, fill: '#2f66e8', locked: true }, { type: 'Post-it' }), 'Post-it, couleur bleu roi. Sans texte. Position 120, -40. Verrouillé.');
  assert.equal(describeObject(note, { type: 'Post-it', label: 'On y va ?' }), 'Post-it, couleur jaune. On y va ? Position 120, -40.');
  const long = describeObject(note, { type: 'Post-it', label: 'mot '.repeat(60) });
  assert.match(long, /^Post-it, couleur jaune\. (?:mot ){29}mot… Position/u);
});

test('a frame says its title and what it holds; other kinds say only what they have', () => {
  const frame = object('frame', { x: 10, y: 20, fill: '#ffffff' });
  const contents = [object('sticky'), object('text'), object('sticky')];
  assert.equal(describeObject(frame, { type: 'Zone', label: 'Idées', contents }), 'Zone, couleur blanc. Idées. Contient 3 objets : Post-it (2) et Textes (1). Position 10, 20.');
  assert.equal(describeObject(frame, { type: 'Zone', contents: [contents[0]] }), 'Zone, couleur blanc. Sans titre. Contient 1 objet : Post-it (1). Position 10, 20.');
  assert.equal(describeObject(frame, { type: 'Zone', label: 'Idées', contents: [] }), 'Zone, couleur blanc. Idées. Vide. Position 10, 20.');
  assert.equal(describeObject(object('image'), { type: 'Image' }), 'Image. Sans description. Position 0, 0.');
  assert.equal(describeObject(object('arrow', { stroke: '#d9413b' }), { type: 'Flèche' }), 'Flèche, couleur rouge. Position 0, 0.');
  assert.equal(describeObject(object('rect', { fill: 'transparent', stroke: '#2f9e5b' }), { type: 'Rectangle' }), 'Rectangle, contour vert. Sans texte. Position 0, 0.');
});

test('a table says its size and reads its cells; several objects are counted by kind', () => {
  const table = object('table', { text: serializeTableText([['Nom', ''], ['Lou', 'Paris']]) });
  assert.equal(describeObject(table, { type: 'Tableau' }), 'Tableau. 2 lignes, 2 colonnes. Position 0, 0.');
  assert.equal(readWhole(table, 'Tableau'), 'Tableau. Nom, vide ; Lou, Paris');
  assert.equal(readWhole(object('sticky'), 'Post-it', ' Une\n idée '), 'Post-it. Une idée');
  assert.equal(readWhole(object('sticky'), 'Post-it'), 'Post-it. Sans texte.');
  assert.equal(describeSelection([object('sticky'), object('text'), object('sticky')]), '3 objets sélectionnés : Post-it (2) et Textes (1).');
});

test('the whole text of a document or a chart is read, not only its title', () => {
  const report = object('document', { text: encodeBoardDocument({ title: 'Compte rendu', blocks: [{ id: 'a', kind: 'paragraph', text: 'Première suite' }, { id: 'b', kind: 'paragraph', text: 'Seconde suite' }] }) });
  assert.match(readWhole(report, 'Document', 'Compte rendu'), /^Document\. Compte rendu ;.*Première suite ;.*Seconde suite$/u);
  const chart = object('chart', { text: encodeBoardChart({ kind: 'bar', title: 'Mesure', series: 'Série', unit: 'km', rows: [{ label: 'A', value: 1.5 }] }) });
  assert.equal(readWhole(chart, 'Graphique', 'Mesure'), 'Graphique. Mesure ; Série ; A : 1,5 km');
});

test('the type choice goes round the kinds of the board, all objects included', () => {
  const objects = [object('rect'), object('sticky'), object('ellipse'), object('sticky')];
  const first = nextKind(objects, undefined, false);
  assert.deepEqual(first, { kind: 'sticky', label: 'Post-it', count: 2 });
  assert.deepEqual(nextKind(objects, 'sticky', false), { kind: 'shape', label: 'Formes', count: 2 });
  assert.equal(nextKind(objects, 'shape', false), undefined);
  assert.equal(nextKind(objects, 'sticky', true), undefined);
  assert.equal(nextKind(objects, undefined, true).kind, 'shape');
  // Un type disparu du tableau ne bloque pas le tour.
  assert.equal(nextKind(objects, 'pen', false).kind, 'sticky');
  assert.equal(nextKind([], undefined, false), undefined);
});

test('each step goes to the next object kept, from the one selected, and wraps', () => {
  const [square, one, circle, two] = [object('rect'), object('sticky'), object('ellipse'), object('sticky')];
  const objects = [square, one, circle, two];
  const reach = (from, step, kind) => { const found = walkTo(objects, from, step, kind); return found && [objects.indexOf(found.object), found.rank.at, found.rank.of]; };
  assert.deepEqual(reach(-1, 'next'), [0, 1, 4]);
  assert.deepEqual(reach(-1, 'previous'), [3, 4, 4]);
  assert.deepEqual(reach(3, 'next'), [0, 1, 4]);
  assert.deepEqual(reach(0, 'previous'), [3, 4, 4]);
  assert.deepEqual(reach(2, 'first'), [0, 1, 4]);
  assert.deepEqual(reach(2, 'last'), [3, 4, 4]);
  // Depuis une forme, le parcours des post-it reprend au plus proche dans l’ordre de lecture.
  assert.deepEqual(reach(2, 'next', 'sticky'), [3, 2, 2]);
  assert.deepEqual(reach(2, 'previous', 'sticky'), [1, 1, 2]);
  assert.deepEqual(reach(3, 'next', 'sticky'), [1, 1, 2]);
  assert.deepEqual(reach(2, 'last', 'shape'), [2, 2, 2]);
  assert.equal(reach(0, 'next', 'pen'), undefined);
  assert.equal(walkTo([], -1, 'next'), undefined);
});

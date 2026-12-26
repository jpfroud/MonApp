import assert from 'node:assert/strict';
import { test } from 'node:test';
import { features } from '../../server/ai/features.mjs';
import { code, fixture, note } from './ai-board.mjs';
import { contentsOf } from './fake-llm.mjs';

const read = (feature, value, items = [], options = {}) => features[feature].read(typeof value === 'string' ? value : JSON.stringify(value), items, features[feature].options(options));
const node = (id, text, parent) => ({ id, type: 'rect', shape: 'rounded-rectangle', text, mindMapParentId: parent, x: 0, y: 0, w: 176, h: 56 });

test('une création n’envoie que la demande écrite, et ne touche pas au tableau', async t => {
  const f = await fixture(t, { objects: [note('a', 'Secret du tableau')], answer: () => '{"idees":["Un atelier","un atelier","<b>Un</b> repas","  ","Voir https://piege.example"]}' });
  const { result } = await f.ask(f.editor, 'ideas', [], { prompt: 'Fêter la fin du projet', options: { count: 5 } });
  assert.deepEqual(result, { ideas: ['Un atelier', 'Un repas', 'Voir piege.example'] });
  const sent = JSON.stringify(f.llm.calls[0].body);
  assert.match(sent, /Fêter la fin du projet/u);
  assert.match(sent, /Propose 5 idées/u);
  assert.doesNotMatch(sent, /Secret|owner|editor/u);
  assert.equal((await f.ok(f.editor, f.at)).objects.length, 1);
  assert.doesNotMatch(JSON.stringify(f.logs), /Fêter|atelier/u);
  assert.equal(f.logs[0].objects, 0);
});

test('une création demande un texte, sans objet joint, et les mêmes droits que le reste', async t => {
  const f = await fixture(t, { objects: [note('a', 'Prix')], answer: () => '{"idees":["Une"]}' });
  for (const prompt of [undefined, '   ', 'x'.repeat(2001), 12]) assert.equal((await f.ask(f.editor, 'ideas', [], { prompt })).status, 400);
  assert.equal((await f.ask(f.editor, 'ideas', ['a'], { prompt: 'Des idées' })).status, 400);
  assert.equal((await f.ask(f.editor, 'summary', ['a'], { prompt: 'Des idées' })).status, 400);
  assert.equal((await f.ask(f.editor, 'ideas', [], { prompt: 'Des idées', options: { count: 500 } })).status, 400);
  assert.equal((await f.ask(f.reader, 'ideas', [], { prompt: 'Des idées' })).status, 403);
  await f.ok(f.owner, `${f.at}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(code(await f.ask(f.owner, 'ideas', [], { prompt: 'Des idées' })), '409 ai_private_round');
  assert.equal(f.llm.calls.length, 0);
});

test('prolonger une branche : le nœud, son chemin et ses enfants partent, rien d’autre', async t => {
  const f = await fixture(t, { objects: [node('r', 'Fête', null), node('m', 'Repas', 'r'), node('d', 'Dessert', 'm'), node('x', 'Musique', 'r'), node('v', '', 'r')],
    answer: () => '{"branches":["Entrée","dessert","Boissons"]}' });
  assert.deepEqual((await f.ask(f.editor, 'branch', ['m', 'r', 'd'])).result, { branches: ['Entrée', 'Boissons'] });
  const { body } = f.llm.calls[0];
  assert.deepEqual(contentsOf(body).map(({ texte }) => texte), ['Repas', 'Fête', 'Dessert']);
  assert.match(body.messages[1].content, /sous-nœuds actuels portent les numéros 3 /u);
  assert.doesNotMatch(JSON.stringify(body), /Musique/u);
  assert.equal(code(await f.ask(f.editor, 'branch', ['v', 'r'])), '422 ai_nothing_to_read');
});

test('carte mentale : une seule racine, aucun nœud perdu ni en boucle', () => {
  const entry = (n, parent, texte = `N${n}`) => ({ n, parent, texte });
  const { tree } = read('mindmap', { noeuds: [entry(1, 0), entry(3, 2), entry(2, 1), entry(4, 5), entry(5, 4), entry(6, 99), entry(6, 1), entry(7, 7), { n: 8 }] });
  assert.equal(tree.length, 7);
  assert.deepEqual(tree[0], { label: 'N1', parent: null, depth: 0 });
  tree.slice(1).forEach(({ parent, depth }, index) => { assert.ok(parent <= index); assert.equal(depth, tree[parent].depth + 1); });
  assert.equal(tree.find(({ label }) => label === 'N3').parent, tree.findIndex(({ label }) => label === 'N2'));
  const chain = read('mindmap', { noeuds: Array.from({ length: 60 }, (_, index) => entry(index + 1, index)) }).tree;
  assert.equal(chain.length, 40);
  assert.equal(Math.max(...chain.map(({ depth }) => depth)), 5);
  for (const broken of ['', '{"noeuds":[]}', '{"noeuds":"x"}', { noeuds: [entry(1, 0)] }]) assert.throws(() => read('mindmap', broken), /Unusable/u);
});

test('schéma et organigramme : liens inconnus, doublés ou sur soi écartés, nombre borné', () => {
  const formes = [{ n: 1, texte: 'Début', forme: 'debut' }, { n: 2, texte: 'Prêt ?', forme: 'decision' }, { n: 3, texte: '**Fin**', forme: 'constructor' }];
  const { diagram } = read('diagram', { formes, liens: [{ de: 1, vers: 2, texte: '' }, { de: 1, vers: 2 }, { de: 2, vers: 2 }, { de: 2, vers: 9 }, { de: 2, vers: 3, texte: 'Oui' }] });
  assert.deepEqual(diagram, { nodes: [{ id: 'f1', label: 'Début', shape: 'ellipse' }, { id: 'f2', label: 'Prêt ?', shape: 'diamond' }, { id: 'f3', label: 'Fin', shape: 'rect' }],
    edges: [{ from: 'f1', to: 'f2' }, { from: 'f2', to: 'f3', label: 'Oui' }] });
  const org = read('diagram', { formes, liens: [{ de: 1, vers: 2, texte: 'x' }] }, [], { kind: 'org' }).diagram;
  assert.deepEqual([org.nodes[0].shape, org.edges], ['rounded', [{ from: 'f1', to: 'f2' }]]);
  const many = Array.from({ length: 90 }, (_, index) => ({ n: index, texte: `F${index}` }));
  const large = read('diagram', { formes: many, liens: many.flatMap(({ n }) => [{ de: n, vers: n + 1 }, { de: n, vers: n + 2 }]) }).diagram;
  assert.deepEqual([large.nodes.length, large.edges.length], [40, 60]);
  assert.throws(() => read('diagram', { formes, liens: [] }), /Unusable/u);
});

test('tableau : lignes complétées, cellules bornées, aucun calcul glissé', () => {
  assert.deepEqual(read('grid', { colonnes: ['Tâche', 'Coût'], lignes: [['Salle', 120, 'en trop'], ['=1+1'], [], [null, {}]] }), { grid: [['Tâche', 'Coût'], ['Salle', '120'], ['1+1', '']] });
  const big = read('grid', { colonnes: Array(12).fill('C'), lignes: Array(50).fill(Array(12).fill('x'.repeat(900))) });
  assert.equal(big.cut, true);
  assert.ok(big.grid.length <= 21 && big.grid[0].length === 8 && big.grid.flat().every(cell => cell.length <= 200));
  for (const broken of [{ colonnes: ['A'] }, { colonnes: [], lignes: [['x']] }, { lignes: [['x']] }]) assert.throws(() => read('grid', broken), /Unusable/u);
});

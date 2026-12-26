import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCardDependency } from '../../src/card-dependencies.ts';
import { copyObjects, detachExternalLinks, readSelection, writeSelection } from '../../src/clipboard.ts';
import { frameContentSelection } from '../../src/frame-layout.ts';

const root = { id: 'root', type: 'frame', x: 10, y: 20, w: 400, h: 350, text: 'Zone principale' };
const nested = { ...root, id: 'nested', x: 30, y: 60, w: 180, h: 160, text: 'Sous-zone', frameParentId: root.id, locked: true };
const leaf = { id: 'leaf', type: 'sticky', x: 50, y: 70, w: 80, h: 50, text: 'Note', frameParentId: nested.id, groupId: 'group' };
const unrelated = { ...leaf, id: 'unrelated', frameParentId: null };

function transfer(entries = []) {
  const values = new Map(entries);
  return { setData: (type, content) => values.set(type, content), getData: type => values.get(type) ?? '' };
}

function clipboardText(objects) {
  return `Canevif/1\n${JSON.stringify(objects)}`;
}

test('clipboard expands explicit frame descendants in board order, including locked members', () => {
  const board = [leaf, unrelated, nested, root];
  assert.deepEqual(frameContentSelection(board, [root.id, leaf.id, 'removed']), [leaf, nested, root]);
  assert.deepEqual(frameContentSelection(board, [nested.id]), [leaf, nested]);
  assert.deepEqual(frameContentSelection(board, [unrelated.id]), [unrelated]);
  assert.deepEqual(frameContentSelection(board, []), []);
});

test('clipboard creates remapped frames, mind-map parents, and cards before their dependants', () => {
  const mindRoot = { id: 'mind-root', type: 'rect', x: 100, y: 104, w: 40, h: 20, text: 'Carte mentale',
    mindMapParentId: null, frameParentId: nested.id };
  const mindChild = { ...mindRoot, id: 'mind-child', x: 235, text: 'Branche', mindMapParentId: mindRoot.id, frameParentId: root.id };
  const sourceCard = { id: 'source-card', type: 'card', x: 90, y: 150, w: 30, h: 40, text: 'Source', frameParentId: nested.id };
  const targetCard = { ...sourceCard, id: 'target-card', x: 220, text: 'Destination', frameParentId: root.id };
  const dependency = { ...createCardDependency('dependency', sourceCard, targetCard), frameParentId: nested.id };
  const selection = [leaf, dependency, mindChild, targetCard, nested, sourceCard, mindRoot, root];
  const orderBefore = selection.map(object => object.id);
  const copies = copyObjects(selection, { x: 500, y: 400 });
  assert.deepEqual(selection.map(object => object.id), orderBefore);
  const position = new Map(copies.map((object, index) => [object.id, index]));
  const find = original => copies.find(copy => copy.text === original.text);
  const copyRoot = find(root);
  const copyNested = find(nested);
  const copyLeaf = find(leaf);
  const copyMindRoot = find(mindRoot);
  const copyMindChild = find(mindChild);
  const copySource = find(sourceCard);
  const copyTarget = find(targetCard);
  const copyDependency = copies.find(copy => copy.cardDependency);
  for (const object of copies) {
    assert.ok(!orderBefore.includes(object.id));
    assert.equal(object.locked, false);
    if (object.frameParentId) assert.ok(position.get(object.frameParentId) < position.get(object.id));
    if (object.mindMapParentId) assert.ok(position.get(object.mindMapParentId) < position.get(object.id));
  }
  assert.equal(copyNested.frameParentId, copyRoot.id);
  assert.equal(copyLeaf.frameParentId, copyNested.id);
  assert.equal(copyMindChild.mindMapParentId, copyMindRoot.id);
  assert.equal(copyMindChild.frameParentId, copyRoot.id);
  assert.equal(copyMindRoot.frameParentId, copyNested.id);
  assert.equal(copyDependency.frameParentId, copyNested.id);
  assert.equal(copyDependency.fromId, copySource.id);
  assert.equal(copyDependency.toId, copyTarget.id);
  assert.ok(position.get(copyDependency.id) > Math.max(position.get(copySource.id), position.get(copyTarget.id)));
  assert.equal(copyLeaf.x - copyRoot.x, leaf.x - root.x);
  assert.equal(copyLeaf.y - copyNested.y, leaf.y - nested.y);
  assert.deepEqual([copyLeaf.w, copyNested.h], [leaf.w, nested.h]);
  assert.deepEqual([copyRoot.x + copyRoot.w / 2, copyRoot.y + copyRoot.h / 2], [500, 400]);
});

test('clipboard detaches stale external parents and preserves absent parent fields for legacy objects', () => {
  const byId = new Map([root, nested, leaf].map(object => [object.id, object]));
  const selection = detachExternalLinks([nested, leaf], id => byId.get(id));
  assert.equal(selection[0].frameParentId, null);
  assert.equal(selection[1].frameParentId, nested.id);
  assert.equal(nested.frameParentId, root.id);
  const external = transfer();
  writeSelection(external, [leaf, root]);
  const [copiedLeaf, copiedRoot] = readSelection(external, '');
  assert.equal(copiedLeaf.frameParentId, null);
  assert.ok(!Object.hasOwn(copiedRoot, 'frameParentId'));
  const [staleLeaf] = readSelection(transfer(), clipboardText([leaf]));
  assert.equal(staleLeaf.frameParentId, null);
  assert.equal(copyObjects([leaf])[0].frameParentId, null);
  assert.equal(readSelection(transfer(), 'Texte libre'), undefined);
});

test('clipboard rejects malformed internal frame graphs and dependency cycles before returning any copies', () => {
  const decode = objects => readSelection(transfer(), clipboardText(objects));
  assert.throws(() => decode([{ ...root, frameParentId: nested.id }, nested]), /dans son propre contenu/u);
  assert.throws(() => decode([{ ...leaf, frameParentId: unrelated.id }, unrelated]), /zone n’est plus présente/u);
  assert.throws(() => decode([root, root]), /identifiants en double/u);
  const tooDeep = Array.from({ length: 14 }, (_, index) => ({ ...root, id: `level-${index}`,
    frameParentId: index ? `level-${index - 1}` : null }));
  assert.throws(() => decode(tooDeep), /niveaux/u);

  const first = { ...leaf, type: 'card', id: 'card-a', frameParentId: root.id };
  const second = { ...first, id: 'card-b' };
  const forward = createCardDependency('a-to-b', first, second);
  const backward = createCardDependency('b-to-a', second, first);
  assert.throws(() => copyObjects(decode([forward, second, root, backward, first])), /cycle/u);
});

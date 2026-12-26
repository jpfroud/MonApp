import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';

const features = ['richText', 'richTextLists', 'richTextLinks', 'richCopy'];
const bold = basis => ({ version: 1, label: { basis, runs: [{ start: 0, end: 4, bold: true }] } });
const still = ({ gridArea, ...object }) => object;
const bringBack = ({ gridArea, ...object }) => ({ kind: 'create', object, ...(gridArea && { gridOrder: gridArea.noteIds }) });
const formatsOf = formatted => formatted.map(id => ({ objectId: id, format: bold(`Idée ${id}`) }));

/** Une grille dont certains post-it sont en gras ; les objets se donnent dans l’ordre du retour, la zone avant ses post-it. */
async function formattedGrid(t, count, formatted, options) {
  const f = await gridBoard(t, ids(count).map(id => sticky(id)), options);
  const author = await f.open(f.owner, features);
  for (const id of formatted) {
    const op = { id: randomUUID(), kind: 'update', objectId: id, observedRevision: (await f.read()).revision, expectedText: `Idée ${id}`,
      expectedTextFormat: null, patch: {}, textFormat: bold(`Idée ${id}`) };
    author.send({ type: 'op-rich-text', draftScope: author.snapshot.draftScope, op });
    const reply = await author.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.type, 'op', JSON.stringify(reply));
  }
  const remove = async (order, { byId, revision }, styles = formatted) => author.batch(order.toReversed().map(objectId => ({ kind: 'delete', objectId })),
    'op-batch-delete-rich-text', { expectedScene: { observedRevision: revision, objects: order.map(id => still(byId.get(id))),
      textFormats: formatsOf(styles), requireRecovery: true } });
  const restore = (order, { byId }, removed) => {
    const revisions = new Map(removed.command.operations.map(({ objectId, id }) => [objectId, author.applied.find(({ op }) => op.id === id)?.revision]));
    return author.batch(order.map(id => bringBack(byId.get(id))), 'op-batch-create-rich-text', { textFormats: formatsOf(formatted),
      expectedDeletions: order.toReversed().map(id => ({ objectId: id, revision: revisions.get(id) })) });
  };
  const formats = async () => {
    const { data } = await f.call(f.owner, `${f.path}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' });
    return data.textFormats.map(({ objectId, format }) => [objectId, format]);
  };
  return { ...f, author, remove, restore, formats };
}

test('a grid with formatted, commented and linked notes leaves and comes back exactly, twice', { timeout: 20_000 }, async t => {
  const link = { id: 'lien', type: 'connector', x: 0, y: 0, w: 100, h: 20, fromId: 'n2', toId: 'dehors' };
  const f = await formattedGrid(t, 12, ['n1', 'n5'], { others: [sticky('dehors', { x: -500 }), link] });
  assert.equal((await f.call(f.owner, `${f.path}/comments`, 'POST', { text: 'À revoir', objectId: 'n3' })).status, 201);
  const order = ['grille', ...ids(12)];
  for (let round = 0; round < 2; round += 1) {
    const before = await f.read();
    const styled = await f.formats();
    assert.deepEqual(styled.map(([id]) => id), ['n1', 'n5']);
    const removed = await f.remove(order, before);
    assert.equal(removed.code, undefined, removed.message);
    assert.deepEqual((await f.read()).objects.filter(({ id }) => order.includes(id)), []);
    const restored = await f.restore(order, before, removed);
    assert.equal(restored.code, undefined, restored.message);
    const after = await f.read();
    for (const id of order) assert.deepEqual(after.byId.get(id), before.byId.get(id));
    assert.deepEqual(await f.formats(), styled);
    await f.expectOrder(ids(12));
    assert.deepEqual(after.comments.map(({ objectId }) => objectId), ['n3']);
  }
});

test('an area leaves with a formatted grid laid in it, then both come back', { timeout: 20_000 }, async t => {
  const zone = { id: 'zone', type: 'frame', text: 'Autour', x: -600, y: -600, w: 2400, h: 2400 };
  const f = await formattedGrid(t, 3, ['n2'], { others: [zone, sticky('dedans', { x: -500, y: -500, frameParentId: 'zone' })] });
  const order = ['zone', 'dedans', 'grille', ...ids(3)];
  const before = await f.read();
  const removed = await f.remove(order, before);
  assert.equal(removed.code, undefined, removed.message);
  assert.equal((await f.read()).objects.length, 0);
  const restored = await f.restore(order, before, removed);
  assert.equal(restored.code, undefined, restored.message);
  assert.deepEqual((await f.read()).byId, before.byId);
});

test('a grid tidied since still leaves, but not with a note its author never saw', { timeout: 20_000 }, async t => {
  const f = await formattedGrid(t, 6, ['n1']);
  const colleague = await f.open(f.editor);
  const seen = await f.read();
  assert.equal((await colleague.operate({ kind: 'create', object: sticky('neuf', { frameParentId: 'grille' }), gridPlace: place(null, 0) })).code, undefined);
  assert.equal((await f.remove(['grille', ...ids(6)], seen)).code, 'frame_has_children');
  await f.expectOrder(['neuf', ...ids(6)]);
  // Parti de lui-même, il a laissé la grille se ranger : l’ancienne vue suffit de nouveau.
  assert.equal((await colleague.operate({ kind: 'delete', objectId: 'neuf' })).code, undefined);
  assert.equal((await f.remove(['grille', ...ids(6)], seen, [])).code, 'rich_text_changed');
  assert.equal((await f.remove(['grille', ...ids(6)], seen)).code, undefined);
  assert.equal((await f.read()).objects.length, 0);
});

test('styles its author never saw come back too, with one note or with the whole grid', { timeout: 20_000 }, async t => {
  // Quelqu’un met deux post-it en gras juste avant une suppression faite sans le savoir.
  const f = await formattedGrid(t, 4, ['n2', 'n3']);
  const viewer = await f.open(f.editor, features);
  const before = await f.read();
  const styled = await f.formats();
  const received = async revision => {
    await viewer.next(message => message.revision === revision || message.operations?.some(entry => entry.revision === revision));
    return new Map(viewer.applied.flatMap(({ op, textFormat }) => textFormat ? [[op.object.id, textFormat]] : []));
  };

  assert.equal((await f.author.operate({ kind: 'delete', objectId: 'n2' })).code, undefined);
  assert.deepEqual((await f.formats()).map(([id]) => id), ['n3']);
  assert.equal((await f.author.operate({ ...bringBack(before.byId.get('n2')), gridPlace: place('n1', 1) })).code, undefined);
  await f.expectOrder(ids(4));
  assert.deepEqual(await f.formats(), styled);
  assert.deepEqual([...await received((await f.read()).revision)], [['n2', bold('Idée n2')]]);

  assert.equal((await f.author.batch([...ids(4), 'grille'].map(objectId => ({ kind: 'delete', objectId })))).code, undefined);
  assert.equal((await f.read()).objects.length, 0);
  const restored = await f.author.batch(['grille', ...ids(4)].map(id => bringBack(before.byId.get(id))));
  assert.equal(restored.code, undefined, restored.message);
  assert.deepEqual((await f.read()).byId, before.byId);
  assert.deepEqual(await f.formats(), styled);
  assert.deepEqual([...await received((await f.read()).revision)].map(([id]) => id), ['n2', 'n3']);
});

test('an order is accepted only for a grid that comes back', { timeout: 20_000 }, async t => {
  const f = await formattedGrid(t, 2, ['n1']);
  const { byId, revision } = await f.read();
  const copy = await f.author.batch([bringBack({ ...byId.get('grille'), id: 'copie' })], 'op-batch-create-rich-text', { textFormats: [] });
  assert.equal(copy.code, 'invalid_request');
  assert.equal((await f.read()).revision, revision);
});

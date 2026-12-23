import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { at, commentedBoard as fixture, placeOf } from './comment-support.mjs';
import { gridBoard, sticky } from './grid-board-support.mjs';
import { layoutCommentPins } from '../../src/board-panels/comment-pin-layout.ts';

/** Où la page dessine la pointe de la pastille d’un objet, à 100 %, loin des bords de la vue. */
function pinTip({ x, y, w: width, h: height }) {
  const [size, margin] = [36, 1000];
  const box = { x: x + margin, y: y + margin, width, height };
  const spot = layoutCommentPins([{ id: 'fil', box }], { width: 4000, height: 4000, size, spacing: 24, obstacles: [] }).get('fil');
  return at(spot.x - margin, spot.y + size - margin);
}

const zone = { type: 'frame', x: 900, y: 0, w: 300, h: 200, text: 'Zone' };
const note = (fields = {}) => ({ id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 180, h: 180, text: 'À commenter', color: '#fff2ad', ...fields });

test('supprimer un objet laisse ses fils à sa place, et annuler les rattache', { timeout: 20_000 }, async t => {
  const object = note();
  const f = await fixture(t, [object, note({ x: 400 })]);
  const root = await f.post(f.member, 'Premier fil', { objectId: object.id });
  const reply = await f.post(f.owner, 'Réponse', { parentId: root.id });
  const resolved = await f.post(f.owner, 'Fil résolu', { objectId: object.id });
  assert.equal((await f.change(f.owner, resolved, { resolved: true })).status, 200);
  const elsewhere = await f.post(f.owner, 'Sans objet');
  f.reader.seen.length = 0;

  const before = await f.comments();
  await f.remove(object.id);
  const left = await f.comments();
  for (const { id } of [root, reply, resolved]) {
    assert.deepEqual(placeOf(left.get(id)), at(208, 108), 'la pastille ne bouge pas');
    assert.equal(left.get(id).version, before.get(id).version + 1);
  }
  assert.deepEqual(pinTip(object), at(208, 108));
  assert.equal(left.get(resolved.id).resolved, true);
  assert.deepEqual(left.get(elsewhere.id), before.get(elsewhere.id));
  assert.deepEqual(f.reader.seen.map(({ type, comment }) => comment?.id ?? type).sort(), [root.id, reply.id, resolved.id, 'op'].sort());
  assert.deepEqual(f.reader.seen.find(({ comment }) => comment?.id === root.id).comment, left.get(root.id));
  assert.doesNotMatch(JSON.stringify([...left.values()]), /canvas-point/u);

  const late = await f.post(f.member, 'Réponse après la suppression', { parentId: root.id });
  assert.deepEqual(placeOf(late), at(208, 108));

  await f.restore(object);
  const back = await f.comments();
  for (const { id } of [root, reply, resolved, late]) assert.deepEqual(placeOf(back.get(id)), { objectId: object.id });
  assert.equal(back.get(root.id).version, left.get(root.id).version + 1);
  assert.deepEqual(back.get(elsewhere.id), before.get(elsewhere.id));
});

test('une réponse qui rappelle la place d’un fil détaché le rejoint, et revient avec l’objet', { timeout: 20_000 }, async t => {
  const object = note();
  const f = await fixture(t, [object]);
  const thread = await f.post(f.owner, 'À revoir', { objectId: object.id });
  await f.remove(object.id);
  const { position } = (await f.comments()).get(thread.id);
  const answer = await f.post(f.member, 'C’est vu', { parentId: thread.id, position });
  assert.deepEqual(placeOf(answer), { objectId: null, position });
  const elsewhere = { text: 'Ailleurs', parentId: thread.id, position: { x: position.x + 1, y: position.y } };
  assert.equal((await f.call(f.member, `${f.path}/comments`, 'POST', elsewhere)).status, 400);
  await f.restore(object);
  const back = await f.comments();
  for (const { id } of [thread, answer]) assert.deepEqual(placeOf(back.get(id)), { objectId: object.id });
});

test('un fil déplacé après la suppression garde sa nouvelle place quand l’objet revient', { timeout: 20_000 }, async t => {
  const object = note(), other = note({ id: `${object.id}:${'a'.repeat(8)}`, x: 400 });
  const f = await fixture(t, [object, other]);
  const [moved, kept, neighbour] = [await f.post(f.owner, 'Déplacé', { objectId: object.id }), await f.post(f.owner, 'Resté', { objectId: object.id }),
    await f.post(f.owner, 'Voisin', { objectId: other.id })];
  await f.remove(object.id);
  await f.remove(other.id);
  const { version } = (await f.comments()).get(moved.id);
  assert.equal((await f.change(f.owner, moved, { place: { position: { x: -30, y: 900 } }, expectedVersion: version })).status, 200);
  await f.restore(object);
  const comments = await f.comments();
  assert.deepEqual(placeOf(comments.get(moved.id)), at(-30, 900));
  assert.deepEqual(placeOf(comments.get(kept.id)), { objectId: object.id });
  assert.deepEqual(placeOf(comments.get(neighbour.id)), at(568, 108), 'un identifiant plus long n’est pas confondu');
});

test('la place suit la rotation, reste dans un petit objet, et une ligne garde son milieu', { timeout: 20_000 }, async t => {
  const turned = { ...note({ x: 0, y: 0, w: 200, h: 100 }), rotation: 90, rotationActive: true };
  const line = { id: randomUUID(), type: 'arrow', x: 300, y: 300, w: 200, h: 80 };
  const small = note({ x: 600, y: 600, w: 30, h: 24 });
  const f = await fixture(t, [small, line]);
  await f.restore(turned);
  const [onTurned, onSmall, onLine] = [await f.post(f.owner, 'Tourné', { objectId: turned.id }), await f.post(f.owner, 'Petit', { objectId: small.id }),
    await f.post(f.owner, 'Ligne', { objectId: line.id })];
  for (const { id } of [turned, small, line]) await f.remove(id);
  const comments = await f.comments();
  assert.deepEqual(placeOf(comments.get(onTurned.id)), at(138, -2));
  assert.deepEqual(placeOf(comments.get(onTurned.id)), pinTip({ x: 50, y: -50, w: 100, h: 200 }));
  assert.deepEqual(placeOf(comments.get(onSmall.id)), at(620, 624));
  assert.deepEqual(placeOf(comments.get(onLine.id)), at(400, 340));
});

test('un connecteur garde son fil entre les objets qu’il relie, même déplacés depuis', { timeout: 20_000 }, async t => {
  const [from, to] = [note({ x: 0, y: 0, w: 100, h: 100 }), note({ x: 400, y: 0, w: 100, h: 100 })];
  const connector = { id: randomUUID(), type: 'connector', x: 50, y: 50, w: 400, h: 0, fromId: from.id, toId: to.id };
  const f = await fixture(t, [from, to, connector]);
  const thread = await f.post(f.owner, 'Sur le lien', { objectId: connector.id });
  assert.equal((await f.operation({ kind: 'update', objectId: to.id, patch: { x: 400, y: 600 } })).type, 'op');
  await f.remove(connector.id);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), at(250, 350));
  await f.restore(connector);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), { objectId: connector.id });

  // L’objet relié part le premier : la ligne se dessine alors avec sa propre extrémité.
  await f.remove(to.id);
  await f.remove(connector.id);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), at(250, 50));
});

test('aux limites du tableau, le fil reste dedans et la suppression passe', { timeout: 20_000 }, async t => {
  const object = note({ x: 1e8, y: -1e8, w: 100, h: 100 });
  const f = await fixture(t, [object]);
  const thread = await f.post(f.owner, 'Tout au bord', { objectId: object.id });
  await f.remove(object.id);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), at(1e8, -1e8 + 48));
  await f.restore(object);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), { objectId: object.id });
});

test('une ligne supprimée dans le même lot que ses objets laisse son fil au milieu dessiné', { timeout: 20_000 }, async t => {
  const [from, to, area] = [note({ x: 0, y: 0, w: 100, h: 100 }), note({ x: 400, y: 0, w: 100, h: 100 }), { ...zone, id: randomUUID() }];
  const connector = { id: randomUUID(), type: 'connector', x: 50, y: 50, w: 400, h: 0, fromId: from.id, toId: to.id };
  const f = await fixture(t, [from, to, connector, area]);
  const thread = await f.post(f.owner, 'Sur le lien', { objectId: connector.id });
  assert.equal((await f.operation({ kind: 'update', objectId: to.id, patch: { x: 400, y: 600 } })).type, 'op');
  assert.equal((await f.batch([from, to, connector, area].map(({ id }) => ({ kind: 'delete', objectId: id })))).type, 'op');
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), at(250, 350));
});

test('un lot refusé en cours de route rend les fils à leurs objets, sans rien annoncer', { timeout: 20_000 }, async t => {
  const area = { ...zone, id: randomUUID() };
  const f = await fixture(t, [area]);
  const thread = await f.post(f.owner, 'Reste attaché', { objectId: area.id });
  await f.reader.live.next(message => message.type === 'comment' && message.comment.id === thread.id);
  f.reader.seen.length = 0;
  // La zone part d’abord, puis le second objet manque : tout le lot revient.
  const refused = await f.batch([area.id, randomUUID()].map(objectId => ({ kind: 'delete', objectId })));
  assert.deepEqual([refused.type, refused.code], ['batch-error', 'object_not_found']);
  assert.deepEqual((await f.comments()).get(thread.id), thread);
  await f.post(f.owner, 'Repère de fin');
  await f.reader.live.next(message => message.type === 'comment' && message.comment.text === 'Repère de fin');
  assert.deepEqual(f.reader.seen.map(({ comment }) => comment?.text), ['Repère de fin']);
  await f.remove(area.id);
  assert.deepEqual(placeOf((await f.comments()).get(thread.id)), at(1188, 48));
});

test('un post-it commenté que sa grille refuse de reprendre garde son fil à sa place, sans rien annoncer', { timeout: 20_000 }, async t => {
  const { owner, call, path, open, organize } = await gridBoard(t, [sticky('n1'), sticky('n2')]);
  const post = async (text, fields) => assert.equal((await call(owner, `${path}/comments`, 'POST', { text, ...fields })).status, 201);
  const comments = async () => (await call(owner, path)).data.comments;
  // La grille finit au bord du tableau : elle n’a plus la place d’une seconde ligne.
  const moved = await organize(owner, { x: 300, y: 1e8 - 120, w: 130, text: 'Grille' }, ['n1'], [{ id: 'n2', x: 0, y: 0, parentId: null }]);
  assert.equal(moved.status, 200, moved.data?.code);
  await post('Sur le post-it', { objectId: 'n2' });
  const author = await open(owner);
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n2' })).type, 'op');
  await author.next(message => message.type === 'comment' && message.comment.position);
  const left = await comments();
  const announced = [];
  author.socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.type === 'comment') announced.push(message.comment.text);
  });
  assert.equal((await author.operate({ kind: 'create', object: sticky('n2', { frameParentId: 'grille' }) })).code, 'grid_area_too_large');
  assert.deepEqual(await comments(), left);
  await post('Repère de fin');
  await author.next(message => message.type === 'comment' && message.comment.text === 'Repère de fin');
  assert.deepEqual(announced, ['Repère de fin']);
  assert.equal((await author.operate({ kind: 'create', object: sticky('n2') })).type, 'op');
  assert.equal((await comments()).find(({ text }) => text === 'Sur le post-it').objectId, 'n2');
});

test('une suppression refusée ne déplace ni n’annonce aucun fil', { timeout: 20_000 }, async t => {
  const object = note();
  const f = await fixture(t, [object]);
  const root = await f.post(f.owner, 'Reste attaché', { objectId: object.id });
  f.reader.seen.length = 0;
  const db = new DatabaseSync(f.database.path);
  try {
    db.exec(`CREATE TRIGGER refuse_deletion BEFORE INSERT ON board_operations WHEN json_extract(NEW.payload, '$.kind') = 'delete'
      BEGIN SELECT RAISE(ABORT, 'refus de recette'); END`);
    assert.notEqual((await f.operation({ kind: 'delete', objectId: object.id })).type, 'op');
    db.exec('DROP TRIGGER refuse_deletion');
  } finally { db.close(); }
  const comments = await f.comments();
  assert.deepEqual(comments.get(root.id), root);
  await f.post(f.owner, 'Repère de fin');
  await f.reader.live.next(message => message.type === 'comment' && message.comment.text === 'Repère de fin');
  assert.deepEqual(f.reader.seen.map(({ comment }) => comment?.text), ['Repère de fin']);
});

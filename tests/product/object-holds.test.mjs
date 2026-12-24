import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { missingRelease, startRelease } from './previous-release.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const at = (type, index, fields) => ({ id: randomUUID(), type, x: index * 400, y: 0, w: 200, h: 120, ...fields });
const everyType = () => [
  at('rect', 0, { text: 'Consigne' }), at('image', 1, { url: pixel }), at('frame', 2, { text: 'Zone' }), at('line', 3), at('arrow', 4),
  at('pen', 5, { points: [{ x: 0, y: 0 }, { x: 40, y: 20 }] }), at('card', 6, { text: 'Tâche' }), at('connector', 7),
  at('table', 8, { text: `monapp-table/1\n${JSON.stringify([['Quoi', 'Qui'], ['Salle', 'Luc']])}` }), at('document', 9, { text: encodeBoardDocument({ title: 'Compte rendu', blocks: [{ id: 'a', kind: 'paragraph', text: 'Suite' }] }) }),
  at('code', 10, { text: 'a = 1' }), at('sticky', 11, { text: 'Note' }),
];

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app?.close(); await database.close(); });
  const [owner, editor, other] = await Promise.all(['Inès', 'Maël', 'Zoé'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id, ...headers } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Atelier', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const path = `/api/boards/${imported.data.board.id}`;
  for (const user of [editor, other]) assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role: 'editor' })).status, 200);
  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie, [['account', user.id], ['facilitatorLockBatches', '1']]);
    await live.open;
    return { ...live, snapshot: await live.next(message => message.type === 'snapshot') };
  }
  const scene = async () => {
    const { data } = await call(owner, path);
    return { ...data, byId: new Map(data.objects.map(object => [object.id, object])) };
  };
  const f = { owner, editor, other, call, path, scene, open, database, boardId: imported.data.board.id,
    async start(run = startServer) { await app?.close(); app = undefined; app = await run(database.path); await f.reopen(); },
    async reopen() { [f.lead, f.member] = [await open(owner), await open(editor)]; },
    async op(live, fields) {
      const op = { id: randomUUID(), ...fields };
      live.send({ type: 'op', draftScope: live.snapshot.draftScope, op });
      return live.next(message => message.op?.id === op.id || message.opId === op.id);
    },
    async batch(live, type, operations, extra) {
      const id = randomUUID(), sent = operations.map(operation => ({ id: randomUUID(), ...operation }));
      live.send({ type, id, draftScope: live.snapshot.draftScope, operations: sent, ...extra });
      return live.next(message => message.id === id || (message.op?.id ?? message.opId) === sent.at(-1).id
        || message.operations?.some(entry => entry.op?.id === sent.at(-1).id));
    },
    state: (object, user = owner, live = f.lead) => call(user, `${path}/object-lock/${object.id}`, 'GET', undefined, { 'X-MonApp-Draft-Scope': live.snapshot.draftScope }),
    async change(object, mode, user = owner, live = f.lead) {
      const { data } = await f.state(object);
      return call(user, `${path}/object-lock/${object.id}`, 'PUT', { operationId: randomUUID(), draftScope: live.snapshot.draftScope,
        expectedGeneration: data.generation, expectedToken: data.token, mode });
    },
    async protect(targets) {
      for (const target of targets) {
        const placed = await f.change(target, 'facilitator');
        assert.ok(placed.status < 300, `${target.type} : ${JSON.stringify(placed.data)}`);
      }
    },
  };
  await f.reopen();
  return f;
}
const layout = ({ x, y, frameParentId }) => ({ x, y, parentId: frameParentId ?? null });
const shift = (object, dx = 30) => ({ kind: 'update', objectId: object.id, patch: { x: object.x + dx, y: object.y }, expectedFrameLayout: layout(object) });

test('tout type d’objet accepte le verrou d’animation, et aucun chemin d’un membre ne l’entame', { timeout: 60_000 }, async t => {
  const objects = everyType();
  const f = await fixture(t, objects);
  assert.equal(f.lead.snapshot.objectHolds, true);
  await f.protect(objects);
  const before = await f.scene();
  assert.ok(before.objects.every(({ locked }) => locked === true));
  assert.equal(before.objects.length, objects.length, 'aucune ligne interne ne paraît');
  for (const object of before.objects) {
    assert.equal((await f.state(object)).data.mode, 'facilitator', object.type);
    assert.deepEqual((await f.state(object, f.editor, f.member)).data, { ordinaryUnlockAllowed: false }, object.type);
    const attempts = [{ kind: 'update', objectId: object.id, patch: { locked: false } }, { kind: 'update', objectId: object.id, patch: { x: 1 } },
      { kind: 'update', objectId: object.id, patch: { layer: 9 } }, { kind: 'update', objectId: object.id, patch: { groupId: 'g' } }, { kind: 'delete', objectId: object.id },
      { kind: 'create', object }];
    // Même la personne qui anime passe par la commande prévue, jamais par une écriture ordinaire.
    for (const live of [f.member, f.lead]) for (const attempt of attempts) {
      assert.equal((await f.op(live, attempt)).code, 'object_locked', `${object.type} ${JSON.stringify(attempt).slice(0, 80)}`);
    }
    assert.equal((await f.change(object, 'open', f.editor, f.member)).status, 403, object.type);
  }
  const held = before.objects.filter(({ type }) => type !== 'frame');
  const area = before.objects.find(({ type }) => type === 'frame');
  for (const [type, operations] of [
    ['op-batch', held.slice(0, 2).map(object => ({ kind: 'update', objectId: object.id, patch: { x: 5 } }))],
    ['op-batch', held.slice(0, 2).map(object => ({ kind: 'update', objectId: object.id, patch: { locked: false } }))],
    ['op-batch-delete', held.slice(0, 2).map(object => ({ kind: 'delete', objectId: object.id, expectedCreatedRevision: 0 }))],
    ['op-batch-area', [{ kind: 'delete', objectId: held[0].id }, { kind: 'delete', objectId: area.id }]],
    ['op-batch-area', [{ kind: 'create', object: at('frame', -9, { w: 9000, h: 900, y: -100 }) },
      { kind: 'update', objectId: held[0].id, patch: { frameParentId: area.id }, expectedFrameLayout: layout(held[0]) }]],
    ['op-batch-held-edit', held.slice(0, 2).map(object => shift(object))],
    ['op-batch-held-edit', held.slice(0, 2).map(object => ({ kind: 'delete', objectId: object.id }))],
  ]) {
    const reply = await f.batch(f.member, type, operations);
    assert.equal(reply.type, 'batch-error', `${type} ${JSON.stringify(reply)}`);
  }
  const lots = await f.call(f.editor, `${f.path}/object-lock?facilitator=1`, 'POST', { draftScope: f.member.snapshot.draftScope,
    observedRevision: before.revision, objectIds: held.slice(0, 3).map(({ id }) => id) });
  assert.equal(lots.status, 403);
  const after = await f.scene();
  assert.deepEqual([after.revision, after.objects], [before.revision, before.objects]);
});

test('un lot mêle les types, se rejoue sans effet et se lève entier', { timeout: 30_000 }, async t => {
  const objects = everyType();
  const f = await fixture(t, objects);
  const selection = async () => ({ draftScope: f.lead.snapshot.draftScope, observedRevision: (await f.scene()).revision, objectIds: objects.map(({ id }) => id) });
  const send = (method, input) => f.call(f.owner, `${f.path}/object-lock?facilitator=1`, method, input);
  for (const mode of ['facilitator', 'open']) {
    const input = await selection();
    const { data: { preview } } = await send('POST', input);
    assert.equal(preview[mode === 'open' ? 'facilitator' : 'open'], objects.length);
    const command = { ...input, version: preview.version, mode, requestId: randomUUID() };
    const applied = await send('PUT', command);
    assert.equal(applied.data.receipt.changed, objects.length);
    assert.deepEqual((await send('PUT', command)).data, applied.data);
    assert.ok((await f.scene()).objects.every(({ locked }) => locked === (mode === 'facilitator')));
  }
  assert.equal((await f.op(f.member, { kind: 'delete', objectId: objects[1].id })).type, 'op', 'levé, l’objet redevient libre');
});

test('l’animation déplace et supprime des objets verrouillés aux deux niveaux, en une étape qui s’annule sans abaisser un verrou', { timeout: 30_000 }, async t => {
  const objects = everyType();
  const f = await fixture(t, objects);
  const ordinary = objects[0], held = objects.slice(1);
  await f.protect(held);
  assert.equal((await f.op(f.member, { kind: 'update', objectId: ordinary.id, patch: { locked: true } })).type, 'op');
  const moved = await f.batch(f.lead, 'op-batch-held-edit', objects.map(object => shift(object)));
  assert.notEqual(moved.type, 'batch-error', moved.message);
  const levels = async () => Promise.all(objects.map(async object => (await f.state(object)).data.mode));
  const expected = ['ordinary', ...held.map(() => 'facilitator')];
  let scene = await f.scene();
  for (const object of objects) assert.deepEqual([scene.byId.get(object.id).x, scene.byId.get(object.id).locked], [object.x + 30, true], object.type);
  assert.deepEqual(await levels(), expected);
  // Une place périmée refuse tout le lot et laisse chaque verrou en place.
  const stale = await f.batch(f.lead, 'op-batch-held-edit', objects.map(object => shift(object)));
  assert.equal(stale.type, 'batch-error');
  assert.deepEqual(await levels(), expected);
  assert.equal((await f.op(f.member, { kind: 'delete', objectId: held[0].id })).code, 'object_locked');

  const kept = scene.objects;
  const gone = await f.batch(f.lead, 'op-batch-held-edit', objects.map(({ id }) => ({ kind: 'delete', objectId: id })));
  assert.notEqual(gone.type, 'batch-error', gone.message);
  assert.equal((await f.scene()).objects.length, 0);
  const back = await f.batch(f.lead, 'op-batch-held-edit', kept.map(object => ({ kind: 'create', object })));
  assert.notEqual(back.type, 'batch-error', back.message);
  scene = await f.scene();
  assert.deepEqual(new Set(scene.objects.map(object => JSON.stringify(Object.entries(object).sort()))), new Set(kept.map(object => JSON.stringify(Object.entries(object).sort()))));
  assert.deepEqual(await levels(), expected);
  assert.equal((await f.op(f.member, { kind: 'update', objectId: held[0].id, patch: { locked: false } })).code, 'object_locked');
  // Le retour par un membre d’un objet retiré malgré son verrou ne l’ouvre pas non plus.
  await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'delete', objectId: held[1].id }]);
  assert.equal((await f.op(f.member, { kind: 'create', object: scene.byId.get(held[1].id) })).type, 'op');
  assert.equal((await f.state(held[1])).data.mode, 'facilitator');

  // Retiré malgré son verrou, un objet revient à l’identique ou pas du tout : ni libre, ni dans un groupe, ni avec un autre contenu.
  const picture = (await f.scene()).byId.get(held[0].id);
  await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'delete', objectId: picture.id }]);
  for (const change of [{ locked: false }, { groupId: 'g' }, { x: 9 }, { type: 'rect', url: undefined, text: 'Autre' }]) {
    const object = { ...picture, ...change };
    assert.equal((await f.op(f.member, { kind: 'create', object })).code, 'object_locked', JSON.stringify(change));
    assert.equal((await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'create', object }])).code, 'object_locked', JSON.stringify(change));
    assert.equal((await f.scene()).byId.has(picture.id), false, 'le refus n’a rien écrit');
  }
  // Rejoué, le même retour ne change rien.
  const again = [{ id: randomUUID(), kind: 'create', object: picture }];
  for (let turn = 0; turn < 2; turn++) assert.notEqual((await f.batch(f.lead, 'op-batch-held-edit', again)).type, 'batch-error');
  assert.equal((await f.state(picture)).data.mode, 'facilitator');

  for (const operations of [
    [{ kind: 'update', objectId: held[0].id, patch: { locked: false } }], [{ kind: 'update', objectId: held[0].id, patch: { x: 1, text: 'Autre' }, expectedFrameLayout: layout(held[0]) }],
    [{ kind: 'create', object: at('rect', 40) }], [shift(held[0]), shift(held[0])], [shift(held[0]), { kind: 'delete', objectId: held[1].id }],
  ]) assert.match((await f.batch(f.lead, 'op-batch-held-edit', operations)).code, /invalid_request|object_not_found/u, JSON.stringify(operations));
});

test('une zone verrouillée se déplace et se supprime avec ce qu’elle contient', { timeout: 30_000 }, async t => {
  const area = at('frame', 0, { w: 600, h: 400, text: 'Zone' });
  const inside = [at('sticky', 0, { x: 20, y: 60, frameParentId: area.id }), at('image', 0, { x: 300, y: 60, frameParentId: area.id, url: pixel })];
  const f = await fixture(t, [area, ...inside]);
  await f.protect([area]);
  const placed = await f.change(inside[1], 'facilitator');
  assert.equal(placed.status >= 400, true, 'dans une zone, le verrou reste ouvert à tout membre');
  const all = [area, ...inside];
  const moved = await f.batch(f.lead, 'op-batch-held-edit', all.map(object => shift(object)));
  assert.notEqual(moved.type, 'batch-error', moved.message);
  assert.equal((await f.state(area)).data.mode, 'facilitator');
  const { objects } = await f.scene();
  assert.deepEqual(objects.map(({ x }) => x).sort((a, b) => a - b), all.map(({ x }) => x + 30).sort((a, b) => a - b));
  assert.equal((await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'delete', objectId: area.id }])).type, 'batch-error', 'elle ne laisse pas son contenu orphelin');
  const gone = await f.batch(f.lead, 'op-batch-held-edit', [...inside, area].map(({ id }) => ({ kind: 'delete', objectId: id })));
  assert.notEqual(gone.type, 'batch-error', gone.message);
  const back = await f.batch(f.lead, 'op-batch-held-edit', [area, ...inside].map(({ id }) => ({ kind: 'create', object: objects.find(object => object.id === id) })));
  assert.notEqual(back.type, 'batch-error', back.message);
  assert.equal((await f.state(area)).data.mode, 'facilitator');
});

test('la corbeille rend un objet retiré malgré son verrou, à son niveau, même si l’écran qu’il ouvrait a disparu', { timeout: 30_000 }, async t => {
  const screen = at('frame', 20, { w: 400, h: 300, text: 'Écran' });
  const link = at('rect', 0, { text: 'Ouvrir', prototypeTargetId: screen.id });
  const others = everyType();
  const f = await fixture(t, [screen, link, ...others.map(object => ({ ...object, y: 600 }))]);
  await f.protect([link, ...others]);
  const kept = await f.scene();
  const restore = (revision, user) => f.call(user, `${f.path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope: (user === f.owner ? f.lead : f.member).snapshot.draftScope });
  const remove = async object => {
    assert.notEqual((await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'delete', objectId: object.id }])).type, 'batch-error', object.type);
    return (await f.scene()).revision;
  };
  const removed = await remove(link);
  assert.equal((await f.op(f.member, { kind: 'delete', objectId: screen.id })).type, 'op');
  const { prototypeTargetId: _target, ...cut } = kept.byId.get(link.id);
  assert.equal((await f.op(f.member, { kind: 'create', object: cut })).code, 'object_locked');
  const back = await restore(removed, f.owner);
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal((await f.state(link)).data.mode, 'facilitator');
  for (const object of others) {
    const revision = await remove(object);
    const { status, data } = await restore(revision, f.editor);
    assert.equal(status, 200, `${object.type} ${JSON.stringify(data)}`);
    assert.equal((await f.state(object)).data.mode, 'facilitator', object.type);
    assert.deepEqual((await f.scene()).byId.get(object.id), kept.byId.get(object.id), object.type);
  }
});

test('une carte tenue ne revient pas confiée à quelqu’un d’autre, et un champ effacé ne fait pas refuser un retour', { timeout: 30_000 }, async t => {
  const card = at('card', 0, { text: 'Budget' });
  const box = at('rect', 300, { text: 'Cadre', fill: '#ffffff' });
  const f = await fixture(t, [card, box]);
  assert.equal((await f.op(f.lead, { kind: 'update', objectId: card.id, patch: { cardAssigneeId: f.owner.id } })).type, 'op');
  await f.protect([card, box]);
  const { byId } = await f.scene();
  assert.equal(byId.get(card.id).cardAssigneeId, f.owner.id);
  for (const { id } of [card, box]) assert.notEqual((await f.batch(f.lead, 'op-batch-held-edit', [{ kind: 'delete', objectId: id }])).type, 'batch-error');
  assert.equal((await f.op(f.member, { kind: 'create', object: { ...byId.get(card.id), cardAssigneeId: f.editor.id } })).code, 'object_locked');
  assert.equal((await f.op(f.member, { kind: 'create', object: { ...byId.get(box.id), fill: '#000000' } })).code, 'object_locked');
  assert.equal((await f.op(f.lead, { kind: 'create', object: byId.get(card.id) })).type, 'op');
  assert.equal((await f.op(f.lead, { kind: 'create', object: { ...byId.get(box.id), frameParentId: null } })).type, 'op');
  for (const object of [card, box]) assert.equal((await f.state(object)).data.mode, 'facilitator');
});

test('le filet de la base arrête une écriture qui oublierait le contrôle, et une copie du tableau n’emporte pas de ligne interne', { timeout: 30_000 }, async t => {
  const [rect] = everyType();
  const f = await fixture(t, [rect]);
  await f.protect([rect]);
  const { objectHoldGuard } = await import('../../server/object-holds.mjs');
  const db = new DatabaseSync(f.database.path);
  try {
    db.exec(objectHoldGuard);
    assert.throws(() => db.prepare("UPDATE board_objects SET payload = '{}' WHERE id = ?").run(rect.id), /monapp_facilitator_lock/u);
    assert.throws(() => db.prepare("UPDATE board_objects SET payload = '{}', deleted = 1 WHERE id = ?").run(rect.id), /monapp_facilitator_lock/u);
    const copy = await f.call(f.owner, `${f.path}/duplicate`, 'POST', {});
    assert.ok(copy.status < 300, JSON.stringify(copy.data));
    assert.equal(db.prepare("SELECT count(*) AS n FROM board_objects WHERE id >= ':hold:' AND id < ':hold;'").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name = 'object_hold_update'").get().n, 0, 'le fichier garde son schéma');
  } finally { db.close(); }
});

// Versions auxquelles une installation peut revenir.
for (const release of ['63cd2828', '7fd81eda']) {
  test(`la version ${release} n’y voit qu’un verrou ordinaire ; ce qu’un membre y libère reste libre au retour`, { skip: missingRelease(release), timeout: 60_000 }, async t => {
    const [rect, image, , , , , , , , , , note] = everyType();
    const f = await fixture(t, [rect, image, note]);
    await f.protect([rect, image, note]);
    await f.start(path => startRelease(release, path));
    assert.equal(f.lead.snapshot.objectHolds, undefined);
    assert.equal((await f.scene()).objects.length, 3);
    // Le verrou posé dans la table reste gardé ; l’autre se lève comme un verrou de membre.
    assert.equal((await f.op(f.member, { kind: 'update', objectId: note.id, patch: { locked: false } })).code, 'object_locked');
    assert.equal((await f.op(f.member, { kind: 'update', objectId: rect.id, patch: { locked: false } })).type, 'op');
    await f.start();
    assert.equal((await f.state(rect)).data.mode, 'open');
    // Le verrou d’un membre ne ranime pas le niveau levé là-bas.
    for (const locked of [true, false]) assert.equal((await f.op(f.member, { kind: 'update', objectId: rect.id, patch: { locked } })).type, 'op');
    assert.equal((await f.op(f.member, { kind: 'update', objectId: rect.id, patch: { x: 7 } })).type, 'op');
    for (const kept of [image, note]) {
      assert.equal((await f.state(kept)).data.mode, 'facilitator', 'intact, il retrouve son niveau');
      assert.equal((await f.op(f.member, { kind: 'update', objectId: kept.id, patch: { locked: false } })).code, 'object_locked');
    }
  });
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sticky = (id, x, y, extra = {}) => ({ id, type: 'sticky', x, y, w: 150, h: 100, text: id, ...extra });
const notes = [
  sticky('idea-a', -160, -120, { fill: '#aBc', color: '#111111', tags: ['Atelier'], text: 'Garder <texte> et accents éà', linkUrl: 'https://example.test/compte-rendu' }),
  sticky('idea-b', 380, 185, { color: '#AABBCCff', w: 175, text: 'Éléments complémentaires' }),
  sticky('idea-c', 75, 310, { fill: '#ffe39b', h: 83, text: 'Piste à vérifier' }),
  sticky('idea-d', -430, 510, { color: '#FFE39B', text: 'Étape suivante' }),
];
const outside = sticky('unselected-note', 630, 580, { fill: '#ffe39b', text: 'Reste à la racine' });
const link = { id: 'link-between-notes', type: 'connector', x: -85, y: -70, w: 270, h: 630, fromId: notes[0].id, toId: notes[3].id };
const titles = [{ color: '#ffe39b', title: '  À examiner  ' }, { color: '#aabbcc', title: 'Conclusions' }];
const orderedColors = ['#aabbcc', '#ffe39b'];
const byId = (scene, id) => scene.objects.find(object => object.id === id);
const intent = draftScope => ({ draftScope, requestId: randomUUID(), noteIds: [2, 1, 3, 0].map(index => notes[index].id), titles });
const history = (draftScope, previousRequestId, direction) => ({ draftScope, previousRequestId, direction, requestId: randomUUID() });
const update = (objectId, patch) => ({ kind: 'update', objectId, patch });

async function fixture(t) {
  const database = await temporaryDatabase();
  const liveSockets = [];
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app;
  async function close() {
    try { await Promise.all(liveSockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await close(); } finally { await database.close(); } });
  app = await start();
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  async function identifyEditor(action, status, body = credentials) {
    const response = await request(app.url, `/api/auth/${action}`, { method: 'POST', body });
    assert.equal(response.status, status);
    assert.ok(response.cookie);
    return { ...response.data.user, cookie: response.cookie };
  }
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Noa Responsable'), identifyEditor('register', 201, { ...credentials, name: 'Léa Édition' }),
    account(app.url, 'Mina Lecture'), account(app.url, 'Camille sans accès'),
  ]);
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST',
    body: { name: 'Regroupement par couleur', objects: [...notes, outside, link] } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const reply = await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: user.email, role } });
    assert.equal(reply.status, 200);
  }

  async function snapshot() {
    const response = await request(app.url, path, { cookie: reader.cookie });
    assert.equal(response.status, 200);
    const { objects, revision } = response.data;
    return { objects, revision };
  }
  async function cluster(user, body, { action = '', pin = user?.id } = {}) {
    const response = await fetch(`${app.url}${path}/note-color-clusters${action ? `/${action}` : ''}`, {
      method: 'POST', signal: AbortSignal.timeout(5_000), body: JSON.stringify(body),
      headers: { 'X-Canevif-Language': 'fr', Origin: app.url, 'Content-Type': 'application/json', ...(user && { Cookie: user.cookie }), ...(pin && { 'X-Canevif-Account': pin }) },
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }
  async function open(user) {
    const live = connectBoard(app.url, boardId, user.cookie);
    liveSockets.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'op' || event.type === 'ops') packets.push(event);
    });
    await live.open;
    const initial = await live.next(event => event.type === 'snapshot');
    return { live, packets, draftScope: initial.draftScope, async drain() {
      const marker = Buffer.from(randomUUID());
      const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
      live.socket.ping(marker);
      assert.deepEqual((await pong)[0], marker);
      return packets.splice(0);
    } };
  }
  function counts() {
    const db = new DatabaseSync(database.path, { readOnly: true });
    try {
      return ['board_objects', 'board_operations', 'board_note_color_cluster_receipts'].map(table =>
        db.prepare(`SELECT count(*) AS n FROM ${table} WHERE board_id = ?`).get(boardId).n);
    } finally { db.close(); }
  }
  return { owner, editor, reader, outsider, boardId, database, snapshot, cluster, open, counts,
    login: () => identifyEditor('login', 200),
    logout: actor => request(app.url, '/api/auth/logout', { cookie: actor.cookie, method: 'POST' }),
    async restart() { await close(); app = await start(); },
  };
}

function ok(response, status = 200) {
  assert.equal(response.status, status, response.data?.code);
  return response.data;
}

function fails(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  assert.equal(response.data?.code, code);
}

async function preview(f, input, actor = f.editor) {
  const result = ok(await f.cluster(actor, input, { action: 'preview' })).preview;
  assert.match(result.token, /^\d{13}\.[A-Za-z0-9_-]{43}$/u);
  return result;
}

async function mutate(client, change) {
  const op = { id: randomUUID(), ...change };
  client.live.send({ type: 'op', op, draftScope: client.draftScope });
  const result = await client.live.next(event => event.op?.id === op.id || event.opId === op.id);
  assert.equal(result.type, 'op', result.code);
}

async function expectBatch(watcher, actor, receipt, operations) {
  const packets = await watcher.drain();
  assert.equal(packets.length, 1);
  const [{ type, operations: commits }] = packets;
  assert.equal(type, 'ops');
  assert.equal(receipt.lastRevision, receipt.firstRevision + operations.length - 1);
  assert.deepEqual(commits.map(commit => commit.revision), operations.map((_, index) => receipt.firstRevision + index));
  assert.ok(commits.every(commit => commit.userId === actor.id));
  assert.equal(new Set(commits.map(({ op }) => op.id)).size, operations.length);
  assert.deepEqual(commits.map(({ op: { id, ...op } }) => op), operations);
}

function assignments(placements) {
  return placements.map(({ id, x, y, parentId }) => update(id, { x, y, frameParentId: parentId }));
}

function creation(plan) {
  return [...plan.groups.map(({ frame }) => ({ kind: 'create', object: frame })), ...assignments(plan.notes)];
}

function verifyPlacement(scene, before, plan) {
  assert.equal(scene.objects.length, before.objects.length + plan.groups.length);
  for (const { frame } of plan.groups) assert.deepEqual(byId(scene, frame.id), frame);
  for (const { id, x, y, w, h, parentId: frameParentId, before: initial } of plan.notes) {
    const note = byId(before, id);
    const parent = byId(scene, frameParentId);
    assert.deepEqual(initial, { x: note.x, y: note.y, parentId: null });
    assert.deepEqual(byId(scene, id), { ...note, x, y, frameParentId });
    assert.equal(w, note.w);
    assert.equal(h, note.h);
    assert.ok(x > parent.x && y > parent.y && x + w < parent.x + parent.w && y + h < parent.y + parent.h);
  }
  for (const object of [outside, link]) assert.deepEqual(byId(scene, object.id), byId(before, object.id));
}

test('color previews are account and session bound, and a committed placement preserves the original notes and links', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const [editor, owner, watcher] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const wanted = intent(editor.draftScope);
  const baseline = await f.snapshot();
  const baselineCounts = f.counts();
  for (const pin of [null, f.owner.id]) {
    fails(await f.cluster(f.editor, wanted, { action: 'preview', pin }), 403, 'note_cluster_account_changed');
  }
  fails(await f.cluster(f.reader, wanted, { action: 'preview' }), 403, 'forbidden');
  fails(await f.cluster(f.outsider, wanted, { action: 'preview' }), 404, 'board_not_found');
  fails(await f.cluster(f.editor, { ...wanted, draftScope: owner.draftScope }, { action: 'preview' }), 403, 'write_scope_changed');
  fails(await f.cluster(f.editor, { ...wanted, titles: titles.slice(0, 1) }, { action: 'preview' }), 400, 'invalid_request');
  const defaults = await preview(f, { ...wanted, titles: null });
  assert.deepEqual(defaults.groups.map(({ color, noteCount, frame }) => [color, noteCount, frame.text]),
    [['#aabbcc', 2, 'Groupe 1'], ['#ffe39b', 2, 'Groupe 2']]);
  const first = await preview(f, wanted);
  assert.deepEqual(first.groups.map(({ color, noteCount, frame }) => [color, noteCount, frame.text]),
    [['#aabbcc', 2, 'Conclusions'], ['#ffe39b', 2, 'À examiner']]);
  const originalConfirmation = { ...wanted, previewToken: first.token };
  fails(await f.cluster(f.reader, originalConfirmation), 403, 'forbidden');
  const secondary = await f.login();
  assert.equal(secondary.id, f.editor.id);
  assert.equal(secondary.cookie === f.editor.cookie, false);
  fails(await f.cluster(secondary, originalConfirmation), 409, 'note_cluster_changed');
  assert.equal((await f.logout(secondary)).status, 200);
  fails(await f.cluster(secondary, originalConfirmation), 401, 'unauthorized');
  assert.deepEqual(await f.snapshot(), baseline);
  assert.deepEqual(f.counts(), baselineCounts);
  assert.deepEqual(await watcher.drain(), []);

  await mutate(owner, update(notes[1].id, { color: '#329678' }));
  const recolored = await f.snapshot();
  assert.equal(recolored.revision, baseline.revision + 1);
  assert.equal((await watcher.drain()).length, 1);
  fails(await f.cluster(f.editor, originalConfirmation), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), recolored);
  assert.deepEqual(await watcher.drain(), []);
  await mutate(owner, update(notes[1].id, { color: notes[1].color }));
  await watcher.drain();

  const fresh = { ...wanted, requestId: randomUUID() };
  const plan = await preview(f, fresh);
  assert.deepEqual(plan.notes.map(({ color }) => color), ['#aabbcc', '#aabbcc', '#ffe39b', '#ffe39b']);
  assert.deepEqual(plan.groups.map(group => group.color), orderedColors);
  const [left, right] = plan.groups.map(group => group.frame);
  assert.ok(left.x + left.w < right.x);
  for (const color of orderedColors) {
    const [a, b] = plan.notes.filter(note => note.color === color);
    assert.equal(a.y, b.y);
    assert.equal(b.x - (a.x + a.w), 24);
  }
  const before = await f.snapshot();
  const confirmation = { ...fresh, previewToken: plan.token };
  const counts = f.counts();
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec(`CREATE TRIGGER fail_fixture_color_receipt BEFORE INSERT ON board_note_color_cluster_receipts
      BEGIN SELECT RAISE(ABORT, 'Synthetic color receipt failure'); END;`);
    fails(await f.cluster(f.editor, confirmation), 500, 'internal_error');
    assert.deepEqual(await f.snapshot(), before);
    assert.deepEqual(f.counts(), counts);
    assert.deepEqual(await watcher.drain(), []);
  } finally {
    sql.exec('DROP TRIGGER IF EXISTS fail_fixture_color_receipt');
    sql.close();
  }

  const responses = await Promise.all([f.cluster(f.editor, confirmation), f.cluster(f.editor, confirmation)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
  const { receipt } = responses[0].data;
  assert.deepEqual(responses[1].data, { receipt });
  const frameIds = plan.groups.map(({ frame }) => frame.id);
  assert.deepEqual(receipt, { requestId: fresh.requestId, frameId: frameIds[0], frameIds,
    firstRevision: before.revision + 1, lastRevision: before.revision + 6 });
  await expectBatch(watcher, f.editor, receipt, creation(plan));
  const saved = await f.snapshot();
  verifyPlacement(saved, before, plan);
  assert.equal(saved.revision, receipt.lastRevision);
  fails(await f.cluster(f.editor, { ...confirmation, titles: titles.map(title => ({ ...title, title: `${title.title.trim()} bis` })) }),
    409, 'note_cluster_request_changed');
  assert.deepEqual(await f.snapshot(), saved);
  assert.deepEqual(await watcher.drain(), []);
  assert.equal(f.counts()[2], 1);
});

test('undo protects both frames from an occupant or reference, and redo survives restart with fresh frame IDs', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const [editor, owner, watcher] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const initial = await f.snapshot();
  const wanted = intent(editor.draftScope);
  const plan = await preview(f, wanted);
  const { receipt } = ok(await f.cluster(f.editor, { ...wanted, previewToken: plan.token }), 201);
  await expectBatch(watcher, f.editor, receipt, creation(plan));
  const secondFrame = plan.groups[1].frame;

  async function protectedUndo(code) {
    await watcher.drain();
    const scene = await f.snapshot();
    const counts = f.counts();
    fails(await f.cluster(f.editor, history(editor.draftScope, receipt.requestId, 'undo'), { action: 'history' }), 409, code);
    assert.deepEqual(await f.snapshot(), scene);
    assert.deepEqual(f.counts(), counts);
    assert.deepEqual(await watcher.drain(), []);
  }

  const occupant = sticky('extra-occupant', secondFrame.x + 8, secondFrame.y + 8, { frameParentId: secondFrame.id });
  await mutate(owner, { kind: 'create', object: occupant });
  await protectedUndo('frame_has_children');
  await mutate(owner, { kind: 'delete', objectId: occupant.id });
  const referencing = { ...link, id: 'reference-to-the-second-frame', fromId: secondFrame.id, toId: outside.id };
  await mutate(owner, { kind: 'create', object: referencing });
  await protectedUndo('note_cluster_referenced');
  await mutate(owner, { kind: 'delete', objectId: referencing.id });
  const amendedText = 'Texte retouché après le regroupement';
  await mutate(owner, update(notes[0].id, { text: amendedText }));
  await watcher.drain();

  const previousScene = await f.snapshot();
  const undo = history(editor.draftScope, receipt.requestId, 'undo');
  fails(await f.cluster(f.reader, undo, { action: 'history' }), 403, 'forbidden');
  const { receipt: undone } = ok(await f.cluster(f.editor, undo, { action: 'history' }));
  assert.equal(undone.firstRevision, previousScene.revision + 1);
  assert.deepEqual(undone.frameIds, receipt.frameIds);
  await expectBatch(watcher, f.editor, undone, [
    ...assignments(plan.notes.map(({ id, before }) => ({ id, ...before }))),
    ...receipt.frameIds.map(objectId => ({ kind: 'delete', objectId })),
  ]);
  const detached = await f.snapshot();
  assert.equal(detached.revision, undone.lastRevision);
  assert.ok(detached.objects.every(object => object.frameParentId == null));
  const original = initial.objects.map(object => object.id === notes[0].id ? { ...object, text: amendedText } : object);
  assert.deepEqual(detached.objects.map(({ frameParentId, ...object }) => object), original);

  const redo = history(editor.draftScope, undo.requestId, 'redo');
  const result = ok(await f.cluster(f.editor, redo, { action: 'history' }));
  const { receipt: redone } = result;
  assert.equal(redone.firstRevision, detached.revision + 1);
  assert.equal(redone.frameIds.length, 2);
  assert.ok(redone.frameIds.every(id => !receipt.frameIds.includes(id)));
  const newFrames = new Map(receipt.frameIds.map((id, index) => [id, redone.frameIds[index]]));
  const restoredPlan = {
    groups: plan.groups.map(group => ({ ...group, frame: { ...group.frame, id: newFrames.get(group.frame.id) } })),
    notes: plan.notes.map(note => ({ ...note, parentId: newFrames.get(note.parentId) })),
  };
  await expectBatch(watcher, f.editor, redone, creation(restoredPlan));
  const restored = await f.snapshot();
  assert.equal(restored.revision, redone.lastRevision);
  verifyPlacement(restored, detached, restoredPlan);
  assert.ok(receipt.frameIds.every(id => byId(restored, id) === undefined));
  await f.restart();
  const renewed = await f.open(f.reader);
  assert.deepEqual(ok(await f.cluster(f.editor, redo, { action: 'history' })), result);
  assert.deepEqual(await renewed.drain(), []);
  assert.deepEqual(await f.snapshot(), restored);
  assert.equal(f.counts()[2], 3);

  const afterRestart = await f.open(f.owner);
  const recolor = '#ec99c9';
  await mutate(afterRestart, update(notes[0].id, { fill: recolor }));
  assert.equal((await renewed.drain()).length, 1);
  const recolored = await f.snapshot();
  assert.equal(recolored.revision, restored.revision + 1);
  const secondUndo = history(editor.draftScope, redone.requestId, 'undo');
  const { receipt: detachedAgain } = ok(await f.cluster(f.editor, secondUndo, { action: 'history' }));
  assert.equal(detachedAgain.firstRevision, recolored.revision + 1);
  await expectBatch(renewed, f.editor, detachedAgain, [
    ...assignments(restoredPlan.notes.map(({ id, before }) => ({ id, ...before }))),
    ...redone.frameIds.map(objectId => ({ kind: 'delete', objectId })),
  ]);
  const detachedRecolored = await f.snapshot();
  assert.equal(detachedRecolored.revision, detachedAgain.lastRevision);
  assert.ok(detachedRecolored.objects.every(object => object.frameParentId == null));
  assert.deepEqual(detachedRecolored.objects.map(({ frameParentId, ...object }) => object),
    original.map(object => object.id === notes[0].id ? { ...object, fill: recolor } : object));
  const secondRedo = history(editor.draftScope, secondUndo.requestId, 'redo');
  fails(await f.cluster(f.editor, secondRedo, { action: 'history' }), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), detachedRecolored);
  assert.deepEqual(await renewed.drain(), []);
  assert.equal(f.counts()[2], 4);
});

test('undoing a color cluster gives each note back to its own area', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const editor = await f.open(f.editor);
  const home = { id: 'home-area', type: 'frame', x: -600, y: -300, w: 1600, h: 1200, text: 'Atelier' };
  await mutate(editor, { kind: 'create', object: home });
  await mutate(editor, { kind: 'update', objectId: 'idea-a', patch: { frameParentId: home.id },
    expectedFrameLayout: { x: notes[0].x, y: notes[0].y, parentId: null } });
  const before = await f.snapshot();
  const input = intent(editor.draftScope);
  const { token } = await preview(f, input);
  const { receipt } = ok(await f.cluster(f.editor, { ...input, previewToken: token }), 201);
  assert.notEqual(byId(await f.snapshot(), 'idea-a').frameParentId, home.id);
  ok(await f.cluster(f.editor, history(editor.draftScope, receipt.requestId, 'undo'), { action: 'history' }));
  const after = await f.snapshot();
  const original = scene => notes.map(({ id }) => ({ ...byId(scene, id), frameParentId: byId(scene, id).frameParentId ?? null }));
  assert.deepEqual(original(after), original(before));
  assert.equal(byId(after, 'idea-a').frameParentId, home.id);
});

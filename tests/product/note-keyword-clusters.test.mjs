import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const note = (id, x, y, text) => ({ id, type: 'sticky', x, y, w: 155, h: 90, text });
const school = note('keyword-school-a', -120, -50, 'ÉCOLE école et le and the cahier');
const schoolmate = note('keyword-school-b', 140, 40, 'E\u0301cole et le and the cour');
const garden = note('keyword-garden-a', 280, -30, 'JARDIN et le and the arrosoir');
const gardener = note('keyword-garden-b', 355, 180, 'jardin et le and the semis');
const unmatched = note('keyword-unmatched', -220, 210, 'et le and the');
const outside = note('outside-selection', 680, 50, 'et le and the cahier');
const link = { id: 'selected-note-link', type: 'connector', x: -100, y: -20, w: 240, h: 110, fromId: school.id, toId: schoolmate.id };
const selected = [schoolmate, gardener, unmatched, school, garden].map(({ id }) => id);
const byId = (scene, id) => scene.objects.find(object => object.id === id);
const update = (objectId, patch) => ({ kind: 'update', objectId, patch });
const positions = notes => notes.map(({ id, x, y, parentId }) => update(id, { x, y, frameParentId: parentId }));
const create = object => ({ kind: 'create', object });
const attempt = (draftScope, noteIds = selected) => ({ draftScope, noteIds, requestId: randomUUID() });
const history = (draftScope, previousRequestId, direction) => ({ draftScope, previousRequestId, direction, requestId: randomUUID() });
const confirm = (input, plan) => ({ ...input, previewToken: plan.token });

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function fixture(t, { classified = false } = {}) {
  const database = await temporaryDatabase();
  const sockets = [];
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all(['Lou Responsable', 'Ari Édition', 'Nour Lecture', 'Noé Extérieur']
    .map(name => account(app.url, name)));
  async function call(actor, path, { method = 'GET', body, pin = actor.id } = {}) {
    const response = await fetch(`${app.url}${path}`, {
      method, signal: AbortSignal.timeout(5_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'X-Canevif-Language': 'fr', Cookie: actor.cookie, Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }
  const initialObjects = [school, schoolmate, garden, gardener, unmatched, outside, link];
  const name = 'Regroupement par mots-clés';
  let board;
  let publishReplication;
  if (classified) {
    const { organization } = result(await call(owner, '/api/organizations', { method: 'POST', body: { name: 'Recette classifiée' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const { space } = result(await call(owner, `${organizationPath}/spaces`, { method: 'POST', body: { name: 'Atelier' } }), 201);
    for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
      const { token } = result(await call(owner, `${organizationPath}/invites`, { method: 'POST' }), 201);
      result(await call(member, '/api/organization-invites/redeem', { method: 'POST', body: { token } }), 200);
      result(await call(owner, `/api/spaces/${space.id}/members/${member.id}`, { method: 'PUT', body: { role } }), 200);
    }
    const policy = `${organizationPath}/classification`;
    publishReplication = async restrictReplication => {
      const { state } = result(await call(owner, policy), 200);
      const label = { id: 'team', name: 'Équipe', description: '', color: 'teal', guidelineUrl: null,
        ...(restrictReplication && { restrictReplication }) };
      const { state: draft } = result(await call(owner, policy, { method: 'PUT', body: { expectedVersion: state.version,
        catalog: { labels: [label], defaultId: label.id } } }), 200);
      result(await call(owner, `${policy}/publish`, { method: 'POST', body: { expectedVersion: draft.version } }), 200);
    };
    await publishReplication(false);
    ({ board } = result(await call(owner, '/api/boards', { method: 'POST', body: { name, spaceId: space.id } }), 201));
  } else {
    ({ board } = result(await call(owner, '/api/boards/import', { method: 'POST', body: { name, objects: initialObjects } }), 201));
  }
  const path = `/api/boards/${board.id}`;
  if (classified) {
    const writer = await open(owner);
    for (const object of initialObjects) await mutate(writer, create(object));
  } else {
    for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
      result(await call(owner, `${path}/share`, { method: 'POST', body: { email: member.email, role } }), 200);
    }
  }
  return { owner, editor, reader, outsider, open, publishReplication,
    cluster: (actor, body, suffix = '', pin = actor.id) => call(actor, `${path}/note-keyword-clusters${suffix}`, { method: 'POST', body, pin }),
    async snapshot() {
      const { revision, objects } = result(await call(reader, path), 200);
      return { revision, objects };
    },
    async restart() { await stop(); app = await start(); },
  };

  async function open(actor) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    sockets.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'op' || event.type === 'ops') packets.push(event);
    });
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    return { live, draftScope, async drain() {
      const marker = Buffer.from(randomUUID());
      const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
      live.socket.ping(marker);
      assert.deepEqual((await pong)[0], marker);
      return packets.splice(0);
    } };
  }
}

async function mutate(client, operation) {
  const op = { id: randomUUID(), ...operation };
  client.live.send({ type: 'op', op, draftScope: client.draftScope });
  const reply = await client.live.next(event => event.op?.id === op.id || event.opId === op.id);
  assert.equal(reply.type, 'op', reply.code);
}

const writeText = (client, objectId, text) => mutate(client, update(objectId, { text }));

async function preview(f, input) {
  const { preview: plan } = result(await f.cluster(f.editor, input, '/preview'), 200);
  assert.deepEqual(Object.keys(plan).sort(), ['copies', 'groups', 'notes', 'token']);
  assert.match(plan.token, /^\d{13}\.[A-Za-z0-9_-]{43}$/u);
  assert.deepEqual(plan.copies, []);
  return plan;
}

async function expectBatch(watcher, actor, receipt, priorRevision, expected) {
  const packets = await watcher.drain();
  assert.equal(packets.length, 1);
  const [packet] = packets;
  assert.equal(packet.type, 'ops');
  assert.equal(receipt.firstRevision, priorRevision + 1);
  assert.equal(receipt.lastRevision, priorRevision + expected.length);
  assert.deepEqual(receipt.copyIds, []);
  assert.equal(receipt.frameId, receipt.frameIds[0]);
  assert.deepEqual(packet.operations.map(commit => commit.revision), expected.map((_, index) => priorRevision + index + 1));
  assert.ok(packet.operations.every(commit => commit.userId === actor.id));
  assert.deepEqual(packet.operations.map(({ op: { id, ...op } }) => op), expected);
}

test('shared local keywords form one durable placement, and text changes fence preview and redo', { timeout: 23_000 }, async t => {
  const f = await fixture(t);
  const [writer, editor, watcher] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const scope = editor.draftScope;
  const input = attempt(scope);
  const baseline = await f.snapshot();
  assert.equal(watcher.draftScope, undefined);
  result(await f.cluster(f.editor, input, '/preview', null), 403, 'note_cluster_account_changed');
  result(await f.cluster(f.editor, input, '/preview', f.owner.id), 403, 'note_cluster_account_changed');
  result(await f.cluster(f.editor, { ...input, draftScope: writer.draftScope }, '/preview'), 403, 'write_scope_changed');
  result(await f.cluster(f.reader, input, '/preview'), 403, 'forbidden');
  result(await f.cluster(f.outsider, input, '/preview'), 404, 'board_not_found');
  result(await f.cluster(f.editor, { ...input, keywords: ['cahier'] }, '/preview'), 400, 'invalid_request');

  const allFallback = await preview(f, attempt(scope, [outside.id, unmatched.id]));
  assert.deepEqual(allFallback.groups.map(({ keyword, noteCount }) => [keyword, noteCount]), [[null, 2]]);
  const original = await preview(f, input);
  assert.deepEqual(original.groups.map(({ keyword, frame, noteCount }) => [keyword, frame.text, noteCount]),
    [['jardin', 'jardin', 2], ['école', 'école', 2], [null, 'Aucun mot-clé commun', 1]]);
  const members = original.groups.map(({ frame }) => original.notes.filter(({ parentId }) => parentId === frame.id).map(({ id }) => id).sort());
  assert.deepEqual(members, [[garden.id, gardener.id], [school.id, schoolmate.id], [unmatched.id]]);
  assert.deepEqual(await f.snapshot(), baseline);
  assert.deepEqual(await watcher.drain(), []);
  result(await f.cluster(f.reader, confirm(input, original)), 403, 'forbidden');

  const retouched = 'Jardin : contribution révisée par une autre personne';
  await writeText(writer, schoolmate.id, retouched);
  const edited = await f.snapshot();
  assert.equal(edited.revision, baseline.revision + 1);
  assert.equal((await watcher.drain()).length, 1);
  result(await f.cluster(f.editor, confirm(input, original)), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), edited);
  assert.deepEqual(await watcher.drain(), []);
  const changed = await preview(f, attempt(scope));
  assert.deepEqual(changed.groups.map(({ keyword, noteCount }) => [keyword, noteCount]), [['jardin', 3], [null, 2]]);

  await writeText(writer, schoolmate.id, schoolmate.text);
  await watcher.drain();
  const before = await f.snapshot();
  const fresh = attempt(scope);
  const plan = await preview(f, fresh);
  const confirmation = confirm(fresh, plan);
  const responses = await Promise.all([f.cluster(f.editor, confirmation), f.cluster(f.editor, confirmation)]);
  assert.deepEqual(responses.map(reply => reply.status).sort(), [200, 201]);
  const { receipt } = responses[0].data;
  assert.deepEqual(responses[1].data, { receipt });
  const frameIds = plan.groups.map(({ frame }) => frame.id);
  assert.deepEqual(receipt.frameIds, frameIds);
  await expectBatch(watcher, f.editor, receipt, before.revision, [...plan.groups.map(({ frame }) => create(frame)), ...positions(plan.notes)]);
  const placed = await f.snapshot();
  assert.equal(placed.revision, receipt.lastRevision);
  assert.equal(placed.objects.length, before.objects.length + frameIds.length);
  for (const { frame } of plan.groups) assert.deepEqual(byId(placed, frame.id), frame);
  for (const { id, x, y, w, h, parentId } of plan.notes) {
    const frame = byId(placed, parentId);
    assert.deepEqual(byId(placed, id), { ...byId(before, id), x, y, frameParentId: parentId });
    assert.ok(x > frame.x && y > frame.y && x + w < frame.x + frame.w && y + h < frame.y + frame.h);
  }
  for (const { id } of [link, outside]) assert.deepEqual(byId(placed, id), byId(before, id));

  await writeText(writer, schoolmate.id, retouched);
  const beforeUndo = await f.snapshot();
  await watcher.drain();
  const undo = history(scope, receipt.requestId, 'undo');
  result(await f.cluster(f.reader, undo, '/history'), 403, 'forbidden');
  const { receipt: undone } = result(await f.cluster(f.editor, undo, '/history'), 200);
  await expectBatch(watcher, f.editor, undone, beforeUndo.revision, [...positions(plan.notes.map(({ id, before }) => ({ id, ...before }))),
    ...frameIds.toReversed().map(objectId => ({ kind: 'delete', objectId }))]);
  const detached = await f.snapshot();
  assert.equal(detached.revision, undone.lastRevision);
  assert.equal(detached.objects.length, before.objects.length);
  for (const object of before.objects) assert.deepEqual(byId(detached, object.id), { ...object,
    ...(selected.includes(object.id) && { frameParentId: null }), ...(object.id === schoolmate.id && { text: retouched }) });
  const redo = history(scope, undo.requestId, 'redo');
  result(await f.cluster(f.editor, redo, '/history'), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), detached);
  assert.deepEqual(await watcher.drain(), []);

  await writeText(writer, schoolmate.id, schoolmate.text);
  await watcher.drain();
  const beforeRedo = await f.snapshot();
  const redoReply = result(await f.cluster(f.editor, redo, '/history'), 200);
  const { receipt: restored } = redoReply;
  assert.equal(restored.frameIds.length, frameIds.length);
  assert.ok(restored.frameIds.every(id => !frameIds.includes(id)));
  const replacement = new Map(frameIds.map((id, index) => [id, restored.frameIds[index]]));
  await expectBatch(watcher, f.editor, restored, beforeRedo.revision, [
    ...plan.groups.map(({ frame }) => create({ ...frame, id: replacement.get(frame.id) })),
    ...positions(plan.notes.map(note => ({ ...note, parentId: replacement.get(note.parentId) }))),
  ]);
  const redone = await f.snapshot();
  assert.equal(redone.revision, restored.lastRevision);
  assert.ok(frameIds.every(id => byId(redone, id) === undefined));

  await f.restart();
  const renewed = await f.open(f.reader);
  assert.deepEqual(result(await f.cluster(f.editor, redo, '/history'), 200), redoReply);
  assert.deepEqual(result(await f.cluster(f.editor, confirmation), 200), { receipt });
  assert.deepEqual(await f.snapshot(), redone);
  assert.deepEqual(await renewed.drain(), []);
});

test('classification blocks publication of a term from the notes and allows the fallback title', { timeout: 15_000 }, async t => {
  const f = await fixture(t, { classified: true });
  const [editor, watcher] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const input = attempt(editor.draftScope, [school.id, schoolmate.id]);
  const plan = await preview(f, input);
  assert.deepEqual(plan.groups.map(group => group.keyword), ['école']);
  const baseline = await f.snapshot();
  await f.publishReplication(true);
  result(await f.cluster(f.editor, confirm(input, plan)), 403, 'board_replication_restricted');
  result(await f.cluster(f.editor, attempt(editor.draftScope, input.noteIds), '/preview'), 403, 'board_replication_restricted');
  assert.deepEqual(await f.snapshot(), baseline);
  assert.deepEqual(await watcher.drain(), []);

  const fallback = attempt(editor.draftScope, [outside.id, unmatched.id]);
  const neutral = await preview(f, fallback);
  assert.deepEqual(neutral.groups.map(({ keyword, frame }) => [keyword, frame.text]), [[null, 'Aucun mot-clé commun']]);
  const { receipt } = result(await f.cluster(f.editor, confirm(fallback, neutral)), 201);
  await expectBatch(watcher, f.editor, receipt, baseline.revision, [create(neutral.groups[0].frame), ...positions(neutral.notes)]);
});

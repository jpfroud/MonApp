import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const sticky = (id, x, y, fields = {}) => ({ id, type: 'sticky', x, y, w: 150, h: 100, text: id, ...fields });
const source = sticky('initial-multi-tag', -160, -120, { tags: ['Zèbre', 'École'], text: 'Texte initial <école>',
  fill: '#d0aef3', textColor: '#26213b', fontSize: 21, textAlign: 'center', opacity: 0.8,
  linkUrl: 'https://example.test/ressource', prototypeTargetId: 'prototype-screen' });
const single = sticky('initial-single-tag', 70, 215, { tags: ['E\u0301COLE'], text: 'Une autre idée' });
const untagged = sticky('initial-untagged', 410, 330);
const outside = sticky('outside-tag-group', 650, 680, { tags: ['Hors sélection'] });
const prototype = { id: source.prototypeTargetId, type: 'frame', x: 950, y: 200, w: 320, h: 200, text: 'Écran existant' };
const connector = { id: 'original-connection', type: 'connector', x: -90, y: -70, w: 580, h: 450,
  fromId: source.id, toId: untagged.id };
const label = { id: 'team', name: 'Recette interne', description: '', color: 'teal', guidelineUrl: null };
const selected = [untagged.id, source.id, single.id];
const byId = (scene, id) => scene.objects.find(object => object.id === id);
const update = (objectId, patch) => ({ kind: 'update', objectId, patch });
const attempt = (draftScope, noteIds = selected) => ({ draftScope, noteIds, requestId: randomUUID() });
const history = (draftScope, previousRequestId, direction) => ({ draftScope, previousRequestId, direction, requestId: randomUUID() });

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  async function close() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await close(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all(['Ariane Propriétaire', 'Sacha Édition', 'Mina Lecture', 'Camille Extérieur']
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

  const { organization } = result(await call(owner, '/api/organizations', { method: 'POST', body: { name: 'Recette étiquettes' } }), 201);
  const organizationPath = `/api/organizations/${organization.id}`;
  const catalogPath = `${organizationPath}/classification`;
  async function publish(restrictReplication) {
    const { state } = result(await call(owner, catalogPath), 200);
    const { state: draft } = result(await call(owner, catalogPath, { method: 'PUT', body: {
      expectedVersion: state.version, catalog: { labels: [{ ...label, ...(restrictReplication && { restrictReplication }) }], defaultId: label.id },
    } }), 200);
    return result(await call(owner, `${catalogPath}/publish`, { method: 'POST', body: { expectedVersion: draft.version } }), 200).state;
  }
  await publish(false);
  const { space } = result(await call(owner, `${organizationPath}/spaces`, { method: 'POST', body: { name: 'Étiquettes' } }), 201);
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const { token } = result(await call(owner, `${organizationPath}/invites`, { method: 'POST' }), 201);
    result(await call(member, '/api/organization-invites/redeem', { method: 'POST', body: { token } }), 200);
    result(await call(owner, `/api/spaces/${space.id}/members/${member.id}`, { method: 'PUT', body: { role } }), 200);
  }
  const { board } = result(await call(owner, '/api/boards', { method: 'POST', body: { name: 'Notes à classer', spaceId: space.id } }), 201);
  const path = `/api/boards/${board.id}`;

  async function open(actor) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    sockets.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'op' || event.type === 'ops' || event.type === 'synced-copies-added') packets.push(event);
    });
    await live.open;
    const initial = await live.next(event => event.type === 'snapshot');
    return { live, draftScope: initial.draftScope, async drain() {
      const marker = Buffer.from(randomUUID());
      const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
      live.socket.ping(marker);
      assert.deepEqual((await pong)[0], marker);
      return packets.splice(0);
    } };
  }
  const ownerSocket = await open(owner);
  for (const object of [prototype, source, single, untagged, outside, connector]) {
    await mutate(ownerSocket, { kind: 'create', object });
  }
  return { boardId: board.id, owner, editor, reader, outsider, ownerSocket, open, publish,
    call: (actor, suffix, options) => call(actor, `${path}${suffix}`, options),
    cluster: (actor, body, { action = '', pin = actor.id } = {}) => call(actor, `${path}/note-tag-clusters${action && `/${action}`}`,
      { method: 'POST', body, pin }),
    async snapshot() {
      const { revision, objects } = result(await call(reader, path), 200);
      return { revision, objects };
    },
    async restart() { await close(); app = await start(); },
  };
}

async function mutate(client, change) {
  const op = { id: randomUUID(), ...change };
  client.live.send({ type: 'op', op, draftScope: client.draftScope });
  const reply = await client.live.next(event => event.op?.id === op.id || event.opId === op.id);
  assert.equal(reply.type, 'op', reply.code);
}

async function expectBatch(watcher, actor, receipt, expected) {
  const packets = await watcher.drain();
  assert.equal(packets.length, 1);
  const [packet] = packets;
  assert.equal(packet.type, 'ops');
  assert.equal(receipt.lastRevision, receipt.firstRevision + expected.length - 1);
  assert.deepEqual(packet.operations.map(entry => entry.revision), expected.map((_, i) => receipt.firstRevision + i));
  assert.ok(packet.operations.every(entry => entry.userId === actor.id));
  assert.equal(new Set(packet.operations.map(({ op }) => op.id)).size, expected.length);
  assert.deepEqual(packet.operations.map(({ op: { id, ...op } }) => op), expected);
}

const positions = notes => notes.map(({ id, x, y, parentId }) => update(id, { x, y, frameParentId: parentId }));
const confirmation = (input, plan) => ({ ...input, previewToken: plan.token });

async function preview(f, input, actor = f.editor) {
  const { preview: plan } = result(await f.cluster(actor, input, { action: 'preview' }), 200);
  assert.match(plan.token, /^\d{13}\.[A-Za-z0-9_-]{43}$/u);
  return plan;
}

test('tag grouping signs copied fields and checks replication again at commit and redo', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const { owner, editor, reader, outsider, ownerSocket } = f;
  const [editorSocket, watcher] = await Promise.all([f.open(editor), f.open(reader)]);
  const input = attempt(editorSocket.draftScope);
  const initial = await f.snapshot();
  for (const pin of [null, owner.id]) {
    result(await f.cluster(editor, input, { action: 'preview', pin }), 403, 'note_cluster_account_changed');
  }
  result(await f.cluster(reader, input, { action: 'preview' }), 403, 'forbidden');
  result(await f.cluster(outsider, input, { action: 'preview' }), 404, 'board_not_found');
  result(await f.cluster(editor, { ...input, draftScope: ownerSocket.draftScope }, { action: 'preview' }), 403, 'write_scope_changed');

  const original = await preview(f, input);
  const reversed = await preview(f, { ...input, noteIds: [...input.noteIds].reverse() });
  const { token: originalToken, ...originalLayout } = original;
  const { token: reversedToken, ...reversedLayout } = reversed;
  assert.deepEqual(reversedLayout, originalLayout);
  assert.notEqual(originalToken, reversedToken);
  assert.deepEqual(await f.snapshot(), initial);
  assert.deepEqual(await watcher.drain(), []);

  await mutate(ownerSocket, { ...update(source.id, { tags: ['Zèbre', 'Atelier'] }), expectedTags: source.tags });
  const relabelled = await f.snapshot();
  assert.equal((await watcher.drain()).length, 1);
  result(await f.cluster(editor, confirmation(input, original)), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), relabelled);
  const renamedInput = attempt(editorSocket.draftScope);
  const renamed = await preview(f, renamedInput);
  await mutate(ownerSocket, update(source.id, { text: 'Texte révisé avant confirmation' }));
  const edited = await f.snapshot();
  assert.equal((await watcher.drain()).length, 1);
  result(await f.cluster(editor, confirmation(renamedInput, renamed)), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), edited);
  assert.deepEqual(await watcher.drain(), []);

  const restrictedInput = attempt(editorSocket.draftScope);
  const beforeRestriction = await preview(f, restrictedInput);
  await f.publish(true);
  result(await f.cluster(editor, confirmation(restrictedInput, beforeRestriction)), 403, 'board_replication_restricted');
  result(await f.cluster(editor, attempt(editorSocket.draftScope), { action: 'preview' }), 403, 'board_replication_restricted');
  assert.deepEqual(await f.snapshot(), edited);
  assert.deepEqual(await watcher.drain(), []);
  assert.equal((await preview(f, attempt(ownerSocket.draftScope), owner)).copies.length, 1);

  const singleInput = attempt(editorSocket.draftScope, [single.id, untagged.id]);
  const singlePlan = await preview(f, singleInput);
  assert.deepEqual(singlePlan.copies, []);
  const { receipt: movedOnly } = result(await f.cluster(editor, confirmation(singleInput, singlePlan)), 201);
  assert.deepEqual(movedOnly.copyIds, []);
  await expectBatch(watcher, editor, movedOnly, [...singlePlan.groups.map(({ frame }) => ({ kind: 'create', object: frame })),
    ...positions(singlePlan.notes)]);
  const undo = history(editorSocket.draftScope, movedOnly.requestId, 'undo');
  result(await f.cluster(editor, undo, { action: 'history' }), 200);
  await watcher.drain();

  await f.publish(false);
  const copyInput = attempt(editorSocket.draftScope);
  const copyPlan = await preview(f, copyInput);
  const { receipt: copied } = result(await f.cluster(editor, confirmation(copyInput, copyPlan)), 201);
  await watcher.drain();
  const detach = history(editorSocket.draftScope, copied.requestId, 'undo');
  result(await f.cluster(editor, detach, { action: 'history' }), 200);
  await watcher.drain();
  await f.publish(true);
  const beforeRedo = await f.snapshot();
  result(await f.cluster(editor, history(editorSocket.draftScope, detach.requestId, 'redo'), { action: 'history' }),
    403, 'board_replication_restricted');
  assert.deepEqual(await f.snapshot(), beforeRedo);
  assert.deepEqual(await watcher.drain(), []);
});

test('one durable tag batch preserves originals and connections, and undo protects contributions', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const { owner, editor, reader, ownerSocket } = f;
  const [editorSocket, watcher] = await Promise.all([f.open(editor), f.open(reader)]);
  const scope = editorSocket.draftScope;
  const initial = await f.snapshot();
  const input = attempt(scope);
  const plan = await preview(f, input);
  assert.deepEqual(plan.groups.map(({ tag, frame, originalCount, copyCount }) => [tag, frame.text, originalCount, copyCount]),
    [['zèbre', 'Zèbre', 1, 0], ['école', 'ÉCOLE', 1, 1], [null, 'Sans étiquette', 1, 0]]);
  assert.deepEqual(plan.notes.map(note => note.id), [source.id, single.id, untagged.id]);
  assert.deepEqual(plan.copies.map(({ sourceId, parentId }) => [sourceId, parentId]), [[source.id, plan.groups[1].frame.id]]);
  const initialNote = byId(initial, source.id);
  const { prototypeTargetId, ...copiedFields } = initialNote;
  assert.equal(prototypeTargetId, prototype.id);
  const { id: copyId, x, y, w, h, parentId: frameParentId } = plan.copies[0];
  const duplicate = { ...copiedFields, id: copyId, x, y, w, h, frameParentId };
  const publish = confirmation(input, plan);
  const responses = await Promise.all([f.cluster(editor, publish), f.cluster(editor, publish)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
  const { receipt } = responses[0].data;
  assert.deepEqual(responses[1].data, { receipt });
  const frameIds = plan.groups.map(({ frame }) => frame.id);
  const creation = [...plan.groups.map(({ frame }) => ({ kind: 'create', object: frame })), { kind: 'create', object: duplicate },
    ...positions(plan.notes)];
  assert.deepEqual(receipt, { requestId: input.requestId, frameId: frameIds[0], frameIds, copyIds: [copyId],
    firstRevision: initial.revision + 1, lastRevision: initial.revision + creation.length });
  await expectBatch(watcher, editor, receipt, creation);
  const saved = await f.snapshot();
  assert.equal(saved.revision, receipt.lastRevision);
  assert.equal(saved.objects.length, initial.objects.length + 4);
  assert.deepEqual(byId(saved, copyId), duplicate);
  for (const { id, x, y, parentId } of plan.notes) {
    assert.deepEqual(byId(saved, id), { ...byId(initial, id), x, y, frameParentId: parentId });
  }
  for (const object of [outside, connector, prototype]) assert.deepEqual(byId(saved, object.id), byId(initial, object.id));
  for (const placement of [...plan.notes, ...plan.copies]) {
    const frame = byId(saved, placement.parentId);
    assert.ok(placement.x > frame.x && placement.y > frame.y && placement.x + placement.w < frame.x + frame.w
      && placement.y + placement.h < frame.y + frame.h);
  }
  result(await f.cluster(editor, { ...publish, noteIds: [...selected].reverse() }), 409, 'note_cluster_request_changed');

  async function protectedUndo(code) {
    await watcher.drain();
    const before = await f.snapshot();
    result(await f.cluster(editor, history(scope, receipt.requestId, 'undo'), { action: 'history' }), 409, code);
    assert.deepEqual(await f.snapshot(), before);
    assert.deepEqual(await watcher.drain(), []);
  }
  const noteFeedback = result(await f.call(owner, '/comments', { method: 'POST', body: { text: 'Retour sur la copie', objectId: copyId } }), 201).comment;
  await protectedUndo('note_cluster_referenced');
  result(await f.call(owner, `/comments/${noteFeedback.id}?expectedVersion=0`, { method: 'DELETE' }), 200);
  const changedFrame = plan.groups[1].frame;
  await mutate(ownerSocket, update(changedFrame.id, { text: 'Zone renommé' }));
  await protectedUndo('note_cluster_changed');
  await mutate(ownerSocket, update(changedFrame.id, { text: changedFrame.text }));
  const extra = { ...connector, id: 'new-connection-to-copy', fromId: copyId };
  await mutate(ownerSocket, { kind: 'create', object: extra });
  await protectedUndo('note_cluster_referenced');
  await mutate(ownerSocket, { kind: 'delete', objectId: extra.id });
  await watcher.drain();

  const beforeLink = await f.snapshot();
  const linked = result(await f.call(owner, '/synced-copies', { method: 'POST', body: {
    id: randomUUID(), sourceBoardId: f.boardId, sourceObjectId: copyId, draftScope: ownerSocket.draftScope, x: 650, y: 730,
  } }), 201);
  assert.equal(linked.revision, beforeLink.revision + 1);
  assert.notEqual(linked.copyId, copyId);
  const linkPackets = await watcher.drain();
  assert.equal(linkPackets.length, 2);
  const [linkCommit, linkHint] = linkPackets;
  assert.equal(linkCommit.type, 'op');
  assert.equal(linkCommit.revision, linked.revision);
  assert.equal(linkCommit.op.object.id, linked.copyId);
  assert.deepEqual(linkHint, { type: 'synced-copies-added' });
  const { copies } = result(await f.call(reader, '/synced-copies'), 200);
  assert.deepEqual(copies.map(({ id, source }) => [id, source]), [[linked.copyId, { boardId: f.boardId, objectId: copyId }]]);
  await protectedUndo('note_cluster_referenced');
  await mutate(ownerSocket, { kind: 'delete', objectId: linked.copyId });
  assert.equal((await f.snapshot()).revision, linked.revision + 1);
  const unlinkPackets = await watcher.drain();
  assert.equal(unlinkPackets.length, 1);
  assert.equal(unlinkPackets[0].op.objectId, linked.copyId);
  assert.equal(unlinkPackets[0].revision, linked.revision + 1);
  assert.deepEqual(result(await f.call(reader, '/synced-copies'), 200), { copies: [] });

  const newSingleText = 'Retouche indépendante sur une note sans copie';
  await mutate(ownerSocket, update(single.id, { text: newSingleText }));
  await watcher.drain();

  const beforeUndo = await f.snapshot();
  const undo = history(scope, receipt.requestId, 'undo');
  result(await f.cluster(reader, undo, { action: 'history' }), 403, 'forbidden');
  const { receipt: undone } = result(await f.cluster(editor, undo, { action: 'history' }), 200);
  assert.equal(undone.firstRevision, beforeUndo.revision + 1);
  await expectBatch(watcher, editor, undone, [...positions(plan.notes.map(({ id, before }) => ({ id, ...before }))),
    ...[...frameIds, copyId].reverse().map(objectId => ({ kind: 'delete', objectId }))]);
  const detached = await f.snapshot();
  assert.equal(detached.objects.length, initial.objects.length);
  for (const before of initial.objects) {
    const current = byId(detached, before.id);
    assert.deepEqual(current, { ...before, ...(selected.includes(before.id) && { frameParentId: null }),
      ...(before.id === single.id && { text: newSingleText }) });
  }

  const redo = history(scope, undo.requestId, 'redo');
  const redoneResponse = result(await f.cluster(editor, redo, { action: 'history' }), 200);
  const { receipt: redone } = redoneResponse;
  assert.equal(redone.firstRevision, detached.revision + 1);
  assert.equal(redone.frameIds.length, frameIds.length);
  assert.equal(redone.copyIds.length, 1);
  assert.equal(new Set([...frameIds, copyId, ...redone.frameIds, ...redone.copyIds]).size, 8);
  const replacementFrames = new Map(frameIds.map((id, index) => [id, redone.frameIds[index]]));
  const newFrames = plan.groups.map(({ frame }) => ({ ...frame, id: replacementFrames.get(frame.id) }));
  const newCopy = { ...duplicate, id: redone.copyIds[0], frameParentId: replacementFrames.get(duplicate.frameParentId) };
  await expectBatch(watcher, editor, redone, [...newFrames.map(object => ({ kind: 'create', object })), { kind: 'create', object: newCopy },
    ...positions(plan.notes.map(note => ({ ...note, parentId: replacementFrames.get(note.parentId) })))]);
  const restored = await f.snapshot();
  assert.equal(restored.revision, redone.lastRevision);
  assert.deepEqual(byId(restored, newCopy.id), newCopy);
  assert.deepEqual(byId(restored, connector.id), byId(initial, connector.id));
  assert.equal(byId(restored, single.id).text, newSingleText);
  for (const retired of [...frameIds, copyId]) assert.equal(byId(restored, retired), undefined);

  await f.restart();
  const restarted = await f.open(reader);
  assert.deepEqual(result(await f.cluster(editor, redo, { action: 'history' }), 200), redoneResponse);
  assert.deepEqual(result(await f.cluster(editor, publish), 200), { receipt });
  assert.deepEqual(await f.snapshot(), restored);
  assert.deepEqual(await restarted.drain(), []);
});

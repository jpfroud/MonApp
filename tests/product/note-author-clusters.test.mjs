import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const namesake = 'Camille Témoignage';
const privateName = 'Aube Travail privé';
const note = (id, x, y, text) => ({ id, type: 'sticky', x, y, w: 150, h: 100, text });
const archived = note('note-importee', 20, 80, 'Contribution issue d’une archive');
const firstNote = note('original-a', -40, -60, 'Première contribution');
const secondNote = note('original-b', 240, 120, 'Deuxième contribution');
const byId = (scene, id) => scene.objects.find(object => object.id === id);
const attempt = (draftScope, noteIds, publishNames = false) => ({ draftScope, noteIds, publishNames, requestId: randomUUID() });
const history = (draftScope, previousRequestId, direction) => ({ draftScope, previousRequestId, direction, requestId: randomUUID() });
const confirm = (input, plan) => ({ ...input, previewToken: plan.token });

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function fixture(t, names) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const users = await Promise.all(names.map(name => account(app.url, name)));

  async function call(actor, path, { method = 'GET', body, pin = actor.id } = {}) {
    const response = await fetch(`${app.url}${path}`, {
      method, signal: AbortSignal.timeout(5_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'X-Canevif-Language': 'fr', Cookie: actor.cookie, Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  function board(id) {
    const path = `/api/boards/${id}`;
    return {
      call: (actor, suffix, options) => call(actor, `${path}${suffix}`, options),
      cluster: (actor, body, suffix = '', pin = actor.id) => call(actor, `${path}/note-author-clusters${suffix}`,
        { method: 'POST', body, pin }),
      async snapshot(actor) {
        const { revision, objects } = result(await call(actor, path), 200);
        return { revision, objects };
      },
      async open(actor) {
        const live = connectBoard(app.url, id, actor.cookie);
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
      },
    };
  }
  return { users, call, board, async restart() { await stop(); app = await start(); } };
}

async function mutate(client, change) {
  const op = { id: randomUUID(), ...change };
  client.live.send({ type: 'op', op, draftScope: client.draftScope });
  const reply = await client.live.next(event => event.op?.id === op.id || event.opId === op.id);
  assert.equal(reply.type, 'op', reply.code);
}

async function preview(board, editor, input) {
  const { preview: plan } = result(await board.cluster(editor, input, '/preview'), 200);
  assert.match(plan.token, /^\d{13}\.[A-Za-z0-9_-]{43}$/u);
  assert.deepEqual(Object.keys(plan).sort(), ['copies', 'groups', 'notes', 'token']);
  assert.deepEqual(plan.copies, []);
  return plan;
}

async function batch(watcher, actor, receipt, plan) {
  const packets = await watcher.drain();
  assert.equal(packets.length, 1);
  const [packet] = packets;
  assert.equal(packet.type, 'ops');
  const { operations } = packet;
  assert.deepEqual(Object.keys(receipt).sort(), ['copyIds', 'firstRevision', 'frameId', 'frameIds', 'lastRevision', 'requestId']);
  assert.deepEqual(receipt.copyIds, []);
  assert.equal(receipt.frameId, receipt.frameIds[0]);
  assert.equal(receipt.lastRevision, receipt.firstRevision + operations.length - 1);
  assert.deepEqual(operations.map(entry => entry.revision), operations.map((_, index) => receipt.firstRevision + index));
  assert.ok(operations.every(entry => entry.userId === actor.id));
  if (plan) {
    assert.deepEqual(receipt.frameIds, plan.groups.map(({ frame }) => frame.id));
    assert.deepEqual(operations.map(({ op: { id, ...op } }) => op), [
      ...plan.groups.map(({ frame }) => ({ kind: 'create', object: frame })),
      ...plan.notes.map(({ id, x, y, parentId }) => ({ kind: 'update', objectId: id, patch: { x, y, frameParentId: parentId } })),
    ]);
  }
  return operations;
}

test('group by author separates namesakes, preserves anonymity, and only publishes names after consent', { timeout: 24_000 }, async t => {
  const f = await fixture(t, ['Lou Propriétaire', 'Lina Édition', namesake, namesake, privateName, 'Noé Lecture', 'Noor Extérieur']);
  const [owner, editor, first, second, privateAuthor, reader, outsider] = f.users;
  const { board: created } = result(await f.call(owner, '/api/boards/import', { method: 'POST', body: {
    name: 'Provenance des notes', objects: [archived],
  } }), 201);
  const b = f.board(created.id);
  const grant = (member, role = 'editor') => b.call(owner, '/share', { method: 'POST', body: { email: member.email, role } });
  const revoke = member => b.call(owner, `/share?email=${encodeURIComponent(member.email)}`, { method: 'DELETE' });
  for (const member of [editor, first, second, privateAuthor]) result(await grant(member), 200);
  result(await grant(reader, 'viewer'), 200);
  const [ownerView, firstView, secondView, editing] = await Promise.all([owner, first, second, editor].map(b.open));
  await mutate(firstView, { kind: 'create', object: firstNote });
  await mutate(secondView, { kind: 'create', object: secondNote });
  const workshop = (actor, body) => b.call(actor, '/private-workshop', { method: 'POST', body });
  const { round: { id: roundId } } = result(await workshop(owner, { action: 'start', anonymous: true, allowOthersToClose: false }), 200);
  const anonymousText = 'Contribution publiée anonymement';
  result(await workshop(privateAuthor, { action: 'save-note', roundId, noteId: randomUUID(), text: anonymousText, x: 380, y: 210 }), 200);
  result(await workshop(owner, { action: 'close', roundId }), 200);
  const { objects } = await b.snapshot(reader);
  const anonymous = objects.find(object => object.text === anonymousText);
  assert.ok(anonymous?.id);
  await mutate(ownerView, { kind: 'delete', objectId: anonymous.id });
  await mutate(ownerView, { kind: 'create', object: anonymous });
  const initial = await b.snapshot(reader);
  const watcher = await b.open(reader);
  const selected = [archived.id, secondNote.id, anonymous.id, firstNote.id];
  const input = attempt(editing.draftScope, selected);

  const { publishNames, ...missingConsent } = input;
  result(await b.cluster(editor, missingConsent, '/preview'), 400, 'invalid_request');
  result(await b.cluster(editor, { ...input, publishNames: 'true' }, '/preview'), 400, 'invalid_request');
  result(await b.cluster(editor, input, '/preview', owner.id), 403, 'note_cluster_account_changed');
  result(await b.cluster(reader, input, '/preview'), 403, 'forbidden');
  result(await b.cluster(outsider, input, '/preview'), 404, 'board_not_found');

  function verifyPrivacy(plan) {
    for (const group of plan.groups) {
      const shape = ['frame', 'kind', 'noteCount', ...(group.kind === 'active' ? ['displayName'] : [])].sort();
      assert.deepEqual(Object.keys(group).sort(), shape);
    }
    for (const placement of plan.notes) assert.deepEqual(Object.keys(placement).sort(), ['before', 'h', 'id', 'parentId', 'w', 'x', 'y']);
    const wire = JSON.stringify(plan);
    for (const value of [first.id, second.id, privateAuthor.id, privateName, first.email, second.email, privateAuthor.email]) {
      assert.equal(wire.includes(value), false);
    }
  }
  const neutral = await preview(b, editor, input);
  verifyPrivacy(neutral);
  assert.deepEqual(neutral.groups.map(({ kind, displayName, frame, noteCount }) => [kind, displayName, frame.text, noteCount]), [
    ['active', namesake, 'Auteur 1', 1], ['active', namesake, 'Auteur 2', 1],
    ['anonymous', undefined, 'Contributions anonymes', 1], ['unknown', undefined, 'Attribution indisponible', 1],
  ]);
  const groupOf = id => neutral.groups.find(group => group.frame.id === neutral.notes.find(placement => placement.id === id).parentId);
  assert.equal(groupOf(archived.id).kind, 'unknown');
  assert.equal(groupOf(anonymous.id).kind, 'anonymous');
  assert.notEqual(groupOf(firstNote.id).frame.id, groupOf(secondNote.id).frame.id);
  result(await b.cluster(editor, { ...confirm(input, neutral), publishNames: true }), 409, 'note_cluster_changed');
  result(await b.cluster(editor, { ...confirm(input, neutral), publishNames: undefined }), 400, 'invalid_request');
  assert.deepEqual(await b.snapshot(reader), initial);
  assert.deepEqual(await watcher.drain(), []);

  const closed = once(secondView.live.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  result(await revoke(second), 200);
  assert.equal((await closed)[0], 1008);
  result(await b.cluster(editor, confirm(input, neutral)), 409, 'note_cluster_changed');
  const afterRevoke = await preview(b, editor, attempt(editing.draftScope, selected));
  assert.deepEqual(afterRevoke.groups.map(({ kind, noteCount }) => [kind, noteCount]), [['active', 1], ['anonymous', 1], ['unknown', 2]]);
  assert.deepEqual(await b.snapshot(reader), initial);
  assert.deepEqual(await watcher.drain(), []);
  result(await grant(second), 200);

  const neutralInput = attempt(editing.draftScope, selected);
  const neutralPlan = await preview(b, editor, neutralInput);
  const { receipt: neutralReceipt } = result(await b.cluster(editor, confirm(neutralInput, neutralPlan)), 201);
  const neutralOps = await batch(watcher, editor, neutralReceipt, neutralPlan);
  const neutralScene = await b.snapshot(reader);
  assert.equal(neutralScene.revision, neutralReceipt.lastRevision);
  for (const payload of [neutralScene, neutralOps, neutralReceipt]) {
    const wire = JSON.stringify(payload);
    for (const value of [namesake, first.id, second.id, privateAuthor.id, privateName, 'displayName']) assert.equal(wire.includes(value), false);
  }
  const newText = 'Suite écrite par un membre sur la note originale';
  await mutate(ownerView, { kind: 'update', objectId: firstNote.id, patch: { text: newText } });
  await watcher.drain();
  const { receipt: ungrouped } = result(await b.cluster(editor, history(editing.draftScope, neutralReceipt.requestId, 'undo'), '/history'), 200);
  await batch(watcher, editor, ungrouped);
  const afterUndo = await b.snapshot(reader);
  assert.equal(afterUndo.revision, ungrouped.lastRevision);
  assert.equal(byId(afterUndo, firstNote.id).text, newText);
  assert.ok(afterUndo.objects.every(object => object.type === 'sticky' && (object.frameParentId ?? null) === null));

  const namedInput = attempt(editing.draftScope, selected, true);
  const named = await preview(b, editor, namedInput);
  verifyPrivacy(named);
  assert.deepEqual(named.groups.filter(group => group.kind === 'active').map(({ frame }) => frame.text), [`${namesake} · 1`, `${namesake} · 2`]);
  const namedBody = confirm(namedInput, named);
  const { receipt } = result(await b.cluster(editor, namedBody), 201);
  await batch(watcher, editor, receipt, named);
  const persisted = await b.snapshot(reader);
  assert.deepEqual(receipt.frameIds.map(id => byId(persisted, id).text), named.groups.map(({ frame }) => frame.text));
  await f.restart();
  const renewed = await b.open(reader);
  assert.deepEqual(result(await b.cluster(editor, namedBody), 200), { receipt });
  assert.deepEqual(await b.snapshot(reader), persisted);
  assert.deepEqual(await renewed.drain(), []);

  const frameId = receipt.frameId;
  const { comment } = result(await b.call(owner, '/comments', { method: 'POST', body: { text: 'Contribution sur la zone', objectId: frameId } }), 201);
  const undo = history(editing.draftScope, receipt.requestId, 'undo');
  result(await b.cluster(editor, undo, '/history'), 409, 'note_cluster_referenced');
  assert.deepEqual(await b.snapshot(reader), persisted);
  assert.deepEqual(await renewed.drain(), []);
  result(await b.call(owner, `/comments/${comment.id}?expectedVersion=0`, { method: 'DELETE' }), 200);
  const { receipt: detached } = result(await b.cluster(editor, undo, '/history'), 200);
  await batch(renewed, editor, detached);
  const detachedScene = await b.snapshot(reader);
  assert.equal(detachedScene.revision, detached.lastRevision);
  assert.equal(byId(detachedScene, firstNote.id).text, newText);
  result(await revoke(second), 200);
  result(await b.cluster(editor, history(editing.draftScope, detached.requestId, 'redo'), '/history'), 409, 'note_cluster_changed');
  assert.deepEqual(await b.snapshot(reader), detachedScene);
  assert.deepEqual(await renewed.drain(), []);
});

test('classification is rechecked before author names can become public titles', { timeout: 18_000 }, async t => {
  const f = await fixture(t, ['Lou Propriétaire', 'Lina Édition']);
  const [owner, editor] = f.users;
  const { organization } = result(await f.call(owner, '/api/organizations', { method: 'POST', body: { name: 'Organisation de recette' } }), 201);
  const org = `/api/organizations/${organization.id}`;
  const { space } = result(await f.call(owner, `${org}/spaces`, { method: 'POST', body: { name: 'Ateliers' } }), 201);
  const { token } = result(await f.call(owner, `${org}/invites`, { method: 'POST' }), 201);
  result(await f.call(editor, '/api/organization-invites/redeem', { method: 'POST', body: { token } }), 200);
  result(await f.call(owner, `/api/spaces/${space.id}/members/${editor.id}`, { method: 'PUT', body: { role: 'editor' } }), 200);
  const label = { id: 'team', name: 'Équipe', description: '', color: 'teal', guidelineUrl: null };
  const policy = `${org}/classification`;
  async function publish(expectedVersion, restrictReplication) {
    const { state } = result(await f.call(owner, policy, { method: 'PUT', body: { expectedVersion,
      catalog: { labels: [{ ...label, ...(restrictReplication && { restrictReplication }) }], defaultId: label.id },
    } }), 200);
    return result(await f.call(owner, `${policy}/publish`, { method: 'POST', body: { expectedVersion: state.version } }), 200).state;
  }
  const { version } = await publish(0, false);
  const { board } = result(await f.call(owner, '/api/boards', { method: 'POST', body: { name: 'Tableau classifié', spaceId: space.id } }), 201);
  const b = f.board(board.id);
  const [ownerView, editing] = await Promise.all([owner, editor].map(b.open));
  await mutate(ownerView, { kind: 'create', object: firstNote });
  await mutate(editing, { kind: 'create', object: secondNote });
  const input = attempt(editing.draftScope, [firstNote.id, secondNote.id], true);
  const named = await preview(b, editor, input);
  const baseline = await b.snapshot(owner);
  await ownerView.drain();
  await publish(version, true);
  result(await b.cluster(editor, confirm(input, named)), 403, 'board_replication_restricted');
  result(await b.cluster(editor, attempt(editing.draftScope, input.noteIds, true), '/preview'), 403, 'board_replication_restricted');
  assert.deepEqual(await b.snapshot(owner), baseline);
  assert.deepEqual(await ownerView.drain(), []);
  assert.deepEqual((await preview(b, owner, attempt(ownerView.draftScope, input.noteIds, true))).groups.map(group => group.frame.text).sort(),
    [owner.name, editor.name].sort());
  const neutralInput = attempt(editing.draftScope, input.noteIds);
  const neutral = await preview(b, editor, neutralInput);
  const { receipt } = result(await b.cluster(editor, confirm(neutralInput, neutral)), 201);
  await batch(ownerView, editor, receipt, neutral);
});

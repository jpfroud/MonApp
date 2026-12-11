import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function response(promise, expected = 200) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  return data;
}

function presentation(client, step) {
  return client.next(message => message.type === 'shared-presentation' && message.presentation?.step === step)
    .then(message => message.presentation);
}

function expectRejection(client, type, fields, code) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.socket.off('message', receive);
      reject(new Error(`WebSocket error timed out: ${code}`));
    }, 3_000);
    function receive(raw) {
      const message = JSON.parse(String(raw));
      if (message.type !== 'error') return;
      clearTimeout(timer);
      client.socket.off('message', receive);
      try { assert.equal(message.code, code); resolve(); } catch (error) { reject(error); }
    }
    client.socket.on('message', receive);
    send(client, type, fields);
  });
}

function send(client, action, fields = {}) {
  client.send({ type: `shared-presentation-${action}`, draftScope: client.snapshot.draftScope, ...fields });
}

test('shared outline focus attests one native note without widening legacy state or writing the board', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const connections = [];
  t.after(async () => {
    try { await Promise.all(connections.map(connection => connection.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id } });
  const frame = { id: randomUUID(), type: 'frame', text: 'Cadre de référence', x: -610, y: 120, w: 440, h: 270 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Cap indigo', x: 120, y: 60, w: 162, h: 110,
    stickySketch: [[[180, 680], [810, 410]]], linkUrl: 'https://example.test/plan-prive' };
  const unpinned = { ...note, id: randomUUID(), text: 'Sans repère', x: 360 };
  const { board } = await response(call(owner, '/api/boards/import', 'POST',
    { name: 'Cadrage partagé du plan', objects: [frame, note, unpinned] }), 201);
  const path = `/api/boards/${board.id}`;
  const outlinePath = path + '/presentation-outline';
  await Promise.all([[editor, 'editor'], [reader, 'viewer']].map(([actor, role]) =>
    response(call(owner, path + '/share', 'POST', { email: actor.email, role }))));

  async function connect(actor, compatible = true) {
    const flags = compatible ? [['presentationOutline', '1'], ['presentationOutlineFocus', '1']] : [];
    const client = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...flags]);
    connections.push(client);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.equal(snapshot.presentationOutlineFocus, compatible ? true : undefined);
    return { ...client, snapshot };
  }
  async function write(client, kind, fields) {
    const op = { id: randomUUID(), kind, ...fields };
    client.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    const commit = await client.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    return commit.revision;
  }
  async function scene() {
    const { revision, objects } = await response(call(owner, path));
    return { revision, objects };
  }

  const [host, member, viewer, legacy] = await Promise.all([connect(owner), connect(editor), connect(reader), connect(reader, false)]);
  const initialScene = await scene();
  const { outline: empty } = await response(call(owner, outlinePath));
  const outlineMutation = (action, expectedVersion, observedRevision) => call(owner, outlinePath, 'PATCH', {
    action, expectedVersion, observedRevision, objectId: note.id, draftScope: host.snapshot.draftScope,
  });
  const { outline: pinned } = await response(outlineMutation('add', empty.version, initialScene.revision));
  const [{ generation }] = pinned.steps;
  assert.ok(Number.isSafeInteger(generation));

  send(host, 'start');
  const opened = await presentation(host, 0);
  const fields = { id: opened.id, step: 0, objectId: note.id, generation };
  await expectRejection(host, 'outline-focus', fields, 'shared_presentation_outline_unavailable');
  send(host, 'mode', { id: opened.id, step: 0, mode: 'canvas' });
  const active = { ...fields, step: 1 };
  await presentation(host, active.step);
  await expectRejection(member, 'outline-focus', active, 'shared_presentation_host_required');
  await expectRejection(host, 'outline-focus', { ...active, text: note.text }, 'invalid_request');
  await expectRejection(host, 'outline-focus', { ...active, generation: 1.5 }, 'invalid_request');
  await expectRejection(host, 'outline-focus', { ...active, generation: generation + 10 }, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-focus', { ...active, objectId: unpinned.id }, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-focus', fields, 'shared_presentation_changed');
  assert.deepEqual(await scene(), initialScene);

  send(host, 'outline-focus', active);
  const focused = await presentation(viewer, 2);
  const publicCanvas = { id: opened.id, step: 2, frameId: frame.id, index: 0, count: 1, canvas: true, host: opened.host };
  assert.deepEqual(focused, {
    ...publicCanvas, outlineTarget: { id: note.id, generation, sourceRevision: initialScene.revision },
  });
  assert.deepEqual(await presentation(legacy, 2), publicCanvas);
  assert.deepEqual(await scene(), initialScene);

  const styledRevision = await write(member, 'update', { objectId: note.id, patch: { fill: '#f1daa2' } });
  const late = await connect(reader);
  assert.equal(late.snapshot.revision, styledRevision);
  assert.deepEqual(await presentation(late, 2), {
    ...publicCanvas, outlineTarget: { id: note.id, generation, sourceRevision: styledRevision },
  });

  const hiddenRevision = await write(member, 'update', { objectId: note.id, patch: { opacity: 0 } });
  assert.deepEqual(await presentation(viewer, 3), { ...publicCanvas, step: 3 });
  assert.equal((await scene()).revision, hiddenRevision);
  const visibleRevision = await write(member, 'update', { objectId: note.id, patch: { opacity: 1 } });
  const visibleAgain = await connect(reader);
  assert.deepEqual(await presentation(visibleAgain, 3), { ...publicCanvas, step: 3 });
  send(host, 'outline-focus', { ...active, step: 3 });
  const expectedTarget = { id: note.id, generation, sourceRevision: visibleRevision };
  assert.deepEqual((await presentation(viewer, 4)).outlineTarget, expectedTarget);
  const boundsPath = path + '/appearance/canvas-bounds';
  const setBounds = (expectedVersion, bounds) => response(call(owner, boundsPath, 'PATCH', {
    expectedVersion, bounds, draftScope: host.snapshot.draftScope,
  }));
  await setBounds(0, { width: 560, height: 900 });
  assert.deepEqual(await presentation(viewer, 5), { ...publicCanvas, step: 5 });
  await expectRejection(host, 'outline-focus', { ...active, step: 5 }, 'shared_presentation_outline_unavailable');
  await setBounds(1, null);
  send(host, 'outline-focus', { ...active, step: 5 });
  assert.deepEqual((await presentation(viewer, 6)).outlineTarget, expectedTarget);

  send(host, 'handoff', { id: opened.id, step: 6, targetUserId: editor.id });
  const { offer } = await member.next(message => message.type === 'shared-presentation-offer' && message.offer?.sessionId === opened.id);
  send(member, 'accept', { id: opened.id, offerId: offer.id });
  const handedOff = await presentation(viewer, 7);
  assert.equal(handedOff.host.id, editor.id);
  assert.equal(handedOff.canvas, true);
  assert.equal(Object.hasOwn(handedOff, 'outlineTarget'), false);
  await expectRejection(host, 'outline-focus', { ...active, step: 7 }, 'shared_presentation_host_required');
  send(member, 'outline-focus', { ...active, step: 7 });
  assert.deepEqual((await presentation(viewer, 8)).outlineTarget, expectedTarget);

  const beforeRemove = await scene();
  assert.deepEqual((await response(outlineMutation('remove', pinned.version, visibleRevision))).outline.steps, []);
  assert.deepEqual(await presentation(viewer, 9), { ...handedOff, step: 9 });
  await expectRejection(member, 'outline-focus', { ...active, step: 9 }, 'shared_presentation_outline_unavailable');
  assert.deepEqual(await scene(), beforeRemove);
});

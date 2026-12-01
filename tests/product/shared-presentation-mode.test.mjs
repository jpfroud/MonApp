import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

function presentation(client, matches) {
  return client.next(event => event.type === 'shared-presentation' && matches(event.presentation))
    .then(event => event.presentation);
}

function hostFields(state) {
  const { canControl, frameIds, ...projection } = state;
  assert.equal(canControl, true);
  return projection;
}

function command(client, type, fields = {}) {
  client.send({ type: `shared-presentation-${type}`, ...fields, draftScope: client.scope });
}

function setMode(client, { id, step }, mode) {
  command(client, 'mode', { id, step, mode });
}

async function expectError(client, code, action, opId) {
  action();
  await client.next(event => event.type === 'error' && event.code === code && (opId === undefined || event.opId === opId));
}

async function transfer(host, target, user, state) {
  command(host, 'handoff', { id: state.id, step: state.step, targetUserId: user.id });
  const { offer } = await target.next(event => event.type === 'shared-presentation-offer' && event.offer?.sessionId === state.id);
  command(target, 'accept', { id: state.id, offerId: offer.id });
  return presentation(target, next => next?.canControl && next.step === state.step + 1);
}

test('live canvas mode is transient, keeps the frame and follows the host socket across transfers', { timeout: 14_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    try {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
    } finally {
      await database.close();
    }
  });
  const [owner, editor, viewer] = await Promise.all(['Nora', 'Sacha', 'Camille'].map(name => account(app.url, name)));
  const frames = ['Introduction', 'Décisions', 'Conclusion'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: 500 * index, y: 0, w: 420, h: 260,
  }));
  const imported = await request(app.url, '/api/boards/import', {
    method: 'POST', cookie: owner.cookie, body: { name: 'Un interlude sur le tableau', objects: frames },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    const grant = await request(app.url, `${path}/share`, {
      method: 'POST', cookie: owner.cookie, body: { email: user.email, role },
    });
    assert.equal(grant.status, 200);
  }
  async function open(user) {
    const socket = connectBoard(app.url, boardId, user.cookie);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(event => event.type === 'snapshot');
    return { ...socket, snapshot, scope: snapshot.draftScope ?? randomUUID() };
  }
  const [host, editorTab, audience] = await Promise.all([open(owner), open(editor), open(viewer)]);
  const frameIds = frames.map(frame => frame.id);
  command(host, 'start');
  const opened = await presentation(host, state => state?.step === 0);
  assert.deepEqual(opened.frameIds, frameIds);
  command(host, 'frame', { id: opened.id, step: opened.step, frameId: frames[1].id });
  const current = await presentation(audience, state => state?.step === 1);
  assert.deepEqual(current, {
    id: opened.id, step: 1, frameId: frames[1].id, index: 1, count: 3, host: { id: owner.id, name: owner.name },
  });
  await expectError(audience, 'forbidden', () => setMode(audience, current, 'canvas'));
  await expectError(editorTab, 'shared_presentation_host_required', () => setMode(editorTab, current, 'canvas'));
  setMode(host, current, 'canvas');
  const interlude = { ...current, step: current.step + 1, canvas: true };
  assert.deepEqual(await presentation(audience, state => state?.step === interlude.step), interlude);
  assert.deepEqual(await presentation(host, state => state?.step === interlude.step), { ...interlude, canControl: true });
  await expectError(host, 'shared_presentation_changed', () => setMode(host, current, 'frames'));
  await expectError(host, 'shared_presentation_canvas_active', () => command(host, 'frame', {
    id: interlude.id, step: interlude.step, frameId: frames[2].id,
  }));
  setMode(host, interlude, 'canvas');

  const sticky = { id: randomUUID(), type: 'sticky', text: 'Décision ajoutée pendant le direct', x: 120, y: 128, w: 150, h: 112 };
  const denied = { id: randomUUID(), kind: 'create', object: { ...sticky, id: randomUUID() } };
  await expectError(audience, 'forbidden', () => audience.send({ type: 'op', op: denied }), denied.id);
  const op = { id: randomUUID(), kind: 'create', object: sticky };
  editorTab.send({ type: 'op', op, draftScope: editorTab.scope });
  assert.equal((await audience.next(event => event.type === 'op' && event.op.id === op.id)).revision,
    host.snapshot.revision + 1);

  const transferred = await transfer(host, editorTab, editor, interlude);
  const underEditor = { ...interlude, step: interlude.step + 1, host: { id: editor.id, name: editor.name } };
  assert.deepEqual(hostFields(transferred), underEditor);
  assert.deepEqual(transferred.frameIds, frameIds);
  assert.deepEqual(await presentation(audience, state => state?.step === underEditor.step), underEditor);
  const late = await open(viewer);
  assert.deepEqual(await presentation(late, state => state?.id === opened.id), underEditor);
  await expectError(host, 'shared_presentation_host_required', () => setMode(host, underEditor, 'frames'));

  setMode(editorTab, underEditor, 'frames');
  const framesAgain = { ...current, step: underEditor.step + 1, host: underEditor.host };
  assert.deepEqual(await presentation(audience, state => state?.step === framesAgain.step), framesAgain);
  const returned = await transfer(editorTab, host, owner, framesAgain);
  const underOwner = { ...current, step: framesAgain.step + 1 };
  assert.deepEqual(hostFields(returned), underOwner);
  assert.deepEqual(returned.frameIds, frameIds);
  assert.deepEqual(await presentation(late, state => state?.step === underOwner.step), underOwner);
  command(host, 'frame', { id: opened.id, step: underOwner.step, frameId: frames[2].id });
  assert.deepEqual(await presentation(audience, state => state?.step === underOwner.step + 1), {
    ...underOwner, step: underOwner.step + 1, index: 2, frameId: frames[2].id,
  });
  command(host, 'stop', { id: opened.id });
  assert.equal(await presentation(audience, state => state === null), null);
  const snapshot = await request(app.url, path, { cookie: viewer.cookie });
  assert.equal(snapshot.data.revision, host.snapshot.revision + 1);
  assert.deepEqual(snapshot.data.objects.filter(object => object.type === 'sticky').map(object => object.id), [sticky.id]);
});

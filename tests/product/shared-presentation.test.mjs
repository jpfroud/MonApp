import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const frame = (text, x, options = {}) => ({
  id: randomUUID(), type: 'frame', text, x, y: 0, w: 440, h: 280, ...options,
});
const unrelatedScope = randomUUID();

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const connections = [];
  t.after(async () => {
    try {
      await Promise.all(connections.map(connection => connection.close()));
      await app.close();
    } finally {
      await database.close();
    }
  });
  const [owner, editor, reader] = await Promise.all(
    ['Alix', 'Charlie', 'Sam'].map(name => account(app.url, name)),
  );
  const first = frame('Premier', 0);
  const middle = frame('Milieu', 600);
  const last = frame('Dernier', 1200);
  const omitted = frame('Hors du parcours', 1800);
  const child = frame('Zone imbriquée', 30, { y: 30, w: 150, h: 110, frameParentId: first.id });
  const objects = [middle, child, omitted, first, last];
  const sequence = [first, child, omitted, middle, last].map(({ id }) => ({ id, omitted: id === omitted.id }));

  function call(user, path, method = 'GET', body) {
    return request(app.url, path, { cookie: user.cookie, method, body });
  }

  async function makeBoard(name, boardObjects = objects, presentationSequence = sequence) {
    const result = await call(owner, '/api/boards/import', 'POST', {
      name, objects: boardObjects, presentationSequence,
    });
    assert.equal(result.status, 201);
    return result.data.board.id;
  }

  const id = await makeBoard('Présentation collective');
  async function grant(user, role) {
    const result = await call(owner, `${boardPath(id)}/share`, 'POST', { email: user.email, role });
    assert.equal(result.status, 200);
  }
  await grant(editor, 'editor');
  await grant(reader, 'viewer');

  async function open(user, boardId = id) {
    const client = connectBoard(app.url, boardId, user.cookie);
    connections.push(client);
    const messages = [];
    client.socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    return { ...client, messages, snapshot };
  }

  return { id, owner, editor, reader, first, middle, last, omitted, child, call, makeBoard, grant, open };
}

function presentation(client, predicate) {
  return client.next(message => message.type === 'shared-presentation' && predicate(message.presentation));
}

function publicState(state) {
  assert.ok(state.id.length > 0);
  const { frameIds, canControl, ...projection } = state;
  assert.equal(canControl, true);
  assert.deepEqual(Object.keys(projection).sort(), ['count', 'frameId', 'host', 'id', 'index', 'step']);
  return projection;
}

function nextError(client, code, action) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      client.socket.off('message', receive);
      reject(new Error(`WebSocket error timed out: ${code}`));
    }, 4_000);
    function receive(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== 'error' || message.code !== code) return;
      clearTimeout(timeout);
      client.socket.off('message', receive);
      resolve(message);
    }
    client.socket.on('message', receive);
    action();
  });
}

function start(client, draftScope = client.snapshot.draftScope ?? unrelatedScope) {
  client.send({ type: 'shared-presentation-start', draftScope });
}

function select(client, state, frameId, step = state.step, draftScope = client.snapshot.draftScope ?? unrelatedScope) {
  client.send({ type: 'shared-presentation-frame', id: state.id, step, frameId, draftScope });
}

function stop(client, state, draftScope = client.snapshot.draftScope) {
  client.send({ type: 'shared-presentation-stop', id: state.id, draftScope });
}

async function fence(client, sentinel, userId) {
  client.send({ type: 'presence', x: sentinel, y: 83, active: true });
  await client.next(message => message.type === 'presence' && message.peers.some(peer => (
    peer.x === sentinel && peer.userId === userId && peer.active
  )));
}

test('shared presentation is pinned to the host socket and shares only the current frame with board readers', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await f.open(f.owner);
  const otherTab = await f.open(f.owner);
  const editor = await f.open(f.editor);
  const reader = await f.open(f.reader);
  const foreign = await f.open(f.owner, await f.makeBoard('Autre tableau'));
  const revision = host.snapshot.revision;
  assert.ok(host.snapshot.draftScope);
  assert.equal(host.snapshot.draftScope, otherTab.snapshot.draftScope);
  assert.equal(reader.snapshot.draftScope, undefined);

  await nextError(reader, 'forbidden', () => start(reader));
  await nextError(host, 'write_scope_changed', () => start(host, foreign.snapshot.draftScope));
  start(host);
  const { presentation: opened } = await presentation(host, state => state?.step === 0);
  const projected = publicState(opened);
  assert.deepEqual(projected, {
    id: opened.id, step: 0, frameId: f.first.id, index: 0, count: 3,
    host: { id: f.owner.id, name: f.owner.name },
  });
  assert.deepEqual(opened.frameIds, [f.first.id, f.middle.id, f.last.id]);
  for (const socket of [otherTab, editor, reader]) {
    assert.deepEqual((await presentation(socket, state => state?.id === opened.id)).presentation, projected);
  }
  await nextError(editor, 'shared_presentation_active', () => start(editor));
  await nextError(reader, 'forbidden', () => select(reader, opened, f.middle.id));
  await nextError(editor, 'shared_presentation_host_required', () => select(editor, opened, f.middle.id));
  await nextError(otherTab, 'shared_presentation_host_required', () => stop(otherTab, opened));
  await nextError(foreign, 'shared_presentation_changed', () => select(foreign, opened, f.middle.id));

  select(host, opened, f.middle.id);
  const atMiddle = { ...projected, step: 1, frameId: f.middle.id, index: 1 };
  assert.deepEqual((await presentation(host, state => state?.step === 1)).presentation, { ...atMiddle, canControl: true });
  assert.deepEqual((await presentation(reader, state => state?.step === 1)).presentation, atMiddle);
  const late = await f.open(f.reader);
  assert.deepEqual((await presentation(late, state => state?.id === opened.id)).presentation, atMiddle);
  assert.deepEqual(late.messages.filter(message => ['snapshot', 'shared-presentation'].includes(message.type))
    .map(message => message.type), ['snapshot', 'shared-presentation']);

  stop(host, opened);
  assert.deepEqual(await presentation(late, state => state === null), { type: 'shared-presentation', presentation: null });
  await fence(foreign, 571, f.owner.id);
  assert.deepEqual(foreign.messages.filter(message => message.type === 'shared-presentation'), []);
  const after = await f.call(f.owner, boardPath(f.id));
  assert.equal(after.data.revision, revision);
});

test('only eligible frames from the frozen sequence can be selected and a removed frame cannot return', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await f.open(f.owner);
  const reader = await f.open(f.reader);
  const revision = host.snapshot.revision;
  start(host);
  const { presentation: opened } = await presentation(host, state => state?.step === 0);
  const sequencePath = `${boardPath(f.id)}/presentation-sequence`;
  const sequence = (await f.call(f.owner, sequencePath)).data.sequence;
  const updated = await f.call(f.owner, sequencePath, 'PATCH', {
    expectedVersion: sequence.version, draftScope: host.snapshot.draftScope,
    frames: [...sequence.frames].reverse().map(entry => ({ ...entry, omitted: entry.id === f.middle.id })),
  });
  assert.equal(updated.status, 200);
  for (const invalid of [f.child.id, f.omitted.id]) {
    await nextError(host, 'shared_presentation_frame_unavailable', () => select(host, opened, invalid));
  }
  select(host, opened, f.middle.id);
  const { presentation: middle } = await presentation(reader, state => state?.frameId === f.middle.id);
  await presentation(host, state => state?.step === middle.step);
  const beforeResync = host.messages.length;
  await nextError(host, 'shared_presentation_changed', () => select(host, middle, f.first.id, opened.step));
  assert.deepEqual(host.messages.slice(beforeResync).filter(message => message.type === 'shared-presentation'), [{
    type: 'shared-presentation', presentation: {
      ...middle, canControl: true, frameIds: [f.first.id, f.middle.id, f.last.id],
    },
  }]);
  await nextError(host, 'shared_presentation_changed', () => select(host, { ...middle, id: randomUUID() }, f.first.id));

  const op = { id: randomUUID(), kind: 'delete', objectId: f.middle.id };
  host.send({ type: 'op', op, draftScope: host.snapshot.draftScope });
  assert.equal((await host.next(message => message.type === 'op' && message.op.id === op.id)).revision, revision + 1);
  const afterRemoval = { ...middle, step: middle.step + 1, frameId: f.last.id, index: 1, count: 2 };
  assert.deepEqual((await presentation(reader, state => state?.frameId === f.last.id)).presentation, afterRemoval);
  assert.deepEqual((await presentation(host, state => state?.frameId === f.last.id)).presentation, {
    ...afterRemoval, canControl: true, frameIds: [f.first.id, f.last.id],
  });
  const recovery = await f.call(f.owner, `${boardPath(f.id)}/history/${revision + 1}`, 'POST', {
    draftScope: host.snapshot.draftScope, operationId: randomUUID(),
  });
  assert.equal(recovery.status, 200);
  await nextError(host, 'shared_presentation_frame_unavailable', () => select(host, afterRemoval, f.middle.id));
  select(host, afterRemoval, f.first.id);
  assert.deepEqual((await presentation(reader, state => state?.step === afterRemoval.step + 1)).presentation, {
    ...afterRemoval, step: afterRemoval.step + 1, frameId: f.first.id, index: 0,
  });
});

test('host downgrade and a private workshop end the session without restoring it on reapproval', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await f.open(f.editor);
  const ownerTab = await f.open(f.owner);
  const reader = await f.open(f.reader);
  start(host);
  const { presentation: initial } = await presentation(reader, state => state?.step === 0);

  await f.grant(f.editor, 'viewer');
  await presentation(reader, state => state === null);
  await host.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  await nextError(host, 'forbidden', () => start(host, unrelatedScope));
  await f.grant(f.editor, 'editor');
  const reapproved = await host.next(message => message.type === 'snapshot' && message.board.role === 'editor'
    && message.draftScope !== host.snapshot.draftScope);
  await nextError(host, 'write_scope_changed', () => start(host));
  const late = await f.open(f.reader);
  await fence(late, 612, f.reader.id);
  assert.deepEqual(late.messages.filter(message => message.type === 'shared-presentation'), []);

  start(host, reapproved.draftScope);
  const { presentation: next } = await presentation(late, state => state?.id !== initial.id && state?.step === 0);
  const workshop = await f.call(f.owner, `${boardPath(f.id)}/private-workshop`, 'POST', {
    action: 'start', anonymous: true, allowOthersToClose: false,
  });
  assert.equal(workshop.status, 200);
  await presentation(late, state => state === null);
  await nextError(ownerTab, 'shared_presentation_private', () => start(ownerTab));
  const closed = await f.call(f.owner, `${boardPath(f.id)}/private-workshop`, 'POST', {
    action: 'close', roundId: workshop.data.round.id,
  });
  assert.equal(closed.status, 200);
  await nextError(host, 'shared_presentation_changed', () => select(host, next, f.middle.id, next.step, reapproved.draftScope));
  start(ownerTab);
  const { presentation: restarted } = await presentation(late, state => state?.step === 0 && state.host.id === f.owner.id);
  assert.notEqual(restarted.id, next.id);
  assert.deepEqual(restarted.host, { id: f.owner.id, name: f.owner.name });
  const lastReader = await f.open(f.reader);
  await presentation(lastReader, state => state?.id === restarted.id);
  await ownerTab.close();
  assert.deepEqual(await presentation(lastReader, state => state === null), {
    type: 'shared-presentation', presentation: null,
  });
  assert.equal((await f.call(f.owner, boardPath(f.id))).data.revision, host.snapshot.revision);
});

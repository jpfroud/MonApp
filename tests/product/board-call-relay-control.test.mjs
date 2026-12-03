import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { jwtVerify } from 'jose';
import { createBoardCallRelayControl } from '../../server/board-call-relay-control.mjs';
import { createBoardCallRelayLifecycle } from '../../server/board-call-relay-lifecycle.mjs';

const instant = 1_800_000_000_123;
const issuer = 'synthetic-roomservice-issuer';
const secret = randomBytes(32).toString('hex');
const key = new TextEncoder().encode(secret);
const roomName = randomUUID();
const mediaIdentity = randomUUID();
const relayInstance = Object.freeze({ id: randomUUID() });
const scope = Object.freeze({ roomName, relayInstanceId: relayInstance.id });
const participant = Object.freeze({ ...scope, mediaIdentity });
const endpoint = '/twirp/livekit.RoomService/';

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(payload));
}

const missingRoom = { code: 'not_found', msg: 'requested room does not exist' };
const missingParticipant = { code: 'not_found', msg: 'participant does not exist' };

async function fixture(t, respond, options) {
  const instance = new AbortController();
  const requests = [];
  const errors = [];
  const server = createServer((request, response) => {
    void (async () => {
      const { payload, protectedHeader } = await jwtVerify(request.headers.authorization?.slice('Bearer '.length), key,
        { algorithms: ['HS256'], issuer, currentDate: new Date(instant) });
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const record = { method: request.method, path: request.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        payload, protectedHeader, hasPrivateHeaders: ['cookie', 'origin', 'x-forwarded-host'].some(header => header in request.headers) };
      requests.push(record);
      await respond(record, response);
    })().catch(error => { errors.push(error.name); response.destroy(); });
  }).listen(0, '127.0.0.1');
  t.after(async () => {
    instance.abort();
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    assert.deepEqual(errors, []);
  });
  await once(server, 'listening');
  const config = { relayInstance, relayOrigin: `http://127.0.0.1:${server.address().port}`, issuer, secret,
    instanceSignal: instance.signal, now: () => instant, ...options };
  return { control: createBoardCallRelayControl(config), config, requests, retire: () => instance.abort() };
}

test('RoomService sends only fixed methods and exact bodies with the minimum private grants', async t => {
  const { control, requests } = await fixture(t, ({ path, body }, response) => {
    const method = path.slice(endpoint.length);
    if (method === 'CreateRoom') return json(response, 200, { name: body.name, maxParticipants: 25 });
    if (method === 'ListRooms') return json(response, 200, { rooms: [{ name: body.names[0] }] });
    if (method === 'GetParticipant') return json(response, 200, { identity: body.identity });
    return json(response, 200, {});
  });
  assert.equal(await control.createRoom({ ...scope, maxParticipants: 99, metadata: 'ignored' }), true);
  assert.equal(await control.inspectRoom(scope), 'present');
  assert.equal(await control.removeParticipant(participant), 'removed');
  assert.equal(await control.inspectParticipant(participant), 'present');
  assert.equal(await control.deleteRoom(scope), 'deleted');
  const expected = [
    ['CreateRoom', { name: roomName, maxParticipants: 25, emptyTimeout: 60, departureTimeout: 45 }, 'roomCreate'],
    ['ListRooms', { names: [roomName] }, 'roomList'],
    ['RemoveParticipant', { room: roomName, identity: mediaIdentity }, 'roomAdmin'],
    ['GetParticipant', { room: roomName, identity: mediaIdentity }, 'roomAdmin'],
    ['DeleteRoom', { room: roomName }, 'roomCreate'],
  ];
  assert.equal(requests.length, expected.length);
  for (const [index, [method, body, grant]] of expected.entries()) {
    const record = requests[index];
    assert.equal(record.method, 'POST');
    assert.equal(record.path, endpoint + method);
    assert.deepEqual(record.body, body);
    assert.deepEqual(record.protectedHeader, { alg: 'HS256', typ: 'JWT' });
    assert.deepEqual(record.payload.video, { room: roomName, [grant]: true });
    assert.equal(record.payload.exp - record.payload.iat, 10);
    assert.equal(record.payload.nbf, record.payload.iat);
    assert.equal(record.hasPrivateHeaders, false);
  }
});

test('room creation requires the exact name and capacity returned by the relay', async t => {
  const replies = [{ name: randomUUID(), maxParticipants: 25 }, { name: roomName, maxParticipants: 26 },
    { name: roomName }, { name: roomName, maxParticipants: '25' }, { name: roomName, maxParticipants: 25, max_participants: 25 },
    { name: roomName, max_participants: 25 }];
  const { control } = await fixture(t, (_, response) => json(response, 200, replies.shift()));
  for (let count = 0; count < 5; count++) assert.equal(await control.createRoom(scope), false);
  assert.equal(await control.createRoom(scope), true);
});

test('a typed DeleteRoom absence needs the exact ListRooms proof before the lifecycle releases a room', async t => {
  let listReply = { rooms: [{ name: randomUUID() }] };
  let typed = false;
  const { control, requests } = await fixture(t, ({ path, body }, response) => {
    if (path === endpoint + 'CreateRoom') return json(response, 200, { name: body.name, maxParticipants: 25 });
    if (path === endpoint + 'DeleteRoom') {
      if (typed) return json(response, 404, missingRoom);
      response.writeHead(404, { 'Content-Type': 'text/plain' });
      response.end('Fixture route absent');
      return;
    }
    return json(response, 200, listReply);
  });
  const lifecycle = createBoardCallRelayLifecycle(control);
  const target = { boardId: 'fixture-board', generation: 'generation-a', relayInstance };
  const handle = lifecycle.open(target);
  assert.equal((await handle.ready).status, 'open');
  assert.equal(await lifecycle.cutoff(handle), false);
  assert.deepEqual(requests.map(request => request.path), [endpoint + 'CreateRoom', endpoint + 'DeleteRoom']);
  typed = true;
  assert.equal(await lifecycle.reconcile(handle), false);
  assert.deepEqual(requests.at(-1).body, { names: [handle.roomName] });
  listReply = { rooms: [], code: 'unrelated' };
  assert.equal(await lifecycle.reconcile(handle), false);
  assert.equal(lifecycle.open({ ...target, generation: 'generation-b' }), null);
  listReply = {};
  assert.equal(await lifecycle.reconcile(handle), true);
  assert.equal((await lifecycle.open({ ...target, generation: 'generation-b' }).ready).status, 'open');
});

test('participant removal confirms only the captured identity through a separate typed lookup', async t => {
  const permitRemoval = Promise.withResolvers();
  const started = Promise.withResolvers();
  let answer = { status: 404, body: missingParticipant };
  const { control, requests } = await fixture(t, async ({ path, body }, response) => {
    if (path === endpoint + 'RemoveParticipant') {
      started.resolve();
      await permitRemoval.promise;
      return json(response, 404, missingParticipant);
    }
    if (answer.status === 200) assert.equal(body.identity, mediaIdentity);
    return json(response, answer.status, answer.body);
  });
  const mutable = { ...participant };
  const withdrawn = control.cutoffParticipant(mutable);
  await started.promise;
  mutable.mediaIdentity = randomUUID();
  mutable.roomName = randomUUID();
  permitRemoval.resolve();
  assert.equal(await withdrawn, true);
  assert.deepEqual(requests.map(request => request.body), Array(2).fill({ room: roomName, identity: mediaIdentity }));

  for (const reply of [{ status: 404, body: { code: 'bad_route', msg: 'path unavailable' } },
    { status: 404, body: { code: 'not_found', msg: 'unrelated' } }, { status: 200, body: { identity: randomUUID() } },
    { status: 200, body: { identity: mediaIdentity } }]) {
    answer = reply;
    assert.equal(await control.cutoffParticipant(participant), false);
  }
});

const ordinaryMediaSources = ['CAMERA', 'MICROPHONE'];
const screenMediaSources = ['MICROPHONE', 'SCREEN_SHARE'];
const participantPermissions = { canPublish: true, canSubscribe: true, canPublishData: false, canUpdateMetadata: false,
  canSubscribeMetrics: false, canManageAgentSession: false, hidden: false, recorder: false, agent: false };

function participantWithSources(sources, tracks = []) {
  return { identity: mediaIdentity, sid: 'PA_SYNTHETIC', state: 'ACTIVE', tracks: tracks.map(source => ({ source })),
    permission: { can_publish: true, can_subscribe: true, can_publish_data: false, can_update_metadata: false,
      can_subscribe_metrics: false, can_manage_agent_session: false, hidden: false, recorder: false, agent: false,
      can_publish_sources: sources } };
}

test('screen permission replaces the exact private published sources and confirms the same participant', async t => {
  let permittedSources;
  const { control, requests } = await fixture(t, ({ path, body }, response) => {
    if (path === endpoint + 'UpdateParticipant') permittedSources = body.permission.canPublishSources;
    return json(response, 200, participantWithSources(permittedSources, ['MICROPHONE']));
  });
  const mutable = { ...participant };
  const change = control.setParticipantScreenSources(mutable, true);
  mutable.mediaIdentity = randomUUID();
  assert.equal(await change, true);
  assert.equal(await control.setParticipantScreenSources(participant, false), true);
  assert.deepEqual(requests.map(({ body, path, payload, hasPrivateHeaders }) => ({ body, path, grant: payload.video, hasPrivateHeaders })),
    [screenMediaSources, ordinaryMediaSources].flatMap(canPublishSources => [
      { body: { room: roomName, identity: mediaIdentity, permission: { ...participantPermissions, canPublishSources } },
        path: endpoint + 'UpdateParticipant', grant: { room: roomName, roomAdmin: true }, hasPrivateHeaders: false },
      { body: { room: roomName, identity: mediaIdentity }, path: endpoint + 'GetParticipant',
        grant: { room: roomName, roomAdmin: true }, hasPrivateHeaders: false },
    ]));
});

test('stale or uncertain screen permission results stay unconfirmed', async t => {
  let observed;
  let ack = participantWithSources(ordinaryMediaSources);
  const { control, requests } = await fixture(t, ({ path }, response) =>
    json(response, 200, path === endpoint + 'UpdateParticipant' ? ack : observed));
  assert.equal(await control.setParticipantScreenSources({ ...participant, relayInstanceId: 'stale' }, true), false);
  assert.equal(await control.setParticipantScreenSources(participant, 'false'), false);
  assert.equal(requests.length, 0);
  for (const change of [
    participantWithSources([]), participantWithSources(['CAMERA', 'CAMERA']), participantWithSources(screenMediaSources),
    participantWithSources(ordinaryMediaSources, ['SCREEN_SHARE']),
    { ...ack, sid: 'PA_REPLACED' }, { ...ack, identity: randomUUID() }, { ...ack, state: 'DISCONNECTED' },
    { ...ack, permission: { ...ack.permission, can_publish_data: true } },
  ]) {
    observed = change;
    assert.equal(await control.setParticipantScreenSources(participant, false), false);
  }
  ack = { ...ack, permission: { ...ack.permission, can_publish: 'true' } };
  const before = requests.length;
  assert.equal(await control.setParticipantScreenSources(participant, false), false);
  assert.equal(requests.length - before, 1);
});

test('screen permission cannot be confirmed after the relay incarnation is retired during lookup', async t => {
  const enteredLookup = Promise.withResolvers();
  const finishLookup = Promise.withResolvers();
  const relay = await fixture(t, async ({ path }, response) => {
    if (path === endpoint + 'GetParticipant') {
      enteredLookup.resolve();
      await finishLookup.promise;
    }
    json(response, 200, participantWithSources(screenMediaSources));
  });
  const pending = relay.control.setParticipantScreenSources(participant, true);
  await enteredLookup.promise;
  relay.retire();
  finishLookup.resolve();
  assert.equal(await pending, false);
  assert.equal(await relay.control.setParticipantScreenSources(participant, false), false);
  assert.deepEqual(relay.requests.map(({ path }) => path), [endpoint + 'UpdateParticipant', endpoint + 'GetParticipant']);
});

test('retirement or a mismatched incarnation never transfers a command to another relay', async t => {
  const firstReceived = Promise.withResolvers();
  const release = Promise.withResolvers();
  const a = await fixture(t, async (_, response) => {
    const closed = once(response, 'close');
    firstReceived.resolve({ closed });
    await release.promise;
    response.end();
  });
  const replacement = Object.freeze({ id: randomUUID() });
  const b = await fixture(t, (_, response) => json(response, 200, {}), { relayInstance: replacement });
  assert.equal(await b.control.deleteRoom(scope), undefined);
  assert.equal(await a.control.inspectRoom({ ...scope, roomName: 'not-opaque' }), undefined);
  assert.equal(await a.control.cutoffParticipant({ ...participant, mediaIdentity: 'not-opaque' }), false);
  assert.equal(a.requests.length, 0);
  assert.equal(b.requests.length, 0);

  const pending = a.control.deleteRoom(scope);
  const { closed } = await firstReceived.promise;
  a.retire();
  assert.equal(await pending, undefined);
  await closed;
  release.resolve();
  assert.equal(await a.control.createRoom(scope), false);
  assert.equal(await a.control.deleteRoom({ ...scope, relayInstanceId: replacement.id }), undefined);
  assert.equal(await b.control.deleteRoom({ ...scope, relayInstanceId: replacement.id }), 'deleted');
  assert.equal(a.requests.length, 1);
  assert.equal(b.requests.length, 1);
});

test('ambiguous and oversized relay replies stay private, and redirects are never followed', async t => {
  const responses = [
    response => { response.writeHead(307, { Location: '/must-not-follow' }); response.end(); },
    response => { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('invalid fixture response'); },
    response => { response.writeHead(200, { 'Content-Type': 'application/json' }); response.write(' '.repeat(64 * 1024)); response.end('{}'); },
    response => { response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': 65_537 }); response.end('{}'); },
    response => { response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }); response.end('{}'); },
    response => json(response, 503, { code: 'fixture-private-diagnostic' }),
  ];
  const { control, requests } = await fixture(t, (_, response) => responses.shift()(response));
  for (let count = 0; count < 6; count++) assert.equal(await control.inspectRoom(scope), undefined);
  assert.deepEqual(requests.map(request => request.path), Array(6).fill(endpoint + 'ListRooms'));
});

test('an unfinished private RoomService response is aborted after the bounded deadline', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const { control } = await fixture(t, (_, response) => {
    started.resolve({ closed: once(response, 'close') });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.write('{');
  }, { timeoutMs: 750 });
  const pending = control.createRoom(scope);
  const { closed } = await started.promise;
  assert.equal(await pending, false);
  await closed;
});

import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { jwtVerify, SignJWT } from 'jose';
import { createBoardCallAdmissions } from '../../server/board-call-admissions.mjs';
import { createBoardCallMediaTokens } from '../../server/board-call-media-tokens.mjs';
import { createBoardCallSignal } from '../../server/board-call-signal.mjs';

const instant = 1_800_000_000_123;
const issuer = 'synthetic-media-issuer';
const secret = randomBytes(32).toString('hex');
const key = new TextEncoder().encode(secret);
const roomName = randomUUID();
const mediaIdentity = randomUUID();
const validVideo = () => ({ room: roomName, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false,
  canPublishSources: ['camera', 'microphone'], canUpdateOwnMetadata: false, canSubscribeMetrics: false, canManageAgentSession: false });
const initialExpiration = Math.floor((instant + 60_456) / 1000);

function fixture() {
  let time = instant;
  return { tokens: createBoardCallMediaTokens({ issuer, secret, now: () => time }), advance: next => { time = next; } };
}

async function signed(claims = {}, { algorithm = 'HS256', credentialKey = key, header = {} } = {}) {
  const seconds = Math.floor(instant / 1000);
  return new SignJWT({ iss: issuer, sub: mediaIdentity, iat: seconds, nbf: seconds,
    exp: initialExpiration, video: validVideo(), ...claims })
    .setProtectedHeader({ alg: algorithm, typ: 'JWT', ...header }).sign(credentialKey);
}

test('issue participant credentials with expiry rounded down to the actual admission lease', async () => {
  const { tokens } = fixture();
  const issued = await tokens.issueParticipant({ roomName, mediaIdentity, leaseExpiresAt: instant + 60_456 });
  assert.ok(issued && typeof issued.token === 'string');
  assert.equal(issued.expiresAt, initialExpiration * 1000);
  const checked = await jwtVerify(issued.token, key, { algorithms: ['HS256'], issuer, currentDate: new Date(instant) });
  assert.deepEqual(checked.protectedHeader, { alg: 'HS256', typ: 'JWT' });
  assert.equal(checked.payload.sub, mediaIdentity);
  assert.deepEqual(checked.payload.video, validVideo());
  assert.equal(checked.payload.exp, initialExpiration);
  assert.equal(Object.hasOwn(checked.payload, 'kind'), false);
  assert.equal(Object.hasOwn(checked.payload, 'generationId'), false);
  assert.deepEqual(await tokens.verifyParticipant(issued.token), { roomName, mediaIdentity, expiresAt: issued.expiresAt });

  const receiveOnly = await tokens.issueParticipant({ roomName, mediaIdentity, leaseExpiresAt: instant + 60_456, canPublish: false });
  assert.ok(await tokens.verifyParticipant(receiveOnly.token));
  assert.equal((await jwtVerify(receiveOnly.token, key, { currentDate: new Date(instant) })).payload.video.canPublish, false);
  for (const args of [{ leaseExpiresAt: instant }, { leaseExpiresAt: instant + 1 }, { leaseExpiresAt: Infinity },
    { roomName: 'board-name' }, { mediaIdentity: 'account-name' }, { canPublish: 'true' }]) {
    assert.equal(await tokens.issueParticipant({ roomName, mediaIdentity, leaseExpiresAt: instant + 60_000, ...args }), null);
  }
});

test('accept the observed renewal shape only for a standard participant and a matching subject', async () => {
  const { tokens } = fixture();
  const expiresAt = Math.floor(instant / 1000) + 600;
  const renewal = { kind: 'standard', identity: mediaIdentity, exp: expiresAt };
  const scope = await tokens.verifyParticipant(await signed(renewal));
  assert.deepEqual(scope, { roomName, mediaIdentity, expiresAt: expiresAt * 1000 });
  assert(Object.isFrozen(scope));
  for (const claims of [
    { ...renewal, kind: 'agent' }, { ...renewal, identity: randomUUID() }, { ...renewal, identity: undefined },
    { ...renewal, kind: undefined }, { ...renewal, generationId: 'looks-authoritative' },
    { ...renewal, attributes: { role: 'owner' } }, { ...renewal, roomConfig: { egress: {} } },
  ]) assert.equal(await tokens.verifyParticipant(await signed(claims)), null);
});

test('reject signing, issuer and NumericDate ambiguity without returning token details', async () => {
  const { tokens, advance } = fixture();
  for (const credential of [
    await signed({}, { algorithm: 'HS384' }), await signed({}, { credentialKey: randomBytes(32) }),
    await signed({ iss: 'other-issuer' }), await signed({ exp: undefined }), await signed({ nbf: undefined }),
    await signed({ iat: undefined }), await signed({ sub: undefined }), await signed({ nbf: initialExpiration + 1 }),
    await signed({ iat: initialExpiration + 1 }), await signed({ exp: initialExpiration + 0.1 }),
    await signed({ sub: 'account-name' }), await signed({ video: { ...validVideo(), room: 'board-name' } }),
    await signed({}, { header: { kid: 'another-key' } }), await signed({}, { header: { typ: 'custom' } }),
    'malformed', 'x'.repeat(4097), null,
  ]) assert.equal(await tokens.verifyParticipant(credential), null);
  const valid = await signed();
  advance(initialExpiration * 1000 - 1);
  assert.ok(await tokens.verifyParticipant(valid));
  advance(initialExpiration * 1000);
  assert.equal(await tokens.verifyParticipant(valid), null);
});

test('a correctly signed service grant cannot authorize a participant or the browser route', async () => {
  const { tokens } = fixture();
  const service = await signed({ video: { ...validVideo(), roomAdmin: true } });
  const checked = await jwtVerify(service, key, { algorithms: ['HS256'], issuer, currentDate: new Date(instant) });
  assert.equal(checked.payload.video.roomAdmin, true);
  assert.equal(await tokens.verifyParticipant(service), null);
  let resolutions = 0;
  const admission = { generation: 'generation-a', mediaIdentity, accountId: 'account-a', sessionId: 'session-a', socket: {} };
  const gate = createBoardCallSignal({ publicOrigin: 'https://board.example.test', relayOrigin: 'http://media.internal:7880',
    verifyMediaToken: tokens.verifyParticipant,
    resolveAdmission: () => { resolutions++; return { admission, roomName }; },
  });
  assert.equal(await gate.prepare(request(service), 'upgrade'), null);
  assert.equal(resolutions, 0);
  for (const video of [
    { ...validVideo(), roomRecord: true }, { ...validVideo(), recorder: true }, { ...validVideo(), canPublishData: true },
    { ...validVideo(), canPublishData: undefined }, { ...validVideo(), canPublishData: 'false' },
    { ...validVideo(), canPublish: undefined }, { ...validVideo(), canSubscribe: undefined },
    { ...validVideo(), ingressAdmin: true }, { ...validVideo(), roomJoin: false }, { ...validVideo(), destinationRoom: randomUUID() },
  ]) assert.equal(await tokens.verifyParticipant(await signed({ video })), null);
});

test('only the two ordinary capture sources can be used to connect or resume', async () => {
  const { tokens } = fixture();
  const renewed = { kind: 'standard', identity: mediaIdentity };
  const allowed = await signed({ ...renewed, video: { ...validVideo(), canPublishSources: ['microphone', 'camera'] } });
  assert.ok(await tokens.verifyParticipant(allowed));
  for (const canPublishSources of [undefined, [], ['camera', 'camera'], ['camera'], ['screen_share', 'microphone'],
    ['camera', 'microphone', 'screen_share'], ['camera', 'microphone', 'screen_share_audio'], ['camera', 'unknown'], 'camera,microphone']) {
    assert.equal(await tokens.verifyParticipant(await signed({ ...renewed, video: { ...validVideo(), canPublishSources } })), null);
  }
  for (const field of ['canUpdateOwnMetadata', 'canSubscribeMetrics', 'canManageAgentSession']) {
    assert.equal(await tokens.verifyParticipant(await signed({ ...renewed, video: { ...validVideo(), [field]: true } })), null);
  }
  const publishedByRelay = await signed({ ...renewed, video: { ...validVideo(), canPublishSources: ['microphone', 'screen_share'] } });
  let resolutions = 0;
  const signal = createBoardCallSignal({ publicOrigin: 'https://board.example.test', relayOrigin: 'http://media.internal:7880',
    verifyMediaToken: tokens.verifyParticipant, resolveAdmission: () => { resolutions++; return null; } });
  assert.equal(await signal.prepare(request(publishedByRelay), 'upgrade'), null);
  assert.equal(resolutions, 0);
});

function request(credential) {
  return { method: 'GET', url: `/signal/rtc/v1?access_token=${credential}&join_request=YWJjZA%3D%3D`, headersDistinct: {
    host: ['board.example.test'], origin: ['https://board.example.test'], upgrade: ['websocket'], cookie: ['__Host-canevif_session=synthetic-fixture'],
  } };
}

test('current admission still controls a cryptographically valid renewal after withdrawal', async () => {
  const now = Date.now();
  const seconds = Math.floor(now / 1000);
  const tokens = createBoardCallMediaTokens({ issuer, secret });
  const registry = createBoardCallAdmissions('generation-a');
  const { admission } = registry.reserve({ accountId: 'account-a', sessionId: 'session-a', socket: {} });
  assert(registry.activate(admission));
  const renewed = await signed({ sub: admission.mediaIdentity, kind: 'standard', identity: admission.mediaIdentity,
    iat: seconds, nbf: seconds, exp: seconds + 600 });
  const signal = createBoardCallSignal({ publicOrigin: 'https://board.example.test', relayOrigin: 'http://media.internal:7880',
    verifyMediaToken: tokens.verifyParticipant,
    resolveAdmission: () => registry.isActive(admission) ? { admission, roomName } : null,
  });
  const pending = await signal.prepare(request(renewed), 'upgrade');
  assert.ok(pending);
  assert(registry.fence(admission));
  assert.ok(await tokens.verifyParticipant(renewed));
  assert.equal(await pending.forward(() => assert.fail('withdrawn participant reached relay')), null);
  assert.equal(await signal.prepare(request(renewed), 'upgrade'), null);
});

test('a provider renewal does not extend the authenticated application lease', async () => {
  let time = Date.now();
  const leaseExpiresAt = time + 60_000;
  const seconds = Math.floor(time / 1000);
  const tokens = createBoardCallMediaTokens({ issuer, secret, now: () => time });
  const registry = createBoardCallAdmissions('generation-a');
  const { admission } = registry.reserve({ accountId: 'account-a', sessionId: 'session-a', socket: {} });
  assert(registry.activate(admission));
  const initial = await tokens.issueParticipant({ roomName, mediaIdentity: admission.mediaIdentity, leaseExpiresAt });
  assert.ok(initial && initial.expiresAt <= leaseExpiresAt);
  const renewed = await signed({ sub: admission.mediaIdentity, kind: 'standard', identity: admission.mediaIdentity,
    iat: seconds, nbf: seconds, exp: seconds + 600 });
  const signal = createBoardCallSignal({ publicOrigin: 'https://board.example.test', relayOrigin: 'http://media.internal:7880',
    verifyMediaToken: tokens.verifyParticipant,
    resolveAdmission: () => time < leaseExpiresAt && registry.isActive(admission) ? { admission, roomName } : null,
  });
  const pending = await signal.prepare(request(renewed), 'upgrade');
  assert.ok(pending);
  time = leaseExpiresAt;
  assert.equal(await tokens.verifyParticipant(initial.token), null);
  assert.ok(await tokens.verifyParticipant(renewed));
  assert(registry.isActive(admission));
  assert.equal(await pending.forward(() => assert.fail('expired application lease reached relay')), null);
  assert.equal(await signal.prepare(request(renewed), 'upgrade'), null);
});

test('require an explicit issuer and HS256 key material at setup without echoing credentials', () => {
  for (const settings of [{ issuer: '' }, { secret: '' }, { secret: 'too-short' }, { now: false }]) {
    assert.throws(() => createBoardCallMediaTokens({ issuer, secret, ...settings }), { message: 'Invalid media token configuration.' });
  }
});

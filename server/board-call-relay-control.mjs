import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { SignJWT } from 'jose';

const opaqueId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const roomCapacity = 25;
const responseLimit = 64 * 1024;
const serviceTokenLifetimeSeconds = 10;
const roomMissing = 'requested room does not exist';
const participantMissing = 'participant does not exist';
const grants = Object.freeze({ CreateRoom: 'roomCreate', DeleteRoom: 'roomCreate', ListRooms: 'roomList',
  RemoveParticipant: 'roomAdmin', GetParticipant: 'roomAdmin', UpdateParticipant: 'roomAdmin' });
const screenSources = ['MICROPHONE', 'SCREEN_SHARE'];
const ordinarySources = ['CAMERA', 'MICROPHONE'];
const publisherPermissions = [
  ['canPublish', 'can_publish', true], ['canSubscribe', 'can_subscribe', true],
  ['canPublishData', 'can_publish_data', false], ['canUpdateMetadata', 'can_update_metadata', false],
  ['canSubscribeMetrics', 'can_subscribe_metrics', false], ['canManageAgentSession', 'can_manage_agent_session', false],
  ['hidden', 'hidden', false], ['recorder', 'recorder', false], ['agent', 'agent', false],
];
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isOpaqueId = value => typeof value === 'string' && opaqueId.test(value);

function parseOrigin(value) {
  let url;
  try { url = new URL(value); } catch {}
  if (!url || !['http:', 'https:'].includes(url.protocol) || (value !== url.origin && value !== `${url.origin}/`)) {
    throw new TypeError('Invalid private relay origin.');
  }
  return url;
}

async function readReply(response, signal) {
  const { statusCode, headers } = response;
  const contentType = headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  const advertised = headers['content-length'];
  if (![200, 404].includes(statusCode) || contentType !== 'application/json' || headers['content-encoding'] !== undefined
    || (advertised !== undefined && Number(advertised) > responseLimit)) {
    response.destroy();
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > responseLimit) {
      response.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  if (signal.aborted || !response.complete) return null;
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
  return isRecord(data) ? { status: statusCode, data } : null;
}

function post(origin, method, values, token, signal) {
  const destination = new URL(`/twirp/livekit.RoomService/${method}`, origin);
  const send = origin.protocol === 'https:' ? httpsRequest : httpRequest;
  const body = JSON.stringify(values);
  return new Promise((resolve, reject) => {
    const request = send(destination, { method: 'POST', signal, agent: false, maxHeaderSize: 8192, headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
    } }, response => resolve(readReply(response, signal)));
    request.on('error', reject);
    request.end(body);
  });
}

function notFound(reply, message) {
  return reply?.status === 404 && reply.data.code === 'not_found' && reply.data.msg === message;
}

function verifiedScreenParticipant(reply, identity, sources) {
  if (reply?.status !== 200 || reply.data.identity !== identity || reply.data.state !== 'ACTIVE') return null;
  const { sid, permission, tracks } = reply.data;
  if (typeof sid !== 'string' || !sid || sid.length > 128 || !isRecord(permission)
    || Object.keys(permission).length !== publisherPermissions.length + 1
    || !publisherPermissions.every(([, field, value]) => permission[field] === value)) return null;
  const advertised = permission.can_publish_sources;
  if (!Array.isArray(advertised) || advertised.length !== sources.length || !sources.every(source => advertised.includes(source))
    || !Array.isArray(tracks) || !tracks.every(track => isRecord(track) && sources.includes(track.source))) return null;
  return sid;
}

/** Fixed private endpoint for one trusted relay incarnation. The supervisor retires instanceSignal
 * before recycling its address, and gives the replacement fresh credentials. A transport abort
 * only invalidates this adapter. Verified process stoppage is tracked separately by the lifecycle.
 */
export function createBoardCallRelayControl({ relayInstance, relayOrigin, issuer, secret, instanceSignal,
  timeoutMs = 1500, now = Date.now }) {
  const origin = parseOrigin(relayOrigin);
  const relayInstanceId = relayInstance?.id;
  const key = typeof secret === 'string' ? new TextEncoder().encode(secret) : null;
  if (!relayInstance || typeof relayInstance !== 'object' || !Object.isFrozen(relayInstance)
    || typeof relayInstanceId !== 'string' || !relayInstanceId || !(instanceSignal instanceof AbortSignal)
    || typeof issuer !== 'string' || !issuer.trim() || !key || key.length < 32 || typeof now !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) {
    throw new TypeError('Invalid relay control configuration.');
  }

  function roomTarget(scope) {
    const roomName = scope?.roomName;
    return scope?.relayInstanceId === relayInstanceId && isOpaqueId(roomName) ? roomName : null;
  }

  function participantTarget(scope) {
    const room = roomTarget(scope);
    const identity = scope?.mediaIdentity;
    return room && isOpaqueId(identity) ? { room, identity } : null;
  }

  async function rpc(method, room, body) {
    if (instanceSignal.aborted) return null;
    const deadline = performance.now() + timeoutMs;
    const signal = AbortSignal.any([instanceSignal, AbortSignal.timeout(timeoutMs)]);
    const timely = () => !signal.aborted && performance.now() < deadline;
    try {
      const current = now();
      if (!Number.isSafeInteger(current) || current < 0) return null;
      const issuedAt = Math.floor(current / 1000);
      // RoomAdmin is checked against the grant's room by LiveKit. RoomCreate and RoomList are
      // broader provider permissions. For those methods the fixed request body confines the target.
      const video = { room, [grants[method]]: true };
      const token = await new SignJWT({ video }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setIssuer(issuer)
        .setIssuedAt(issuedAt).setNotBefore(issuedAt).setExpirationTime(issuedAt + serviceTokenLifetimeSeconds).sign(key);
      if (!timely()) return null;
      const reply = await post(origin, method, body, token, signal);
      return timely() ? reply : null;
    } catch { return null; }
  }

  async function createRoom(scope) {
    const name = roomTarget(scope);
    if (!name) return false;
    const reply = await rpc('CreateRoom', name, { name, maxParticipants: roomCapacity, emptyTimeout: 60, departureTimeout: 45 });
    if (reply?.status !== 200 || reply.data.name !== name) return false;
    const camel = Object.hasOwn(reply.data, 'maxParticipants');
    const proto = Object.hasOwn(reply.data, 'max_participants');
    return camel !== proto && (camel ? reply.data.maxParticipants : reply.data.max_participants) === roomCapacity;
  }

  async function deleteRoom(scope) {
    const room = roomTarget(scope);
    if (!room) return undefined;
    const reply = await rpc('DeleteRoom', room, { room });
    if (reply?.status === 200 && Object.keys(reply.data).length === 0) return 'deleted';
    if (notFound(reply, roomMissing)) return 'not_found';
  }

  async function inspectRoom(scope) {
    const room = roomTarget(scope);
    if (!room) return undefined;
    const reply = await rpc('ListRooms', room, { names: [room] });
    if (reply?.status !== 200) return undefined;
    const fields = Object.keys(reply.data);
    if (fields.length === 0) return 'absent';
    const { rooms } = reply.data;
    if (fields.length !== 1 || !Array.isArray(rooms)) return undefined;
    if (rooms.length === 0) return 'absent';
    if (rooms.length === 1 && rooms[0]?.name === room) return 'present';
  }

  async function removeParticipant(scope) {
    const target = participantTarget(scope);
    if (!target) return undefined;
    const reply = await rpc('RemoveParticipant', target.room, target);
    if (reply?.status === 200 && Object.keys(reply.data).length === 0) return 'removed';
    if (notFound(reply, participantMissing) || notFound(reply, roomMissing)) return 'not_found';
  }

  async function inspectParticipant(scope) {
    const target = participantTarget(scope);
    if (!target) return undefined;
    const reply = await rpc('GetParticipant', target.room, target);
    if (reply?.status === 200 && reply.data.identity === target.identity) return 'present';
    if (notFound(reply, participantMissing) || notFound(reply, roomMissing)) return 'absent';
  }

  async function cutoffParticipant(scope) {
    const target = participantTarget(scope);
    if (!target) return false;
    const exact = Object.freeze({ relayInstanceId, roomName: target.room, mediaIdentity: target.identity });
    const removal = await removeParticipant(exact);
    if (removal !== 'removed' && removal !== 'not_found') return false;
    return await inspectParticipant(exact) === 'absent';
  }

  async function setParticipantScreenSources(scope, sharing) {
    const target = participantTarget(scope);
    if (!target || typeof sharing !== 'boolean') return false;
    const canPublishSources = sharing ? screenSources : ordinarySources;
    const permission = { ...Object.fromEntries(publisherPermissions.map(([field, , value]) => [field, value])), canPublishSources };
    const updated = await rpc('UpdateParticipant', target.room, { ...target, permission });
    const sid = verifiedScreenParticipant(updated, target.identity, canPublishSources);
    if (!sid) return false;
    const observed = await rpc('GetParticipant', target.room, target);
    return !instanceSignal.aborted && verifiedScreenParticipant(observed, target.identity, canPublishSources) === sid;
  }

  return Object.freeze({ createRoom, deleteRoom, inspectRoom, removeParticipant, inspectParticipant, cutoffParticipant,
    setParticipantScreenSources });
}

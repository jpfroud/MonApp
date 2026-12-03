import { jwtVerify, SignJWT } from 'jose';

const opaqueId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const maxTokenLength = 4096;
const headerFields = ['alg', 'typ'];
const initialFields = ['iss', 'sub', 'iat', 'nbf', 'exp', 'video'];
const renewedFields = [...initialFields, 'identity', 'kind'];
const ordinarySources = ['camera', 'microphone'];
const disabledGrants = { canPublishData: false, canUpdateOwnMetadata: false, canSubscribeMetrics: false, canManageAgentSession: false };
const videoFields = ['room', 'roomJoin', 'canPublish', 'canSubscribe', 'canPublishSources', ...Object.keys(disabledGrants)];

function exactFields(record, fields) {
  return record !== null && typeof record === 'object' && !Array.isArray(record)
    && Object.keys(record).length === fields.length && fields.every(field => Object.hasOwn(record, field));
}

const validId = value => typeof value === 'string' && opaqueId.test(value);
const validInstant = value => Number.isSafeInteger(value) && value >= 0;

/** LiveKit participant tickets prove only a signed room, identity and expiry. The gateway must still
 * resolve that room to the current generation and recheck the authenticated, exact admission.
 */
export function createBoardCallMediaTokens({ issuer, secret, now = Date.now }) {
  const key = typeof secret === 'string' ? new TextEncoder().encode(secret) : null;
  if (typeof issuer !== 'string' || !issuer.trim() || !key || key.length < 32 || typeof now !== 'function') {
    throw new TypeError('Invalid media token configuration.');
  }

  async function issueParticipant({ roomName, mediaIdentity, leaseExpiresAt, canPublish = true, canSubscribe = true }) {
    if (!validId(roomName) || !validId(mediaIdentity) || !validInstant(leaseExpiresAt)
      || typeof canPublish !== 'boolean' || typeof canSubscribe !== 'boolean') return null;
    try {
      const current = now();
      if (!validInstant(current)) return null;
      const issuedAt = Math.floor(current / 1000);
      const expiration = Math.floor(leaseExpiresAt / 1000);
      if (expiration <= issuedAt) return null;
      const video = { room: roomName, roomJoin: true, canPublish, canSubscribe, canPublishSources: ordinarySources, ...disabledGrants };
      const token = await new SignJWT({ video }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer(issuer).setSubject(mediaIdentity).setIssuedAt(issuedAt).setNotBefore(issuedAt).setExpirationTime(expiration).sign(key);
      const expiresAt = expiration * 1000;
      return token.length <= maxTokenLength && expiresAt > now() ? { token, expiresAt } : null;
    } catch { return null; }
  }

  async function verifyParticipant(token) {
    if (typeof token !== 'string' || token.length > maxTokenLength) return null;
    try {
      const { payload, protectedHeader } = await jwtVerify(token, key, {
        algorithms: ['HS256'], issuer, requiredClaims: ['iss', 'sub', 'nbf', 'iat', 'exp'], currentDate: new Date(now()),
      });
      if (!exactFields(protectedHeader, headerFields) || protectedHeader.typ !== 'JWT') return null;
      const { video, sub, iat, nbf, exp } = payload;
      const initial = exactFields(payload, initialFields);
      const renewed = exactFields(payload, renewedFields) && payload.kind === 'standard' && payload.identity === sub;
      if ((!initial && !renewed) || !validId(sub) || !exactFields(video, videoFields) || !validId(video.room)
        || video.roomJoin !== true || Object.keys(disabledGrants).some(grant => video[grant] !== false)
        || typeof video.canPublish !== 'boolean'
        || typeof video.canSubscribe !== 'boolean' || ![iat, nbf, exp].every(validInstant)) return null;
      // LiveKit interprets a missing or empty list as unrestricted publishing. Screen grants
      // used by an established participant must never be accepted for a new signaling request.
      const { canPublishSources } = video;
      if (!Array.isArray(canPublishSources) || canPublishSources.length !== ordinarySources.length
        || !ordinarySources.every(source => canPublishSources.includes(source))) return null;
      const expiresAt = exp * 1000;
      const current = now();
      if (!validInstant(current) || !validInstant(expiresAt) || expiresAt <= current
        || iat > Math.floor(current / 1000) || nbf > Math.floor(current / 1000)) return null;
      return Object.freeze({ roomName: video.room, mediaIdentity: sub, expiresAt });
    } catch { return null; }
  }

  return { issueParticipant, verifyParticipant };
}

import { audienceSessionHash } from './activity-audience.mjs';
import { invalid, RequestError, requireRecord } from './validation.mjs';

const cookieName = '__Host-monapp_activity';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const scopePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const codePattern = /^[0-9A-HJKMNP-TV-Z]{5}-?[0-9A-HJKMNP-TV-Z]{5}$/u;
const budgets = Object.freeze({
  issue: [12, 144], join: [2400, 12_000], invalid: [30], read: [64_000, 240_000], answer: [12_000, 48_000],
  leave: [2400, 12_000], member: [120, 24_000],
});
const keysPerAction = 4096;
const windowMs = 60_000;
const rateLimited = () => new RequestError(429, 'rate_limited', 'Réessayez dans une minute.');

export function audienceIssueInput(value) {
  const { activityId, lifetimeMinutes } = requireRecord(value);
  if (Object.keys(value).length !== 2 || typeof activityId !== 'string' || !scopePattern.test(activityId) ||
      !Number.isSafeInteger(lifetimeMinutes) || lifetimeMinutes < 5 || lifetimeMinutes > 60) {
    throw invalid('Activité ou durée d’invitation invalide.');
  }
  return { activityId, lifetimeMinutes };
}

export function audienceAdvanceInput(value) {
  const { id, expectedActivityId, activityId } = requireRecord(value);
  if (Object.keys(value).length !== 3 || [id, expectedActivityId, activityId].some(item => typeof item !== 'string' || !scopePattern.test(item))) {
    throw invalid('Invitation ou activité invalide.');
  }
  return { id, expectedActivityId, activityId };
}

export function audienceCodeInput(value) {
  const { code } = requireRecord(value);
  const typed = typeof code === 'string' && code.length <= 64 ? code.trim() : '';
  const normalized = /^[A-Za-z0-9-]+$/u.test(typed) ? typed.toUpperCase() : '';
  if (Object.keys(value).length !== 1 || !codePattern.test(normalized)) {
    throw new RequestError(404, 'activity_audience_unavailable', 'Ce code de participation est indisponible.');
  }
  return normalized.replace('-', '');
}

export function audienceScope(request) {
  const pins = request.headersDistinct['x-monapp-activity-session'];
  if (pins?.length !== 1 || !scopePattern.test(pins[0])) {
    throw new RequestError(401, 'activity_audience_unavailable', 'Cette participation a expiré ou a été fermée.');
  }
  return pins[0];
}

export function audienceRequestHash(request) {
  const matches = (request.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(`${cookieName}=`));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(cookieName.length + 1);
  return tokenPattern.test(token) ? audienceSessionHash(token) : null;
}

export function audienceCookie(token, maxAgeSeconds) {
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAgeSeconds}`;
}

export function createAudienceRateLimits(now = Date.now) {
  const actions = Object.fromEntries(Object.entries(budgets).map(([action, [perKey, globalLimit]]) =>
    [action, { perKey, globalLimit, keys: new Map(), global: null, nextSweep: 0 }]));

  function sweep(state, time) {
    if (time < state.nextSweep) return;
    state.nextSweep = Infinity;
    for (const [key, entry] of state.keys) {
      if (entry.until <= time) state.keys.delete(key);
      else state.nextSweep = Math.min(state.nextSweep, entry.until);
    }
  }

  return (action, key, { checkOnly = false } = {}) => {
    const state = actions[action];
    const time = now();
    const existing = state.keys.get(key);
    const local = existing?.until > time ? existing : null;
    const global = state.global?.until > time ? state.global : null;
    if ((local && local.count >= state.perKey) || (global && global.count >= state.globalLimit)) throw rateLimited();
    if (!existing && state.keys.size >= keysPerAction) {
      sweep(state, time);
      if (state.keys.size >= keysPerAction) throw rateLimited();
    }
    if (checkOnly) return;
    const until = time + windowMs;
    if (local) local.count++;
    else {
      state.keys.set(key, { count: 1, until });
      state.nextSweep = Math.min(state.nextSweep, until);
    }
    if (state.globalLimit !== undefined) {
      if (global) global.count++;
      else state.global = { count: 1, until };
    }
  };
}

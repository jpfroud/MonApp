import { audienceSessionHash } from './activity-audience.mjs';
import { networkBudget, networksOf } from './networks.mjs';
import { invalid, RequestError, requireRecord } from './validation.mjs';

const cookieName = '__Host-canevif_activity';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const scopePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const codePattern = /^[0-9A-HJKMNP-TV-Z]{5}-?[0-9A-HJKMNP-TV-Z]{5}$/u;
const budgets = Object.freeze({
  issue: [12, 144], join: [2400, 12_000], invalid: [30], read: [64_000, 240_000], answer: [12_000, 48_000],
  leave: [2400, 12_000], member: [120, 24_000],
});
/** Comptés par réseau : aucun ne prend la part des autres. */
const byNetwork = new Set(['join', 'read', 'answer', 'leave']);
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
  const pins = request.headersDistinct['x-canevif-activity-session'];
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

/** `limits` : celles de tous les pods (shared-limits.mjs). */
export function createAudienceRateLimits(limits) {
  const actions = Object.fromEntries(Object.entries(budgets).map(([action, [perKey, installation]]) => [action, byNetwork.has(action) ? {
    own: networkBudget(limits, `audience:${action}`, { most: perKey, wide: installation, window: windowMs, refuse: rateLimited }),
  } : {
    own: limits.budget(`audience:${action}`, { most: perKey, window: windowMs, refuse: rateLimited }),
    all: installation && limits.budget(`audience:${action}:all`, { most: installation, window: windowMs, refuse: rateLimited }),
  }]));
  async function limit(action, key) {
    const { own, all } = actions[action];
    all?.check(''); // Plafond commun atteint : une adresse de plus n’écrit plus rien.
    const waited = await own.take(key);
    return all && await all.take('') || waited; // Vrai s’il a fallu attendre la base.
  }
  /**
   * Compte les codes refusés, et eux seuls. `check` lit le code et le refuse aussitôt, avec un essai en main : deux codes faux ne passent jamais
   * pour le même essai. `work`, ensuite, entre avec un code connu ; il peut encore être refusé.
   */
  limit.guess = async (address, check, work) => {
    const key = networksOf(address).near;
    const { own } = actions.invalid;
    do await own.ready(key); while (!own.has(key));
    try {
      check();
      return await work();
    } catch (error) {
      if (error instanceof RequestError && error.status === 404) own.charge(key, 1);
      throw error;
    }
  };
  return limit;
}

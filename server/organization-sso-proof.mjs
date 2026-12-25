import { sealedName } from './former-name.mjs';
import { createHash } from 'node:crypto';

const fingerprintPattern = /^[0-9a-f]{64}$/u;
const subjectPattern = /^[\x20-\x7e]{1,255}$/u;
const clientIdPattern = /^[\x20-\x7e]{1,512}$/u;

export function organizationSsoHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[?#]/u.test(value)) return null;
  let parsed;
  try { parsed = new URL(value); } catch { return null; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  if (parsed.href !== value && parsed.origin !== value) return null;
  return parsed;
}

export function organizationSsoProfileFingerprint({ publicOrigin, issuer, clientId } = {}) {
  const origin = organizationSsoHttpsUrl(publicOrigin);
  if (!origin || origin.pathname !== '/' || !organizationSsoHttpsUrl(issuer)
    || typeof clientId !== 'string' || !clientIdPattern.test(clientId) || !clientId.trim()) return null;
  return fingerprint([`${sealedName}.organization-sso.profile.v1`, origin.origin, issuer, clientId]);
}

export function organizationSsoSubjectFingerprint(issuer, subject) {
  if (!organizationSsoHttpsUrl(issuer) || typeof subject !== 'string' || !subjectPattern.test(subject)) return null;
  return fingerprint([`${sealedName}.organization-sso.subject.v1`, issuer, subject]);
}

function fingerprint(parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function isOrganizationSsoFingerprint(value) {
  return typeof value === 'string' && fingerprintPattern.test(value);
}

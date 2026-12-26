import { isOrganizationSsoFingerprint, organizationSsoHttpsUrl } from './organization-sso-proof.mjs';

export { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';

// The policy can shorten the seven-day auth.mjs session, and the actual session expiry still applies.
export const maximumAuthAge = 7 * 24 * 60 * 60;
const clockToleranceSeconds = 30;
const milliseconds = 1000;
const maximumNumericDate = Math.floor(Number.MAX_SAFE_INTEGER / milliseconds);
export const organizationSsoPolicySchema = `
  CREATE TABLE IF NOT EXISTS organization_sso_policies (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    enforced INTEGER NOT NULL DEFAULT 0 CHECK (enforced IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER}),
    issuer TEXT CHECK (length(issuer) BETWEEN 9 AND 2048 AND substr(issuer, 1, 8) = 'https://'),
    profile_fingerprint TEXT CHECK (length(profile_fingerprint) = 64 AND profile_fingerprint NOT GLOB '*[^0-9a-f]*'),
    minimum_auth_time INTEGER CHECK (minimum_auth_time BETWEEN 0 AND ${maximumNumericDate}),
    max_auth_age_seconds INTEGER CHECK (max_auth_age_seconds BETWEEN 1 AND ${maximumAuthAge}),
    CHECK (enforced = 0 OR (issuer IS NOT NULL AND profile_fingerprint IS NOT NULL
      AND minimum_auth_time IS NOT NULL AND max_auth_age_seconds IS NOT NULL))
  ) STRICT, WITHOUT ROWID;
`;

export function createOrganizationSsoPolicy(db) {
  const select = db.prepare(`
    SELECT enforced, version, issuer, profile_fingerprint AS profileFingerprint,
      minimum_auth_time AS minimumAuthTime, max_auth_age_seconds AS maxAuthAgeSeconds
    FROM main.organization_sso_policies WHERE organization_id = ?
  `);
  return {
    read(organizationId) {
      const policy = select.get(organizationId);
      return policy ? { ...policy } : null;
    },
  };
}

// Untouched databases have no policy registry and pay no policy lookup cost on reads.
// Active markers require explicit admission by the server runtime or the read-only compatibility check.
export function openOrganizationSsoPolicyRegistry(db, { allowEnforced = false, includeDisabled = false } = {}) {
  const table = 'organization_sso_policies';
  const unavailable = () => Object.assign(new Error('Canevif organization SSO registry is unavailable'), {
    code: 'organization_sso_policy_unavailable',
  });
  const entry = db.prepare('SELECT name, type FROM main.sqlite_schema WHERE lower(name) = ?').get(table);
  if (!entry) return null;
  if (entry.name !== table || entry.type !== 'table') throw unavailable();

  const shape = db.prepare("SELECT wr, strict FROM pragma_table_list(?) WHERE schema = 'main' AND type = 'table'").get(table);
  if (shape?.wr !== 1 || shape.strict !== 1) throw unavailable();
  const columns = new Map(db.prepare('SELECT name, type, pk, hidden FROM pragma_table_xinfo(?)').all(table)
    .map(column => [column.name, column]));
  const expected = [
    ['organization_id', 'TEXT'], ['enforced', 'INTEGER'], ['version', 'INTEGER'], ['issuer', 'TEXT'],
    ['profile_fingerprint', 'TEXT'], ['minimum_auth_time', 'INTEGER'], ['max_auth_age_seconds', 'INTEGER'],
  ];
  if (columns.size !== expected.length || expected.some(([name, type]) => {
    const column = columns.get(name);
    return column?.type.toUpperCase() !== type || column.hidden !== 0 || column.pk !== Number(name === 'organization_id');
  })) throw unavailable();
  const keys = db.prepare('SELECT "table", "from", "to" FROM pragma_foreign_key_list(?)').all(table);
  if (keys.length !== 1 || keys[0].table !== 'organizations' || keys[0].from !== 'organization_id' || keys[0].to !== 'id') {
    throw unavailable();
  }

  // Keep the rollback preflight's two columns and their validity rules, with the full contract checked here.
  const { invalid, rows, distinctOrganizations } = db.prepare(`
    SELECT count(*) AS rows, count(DISTINCT p.organization_id) AS distinctOrganizations,
      count(*) FILTER (WHERE typeof(p.enforced) <> 'integer' OR p.enforced NOT IN (0, 1)
        OR typeof(p.organization_id) <> 'text' OR trim(p.organization_id, char(9,10,13,32)) = ''
        OR o.id IS NULL) AS invalid
    FROM main.organization_sso_policies p LEFT JOIN main.organizations o ON o.id = p.organization_id
  `).get();
  if (invalid || rows !== distinctOrganizations) throw unavailable();

  const candidates = db.prepare(`
    SELECT enforced, version, issuer, profile_fingerprint AS profileFingerprint, minimum_auth_time AS minimumAuthTime,
      max_auth_age_seconds AS maxAuthAgeSeconds FROM main.organization_sso_policies
  `);
  let enforced = false;
  for (const policy of candidates.iterate()) {
    const empty = [policy.issuer, policy.profileFingerprint, policy.minimumAuthTime, policy.maxAuthAgeSeconds]
      .every(value => value === null);
    if (!(policy.enforced === 0 && empty && integerInRange(policy.version, 1))
      && !validPolicy({ ...policy, enforced: 1 })) throw unavailable();
    enforced ||= policy.enforced === 1;
  }
  if (!enforced && !includeDisabled) return null;
  if (enforced && !allowEnforced) throw Object.assign(new Error('Canevif organization SSO runtime is disabled'), {
    code: 'organization_sso_policy_activation_unavailable',
  });
  const activeForMember = db.prepare(`
    SELECT p.organization_id AS id FROM organization_members m
    JOIN main.organization_sso_policies p ON p.organization_id = m.organization_id
    WHERE m.user_id = ? AND p.enforced IS NOT 0 ORDER BY p.organization_id
  `);
  return { ...createOrganizationSsoPolicy(db), hasEnforcedPolicies: enforced, activeForMember: userId => activeForMember.iterate(userId) };
}

function integerInRange(value, min, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function validPolicy(policy) {
  return policy.enforced === 1 && integerInRange(policy.version, 1) && Boolean(organizationSsoHttpsUrl(policy.issuer))
    && isOrganizationSsoFingerprint(policy.profileFingerprint)
    && integerInRange(policy.minimumAuthTime, 0, maximumNumericDate)
    && integerInRange(policy.maxAuthAgeSeconds, 1, maximumAuthAge);
}

export function organizationSsoProofDeadline(policy, proof) {
  const oldestProofTime = Math.min(proof.authTime * milliseconds, proof.verifiedAt);
  return Math.min(proof.expiresAt, oldestProofTime + policy.maxAuthAgeSeconds * milliseconds);
}

export function evaluateOrganizationSsoPolicy(policy, { profile, accountId, accountPins, linkedSubjectFingerprint, proof, now = Date.now() } = {}) {
  if (policy == null || policy.enforced === 0) return { allowed: true, reason: 'not-enforced' };
  if (!validPolicy(policy) || !integerInRange(now, 0)) return { allowed: false, reason: 'policy-unavailable' };
  if (profile?.issuer !== policy.issuer || profile.fingerprint !== policy.profileFingerprint) {
    return { allowed: false, reason: 'profile-mismatch' };
  }
  // The caller supplies the current session, identity binding and any original account headers.
  // This evaluator never accepts a browser payload or infers a subject from an email address.
  if (typeof accountId !== 'string' || !accountId || !proof || proof.userId !== accountId
    || (accountPins !== undefined && (!Array.isArray(accountPins) || accountPins.length !== 1 || accountPins[0] !== accountId))
    || !isOrganizationSsoFingerprint(linkedSubjectFingerprint)
    || proof.subjectFingerprint !== linkedSubjectFingerprint
    || proof.authMethod !== 'oidc' || proof.issuer !== policy.issuer || proof.profileFingerprint !== policy.profileFingerprint
    || !integerInRange(proof.authTime, 0, maximumNumericDate)
    || !integerInRange(proof.verifiedAt, 0, now) || !integerInRange(proof.expiresAt, proof.verifiedAt + 1)
    || proof.authTime > Math.floor(proof.verifiedAt / milliseconds) + clockToleranceSeconds) {
    return { allowed: false, reason: 'verification-required' };
  }
  if (proof.authTime < policy.minimumAuthTime || organizationSsoProofDeadline(policy, proof) <= now) {
    return { allowed: false, reason: 'verification-expired' };
  }
  return { allowed: true, reason: 'verified' };
}

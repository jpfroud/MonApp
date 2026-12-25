import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, configuredDatabase, databaseLinkLost, openDatabase, rollbackTransaction } from '../server/database.mjs';
import { stopOnFormerSettings } from '../server/former-name.mjs';
import { oidcOptions } from '../server/oidc.mjs';
import { maximumAuthAge, openOrganizationSsoPolicyRegistry } from '../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../server/organization-sso-proof.mjs';
import { organizationSsoRuntimeEnabled, requireOrganizationSsoRuntimeRegistry } from '../server/organization-sso-runtime.mjs';
import { createPublicIngress } from '../server/public-ingress.mjs';
import { identifier } from '../server/validation.mjs';

const scope = 'prepare-organization-sso';
const bootErrors = new Set([
  'organization_sso_policy_unavailable', 'organization_sso_runtime_config_invalid',
  'organization_sso_runtime_profile_mismatch', 'organization_sso_runtime_owner_unavailable',
]);

function denied(code) {
  return Object.assign(new Error(code), { code });
}

function policyArguments({ organizationId, ownerId, maxAuthAgeSeconds, expectedVersion }) {
  try {
    if (!Number.isSafeInteger(maxAuthAgeSeconds) || maxAuthAgeSeconds < 1 || maxAuthAgeSeconds > maximumAuthAge
      || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER) {
      throw denied('invalid_arguments');
    }
    return { organizationId: identifier(organizationId), ownerId: identifier(ownerId), maxAuthAgeSeconds, expectedVersion };
  } catch {
    throw denied('invalid_arguments');
  }
}

function configuredProfile(env) {
  try {
    createPublicIngress(env);
    const oidc = oidcOptions(env, env.CANEVIF_SECURE_COOKIES === '1');
    const profile = oidc && { issuer: oidc.issuer, fingerprint: organizationSsoProfileFingerprint({
      publicOrigin: oidc.publicOrigin.origin, issuer: oidc.issuer, clientId: oidc.clientId,
    }) };
    organizationSsoRuntimeEnabled({ ...env, CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' }, profile);
    return profile;
  } catch {
    throw denied('organization_sso_runtime_config_invalid');
  }
}

/** Rend la politique obligatoire dans la transaction de l’appelant, après les contrôles du démarrage. */
function enforcePolicy(db, { organizationId, ownerId, expectedVersion, maxAuthAgeSeconds }, profile) {
  const current = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true, includeDisabled: true });
  const organization = db.prepare('SELECT id FROM main.organizations WHERE id = ? COLLATE BINARY').get(organizationId);
  if (organization?.id !== organizationId) throw denied('organization_not_found');
  const owners = db.prepare("SELECT user_id FROM main.organization_members WHERE organization_id = ? AND role = 'owner' LIMIT 2").all(organizationId);
  if (owners.length !== 1 || owners[0].user_id !== ownerId) throw denied('organization_sso_runtime_owner_unavailable');
  // Un déclencheur posé sur le registre pourrait changer la politique en silence.
  if (db.triggersOf('organization_sso_policies').length) throw denied('organization_sso_policy_unavailable');
  const previous = current?.read(organizationId);
  if (previous?.enforced === 1) throw denied('policy_already_enforced');
  if ((previous?.version ?? 0) !== expectedVersion) throw denied('policy_version_conflict');

  const version = expectedVersion + 1;
  const minimumAuthTime = Math.floor(Date.now() / 1000);
  if (previous) {
    const updated = db.prepare(`
      UPDATE organization_sso_policies SET enforced = 1, version = ?, issuer = ?, profile_fingerprint = ?,
        minimum_auth_time = ?, max_auth_age_seconds = ? WHERE organization_id = ? AND enforced = 0 AND version = ?
    `).run(version, profile.issuer, profile.fingerprint, minimumAuthTime, maxAuthAgeSeconds, organizationId, expectedVersion);
    if (updated.changes !== 1) throw denied('policy_version_conflict');
  } else {
    db.prepare(`
      INSERT INTO organization_sso_policies(organization_id,enforced,version,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds)
      VALUES (?,1,?,?,?,?,?)
    `).run(organizationId, version, profile.issuer, profile.fingerprint, minimumAuthTime, maxAuthAgeSeconds);
  }

  const prepared = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true });
  // Relue après l’écriture : rien, dans la base, n’a changé ni écarté la décision.
  const written = prepared?.read(organizationId);
  if (written?.enforced !== 1 || written.version !== version || written.issuer !== profile.issuer || written.profileFingerprint !== profile.fingerprint
    || written.minimumAuthTime !== minimumAuthTime || written.maxAuthAgeSeconds !== maxAuthAgeSeconds) throw denied('organization_sso_policy_unavailable');
  // Un autre espace, dont le propriétaire est absent, n’empêche pas de préparer celui-ci.
  if (requireOrganizationSsoRuntimeRegistry(db, prepared, profile).some(closed => closed.organizationId === organizationId)) throw denied('organization_sso_runtime_owner_unavailable');
  if (db.prepare('PRAGMA foreign_key_check').get()) throw denied('candidate_integrity_failed');
  return version;
}

/** Si la liaison tombe pendant l’enregistrement, la politique est peut-être écrite : le dire, plutôt qu’annoncer un échec. */
export function commitPolicy(db) {
  try { commitTransaction(db); } catch (error) {
    if (error.code === databaseLinkLost) throw denied('policy_outcome_unknown');
    throw error;
  }
}

function decide(db, options, profile, keep) {
  beginTransaction(db);
  try {
    const version = enforcePolicy(db, options, profile);
    if (keep) commitPolicy(db);
    else rollbackTransaction(db);
    return version;
  } catch (error) {
    rollbackTransaction(db);
    throw error;
  }
}

/**
 * La décision s’écrit dans la base elle-même, Canevif arrêté, avec le compte du service : la commande prend sa place,
 * donc un service en marche la fait refuser. Sans `apply`, tout est joué et contrôlé, puis annulé.
 */
export function prepareOrganizationSsoDatabase(input, env = process.env) {
  const { database, apply = false } = input;
  if (typeof database !== 'string' || !database || typeof apply !== 'boolean') throw denied('invalid_arguments');
  const options = policyArguments(input);
  const profile = configuredProfile(env);
  const db = openDatabase(database, { serves: true });
  try {
    if (!db.installs('organization-sso')) throw denied('organization_sso_contract_required');
    const policyVersion = decide(db, options, profile, apply);
    return { scope, prepared: apply, policyVersion, maxAuthAgeSeconds: options.maxAuthAgeSeconds, startupPolicyChecksPassed: true };
  } finally { db.close(); }
}

const names = {
  database: 'database', organization: 'organizationId', owner: 'ownerId', 'max-auth-age-seconds': 'maxAuthAgeSeconds', 'expected-version': 'expectedVersion',
};
const operatorErrors = new Set([
  ...bootErrors, 'invalid_arguments', 'organization_not_found', 'policy_already_enforced', 'policy_version_conflict', 'candidate_integrity_failed',
  'organization_sso_contract_required',
  'policy_outcome_unknown', 'postgres_in_use', 'postgres_account_too_powerful', 'postgres_location_invalid', 'postgres_schema_incompatible', 'postgres_schema_incomplete',
]);

/** `--database` désigne la base ; sans lui, CANEVIF_DB. */
function commandArguments(args, env) {
  try {
    const { values } = parseArgs({ args, options: { ...Object.fromEntries(Object.keys(names).map(key => [key, { type: 'string', multiple: true }])), apply: { type: 'boolean' } } });
    values.database ??= [configuredDatabase(env)];
    return { apply: values.apply === true, ...Object.fromEntries(Object.entries(names).map(([key, name]) => {
      if (values[key]?.length !== 1) throw denied('invalid_arguments');
      const [value] = values[key];
      if (key !== 'max-auth-age-seconds' && key !== 'expected-version') return [name, value];
      return [name, /^(0|[1-9][0-9]{0,15})$/u.test(value) ? Number(value) : NaN];
    })) };
  } catch {
    throw denied('invalid_arguments');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnFormerSettings();
  try {
    console.log(JSON.stringify(prepareOrganizationSsoDatabase(commandArguments(process.argv.slice(2), process.env))));
  } catch (error) {
    console.log(JSON.stringify({ scope, prepared: false, reason: operatorErrors.has(error.code) ? error.code : 'preparation_failed' }));
    process.exitCode = 1;
  }
}

import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdtemp, open, realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, databaseLinkLost, isPostgres, openDatabase, requireSqliteFile, rollbackTransaction } from '../server/database.mjs';
import { oidcOptions } from '../server/oidc.mjs';
import { maximumAuthAge, openOrganizationSsoPolicyRegistry, organizationSsoPolicySchema } from '../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../server/organization-sso-proof.mjs';
import { organizationSsoRuntimeEnabled, requireOrganizationSsoRuntimeRegistry } from '../server/organization-sso-runtime.mjs';
import { createPublicIngress } from '../server/public-ingress.mjs';
import { identifier } from '../server/validation.mjs';
import { backupMonApp, publishBackup } from './backup.mjs';

const companionSuffixes = ['', '-wal', '-shm', '-journal'];
const identityFields = ['dev', 'ino', 'nlink', 'size', 'mtimeNs', 'ctimeNs'];
const workspacePrefix = '.monapp-sso-prepare-';
const scope = 'prepare-organization-sso';
const bootErrors = new Set([
  'organization_sso_policy_unavailable', 'organization_sso_runtime_config_invalid',
  'organization_sso_runtime_profile_mismatch', 'organization_sso_runtime_owner_unavailable',
]);

function denied(code) {
  return Object.assign(new Error(code), { code });
}

function preparationArguments(input) {
  try {
    const { source, output } = input;
    if (typeof source !== 'string' || typeof output !== 'string' || !source.trim() || !output.trim()) throw denied('invalid_arguments');
    return { source, output, ...policyArguments(input) };
  } catch {
    throw denied('invalid_arguments');
  }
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
    const oidc = oidcOptions(env, env.MONAPP_SECURE_COOKIES === '1');
    const profile = oidc && { issuer: oidc.issuer, fingerprint: organizationSsoProfileFingerprint({
      publicOrigin: oidc.publicOrigin.origin, issuer: oidc.issuer, clientId: oidc.clientId,
    }) };
    organizationSsoRuntimeEnabled({ ...env, MONAPP_ORGANIZATION_SSO_RUNTIME: '1' }, profile);
    return profile;
  } catch {
    throw denied('organization_sso_runtime_config_invalid');
  }
}

async function optionalStat(file) {
  try { return await lstat(file, { bigint: true }); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function sameFileState(before, after) {
  if (!before || !after) return before === after;
  return identityFields.every(field => before[field] === after[field]);
}

async function snapshotFiles(input) {
  const files = new Map();
  for (const suffix of companionSuffixes) {
    const file = input + suffix;
    const before = await optionalStat(file);
    if (!before) continue;
    if (suffix === '-journal') throw denied('rollback_journal_present');
    if (!before.isFile() || before.nlink !== 1n) throw denied('invalid_snapshot_file');
    const sha256 = await digest(file);
    const after = await optionalStat(file);
    if (!sameFileState(before, after)) throw denied('snapshot_changed');
    files.set(suffix, { stat: after, sha256 });
  }
  if (!files.has('')) throw denied('invalid_snapshot_file');
  return files;
}

async function assertSnapshotUnchanged(input, before) {
  const after = await snapshotFiles(input);
  if (before.size !== after.size) throw denied('snapshot_changed');
  for (const [suffix, original] of before) {
    const current = after.get(suffix);
    if (!current || original.sha256 !== current.sha256 || !sameFileState(original.stat, current.stat)) {
      throw denied('snapshot_changed');
    }
  }
}

async function assertOutputUnused(input, destination) {
  for (const suffix of companionSuffixes) {
    if (destination.toLowerCase() === (input + suffix).toLowerCase()) throw denied('destination_aliases_snapshot');
    if (await optionalStat(destination + suffix)) throw denied('destination_exists');
  }
}

async function copySnapshot(input, copy, files) {
  for (const suffix of ['', '-wal']) {
    const original = files.get(suffix);
    if (!original) continue;
    await copyFile(input + suffix, copy + suffix, constants.COPYFILE_EXCL);
    if (await digest(copy + suffix) !== original.sha256) throw denied('snapshot_changed');
  }
}

/** Rend la politique obligatoire dans la transaction de l’appelant, après les contrôles du démarrage. */
function enforcePolicy(db, { organizationId, ownerId, expectedVersion, maxAuthAgeSeconds }, profile) {
  const current = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true, includeDisabled: true });
  const organization = db.prepare('SELECT id FROM main.organizations WHERE id = ? COLLATE BINARY').get(organizationId);
  if (organization?.id !== organizationId) throw denied('organization_not_found');
  const owners = db.prepare("SELECT user_id FROM main.organization_members WHERE organization_id = ? AND role = 'owner' LIMIT 2").all(organizationId);
  if (owners.length !== 1 || owners[0].user_id !== ownerId) throw denied('organization_sso_runtime_owner_unavailable');
  if (policyTriggers(db).length) throw denied('organization_sso_policy_unavailable');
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
    db.exec(organizationSsoPolicySchema);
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
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
    throw denied('candidate_integrity_failed');
  }
  return version;
}

/** Un déclencheur posé sur le registre pourrait changer la politique en silence. Sous PostgreSQL, c’est la vraie base qui répond. */
function policyTriggers(db) {
  return db.triggersOf?.('organization_sso_policies')
    ?? db.prepare("SELECT name FROM main.sqlite_schema WHERE type = 'trigger' AND lower(tbl_name) = 'organization_sso_policies'").all();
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

function preparePolicy(candidate, options, profile) {
  const db = openDatabase(candidate);
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    return decide(db, options, profile, true);
  } finally { db.close(); }
}

/**
 * Sur PostgreSQL, la décision s’écrit dans la base elle-même, Canevif arrêté, avec le compte du service : la commande prend sa place,
 * donc un service en marche la fait refuser. Sans `apply`, tout est joué et contrôlé, puis annulé.
 */
export function prepareOrganizationSsoDatabase(input, env = process.env) {
  const { database, apply = false } = input;
  if (typeof database !== 'string' || !isPostgres(database) || typeof apply !== 'boolean') throw denied('invalid_arguments');
  const options = policyArguments(input);
  const profile = configuredProfile(env);
  const db = openDatabase(database, { serves: true });
  try {
    if (!db.installs('organization-sso')) throw denied('organization_sso_contract_required');
    const policyVersion = decide(db, options, profile, apply);
    return { scope, prepared: apply, policyVersion, maxAuthAgeSeconds: options.maxAuthAgeSeconds, startupPolicyChecksPassed: true };
  } finally { db.close(); }
}

async function removeWorkspace(workspace, parent) {
  const resolved = await realpath(workspace);
  if (resolved !== workspace || dirname(resolved) !== parent || !basename(resolved).startsWith(workspacePrefix)) {
    throw denied('private_cleanup_required');
  }
  await rm(resolved, { recursive: true, force: false, maxRetries: 3 });
}

export async function prepareOrganizationSsoSnapshot(input, env = process.env) {
  const options = preparationArguments(input);
  const profile = configuredProfile(env);
  const inputPath = resolve(requireSqliteFile(options.source, 'scripts/prepare-organization-sso.mjs'));
  const source = join(await realpath(dirname(inputPath)), basename(inputPath));
  const output = resolve(options.output);
  const outputName = basename(output);
  if (process.platform === 'win32' && (/[.: ]$/u.test(outputName) || outputName.includes(':'))) throw denied('invalid_arguments');
  const parent = await realpath(dirname(output));
  if (!(await stat(parent)).isDirectory()) throw denied('invalid_arguments');
  const destination = join(parent, outputName);
  await assertOutputUnused(source, destination);
  const initial = await snapshotFiles(source);
  const workspace = await mkdtemp(join(parent, workspacePrefix));
  let published = false;
  let workspaceRemoved = true;
  let policyVersion;
  try {
    const copy = join(workspace, 'snapshot.sqlite');
    const candidate = join(workspace, 'candidate.sqlite');
    await copySnapshot(source, copy, initial);
    await backupMonApp(copy, candidate);
    policyVersion = preparePolicy(candidate, options, profile);
    await assertSnapshotUnchanged(source, initial);
    for (const suffix of companionSuffixes.slice(1)) {
      if (await optionalStat(candidate + suffix)) throw denied('candidate_integrity_failed');
    }
    await chmod(candidate, 0o600);
    const completed = await open(candidate, 'r+');
    try { await completed.sync(); } finally { await completed.close(); }
    await assertOutputUnused(source, destination);
    try { await publishBackup(candidate, destination); }
    catch (error) {
      if (error.code === 'EEXIST') throw denied('destination_exists');
      throw error;
    }
    published = true;
  } finally {
    try { await removeWorkspace(workspace, parent); }
    catch {
      if (!published) throw denied('private_cleanup_required');
      workspaceRemoved = false;
    }
  }
  return { scope, prepared: true, policyVersion, maxAuthAgeSeconds: options.maxAuthAgeSeconds,
    snapshotIncludedWal: initial.has('-wal'), startupPolicyChecksPassed: true, workspaceRemoved };
}

const policyOptions = {
  organization: 'organizationId', owner: 'ownerId', 'max-auth-age-seconds': 'maxAuthAgeSeconds', 'expected-version': 'expectedVersion',
};
const operatorErrors = new Set([
  ...bootErrors, 'invalid_arguments', 'invalid_snapshot_file', 'snapshot_changed', 'rollback_journal_present',
  'destination_aliases_snapshot', 'destination_exists', 'organization_not_found', 'policy_already_enforced',
  'policy_version_conflict', 'candidate_integrity_failed', 'private_cleanup_required', 'organization_sso_contract_required',
  'policy_outcome_unknown', 'postgres_in_use', 'postgres_account_too_powerful', 'postgres_location_invalid', 'postgres_schema_incompatible', 'postgres_schema_incomplete',
]);

/** `--source` et `--out` pour une copie de fichier SQLite ; sans eux, `--database`, ou MONAPP_DB, désigne la base PostgreSQL. */
function commandArguments(args, env) {
  try {
    const postgres = !args.some(arg => /^--(?:source|out)(?:=|$)/u.test(arg));
    const names = postgres ? { ...policyOptions, database: 'database' } : { source: 'source', out: 'output', ...policyOptions };
    const { values } = parseArgs({ args, options: { ...Object.fromEntries(Object.keys(names)
      .map(key => [key, { type: 'string', multiple: true }])), ...postgres && { apply: { type: 'boolean' } } } });
    if (postgres) values.database ??= [env.MONAPP_DB];
    return { ...postgres && { apply: values.apply === true }, ...Object.fromEntries(Object.entries(names).map(([key, name]) => {
      if (values[key]?.length !== 1) throw denied('invalid_arguments');
      const [value] = values[key];
      const numeric = key === 'max-auth-age-seconds' || key === 'expected-version';
      if (!numeric) return [name, value];
      return [name, /^(0|[1-9][0-9]{0,15})$/u.test(value) ? Number(value) : NaN];
    })) };
  } catch {
    throw denied('invalid_arguments');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = commandArguments(process.argv.slice(2), process.env);
    console.log(JSON.stringify(input.source === undefined ? prepareOrganizationSsoDatabase(input) : await prepareOrganizationSsoSnapshot(input)));
  } catch (error) {
    console.log(JSON.stringify({ scope, prepared: false, reason: operatorErrors.has(error.code) ? error.code : 'preparation_failed' }));
    process.exitCode = 1;
  }
}

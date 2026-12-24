import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readFileSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, openDatabase } from '../server/database.mjs';
import { heldObjectSql, holdRow } from '../server/object-holds.mjs';
import { heldPrefix } from '../server/private-held-content.mjs';
import { inspectFacilitatorLocks } from '../server/facilitator-locks.mjs';
import { facilitatorLockV1, facilitatorLockV2, facilitatorLockV3 } from '../server/facilitator-lock-contract.mjs';
import { openOrganizationSsoPolicyRegistry } from '../server/organization-sso-policy.mjs';
import { inspectVisitorHistoryV13Objects, visitorTagsHistoryContract, visitorStrokeHistoryContract, visitorBorderHistoryContract, visitorStickyShapeHistoryContract } from '../server/visitor-note-history.mjs';
import { inspectStickyReactionCounterObjects, stickyReactionCounterContract, stickyReactionIncarnationsCurrent } from '../server/sticky-reaction-counter-schema.mjs';
import { endedStickyReactionReceipts, inspectStickyReactionCompensationObjects, stickyReactionCompensationContract, stickyReactionCompensationConsistent } from '../server/sticky-reaction-compensation-schema.mjs';
import { accountColorPaletteSchema } from '../server/account-color-palette-schema.mjs';

const scope = 'managed-release-preflight';
const manifestPath = '.local/build-record/sha256.txt';
const legacyContract = 'pre-sso';
const ssoRegistryV1 = 'organization-sso-registry-v1';
const supportedContracts = new Set([legacyContract, ssoRegistryV1]);
const facilitatorLockContracts = new Set([facilitatorLockV1, facilitatorLockV2, facilitatorLockV3]);
const visitorHistoryContracts = new Set([visitorTagsHistoryContract, visitorStrokeHistoryContract, visitorBorderHistoryContract, visitorStickyShapeHistoryContract]);
const shaPattern = /^[a-f0-9]{64}$/iu;
const maximumEntries = 10_000;
const requiredFiles = [
  'dist/index.html', 'server/index.mjs', 'scripts/backup.mjs', 'scripts/check-classification-rollback.mjs',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.local/build-record/sbom.json', '.local/build-record/build.json',
];
const requiredDatabase = {
  users: ['id', 'name', 'email', 'password_hash'],
  boards: ['id', 'name', 'owner_id', 'revision', 'created_at', 'updated_at', 'thumbnail_color', 'archived'],
  board_members: ['board_id', 'user_id', 'role'],
  board_objects: ['board_id', 'id', 'payload', 'created_revision', 'deleted'],
};
/** Tableaux nommés dans le rapport, par leur seul identifiant : un nom de tableau est un contenu. */
const announcedBoards = 200;

/**
 * Ce que la version visée ne connaît pas et que la base porte pourtant : elle démarre et n’efface rien, mais ne le protège plus.
 * Une annonce, pas un refus ; la personne qui décide du retour prévient les tableaux nommés.
 */
function returnNotices(db, knows) {
  const announce = (code, sql) => {
    const boards = db.prepare(sql).all().map(({ board, count }) => ({ board, count }));
    return boards.length ? [{ code, total: boards.length, objects: boards.reduce((sum, { count }) => sum + count, 0), boards: boards.slice(0, announcedBoards) }] : [];
  };
  return [
    ...(knows('server/object-holds.mjs') ? [] : announce('object_holds_ignored', `SELECT object.board_id AS board, count(*) AS count FROM board_objects AS hold
      JOIN board_objects AS object ON object.board_id = hold.board_id AND object.id = substr(hold.id, ${holdRow.length + 1})
      WHERE hold.id >= '${holdRow}' AND hold.id < ':hold;' AND hold.deleted = 1 AND object.deleted = 0 AND ${heldObjectSql('object')}
      GROUP BY object.board_id ORDER BY object.board_id`)),
    ...(knows('server/private-held-content.mjs') ? [] : announce('private_contents_ignored', `SELECT board_id AS board, count(*) AS count FROM board_objects
      WHERE id >= '${heldPrefix}' AND id < '${heldPrefix.slice(0, -1)};' AND deleted = 1 GROUP BY board_id ORDER BY board_id`)),
  ];
}

const disabled = () => ({ scope, safe: false, installedDependenciesVerified: false });

class PreflightError extends Error {}

function deny(reason) {
  throw new PreflightError(reason);
}

function readBounded(path, maximum, reason) {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > maximum) deny(reason);
  const bytes = readFileSync(path);
  if (bytes.length > maximum) deny(reason);
  return bytes;
}

function containsPath(root, path) {
  const tail = relative(root, path);
  return tail !== '..' && !tail.startsWith('..' + sep) && !isAbsolute(tail);
}

function releaseProfile(value) {
  if (supportedContracts.has(value)) return { sso: value, facilitatorLock: null, visitorHistory: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || !supportedContracts.has(value.sso) || !facilitatorLockContracts.has(value.facilitatorLock)
      || Object.keys(value).some(key => !['sso', 'facilitatorLock', 'visitorHistory', 'stickyReactionCounters', 'stickyReactionCompensation'].includes(key))
      || (Object.hasOwn(value, 'visitorHistory') && !visitorHistoryContracts.has(value.visitorHistory))
      || (Object.hasOwn(value, 'stickyReactionCounters') && (value.stickyReactionCounters !== stickyReactionCounterContract
        || ![facilitatorLockV2, facilitatorLockV3].includes(value.facilitatorLock)))
      || (Object.hasOwn(value, 'stickyReactionCompensation') && (value.stickyReactionCompensation !== stickyReactionCompensationContract
        || value.stickyReactionCounters !== stickyReactionCounterContract))) deny('invalid_registry');
  return { ...value, visitorHistory: value.visitorHistory ?? null };
}

function readRegistry(path, releaseRoot) {
  const actual = realpathSync(path);
  if (containsPath(releaseRoot, actual)) deny('invalid_registry');
  const entries = JSON.parse(readBounded(actual, 64 * 1024, 'invalid_registry'));
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) deny('invalid_registry');
  const pairs = Object.entries(entries);
  if (!pairs.length) deny('invalid_registry');
  const registered = new Map();
  for (const [digest, profile] of pairs) {
    const normalized = digest.toLowerCase();
    if (!shaPattern.test(digest) || registered.has(normalized)) deny('invalid_registry');
    registered.set(normalized, releaseProfile(profile));
  }
  return registered;
}

function validPath(path) {
  return path.length <= 512 && path.split('/').every(part => /^[A-Za-z0-9_.-]+$/u.test(part)
    && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part));
}

function releaseInventory(root) {
  const files = new Map();
  const seenNames = new Set();
  function walk(directory, prefix, depth) {
    if (depth > 24) deny('release_integrity_failed');
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      const folded = path.toLowerCase();
      if (!validPath(path) || seenNames.has(folded) || seenNames.size >= maximumEntries) deny('release_integrity_failed');
      seenNames.add(folded);
      if (path === 'node_modules' && entry.isDirectory()) continue;
      const actual = join(directory, entry.name);
      if (entry.isDirectory()) walk(actual, path + '/', depth + 1);
      else if (entry.isFile()) files.set(path, actual);
      else deny('release_integrity_failed');
    }
  }
  walk(root, '', 0);
  return files;
}

function readManifest(bytes) {
  const rows = bytes.toString('utf8').split(/\r?\n/u);
  if (rows.at(-1) === '') rows.pop();
  const expected = new Map();
  const names = new Set();
  if (!rows.length || rows.length > maximumEntries) deny('invalid_manifest');
  for (const row of rows) {
    const entry = /^([a-f0-9]{64})  (.+)$/iu.exec(row);
    if (!entry) deny('invalid_manifest');
    const [, hash, path] = entry;
    const folded = path.toLowerCase();
    if (!validPath(path) || names.has(folded) || folded === manifestPath || /^node_modules(?:\/|$)/u.test(folded)) {
      deny('invalid_manifest');
    }
    names.add(folded);
    expected.set(path, hash.toLowerCase());
  }
  if (!requiredFiles.every(path => expected.has(path))) deny('invalid_manifest');
  return expected;
}

export function fileDigest(actual, buffer = Buffer.alloc(64 * 1024)) {
  const hash = createHash('sha256');
  const fd = openSync(actual, 'r');
  try {
    let count;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, count));
  } finally { closeSync(fd); }
  return hash.digest('hex');
}

function verifyInventory(files, expected) {
  files.delete(manifestPath);
  if (files.size !== expected.size) deny('release_integrity_failed');
  const buffer = Buffer.alloc(64 * 1024);
  for (const [path, actual] of files) {
    const declared = expected.get(path);
    if (!declared || fileDigest(actual, buffer) !== declared) deny('release_integrity_failed');
  }
}

function databasePolicy(db, contract) {
  const schema = db.prepare('SELECT name, type FROM sqlite_schema WHERE lower(name) = ?');
  const columns = db.prepare('SELECT name, type FROM pragma_table_info(?)');
  for (const [table, fields] of Object.entries(requiredDatabase)) {
    if (schema.get(table)?.type !== 'table') deny('invalid_database');
    const available = new Set(columns.all(table).map(({ name }) => name));
    if (!fields.every(field => available.has(field))) deny('invalid_database');
  }

  if (contract === ssoRegistryV1) {
    try {
      // Inspect the same registry as the server, here on a read-only database handle.
      const registry = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true, includeDisabled: true });
      if (!registry) return 'absent';
      return registry.hasEnforcedPolicies ? 'enforced' : 'disabled';
    } catch { deny('unknown_sso_state'); }
  }

  const table = 'organization_sso_policies';
  const policy = schema.get(table);
  if (!policy) return 'absent';
  if (policy.name !== table || policy.type !== 'table') deny('unknown_sso_state');
  const fields = new Map(columns.all(table).map(({ name, type }) => [name, type.toUpperCase()]));
  if (fields.get('organization_id') !== 'TEXT' || fields.get('enforced') !== 'INTEGER') deny('unknown_sso_state');
  const { active, invalid, count, organizations } = db.prepare(`
      SELECT coalesce(max(enforced), 0) AS active, count(*) AS count, count(DISTINCT organization_id) AS organizations,
        count(*) FILTER (WHERE typeof(enforced) <> 'integer' OR enforced NOT IN (0, 1)
          OR typeof(organization_id) <> 'text' OR trim(organization_id, char(9, 10, 13, 32)) = '') AS invalid
      FROM organization_sso_policies
  `).get();
  if (invalid || count !== organizations) deny('unknown_sso_state');
  return active ? 'enforced' : 'disabled';
}

function assertNoDatabaseCompanions(path) {
  for (const ending of ['-wal', '-shm', '-journal']) {
    try { lstatSync(path + ending); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    deny('database_companions_present');
  }
}

export function stoppedDatabase(path, sha256) {
  if (!lstatSync(path).isFile()) deny('invalid_database');
  const actual = realpathSync(path);
  const stat = lstatSync(actual, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n) deny('invalid_database');
  assertNoDatabaseCompanions(actual);
  if (fileDigest(actual) !== sha256) deny('database_attestation_mismatch');
  const uri = pathToFileURL(actual);
  uri.searchParams.set('immutable', '1');
  return {
    path: actual,
    uri: uri.href,
    verify() {
      const current = lstatSync(actual, { bigint: true });
      assertNoDatabaseCompanions(actual);
      if (realpathSync(path) !== actual || !lstatSync(path).isFile() || !current.isFile() || current.nlink !== 1n
          || current.dev !== stat.dev || current.ino !== stat.ino
          || current.size !== stat.size || current.mtimeNs !== stat.mtimeNs || fileDigest(actual) !== sha256) {
        deny('database_attestation_mismatch');
      }
    },
  };
}

export function checkManagedRelease({ releasePath, registryPath, databasePath, stoppedDatabaseSha256 } = {}) {
  const report = disabled();
  if (![releasePath, registryPath, databasePath].every(path => typeof path === 'string' && path.length > 0)
      || (stoppedDatabaseSha256 !== undefined && (typeof stoppedDatabaseSha256 !== 'string' || !shaPattern.test(stoppedDatabaseSha256)))) {
    return { ...report, reason: 'invalid_arguments' };
  }

  let stage = 'invalid_release_directory';
  try {
    const root = realpathSync(releasePath);
    if (!lstatSync(root).isDirectory()) deny(stage);
    stage = 'invalid_registry';
    const registry = readRegistry(registryPath, root);
    stage = 'release_integrity_failed';
    const files = releaseInventory(root);
    if (!files.has(manifestPath)) deny('invalid_manifest');
    const bytes = readBounded(files.get(manifestPath), 1024 * 1024, 'invalid_manifest');
    report.manifestSha256 = createHash('sha256').update(bytes).digest('hex');
    const profile = registry.get(report.manifestSha256);
    if (!profile) deny('unapproved_manifest');
    report.contract = profile.sso;
    const expected = readManifest(bytes);
    verifyInventory(files, expected);
    if (profile.facilitatorLock) {
      if (!expected.has('server/facilitator-locks.mjs') || !expected.has('scripts/managed-release-preflight.mjs')) {
        deny('facilitator_lock_contract_mismatch');
      }
      if (profile.facilitatorLock !== facilitatorLockV1
          && (!expected.has('server/facilitator-lock-contract.mjs') || !expected.has('scripts/prepare-facilitator-lock-return.mjs'))) {
        deny('facilitator_lock_contract_mismatch');
      }
      report.facilitatorLockContract = profile.facilitatorLock;
    }
    if (profile.visitorHistory) {
      const files = ['server/visitor-note-history.mjs', 'server/visitor-note-operations.mjs', 'server/visitor-links.mjs',
        'scripts/migrate-visitor-history-v13.mjs', 'scripts/managed-release-preflight.mjs'];
      if ([visitorStrokeHistoryContract, visitorBorderHistoryContract, visitorStickyShapeHistoryContract].includes(profile.visitorHistory)) files.push('server/store.mjs', 'server/live.mjs', 'server/visitor-live.mjs');
      if (files.some(file => !expected.has(file))) deny('visitor_history_contract_mismatch');
      report.visitorHistoryContract = profile.visitorHistory;
    }
    if (profile.stickyReactionCounters) {
      const files = ['server/sticky-reaction-counter-schema.mjs', 'server/store.mjs', 'scripts/managed-release-preflight.mjs'];
      if (files.some(file => !expected.has(file))) deny('sticky_reaction_counter_contract_mismatch');
      report.stickyReactionCounterContract = profile.stickyReactionCounters;
    }
    if (profile.stickyReactionCompensation) {
      if (!expected.has('server/sticky-reaction-compensation-schema.mjs')) deny('sticky_reaction_compensation_contract_mismatch');
      report.stickyReactionCompensationContract = profile.stickyReactionCompensation;
    }

    stage = 'invalid_database';
    if (!lstatSync(databasePath).isFile()) deny(stage);
    const attestedDigest = stoppedDatabaseSha256?.toLowerCase();
    const offline = attestedDigest ? stoppedDatabase(databasePath, attestedDigest) : null;
    const db = openDatabase(offline?.uri ?? databasePath, { readOnly: true });
    let locks;
    try {
      db.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON');
      beginTransaction(db, 'DEFERRED');
      if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') deny(stage);
      const visitorHistory = inspectVisitorHistoryV13Objects(db);
      if (visitorHistory !== 'absent') {
        if (!visitorHistoryContracts.has(profile.visitorHistory)) deny('visitor_history_v13_unsupported');
        if (visitorHistory !== 'v13') deny('visitor_history_v13_invalid');
        if (!offline) deny('visitor_history_v13_offline_attestation_required');
        // A later V13 appearance field must be attested by its own compatible bridge.
        const unsupported = db.prepare(`SELECT 1 FROM board_visitor_operations
          WHERE json_type(payload, '$.visitorStickyAppearanceField') IS NOT NULL
          AND ((json_extract(payload, '$.visitorStickyAppearanceField') IS NOT 'tags'
              AND (json_extract(payload, '$.visitorStickyAppearanceField') IS NOT 'stroke' OR :stroke = 0)
              AND (json_extract(payload, '$.visitorStickyAppearanceField') IS NOT 'strokeWidth' OR :strokeWidth = 0)
              AND (json_extract(payload, '$.visitorStickyAppearanceField') IS NOT 'shape' OR :shape = 0))
            OR json_extract(payload, '$.visitorHistoryVersion') IS NOT 13) LIMIT 1`).get({
              stroke: [visitorStrokeHistoryContract, visitorBorderHistoryContract, visitorStickyShapeHistoryContract].includes(profile.visitorHistory) ? 1 : 0,
              strokeWidth: [visitorBorderHistoryContract, visitorStickyShapeHistoryContract].includes(profile.visitorHistory) ? 1 : 0,
              shape: profile.visitorHistory === visitorStickyShapeHistoryContract ? 1 : 0 });
        if (unsupported) deny('visitor_history_v13_unsupported');
        report.visitorHistorySchema = profile.visitorHistory;
      }
      const reactionCounters = inspectStickyReactionCounterObjects(db);
      if (reactionCounters !== 'absent') {
        if (profile.stickyReactionCounters !== stickyReactionCounterContract) deny('sticky_reaction_counter_unsupported');
        const palette = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'account_color_palettes' AND type = 'table'").get();
        const expectedPalette = accountColorPaletteSchema.trim().replace(/^CREATE TABLE IF NOT EXISTS /u, 'CREATE TABLE ').replace(/;$/u, '');
        if (reactionCounters !== stickyReactionCounterContract || palette?.sql !== expectedPalette
          || db.prepare('PRAGMA user_version').get().user_version !== 0 || !stickyReactionIncarnationsCurrent(db, true)) deny('sticky_reaction_counter_invalid');
        if (!offline) deny('sticky_reaction_counter_offline_attestation_required');
        report.stickyReactionCounterSchema = reactionCounters;
      }
      const reactionCompensation = inspectStickyReactionCompensationObjects(db);
      if (reactionCompensation !== 'absent') {
        if (profile.stickyReactionCompensation !== stickyReactionCompensationContract) deny('sticky_reaction_compensation_unsupported');
        if (reactionCompensation !== stickyReactionCompensationContract || reactionCounters !== stickyReactionCounterContract
          || !stickyReactionCompensationConsistent(db)) deny('sticky_reaction_compensation_invalid');
        if (!offline) deny('sticky_reaction_compensation_offline_attestation_required');
        report.stickyReactionCompensationSchema = reactionCompensation;
        // Signalés, jamais refusés : le démarrage les retire.
        const ended = endedStickyReactionReceipts(db);
        if (ended) report.stickyReactionReceiptsEnded = ended;
      }
      report.policyState = databasePolicy(db, profile.sso);
      try { locks = inspectFacilitatorLocks(db); }
      catch (error) {
        if (error.code === 'unknown_facilitator_lock_state') deny(error.code);
        throw error;
      }
      const notices = returnNotices(db, file => expected.has(file));
      if (notices.length) report.notices = notices;
      if (report.stickyReactionCounterSchema && ![facilitatorLockV2, facilitatorLockV3].includes(locks.contract)) deny('sticky_reaction_counter_invalid');
    } finally { db.close(); }
    if (offline) {
      offline.verify();
      report.databaseSha256 = attestedDigest;
      report.databaseInspection = 'stopped-immutable';
      report.facilitatorLockState = locks.state;
    }
    if (report.policyState === 'enforced' && profile.sso === legacyContract) deny('sso_enforcement_unsupported');
    if (locks.contract === facilitatorLockV3) {
      report.facilitatorLockSchema = locks.contract;
      report.facilitatorLockRequiresV3 = locks.requiresV3;
      if (profile.facilitatorLock !== facilitatorLockV3) deny('facilitator_lock_v3_unsupported');
      if (!offline) deny('facilitator_lock_offline_attestation_required');
    } else if (locks.contract === facilitatorLockV2) {
      report.facilitatorLockSchema = locks.contract;
      if (![facilitatorLockV2, facilitatorLockV3].includes(profile.facilitatorLock)) deny('facilitator_lock_v2_unsupported');
      if (!offline) deny('facilitator_lock_offline_attestation_required');
    }
    if (locks.state === 'active') {
      report.facilitatorLockState = locks.state;
      if (!profile.facilitatorLock) deny('facilitator_locks_unsupported');
      if (!offline) deny('facilitator_lock_offline_attestation_required');
    }
    return { ...report, safe: true };
  } catch (error) {
    return { ...report, reason: error instanceof PreflightError ? error.message : stage };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input;
  try {
    const { values } = parseArgs({ options: {
      release: { type: 'string', multiple: true },
      registry: { type: 'string', multiple: true },
      db: { type: 'string', multiple: true },
      'stopped-db-sha256': { type: 'string', multiple: true },
    } });
    if ([values.release, values.registry, values.db].every(paths => paths?.length === 1) && (values['stopped-db-sha256']?.length ?? 0) <= 1) {
      input = { releasePath: values.release[0], registryPath: values.registry[0], databasePath: values.db[0],
        stoppedDatabaseSha256: values['stopped-db-sha256']?.[0] };
    }
  } catch { /* Keep invalid argument values out of the report. */ }
  const report = checkManagedRelease(input);
  console.log(JSON.stringify(report));
  process.exitCode = report.safe ? 0 : 1;
}

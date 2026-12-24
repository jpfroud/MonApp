import { chmodSync, closeSync, constants, copyFileSync, fsyncSync, lstatSync, mkdtempSync, openSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, openDatabase, rollbackTransaction } from '../server/database.mjs';
import { restoreFacilitatorLocksV1 } from '../server/facilitator-locks.mjs';
import { fileDigest, stoppedDatabase } from './managed-release-preflight.mjs';
import { publishBackup } from './backup.mjs';

const scope = 'prepare-facilitator-lock-return';
const companions = ['-wal', '-shm', '-journal'];
const knownReasons = new Set([
  'invalid_arguments', 'invalid_database', 'database_attestation_mismatch', 'database_companions_present',
  'unknown_facilitator_lock_state', 'facilitator_lock_v2_required', 'facilitator_locks_require_v2',
  'candidate_integrity_failed', 'destination_exists', 'visitor_history_v13_unsupported',
]);

function denied(code) {
  return Object.assign(new Error(code), { code });
}

function removeIfPresent(file) {
  try { unlinkSync(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function requireUnused(file) {
  try { lstatSync(file); }
  catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw denied('destination_exists');
}

function convert(candidate) {
  using db = openDatabase(candidate);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;');
  if (db.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode !== 'delete') throw denied('candidate_integrity_failed');
  beginTransaction(db);
  try {
    if (db.prepare(`SELECT 1 FROM sqlite_schema WHERE lower(name) IN
      ('board_visitor_note_history_v13', 'board_visitor_history_v13_receipt_checked') LIMIT 1`).get()) throw denied('visitor_history_v13_unsupported');
    restoreFacilitatorLocksV1(db);
    if (db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check !== 'ok'
        || db.prepare('PRAGMA foreign_key_check').get()) throw denied('candidate_integrity_failed');
    commitTransaction(db);
  } catch (error) {
    rollbackTransaction(db);
    throw error;
  }
}

// The operator keeps writers stopped and attests the exact single-file input.
export async function prepareFacilitatorLockReturn({ source, output, stoppedDatabaseSha256 } = {}) {
  if (![source, output].every(value => typeof value === 'string' && value.trim())
      || typeof stoppedDatabaseSha256 !== 'string' || !/^[a-f0-9]{64}$/iu.test(stoppedDatabaseSha256)) throw denied('invalid_arguments');
  const requested = resolve(output);
  const name = basename(requested);
  if (process.platform === 'win32' && (/[.: ]$/u.test(name) || name.includes(':'))) throw denied('invalid_arguments');
  const parent = realpathSync(dirname(requested));
  const destination = join(parent, name);
  requireUnused(destination);
  for (const suffix of companions) requireUnused(destination + suffix);
  const sourceDigest = stoppedDatabaseSha256.toLowerCase();
  const input = stoppedDatabase(source, sourceDigest);

  const workspace = mkdtempSync(join(parent, '.monapp-lock-return-'));
  const candidate = join(workspace, 'candidate.sqlite');
  try {
    copyFileSync(input.path, candidate, constants.COPYFILE_EXCL);
    if (fileDigest(candidate) !== sourceDigest) throw denied('database_attestation_mismatch');
    chmodSync(candidate, 0o600);
    convert(candidate);
    for (const suffix of companions) requireUnused(candidate + suffix);
    const fd = openSync(candidate, 'r+');
    try { fsyncSync(fd); }
    finally { closeSync(fd); }
    const candidateDigest = fileDigest(candidate);
    input.verify();
    for (const suffix of companions) requireUnused(destination + suffix);
    try { await publishBackup(candidate, destination); }
    catch (error) {
      if (error.code === 'EEXIST') throw denied('destination_exists');
      throw error;
    }
    return { scope, prepared: true, sourceSha256: sourceDigest, databaseSha256: candidateDigest, facilitatorLockSchema: 'sqlite-v1' };
  } finally {
    for (const suffix of ['', ...companions]) removeIfPresent(candidate + suffix);
    rmdirSync(workspace);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      db: { type: 'string', multiple: true }, out: { type: 'string', multiple: true },
      'stopped-db-sha256': { type: 'string', multiple: true },
    } });
    if (![values.db, values.out, values['stopped-db-sha256']].every(entry => entry?.length === 1)) throw denied('invalid_arguments');
    console.log(JSON.stringify(await prepareFacilitatorLockReturn({
      source: values.db[0], output: values.out[0], stoppedDatabaseSha256: values['stopped-db-sha256'][0],
    })));
  } catch (error) {
    const reason = [error.code, error.message].find(code => knownReasons.has(code)) ?? 'preparation_failed';
    console.log(JSON.stringify({ scope, prepared: false, reason }));
    process.exitCode = 1;
  }
}

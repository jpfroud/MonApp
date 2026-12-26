/**
 * Combien de personnes tiennent en même temps à 1, 2, 4… pods sur une même base : scripts/load-organization-live.mjs, sur le vrai accès de service.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/capacity.mjs [--pods 1,2,4] [--people 500,1000] [--accounts 4000] [--delay 1]
 * `--kept NOM` garde la base préparée, longue à écrire, pour un autre passage : elle s’efface avec la grappe d’essai.
 * Tout tient sur ce poste, le banc compris : lire « processeurMachine » avant de conclure qu’un pod ou la base plafonne.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildOrganizationFixture } from '../../../scripts/organization-fixture.mjs';
import { keyFolder } from './pod-servers.mjs';
import { folder, query, relay, root, serviceBase } from './support.mjs';

const args = process.argv.slice(2);
const take = (name, fallback) => { const at = args.indexOf(`--${name}`); return at < 0 ? fallback : args.splice(at, 2)[1]; };
const accounts = Number(take('accounts', 4000));
const delay = Number(take('delay', 0));
if (!args.includes('--pods')) args.push('--pods', '1,2,4');
const kept = take('kept');
if (kept !== undefined && !/^[a-z0-9_]{1,40}$/u.test(kept)) throw new Error('--kept : lettres minuscules et chiffres.');
const undo = [];
const scope = { after: work => undo.unshift(work) };
try {
  const note = kept && join(folder, `capacite-${kept}.json`);
  let base = note && existsSync(note) && JSON.parse(await readFile(note, 'utf8'));
  if (!base) {
    const { name, files } = base = await serviceBase(kept ? { after() {} } : scope);
    // Tout s’écrit en une transaction : les plans se choisissent sur des tables encore vides, et liraient tout à chaque ligne.
    await query('postgres', `ALTER ROLE service_canevif IN DATABASE ${name} SET enable_seqscan = off`);
    buildOrganizationFixture(base.address(), { accounts, boards: accounts * 2, objects: 4, groups: 20 });
    await query('postgres', `ALTER ROLE service_canevif IN DATABASE ${name} RESET enable_seqscan`);
    await query(name, 'ANALYZE');
    if (note) await writeFile(note, JSON.stringify({ name, files }));
  }
  const address = socket => `postgres://service_canevif@localhost/${base.name}?socket=${socket}&files=${base.files}`;
  const link = delay ? (await relay(scope, { delay })).directory : folder;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/load-organization-live.mjs', '--database', address(link), ...args],
    { cwd: root, stdio: 'inherit', env: { ...process.env, CANEVIF_KEYS: keyFolder(randomBytes(32).toString('hex')) } });
  [process.exitCode] = await once(child, 'exit');
} finally { for (const work of undo) await work(); }

/**
 * Le banc de charge du lot 63 sur le vrai accès de service, à travers une prise qui retarde chaque réponse : 120 éditeurs, 5 000 objets.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/load.mjs [--delay 1] [options de scripts/load.mjs]
 * `--pods 2` répartit les personnes entre deux pods qui partagent la base.
 * `--kept NOM` prépare le tableau une fois, puis rejoue chaque passage sur une copie neuve de cette base : une minute de moins par passage.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { keyFolder } from './pod-servers.mjs';
import { folder, query, relay, root, serviceBase } from './support.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--delay');
const delay = at < 0 ? 1 : Number(args.splice(at, 2)[1]);
const kept = args.includes('--kept') ? args.splice(args.indexOf('--kept'), 2)[1] : undefined;
if (kept !== undefined && !/^[a-z0-9_]{1,40}$/u.test(kept)) throw new Error('--kept : lettres minuscules et chiffres.');
const keys = args.includes('--pods') && keyFolder(randomBytes(32).toString('hex'));
const undo = [];
const scope = { after: work => undo.unshift(work) };
async function play(base, link, more) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/load.mjs', '--clients', '120', '--objects', '5000', '--seconds', '35', '--typists', '30', '--movers', '30',
    '--database', base.address(link), ...more], { cwd: root, stdio: 'inherit', env: { ...process.env, CANEVIF_POSTGRES_OWNER: base.owner, ...keys && { CANEVIF_KEYS: keys } } });
  return (await once(child, 'exit'))[0];
}
try {
  const fixture = kept && ['--fixture', join(folder, `${kept}.json`)];
  const template = kept && `charge_${kept}`;
  if (kept && !existsSync(fixture[1])) {
    const seed = await serviceBase(scope);
    if (await play(seed, undefined, [...args, ...fixture, '--prepare-only'])) throw new Error('Préparation incomplète.');
    await query('postgres', `CREATE DATABASE ${template} TEMPLATE ${seed.name}`);
  }
  const base = await serviceBase(scope, { migrated: !kept });
  if (kept) {
    await query('postgres', `DROP DATABASE ${base.name}`);
    await query('postgres', `CREATE DATABASE ${base.name} OWNER service_proprietaire TEMPLATE ${template}`);
  }
  const link = await relay(scope, { delay });
  process.exitCode = await play(base, link.directory, [...args, ...fixture ?? []]);
} finally { for (const work of undo) await work(); }

/** Bases de service d’essai : le serveur y entre par MONAPP_DB=postgres://…, sans pont. Se joue par tests/postgres/run.sh. */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import pg from 'pg';

const run = promisify(execFile);
export const root = new URL('../../../', import.meta.url).pathname;
export const folder = process.env.CANEVIF_TEST_POSTGRES;
if (!folder) throw new Error('À lancer par tests/postgres/run.sh');
export const node = (args, options = {}) => run(process.execPath, ['--disable-warning=ExperimentalWarning', ...args], { cwd: root, maxBuffer: 1 << 26, ...options });

export async function query(database, text, values) {
  const client = new pg.Client({ host: folder, user: 'canevif', database });
  await client.connect();
  try { return (await client.query(text, values)).rows; } finally { await client.end(); }
}

/** Une base vide et ses deux comptes ; `migrated` installe le schéma. */
export async function serviceBase(t, { migrated = true, contracts = [] } = {}) {
  const name = `service_${randomBytes(6).toString('hex')}`;
  await run(join(root, 'tests/postgres/service.sh'), [folder, name]);
  const files = await mkdtemp(join(folder, 'fichiers-'));
  t.after(async () => {
    await query('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await rm(files, { recursive: true, force: true });
  });
  const address = (user, socket = folder) => `postgres://${user}@localhost/${name}?socket=${socket}&files=${files}`;
  const base = { name, files, address: socket => address('service_canevif', socket), owner: address('service_proprietaire') };
  base.manage = (command, ...args) => node(['server/postgres/manage.mjs', command, '--database', base.owner, '--account', 'service_canevif', ...args]);
  if (migrated) await base.manage('migrate', ...contracts.flatMap(contract => ['--contract', contract]));
  return base;
}

/**
 * Une prise entre le serveur et PostgreSQL, à couper au moment voulu. `loseReply('COMMIT')` laisse passer la demande et perd la réponse :
 * le sort de l’écriture devient inconnu. `loseRequest` la perd avant la base.
 */
export async function relay(t, { delay = 0 } = {}) {
  const directory = await mkdtemp(join(folder, 'relais-'));
  const name = '.s.PGSQL.5432';
  const worker = new Worker(new URL('./relay-worker.mjs', import.meta.url), { workerData: { from: join(directory, name), to: join(folder, name), delay } });
  await once(worker, 'message');
  t.after(async () => { await worker.terminate(); await rm(directory, { recursive: true, force: true }); });
  let rank = 0;
  const ask = async message => { worker.postMessage({ rank: ++rank, ...message }); return (await once(worker, 'message'))[0].cuts; };
  return {
    directory,
    loseReply: marker => ask({ set: { marker, deliver: true } }),
    loseRequest: marker => ask({ set: { marker, deliver: false } }),
    cut: () => ask({ set: { open: false }, cut: true }),
    cutClient: () => ask({ cut: 'client' }),
    mute: () => ask({ set: { mute: true } }),
    restore: () => ask({ set: { open: true, mute: false } }),
    cuts: () => ask({}),
  };
}

export async function until(ready, limit = 15_000) {
  const end = performance.now() + limit;
  for (;;) {
    const value = await ready();
    if (value) return value;
    if (performance.now() > end) throw new Error('Attente trop longue');
    await pause(100);
  }
}

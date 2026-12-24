/**
 * Le banc de charge du lot 63 sur le vrai accès de service, à travers une prise qui retarde chaque réponse : 120 éditeurs, 5 000 objets.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/load.mjs [--delay 1] [options de scripts/load.mjs]
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { relay, root, serviceBase } from './support.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--delay');
const delay = at < 0 ? 1 : Number(args.splice(at, 2)[1]);
const undo = [];
const scope = { after: work => undo.unshift(work) };
try {
  const base = await serviceBase(scope);
  const link = await relay(scope, { delay });
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/load.mjs', '--clients', '120', '--objects', '5000', '--seconds', '35', '--typists', '30', '--movers', '30',
    '--database', base.address(link.directory), ...args], { cwd: root, stdio: 'inherit', env: { ...process.env, MONAPP_POSTGRES_OWNER: base.owner } });
  [process.exitCode] = await once(child, 'exit');
} finally { for (const work of undo) await work(); }

// L'image sur un vrai PostgreSQL, avec les fichiers Compose du paquet : base vide, séance à deux, puis reprise d'une base SQLite inventée.
//   node scripts/agent/preversion-essais/postgres.mjs <image> <dossier de compose.yaml et compose.postgres.yaml> <dossier des captures>
// scripts/check-compose-postgres.sh couvre la liaison chiffrée, le second service refusé, la coupure et la sauvegarde.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { docker, note, remove, sticky } from './banc.mjs';

const [image, folder, out] = process.argv.slice(2);
if (!image || !folder || !out) throw new Error('Usage : postgres.mjs <image> <dossier> <captures>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(0, 900)}`); if (!right) process.exitCode = 1; };
const base = 'http://127.0.0.1:4173', project = `canevif-pg-${randomUUID().slice(0, 6)}`, source = `${project}-sqlite`;
const env = { ...process.env, CANEVIF_IMAGE: image };
const files = ['compose', '-p', project, '-f', 'compose.yaml', '-f', 'compose.postgres.yaml'];
const compose = (...args) => execFileSync('docker', [...files, ...args], { cwd: folder, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sql = text => compose('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-At', 'canevif', '-c', text).trim();
const ready = async () => { for (let tries = 0; tries < 120; tries += 1) { try { if ((await fetch(`${base}/api/ready`)).ok) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
const person = { name: 'Camille Martin', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
const enter = async path => {
  const answer = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(person) });
  const { user } = await answer.json();
  return { 'Content-Type': 'application/json', Origin: base, 'X-MonApp-Account': user?.id, Cookie: answer.headers.getSetCookie().map(line => line.split(';')[0]).join('; ') };
};
const read = async (id, headers) => JSON.stringify((await (await fetch(`${base}/api/boards/${id}`, { headers })).json()).objects);

try {
  docker('tag', image, `${project}-monapp`);
  // 1. Base vide.
  compose('up', '--detach', '--no-build', '--wait', '--wait-timeout', '120');
  check('PostgreSQL, base vide : prêt', await ready());
  note('moteur', sql('SHOW server_version'));
  for (const widths of [['1440', '390'], ['390', '1440']]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/agent/preversion-essais/deux-langues.mjs', image, `${out}/${widths[0]}`, ...widths], { encoding: 'utf8', env: { ...env, CANEVIF_ADRESSE: base } });
    check(`séance à deux, ${widths.join(' et ')} px`, status === 0, stdout + stderr);
  }
  check('les tableaux sont dans PostgreSQL', Number(sql('SELECT count(*) FROM boards')) >= 2);
  compose('down', '--volumes', '--timeout', '10');

  // 2. Reprise : une base SQLite inventée, écrite par la même image.
  docker('run', '--detach', '--name', source, '--publish', '127.0.0.1:4173:4173', '--volume', `${source}:/var/lib/monapp`, '--env', 'MONAPP_SECURE_COOKIES=0', image);
  check('SQLite d’origine : prête', await ready());
  const before = await enter('/api/auth/register');
  const { board } = await (await fetch(`${base}/api/boards/import`, { method: 'POST', headers: before, body: JSON.stringify({ name: 'À reprendre', objects: [sticky('Gardé', 0, 0), sticky('Éclair ⚡', 200, 0)] }) })).json();
  const original = await read(board.id, before);
  docker('stop', '--time', '40', source);
  compose('up', '--detach', '--no-build', '--wait', '--wait-timeout', '120', 'postgres');
  const bring = (...more) => spawnSync('docker', [...files, 'run', '--rm', '--no-deps', '-T', '--volume', `${source}:/reprise`, '--volume', '/tmp', 'schema', 'node', 'server/postgres/manage.mjs', 'import',
    '--database', 'postgres://canevif_proprietaire@postgres:5432/canevif?passwordFile=/run/canevif/owner-password&ca=/run/canevif/ca.crt', '--account', 'canevif', '--from', '/reprise/monapp.sqlite', ...more], { cwd: folder, env, encoding: 'utf8' });
  const rehearsal = bring();
  check('reprise à blanc', rehearsal.status === 0, rehearsal.stdout + rehearsal.stderr);
  const real = bring('--apply');
  check('reprise', real.status === 0, real.stdout + real.stderr);
  note('reprise, compte rendu', real.stdout.trim().split('\n').slice(-3).join(' | '));
  compose('up', '--detach', '--no-build', '--wait', '--wait-timeout', '120');
  check('PostgreSQL après la reprise : prêt', await ready());
  const after = await enter('/api/auth/login');
  check('même compte, mêmes objets', await read(board.id, after) === original, await read(board.id, after));
  check('une seconde reprise est refusée', bring('--apply').status !== 0);
} finally {
  try { compose('down', '--volumes', '--timeout', '10'); } catch { /* Déjà retiré. */ }
  remove('rm', '--force', source);
  remove('volume', 'rm', source);
  remove('rmi', `${project}-monapp`);
}

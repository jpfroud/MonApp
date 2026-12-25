// L'image sur un vrai PostgreSQL, avec les fichiers Compose du paquet : base vide, puis séance à deux.
//   node scripts/agent/preversion-essais/postgres.mjs <image> <dossier de compose.yaml> <dossier des captures>
// scripts/check-compose-postgres.sh couvre la liaison chiffrée, le second service refusé, la coupure et la sauvegarde.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { docker, note, remove } from './banc.mjs';

const [image, folder, out] = process.argv.slice(2);
if (!image || !folder || !out) throw new Error('Usage : postgres.mjs <image> <dossier> <captures>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(0, 900)}`); if (!right) process.exitCode = 1; };
const base = 'http://127.0.0.1:4173', project = `canevif-pg-${randomUUID().slice(0, 6)}`;
const env = { ...process.env, CANEVIF_IMAGE: image };
const files = ['compose', '-p', project, '-f', 'compose.yaml'];
const compose = (...args) => execFileSync('docker', [...files, ...args], { cwd: folder, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sql = text => compose('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-At', 'canevif', '-c', text).trim();
const ready = async () => { for (let tries = 0; tries < 120; tries += 1) { try { if ((await fetch(`${base}/api/ready`)).ok) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };

try {
  docker('tag', image, `${project}-canevif`);
  compose('up', '--detach', '--no-build', '--wait', '--wait-timeout', '120');
  check('PostgreSQL, base vide : prêt', await ready());
  note('moteur', sql('SHOW server_version'));
  for (const widths of [['1440', '390'], ['390', '1440']]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/agent/preversion-essais/deux-langues.mjs', image, `${out}/${widths[0]}`, ...widths], { encoding: 'utf8', env: { ...env, CANEVIF_ADRESSE: base } });
    check(`séance à deux, ${widths.join(' et ')} px`, status === 0, stdout + stderr);
  }
  check('les tableaux sont dans PostgreSQL', Number(sql('SELECT count(*) FROM boards')) >= 2);
} finally {
  try { compose('down', '--volumes', '--timeout', '10'); } catch { /* Déjà retiré. */ }
  remove('rmi', `${project}-canevif`);
}

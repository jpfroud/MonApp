// Joue les blocs « powershell » du guide, dans l'ordre, dans un vrai PowerShell 7 sous Linux relié au Docker de la machine.
//   node scripts/agent/preversion-essais/guide-windows.mjs <dossier des quatre fichiers> <ancienne image>
// Le volume est d'abord rempli par l'ancienne image. L'IA est imitée. Ne dit rien de Windows ni de Docker Desktop.
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startFakeLlm } from '../../../tests/product/fake-llm.mjs';
import { answer as told, docker, note, remove, sticky } from './banc.mjs';

const [files, older] = process.argv.slice(2);
if (!files || !older) throw new Error('Usage : guide-windows.mjs <dossier> <ancienne image>');
if (docker('ps', '-aq', '--filter', 'name=^canevif$') || docker('volume', 'ls', '-q', '--filter', 'name=^canevif-donnees$')) throw new Error('Un conteneur « canevif » ou un volume « canevif-donnees » existe déjà : rien n’a été touché.');
const project = 'label=com.docker.compose.project=canevif-postgres';
if (docker('ps', '-aq', '--filter', project) || docker('volume', 'ls', '-q', '--filter', project)) throw new Error('Un essai « canevif-postgres » existe déjà : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(0, 900)}`); if (!right) process.exitCode = 1; };
const base = 'http://localhost:4173';
const plugins = '/usr/libexec/docker/cli-plugins';
const work = mkdtempSync(join(tmpdir(), 'canevif-windows-'));
const blocks = [...readFileSync(join(files, 'GUIDE-ESSAI-BASCULE.md'), 'utf8').matchAll(/```powershell\n([\s\S]+?)```/gu)].map(([, block]) => block);
const ready = async () => { for (let tries = 0; tries < 80; tries += 1) { try { if ((await fetch(`${base}/api/ready`)).ok) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
/** Trois écarts avec Windows, et eux seuls : la barre des chemins, le nom de la machine hôte et la clé tapée au clavier. */
const linux = text => text.replaceAll('${PWD}\\', '${PWD}/').replaceAll('docker run -d', 'docker run -d --add-host host.docker.internal:host-gateway').replace(/Read-Host '[^']+'/gu, "'cle-essai-123'");
// Sans bloquer ce programme, qui répond lui-même à la place de l'IA.
const play = async (name, script) => {
  writeFileSync(join(work, 'bloc.ps1'), `$ErrorActionPreference = 'Stop'\n$PSNativeCommandUseErrorActionPreference = $true\nSet-Location '${work}'\n${script}`);
  const { status, stdout, stderr } = await new Promise(resolve => execFile('docker', ['run', '--rm', '--network', 'host', '--volume', '/var/run/docker.sock:/var/run/docker.sock', '--volume', `${work}:${work}`,
    '--volume', `${join(work, 'docker')}:/usr/local/bin/docker:ro`, '--volume', `${plugins}:/usr/libexec/docker/cli-plugins:ro`, 'mcr.microsoft.com/powershell:latest', 'pwsh', '-NoProfile', '-File', join(work, 'bloc.ps1')], { encoding: 'utf8' },
    (error, out, err) => resolve({ status: error ? error.code : 0, stdout: out, stderr: err })));
  check(name, status === 0, stdout + stderr);
  return stdout;
};

const llm = await startFakeLlm({ answer: body => body.response_format ? '{}' : 'Bonjour' });
const relay = createServer(socket => {
  const model = connect(Number(new URL(llm.url).port), '127.0.0.1');
  socket.pipe(model).pipe(socket);
  socket.on('error', () => model.destroy());
  model.on('error', () => socket.destroy());
});
try {
  await new Promise(resolve => relay.listen(11434, '0.0.0.0', resolve));
  cpSync(files, work, { recursive: true });
  execFileSync('cp', [execFileSync('which', ['docker'], { encoding: 'utf8' }).trim(), join(work, 'docker')]);
  const [load, backup, stop, start, key, address, assistant, verify, pause, postgres, resume, ...others] = blocks.map(linux);
  check('onze blocs dans le guide', resume && !others.length, blocks.length);
  const folder = join(work, readdirSync(work).find(name => name.endsWith('.zip')).replace('canevif-essai-', 'canevif-').replace('.zip', ''));
  const inside = script => `Set-Location '${folder}'\n${script}`;

  docker('run', '-d', '--name', 'canevif', '-p', '127.0.0.1:4173:4173', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_SECURE_COOKIES=0', older);
  check('ancienne version : prête', await ready());
  const registered = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ name: 'Camille Martin', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` }) });
  const { user } = await registered.json();
  const headers = { 'Content-Type': 'application/json', Origin: base, 'X-MonApp-Account': user.id, Cookie: registered.headers.getSetCookie().map(line => line.split(';')[0]).join('; ') };
  const imported = await fetch(`${base}/api/boards/import`, { method: 'POST', headers, body: JSON.stringify({ name: 'PC', objects: [sticky('Gardé', 0, 0)] }) });
  const { board } = await imported.json();
  note('ancienne version : tableau', told({ status: imported.status }));
  const read = async () => JSON.stringify((await (await fetch(`${base}/api/boards/${board.id}`, { headers })).json()).objects);
  const before = await read();

  check('charger : « Vérifié »', (await play('charger l’image', load)).includes('Vérifié'));
  await play('copier les données', inside(backup));
  check('copie : une base lisible', readdirSync(folder).some(name => name.endsWith('.sqlite') && readFileSync(join(folder, name)).subarray(0, 15).toString() === 'SQLite format 3'));
  await play('arrêter', stop);
  await play('démarrer', start);
  check('nouvelle version : prête', await ready());
  check('données identiques', await read() === before);
  await play('écrire la clé', inside(key));
  for (const [name, given] of [['sur ce PC', address], ['par une adresse du réseau', address.replace('host.docker.internal', docker('network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}'))]]) {
    await play(`IA ${name} : démarrer`, inside(given + assistant));
    check(`IA ${name} : Canevif prêt`, await ready());
    const said = await play(`IA ${name} : vérifier`, verify);
    check(`IA ${name} : « L’IA est prête. »`, said.includes('L’IA est prête.'), said);
  }
  check('IA : clé transmise telle quelle', llm.calls.length > 0 && llm.calls.every(({ headers: sent }) => sent.authorization === 'Bearer cle-essai-123'));
  check('données toujours identiques', await read() === before);
  // PostgreSQL à côté : une base vide, sans toucher au volume habituel.
  await play('PostgreSQL : arrêter le Canevif habituel', pause);
  await play('PostgreSQL : démarrer', inside(postgres));
  check('PostgreSQL : prêt', await ready());
  check('PostgreSQL : c’est bien lui qui sert', docker('exec', 'canevif-postgres-monapp-1', 'node', '-p', 'process.env.MONAPP_DB').startsWith('postgres://'));
  check('PostgreSQL : aucun compte d’avant', (await fetch(`${base}/api/boards/${board.id}`, { headers })).status === 401);
  await play('PostgreSQL : retrouver le Canevif habituel', inside(resume));
  check('Canevif habituel : prêt', await ready());
  check('données identiques après PostgreSQL', await read() === before);
  await play('revenir : copier', inside(backup));
  await play('revenir : arrêter', stop);
  await play('revenir : démarrer', start.replace(/canevif:recette-\w+/u, older));
  check('ancienne version : prête de nouveau', await ready());
  check('données identiques au retour', await read() === before);
} finally {
  remove('rm', '--force', 'canevif');
  // Le projet Compose de l’essai, et lui seul : son absence a été vérifiée au départ.
  for (const kind of ['container', 'volume', 'network']) for (const id of docker(kind, 'ls', ...(kind === 'container' ? ['-a'] : []), '-q', '--filter', project).split('\n').filter(Boolean)) remove(kind, 'rm', '--force', id);
  remove('rmi', 'canevif-postgres-monapp');
  remove('volume', 'rm', 'canevif-donnees');
  relay.close();
  await llm.close();
  rmSync(work, { recursive: true, force: true });
}

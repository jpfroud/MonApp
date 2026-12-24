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
import { call, docker, note, remove, sticky } from './banc.mjs';

const [files, older] = process.argv.slice(2);
if (!files || !older) throw new Error('Usage : guide-windows.mjs <dossier> <ancienne image>');
const containers = () => docker('ps', '-aq', '--filter', 'name=^/?canevif');
const volumes = ['canevif-donnees', 'canevif-https-donnees'];
if (containers() || volumes.some(name => docker('volume', 'ls', '-q', '--filter', `name=^${name}$`))) throw new Error('Un Canevif existe déjà sur cette machine : rien n’a été touché.');
const project = 'label=com.docker.compose.project=canevif-postgres';
if (docker('ps', '-aq', '--filter', project) || docker('volume', 'ls', '-q', '--filter', project)) throw new Error('Un essai « canevif-postgres » existe déjà : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(0, 900)}`); if (!right) process.exitCode = 1; };
const plain = 'http://localhost:4173', secure = 'https://localhost:8443';
const plugins = '/usr/libexec/docker/cli-plugins';
const work = mkdtempSync(join(tmpdir(), 'canevif-windows-'));
const blocks = [...readFileSync(join(files, 'GUIDE-ESSAI-BASCULE.md'), 'utf8').matchAll(/```powershell\n([\s\S]+?)```/gu)].map(([, block]) => block);
const ready = async base => { for (let tries = 0; tries < 80; tries += 1) { try { if ((await call(base, 'GET', '/api/ready')).status === 200) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
/** Trois écarts avec Windows, et eux seuls : le nom du programme et la barre des chemins, le nom du PC, et la clé tapée au clavier. */
const linux = text => text.replaceAll('powershell -ExecutionPolicy Bypass -File .\\canevif.ps1', 'pwsh -NoProfile -File ./canevif.ps1').replaceAll('$env:COMPUTERNAME', 'PC-ESSAI').replace(/Read-Host '[^']+'/gu, "'cle-essai-123'");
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
  const [install, back, network, shut, close, prepare, key, address, assistant, verify, pause, postgres, resume, ...others] = blocks.map(linux);
  check('treize blocs dans le guide', resume && !others.length, blocks.length);
  const folder = join(work, readdirSync(work).find(name => name.endsWith('.zip')).replace('canevif-essai-', 'canevif-').replace('.zip', ''));
  const inside = script => `Set-Location '${folder}'\n${script}`;
  const ports = () => docker('port', 'canevif-https');

  docker('run', '-d', '--name', 'canevif', '-p', '127.0.0.1:4173:4173', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_SECURE_COOKIES=0', older);
  check('ancienne version : prête', await ready(plain));
  const account = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  /** L'adresse change avec HTTPS : la personne se reconnecte, comme dans son navigateur. */
  const enter = async (base, path, body) => {
    const answered = await call(base, 'POST', path, { body });
    return { 'X-MonApp-Account': answered.body?.user?.id, Cookie: answered.cookies.map(line => line.split(';')[0]).join('; ') };
  };
  const first = await enter(plain, '/api/auth/register', { ...account, name: 'Camille Martin' });
  const { board } = (await call(plain, 'POST', '/api/boards/import', { headers: first, body: { name: 'PC', objects: [sticky('Gardé', 0, 0)] } })).body;
  const read = async base => JSON.stringify((await call(base, 'GET', `/api/boards/${board.id}`, { headers: await enter(base, '/api/auth/login', account) })).body?.objects);
  const before = await read(plain);
  check('ancienne version : tableau', before?.includes('Gardé'), before);

  const said = await play('installer', install);
  check('nouvelle version : prête en HTTPS, personne n’est désigné sans réponse', await ready(secure) && said.includes('Personne n\'a été désigné'), said);
  check('copie : une base lisible', readdirSync(folder).some(name => name.endsWith('.sqlite') && readFileSync(join(folder, name)).subarray(0, 15).toString() === 'SQLite format 3'));
  check('données identiques', await read(secure) === before);
  await play('revenir', inside(back));
  check('ancienne version : données identiques', await ready(plain) && await read(plain) === before);
  await play('repartir', inside(back));
  check('de nouveau la nouvelle : données identiques', await ready(secure) && await read(secure) === before);
  const opened = await play('ouvrir au réseau', inside(network));
  check('ouvert sous le nom du PC', opened.includes('https://pc-essai:8443') && ports().includes('0.0.0.0:8443'), `${opened}\n${ports()}`);
  await play('fermer l’inscription', inside(shut));
  await play('refermer', inside(close));
  check('ce PC seulement', ports() === '8443/tcp -> 127.0.0.1:8443', ports());
  check('inscription toujours fermée', (await call(secure, 'POST', '/api/auth/register', { body: { name: 'Autre', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } })).status === 403);
  await play('préparer un PC sans Internet', inside(prepare));
  check('le fichier du serveur HTTPS est là', readdirSync(folder).includes('canevif-https-linux-amd64.tar'));
  await play('écrire la clé', inside(key));
  for (const [name, given] of [['sur ce PC', address], ['par une adresse du réseau', address.replace('host.docker.internal', docker('network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}'))]]) {
    await play(`IA ${name} : démarrer`, inside(given + assistant));
    const answered = await play(`IA ${name} : vérifier`, verify);
    check(`IA ${name} : « L’IA est prête. »`, answered.includes('L’IA est prête.'), answered);
  }
  check('IA : clé transmise telle quelle', llm.calls.length > 0 && llm.calls.every(({ headers: sent }) => sent.authorization === 'Bearer cle-essai-123'));
  check('données toujours identiques', await read(secure) === before);
  // PostgreSQL à côté : une base vide, sans toucher au volume habituel.
  await play('PostgreSQL : arrêter le Canevif habituel', pause);
  await play('PostgreSQL : démarrer', inside(postgres));
  check('PostgreSQL : prêt', await ready(secure));
  check('PostgreSQL : c’est bien lui qui sert', docker('exec', 'canevif-postgres-monapp-1', 'node', '-p', 'process.env.MONAPP_DB').startsWith('postgres://'));
  check('PostgreSQL : aucun compte d’avant', (await call(secure, 'POST', '/api/auth/login', { body: account })).status === 401);
  await play('PostgreSQL : retrouver le Canevif habituel', inside(resume));
  check('données identiques après PostgreSQL', await ready(secure) && await read(secure) === before);
} finally {
  for (const id of containers().split('\n').filter(Boolean)) remove('rm', '--force', id);
  // Le projet Compose de l’essai, et lui seul : son absence a été vérifiée au départ.
  for (const kind of ['container', 'volume', 'network']) for (const id of docker(kind, 'ls', ...(kind === 'container' ? ['-a'] : []), '-q', '--filter', project).split('\n').filter(Boolean)) remove(kind, 'rm', '--force', id);
  remove('rmi', 'canevif-postgres-monapp');
  for (const name of volumes) remove('volume', 'rm', name);
  remove('network', 'rm', 'canevif-reseau');
  relay.close();
  await llm.close();
  rmSync(work, { recursive: true, force: true });
}

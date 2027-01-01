// Joue les blocs « powershell » du guide, dans l'ordre, dans un vrai PowerShell 7 sous Linux relié au Docker de la machine.
//   node scripts/agent/essais/guide-windows.mjs <dossier des cinq fichiers> <image d’avant PostgreSQL>
// Une installation d'avant PostgreSQL est d'abord en place. L'IA est imitée. Ne dit rien de Windows ni de Docker Desktop.
import { sealedName } from '../../../server/former-name.mjs';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startFakeLlm } from '../../../tests/product/fake-llm.mjs';
import { call, docker, note, remove, sticky } from './banc.mjs';

const [files, older] = process.argv.slice(2);
if (!files || !older) throw new Error('Usage : guide-windows.mjs <dossier> <ancienne image>');
const containers = () => docker('ps', '-aq', '--filter', 'name=^/?canevif(-https)?$');
const volumes = ['canevif-donnees'];
if (containers() || volumes.some(name => docker('volume', 'ls', '-q', '--filter', `name=^${name}$`))) throw new Error('Un Canevif existe déjà sur cette machine : rien n’a été touché.');
const project = 'label=com.docker.compose.project=canevif-app';
if (docker('ps', '-aq', '--filter', project) || docker('volume', 'ls', '-q', '--filter', project)) throw new Error('Un Canevif sur PostgreSQL existe déjà : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(0, 900)}`); if (!right) process.exitCode = 1; };
const plain = 'http://localhost:4173', secure = 'https://localhost:8443';
const plugins = '/usr/libexec/docker/cli-plugins';
const work = mkdtempSync(join(tmpdir(), 'canevif-windows-'));
const blocks = [...readFileSync(join(files, 'GUIDE.md'), 'utf8').matchAll(/```powershell\n([\s\S]+?)```/gu)].map(([, block]) => block)
  // Ceux de Kubernetes se jouent à part : tests/kubernetes/windows/script.mjs.
  .filter(block => !block.includes('canevif-kubernetes.ps1'));
const ready = async base => { for (let tries = 0; tries < 80; tries += 1) { try { if ((await call(base, 'GET', '/api/ready')).status === 200) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
/** Les écarts avec Windows, et eux seuls : le nom du programme et la barre des chemins, le nom du PC, le dossier des données, et la clé tapée au clavier. */
const linux = text => text.replaceAll('powershell -ExecutionPolicy Bypass -File .\\canevif.ps1', 'pwsh -NoProfile -File ./canevif.ps1').replaceAll('$env:COMPUTERNAME', 'PC-ESSAI').replaceAll('$env:LOCALAPPDATA', '$env:XDG_DATA_HOME').replace(/Read-Host '[^']+'/gu, "'cle-essai-123'");
// Sans bloquer ce programme, qui répond lui-même à la place de l'IA.
const play = async (name, script, typed = '') => {
  writeFileSync(join(work, 'bloc.ps1'), `$ErrorActionPreference = 'Stop'\n$PSNativeCommandUseErrorActionPreference = $true\nSet-Location '${work}'\n${script}`);
  const { status, stdout, stderr } = await new Promise(resolve => { const child = execFile('docker', ['run', '--rm', '-i', '--network', 'host', '--volume', '/var/run/docker.sock:/var/run/docker.sock', '--volume', `${work}:${work}`,
    '--volume', `${join(work, 'docker')}:/usr/local/bin/docker:ro`, '--volume', `${plugins}:/usr/libexec/docker/cli-plugins:ro`, '--env', `XDG_DATA_HOME=${join(work, 'profil')}`, '--env', `HOME=${work}`, 'mcr.microsoft.com/powershell:latest', 'pwsh', '-NoProfile', '-File', join(work, 'bloc.ps1')], { encoding: 'utf8' },
    (error, out, err) => resolve({ status: error ? error.code : 0, stdout: out, stderr: err })); child.stdin.end(typed); });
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
  mkdirSync(join(work, 'profil'));
  execFileSync('cp', [execFileSync('which', ['docker'], { encoding: 'utf8' }).trim(), join(work, 'docker')]);
  const [install, back, save, restore, network, shut, close, key, address, assistant, verify, ...others] = blocks.map(linux);
  check('onze blocs dans le guide', verify && !others.length, blocks.length);
  // La ligne à coller met Canevif dans ce dossier, où le guide se place ; script-windows.mjs la joue.
  const archive = readdirSync(work).find(name => name.endsWith('.zip')), folder = join(work, 'Canevif', archive.replace('.zip', ''));
  mkdirSync(folder, { recursive: true });
  execFileSync('unzip', ['-q', join(work, archive), '-d', folder]);
  const inside = script => `Set-Location '${folder}'\n${script}`;
  const ports = () => docker('port', 'canevif-app-canevif-1');

  docker('run', '-d', '--name', 'canevif', '-p', '127.0.0.1:4173:4173', '-v', `canevif-donnees:/var/lib/${sealedName}`, '-e', `${sealedName.toUpperCase()}_SECURE_COOKIES=0`, older);
  check('ancienne version : prête', await ready(plain));
  const account = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  /** L'adresse change avec HTTPS : la personne se reconnecte, comme dans son navigateur. */
  const enter = async (base, path, body) => {
    const answered = await call(base, 'POST', path, { body });
    return { [base === plain ? `X-${sealedName}-Account` : 'X-Canevif-Account']: answered.body?.user?.id, Cookie: answered.cookies.map(line => line.split(';')[0]).join('; ') };
  };
  const first = await enter(plain, '/api/auth/register', { ...account, name: 'Camille Martin' });
  const { board } = (await call(plain, 'POST', '/api/boards/import', { headers: first, body: { name: 'PC', objects: [sticky('Gardé', 0, 0)] } })).body;
  const read = async (base, wanted = board) => JSON.stringify((await call(base, 'GET', `/api/boards/${wanted.id}`, { headers: await enter(base, '/api/auth/login', account) })).body?.objects);
  const before = await read(plain);
  check('ancienne version : tableau', before?.includes('Gardé'), before);

  const said = await play('installer', install, 'YES\n\n');
  check('nouvelle version : prête en HTTPS, base vide annoncée, personne n’est désigné sans réponse', await ready(secure) && said.includes('EMPTY database') && said.includes('No one was named'), said);
  check('aucun compte d’avant', (await call(secure, 'POST', '/api/auth/login', { body: account })).status === 401);
  const now = await enter(secure, '/api/auth/register', { ...account, name: 'Camille Martin' });
  const { board: fresh } = (await call(secure, 'POST', '/api/boards/import', { headers: now, body: { name: 'PC', objects: [sticky('Écrit ici', 0, 0)] } })).body;
  const today = await read(secure, fresh);
  check('nouvelle version : tableau', today?.includes('Écrit ici'), today);
  await play('revenir', inside(back), 'YES\n');
  check('ancienne version : données identiques', await ready(plain) && await read(plain) === before);
  await play('repartir', inside(back));
  check('de nouveau la nouvelle : données identiques', await ready(secure) && await read(secure, fresh) === today);
  await play('sauvegarder', inside(save));
  const copies = join(work, 'profil/Canevif/copies');
  const copy = readdirSync(copies).find(name => name.startsWith('canevif-sauvegarde-'));
  check('copie : une archive PostgreSQL', copy && readdirSync(join(copies, copy)).some(name => name.endsWith('.dump') && readFileSync(join(copies, copy, name)).subarray(0, 5).toString() === 'PGDMP'));
  // Un tableau écrit après la copie dit que c’est bien elle qui est remise.
  const { board: later } = (await call(secure, 'POST', '/api/boards/import', { headers: await enter(secure, '/api/auth/login', account), body: { name: 'Après la copie', objects: [] } })).body;
  check('tableau d’après la copie : là', await read(secure, later) === '[]');
  await play('remettre la copie', inside(restore.replace('canevif-sauvegarde-YYYYMMDD-HHMMSS', copy)), 'YES\n');
  check('copie remise : ses données, sans le tableau d’après', await ready(secure) && await read(secure, fresh) === today && await read(secure, later) === undefined);
  const opened = await play('ouvrir au réseau', inside(network));
  check('ouvert sous le nom du PC', opened.includes('https://pc-essai:8443') && ports().includes('0.0.0.0:8443'), `${opened}\n${ports()}`);
  await play('fermer l’inscription', inside(shut));
  await play('refermer', inside(close));
  check('ce PC seulement', ports() === '4173/tcp -> 127.0.0.1:8443', ports());
  check('inscription toujours fermée', (await call(secure, 'POST', '/api/auth/register', { body: { name: 'Autre', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } })).status === 403);
  await play('écrire la clé', inside(key));
  for (const [name, given] of [['sur ce PC', address], ['par une adresse du réseau', address.replace('host.docker.internal', docker('network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}'))]]) {
    await play(`IA ${name} : démarrer`, inside(given + assistant));
    const answered = await play(`IA ${name} : vérifier`, verify);
    check(`IA ${name} : « AI is ready. »`, answered.includes('AI is ready.'), answered);
  }
  check('IA : clé transmise telle quelle', llm.calls.length > 0 && llm.calls.every(({ headers: sent }) => sent.authorization === 'Bearer cle-essai-123'));
  check('données toujours identiques', await read(secure, fresh) === today);
} finally {
  for (const id of containers().split('\n').filter(Boolean)) remove('rm', '--force', id);
  // Le projet Compose du script, et lui seul : son absence a été vérifiée au départ.
  for (const kind of ['container', 'volume', 'network']) for (const id of docker(kind, 'ls', ...(kind === 'container' ? ['-a'] : []), '-q', '--filter', project).split('\n').filter(Boolean)) remove(kind, 'rm', '--force', id);
  for (const name of volumes) remove('volume', 'rm', name);
  relay.close();
  await llm.close();
  rmSync(work, { recursive: true, force: true });
}

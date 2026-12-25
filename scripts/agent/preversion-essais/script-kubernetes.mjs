// Éprouve canevif-kubernetes.ps1 dans un vrai PowerShell 7 sous Linux, sur un cluster kind jetable qui se présente comme celui de Docker Desktop.
//   KUBECONFIG=… node scripts/agent/preversion-essais/script-kubernetes.mjs <dossier des quatre fichiers> <dossier d’une version plus ancienne> [pods]
// Avant : kind create cluster --name bureau, contexte renommé docker-desktop, image de PostgreSQL copiée dans le nœud ; docker, kubectl et pwsh dans le PATH.
// Un pod : version ancienne, mise à jour, retour, désinstallation, reprise. « pods » : la même chose à deux pods, en écrivant pendant les remplacements, puis
// la démonstration. Ne dit rien de Windows, de Docker Desktop ni de son port, imité ici.
import { sealedName } from '../../../server/former-name.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createSite } from 'node:http';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { call, docker, handOut, note, sticky, stillOpen } from './banc.mjs';

const [files, oldFiles, mode] = process.argv.slice(2);
if (!files || !oldFiles) throw new Error('Usage : script-kubernetes.mjs <dossier> <dossier plus ancien> [pods]');
const several = mode === 'pods', space = several ? 'canevif-pods' : 'canevif', port = several ? 8445 : 8444;
const kube = (...args) => execFileSync('kubectl', ['--context', 'docker-desktop', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const node = docker('ps', '--filter', 'label=io.x-k8s.kind.cluster=bureau', '--format', '{{.Names}}');
if (!node) throw new Error('Le cluster jetable « bureau » manque.');
if (kube('get', 'namespace', space, '--ignore-not-found')) throw new Error(`L’espace ${space} existe déjà : rien n’a été touché.`);
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-1500)}`); if (!right) process.exitCode = 1; return right; };
const work = mkdtempSync(join(tmpdir(), 'canevif-kube-'));
const unpack = (from, to) => { mkdirSync(join(work, to)); execFileSync('unzip', ['-q', join(from, readdirSync(from).find(name => name.endsWith('.zip'))), '-d', join(work, to)]); return join(work, to); };
const current = unpack(files, 'nouvelle version'), older = unpack(oldFiles, 'ancienne');
const short = from => /canevif-essai-(\w+)\.zip/u.exec(readdirSync(from).join(' '))[1];

// Depuis une version d’avant la onzième, tout change de nom : une coupure est permise, et chacun se reconnecte.
const passage = readFileSync(join(older, 'canevif-kubernetes.ps1'), 'utf8').includes(`${sealedName}-postgres`) && sealedName !== 'canevif';
const named = () => passage && !kube('-n', space, 'get', 'deployment', 'canevif', '--ignore-not-found', '-o', 'name') ? sealedName : 'canevif';

// Docker Desktop ouvre le port d’un Service LoadBalancer sur ce PC, tant que ce Service existe.
const inside = docker('inspect', '-f', '{{.NetworkSettings.Networks.kind.IPAddress}}', node);
let door, doorNode;
const opening = setInterval(() => {
  let target;
  try { target = kube('-n', space, 'get', 'service', named(), '--ignore-not-found', '-o', 'jsonpath={.spec.ports[0].nodePort}'); } catch { return; }
  if (target === doorNode) return;
  door?.close(); door = undefined; doorNode = target;
  if (!target) return;
  door = createServer(client => {
    const server = connect(Number(target), inside);
    client.pipe(server).pipe(client);
    for (const end of [client, server]) end.on('error', () => {}).on('close', () => { client.destroy(); server.destroy(); });
  }).on('error', error => { note('port', error.code); doorNode = undefined; }).listen(port, '127.0.0.1');
}, 1500);

const play = (folder, args, input = '') => run(folder, [join(folder, 'canevif-kubernetes.ps1'), ...args, ...several ? ['-PlusieursPods'] : []], input);
const run = (folder, args, input = '', env = {}) => new Promise(resolve => {
  const child = spawn('pwsh', ['-NoProfile', '-File', ...args], { cwd: folder, env: { ...process.env, XDG_DATA_HOME: join(work, 'profil'), ...env } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { text += part; });
  child.stdin.end(input);
  child.on('close', status => resolve({ status, text }));
});
const base = `https://localhost:${port}`;

/**
 * Le bloc que le guide fait coller, tel quel sauf trois écarts : l’adresse des fichiers, servis d’ici, le nom du programme PowerShell et la barre des chemins.
 * À un pod, la dernière ligne est celle du tableau du guide.
 */
const spoiled = { zip: false };
const site = createSite((request, response) => {
  const name = request.url.split('/').at(-1);
  if (!readdirSync(files).includes(name)) { response.writeHead(404).end(); return; }
  const content = readFileSync(join(files, name));
  if (spoiled.zip && name.endsWith('.zip')) content[content.length >> 1] ^= 1;
  response.end(content);
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
const home = join(work, 'dossier personnel');
function paste() {
  mkdirSync(home, { recursive: true });
  mkdirSync(join(work, 'bin'), { recursive: true });
  // « powershell » n’existe pas sous Linux : le même script, par pwsh, sans l’option propre à Windows.
  writeFileSync(join(work, 'bin/powershell'), '#!/bin/bash\nshift 3\nexec pwsh -NoProfile -File "${1//\\\\//}" "${@:2}"\n');
  chmodSync(join(work, 'bin/powershell'), 0o755);
  const guide = readFileSync(join(files, 'GUIDE-ESSAI-BASCULE.md'), 'utf8');
  const [, block] = /```powershell\n(& \{\n[\s\S]+?\n\}\n)```/u.exec(guide) ?? [];
  if (!block) throw new Error('Le guide n’a pas de bloc unique à coller.');
  const link = /https:\/\/github\.com\/[^"$]+\/download\//u;
  if (!link.test(block) || !block.includes('.\\canevif-kubernetes.ps1 -PlusieursPods\n')) throw new Error('Le bloc du guide n’est pas celui attendu.');
  writeFileSync(join(work, 'colle.ps1'), block.replace(link, `http://127.0.0.1:${site.address().port}/`).replace(' -PlusieursPods', several ? ' -PlusieursPods' : ''));
  return run(home, [join(work, 'colle.ps1')], '', { HOME: home, PATH: `${join(work, 'bin')}:${process.env.PATH}` });
}
const person = { name: 'Camille Essai', email: `camille-${randomUUID()}@example.test`, password: randomUUID() };
let headers;
const enter = async path => {
  const { status, cookies, body } = await call(base, 'POST', path, { body: person });
  if (cookies[0]) headers = { Cookie: cookies[0].split(';')[0], [named() === 'canevif' ? 'X-Canevif-Account' : `X-${sealedName}-Account`]: body.user.id };
  return status;
};
const board = async name => { const { status, body } = await call(base, 'POST', '/api/boards/import', { headers, body: { name, objects: [sticky(name, 0, 0)] } }); return status === 201 ? { id: body.board.id, name } : undefined; };
const intact = async list => { for (const { id, name } of list) { const { status, body } = await call(base, 'GET', `/api/boards/${id}`, { headers }); if (status !== 200 || body.objects.length !== 1 || body.objects[0].text !== name) return false; } return list.length > 0; };
const sql = text => kube('-n', space, 'exec', `${named()}-postgres-0`, '-c', 'postgres', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', text);
const added = () => sql("SELECT to_regclass('public.cv_steps') IS NOT NULL") === 't' ? sql("SELECT string_agg(name, ' ' ORDER BY name) FROM cv_steps") : 'aucune';
// Un pod qui s’arrête ne sert déjà plus : le Service l’a quitté.
const serves = from => { const pods = JSON.parse(kube('-n', space, 'get', 'pods', '-l', `app.kubernetes.io/name=${named()}`, '-o', 'json')).items.filter(({ metadata }) => !metadata.deletionTimestamp); return pods.length === (several ? 2 : 1) && pods.every(({ spec }) => spec.containers[0].image.endsWith(`recette-${short(from)}`)); };
/** Pendant `action`, une lecture neuve toutes les 200 ms et un tableau de plus par seconde. À un pod, la coupure se mesure ; à plusieurs, rien ne doit être refusé. */
async function during(action) {
  const made = []; let refused = 0, asked = 0, over = false, longest = 0, since = performance.now();
  const reading = (async () => { while (!over) { asked += 1; try { const { status } = await call(base, 'GET', '/api/auth/me', { headers }); if (status !== 200) throw new Error(status); longest = Math.max(longest, performance.now() - since); since = performance.now(); } catch { refused += 1; } await delay(200); } longest = Math.max(longest, performance.now() - since); })();
  const writing = (async () => { for (let rank = 1; !over; rank += 1) { try { const one = await board(`${randomUUID().slice(0, 6)} ${rank}`); if (one) made.push(one); else refused += 1; } catch { refused += 1; } await delay(1000); } })();
  const result = await action();
  over = true;
  await Promise.all([reading, writing]);
  return { ...result, made, said: `${asked} lectures, ${made.length} tableaux écrits, ${refused} refus, ${(longest / 1000).toFixed(1)} s sans réponse au plus`, refused };
}
const calm = ({ refused }) => !several || passage || refused === 0;
/** Au changement de nom, toute session d’avant est fermée : y compris, après un retour, celle qu’avait ouverte la même version. */
const left = [];
const reconnected = async () => {
  if (!passage) return true;
  left.push(headers);
  for (const former of left) if ((await call(base, 'GET', '/api/boards', { headers: former })).status === 200) { note('session d’avant', 'encore ouverte'); return false; }
  return await enter('/api/auth/login') === 200;
};
/** Jetons et liens visiteurs donnés par chaque version : tous marchent encore dans celle qui sert. */
const given = [];
const open = async when => { const seen = []; for (const one of given) seen.push(await stillOpen(base, one)); check(`${when} : jetons et liens visiteurs d’avant ouvrent encore`, seen.every(text => !text), seen.join('\n')); };

try {
  const first = await play(older, several ? [] : ['-Port', String(port)]);
  check('version ancienne installée, base vide', first.status === 0 && first.text.includes('Canevif est prêt') && serves(oldFiles), first.text);
  check('compte créé', await enter('/api/auth/register') === 201);
  const kept = [await board('Avant la mise à jour')];
  given.push(await handOut(base, headers, kept[0].id));
  const before = added();
  spoiled.zip = true;
  const refused = await paste();
  check('bloc du guide, ZIP abîmé : refusé, rien n’a changé', refused.status !== 0 && refused.text.includes('Fichier incomplet') && !existsSync(join(home, `canevif-${short(files)}`)) && serves(oldFiles) && await intact(kept), refused.text);
  spoiled.zip = false;
  const updated = await during(paste);
  kept.push(...updated.made);
  check(`mise à jour par le bloc du guide (${updated.said}) ; étapes ${before} → ${added()}`, updated.status === 0 && serves(files) && calm(updated) && await reconnected() && await intact(kept), updated.text + updated.said);
  await open('mise à jour');
  // Sur un autre tableau : un nouveau lien remplacerait celui d’avant.
  kept.push(await board('Depuis la mise à jour'));
  given.push(await handOut(base, headers, kept.at(-1).id));
  const administration = await play(current, ['-Administrateur', person.email]);
  check('administration générale confiée', administration.status === 0, administration.text);
  const again = await play(current, []);
  check('même commande relancée : rien ne se perd', again.status === 0 && serves(files) && await intact(kept), again.text);
  const back = await during(() => play(current, ['-Retour']));
  kept.push(...back.made);
  check(`retour (${back.said}) : l’ancienne sert, données d’aujourd’hui`, back.status === 0 && serves(oldFiles) && calm(back) && await reconnected() && await intact(kept), back.text + back.said);
  await open('retour');
  const forth = await during(() => play(current, ['-Retour']));
  kept.push(...forth.made);
  check(`et de nouveau la nouvelle (${forth.said})`, forth.status === 0 && serves(files) && calm(forth) && await reconnected() && await intact(kept), forth.text + forth.said);
  await open('nouvelle mise à jour');
  if (several) {
    const shown = await during(() => play(current, ['-Demonstration'], '\n\n'));
    kept.push(...shown.made);
    check(`démonstration : pod arrêté net, puis tous remplacés (${shown.said})`, shown.status === 0 && shown.text.includes('Tous les pods sont neufs') && serves(files) && await intact(kept), shown.text);
  }
  const gone = await play(current, ['-Desinstaller']);
  check('désinstallation : les données restent', gone.status === 0 && kube('-n', space, 'get', 'pvc', '-o', 'name').includes('canevif-postgres'), gone.text);
  await delay(3000);
  const returned = await play(current, []);
  check('réinstallé : mêmes données, même compte', returned.status === 0 && await enter('/api/auth/login') === 200 && await intact(kept), returned.text);
} finally {
  clearInterval(opening);
  door?.close();
  site.close();
  kube('delete', 'namespace', space, '--ignore-not-found', '--wait=false');
  rmSync(work, { recursive: true, force: true });
}
process.exit();

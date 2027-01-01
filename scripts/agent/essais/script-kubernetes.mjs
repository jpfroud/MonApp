// Éprouve canevif-kubernetes.ps1 dans un vrai PowerShell 7 sous Linux, sur un cluster kind jetable qui se présente comme celui de Docker Desktop.
//   KUBECONFIG=… node scripts/agent/essais/script-kubernetes.mjs <dossier des cinq fichiers> <dossier d’une version plus ancienne> [pods]
// Avant : kind create cluster --name bureau, contexte renommé docker-desktop, image de PostgreSQL copiée dans le nœud ; docker, kubectl et pwsh dans le PATH.
// Avec le cluster de cluster-k3s.sh : NOEUD=k3s-a et son KUBECONFIG.
// PAR=mettre-a-jour : depuis la 1.0.0 ou plus, la première mise à jour passe par le -MettreAJour de la version ancienne, au lieu de la ligne à coller.
// Un pod : version ancienne, mise à jour, retour, désinstallation, reprise. « pods » : la même chose à deux pods, en écrivant pendant les remplacements, puis
// la démonstration. Ne dit rien de Windows, de Docker Desktop ni de son port, imité ici.
import { sealedName } from '../../../server/former-name.mjs';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { call, docker, handOut, note, sticky, stillOpen, tagOf } from './banc.mjs';
import { publishHere } from './publication.mjs';

const [files, oldFiles, mode] = process.argv.slice(2);
if (!files || !oldFiles) throw new Error('Usage : script-kubernetes.mjs <dossier> <dossier plus ancien> [pods]');
const several = mode === 'pods', space = several ? 'canevif-pods' : 'canevif', port = several ? 8445 : 8444;
const kube = (...args) => execFileSync('kubectl', ['--context', 'docker-desktop', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const node = process.env.NOEUD || docker('ps', '--filter', 'label=io.x-k8s.kind.cluster=bureau', '--format', '{{.Names}}');
if (!node) throw new Error('Le cluster jetable « bureau » manque.');
if (kube('get', 'namespace', space, '--ignore-not-found')) throw new Error(`L’espace ${space} existe déjà : rien n’a été touché.`);
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-1500)}`); if (!right) process.exitCode = 1; return right; };
const work = mkdtempSync(join(tmpdir(), 'canevif-kube-'));
const unpack = (from, to) => { mkdirSync(join(work, to)); execFileSync('unzip', ['-q', join(from, readdirSync(from).find(name => name.endsWith('.zip'))), '-d', join(work, to)]); return join(work, to); };
const current = unpack(files, 'nouvelle version'), older = unpack(oldFiles, 'ancienne');
const short = from => /canevif-(?:essai-)?([\w.]+)\.zip/u.exec(readdirSync(from).join(' '))[1];

// Depuis une version d’avant la onzième, tout change de nom : une coupure est permise, et chacun se reconnecte.
const passage = readFileSync(join(older, 'canevif-kubernetes.ps1'), 'utf8').includes(`${sealedName}-postgres`) && sealedName !== 'canevif';
// Quand l’image de PostgreSQL change, sa base redémarre : à plusieurs pods, une coupure de moins de 30 s est alors attendue, et elle seule.
const database = folder => /postgresql-16-c\d+s@sha256:[0-9a-f]{64}/u.exec(readFileSync(join(folder, 'compose.yaml'), 'utf8'))[0];
const renewed = database(current) !== database(older);
const named = () => passage && !kube('-n', space, 'get', 'deployment', 'canevif', '--ignore-not-found', '-o', 'name') ? sealedName : 'canevif';

// Docker Desktop ouvre le port d’un Service LoadBalancer sur ce PC, tant que ce Service existe.
const inside = docker('inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', node);
let door, doorNode;
// Sans bloquer ce programme : figé, il ne verrait pas qu’un pod a fermé une connexion au repos, y enverrait la demande suivante, et compterait un faux refus.
const read = async (...args) => (await promisify(execFile)('kubectl', ['--context', 'docker-desktop', '-n', space, 'get', ...args, '--ignore-not-found'])).stdout.trim();
let looking = false, closed = false;
const opening = setInterval(async () => {
  if (looking) return;
  looking = true;
  let target;
  try {
    const name = passage && !await read('deployment', 'canevif', '-o', 'name') ? sealedName : 'canevif';
    target = await read('service', name, '-o', 'jsonpath={.spec.ports[0].nodePort}');
  } catch { return; } finally { looking = false; }
  if (closed || target === doorNode) return;
  door?.close(); door = undefined; doorNode = target;
  if (!target) return;
  door = createServer(client => {
    const server = connect(Number(target), inside);
    client.pipe(server).pipe(client);
    for (const end of [client, server]) end.on('error', () => {}).on('close', () => { client.destroy(); server.destroy(); });
  }).on('error', error => { note('port', error.code); doorNode = undefined; }).listen(port, '127.0.0.1');
}, 1500);

const play = (folder, args, input = '') => run(folder, [join(folder, 'canevif-kubernetes.ps1'), ...args, ...several ? ['-PlusieursPods'] : []], input);
const run = (folder, args, input = '') => new Promise(resolve => {
  const child = spawn('pwsh', ['-NoProfile', '-File', ...args], { cwd: folder, env: { ...process.env, XDG_DATA_HOME: join(work, 'profil') } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { text += part; });
  child.stdin.end(input);
  child.on('close', status => resolve({ status, text }));
});
const base = `https://localhost:${port}`;

/** Rien ne sort de ce poste : la commande du guide et -MettreAJour lisent des versions servies d’ici. */
const site = await publishHere({ files, folder: current, version: short(files), work });
const own = process.env.PAR === 'mettre-a-jour' && site.own(older, 'canevif-kubernetes.ps1');
const placed = own ? own.placed : site.placed, refusal = own ? own.refusal : 'Checksum missing or wrong', way = own ? '-MettreAJour de la version ancienne' : 'commande du guide';
const paste = () => { if (own) return run(older, own.args); writeFileSync(join(work, 'colle.ps1'), site.command); return run(site.home, [join(work, 'colle.ps1')]); };
const person = { name: 'Camille Essai', email: `camille-${randomUUID()}@example.test`, password: randomUUID() };
let headers;
/** Comme un navigateur : tous les témoins reçus restent, un même nom remplace le précédent. */
const jar = new Map();
const enter = async path => {
  const { status, cookies, body } = await call(base, 'POST', path, { body: person });
  for (const cookie of cookies) { const pair = cookie.split(';')[0], at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
  if (cookies[0]) headers = { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '), [named() === 'canevif' ? 'X-Canevif-Account' : `X-${sealedName}-Account`]: body.user.id };
  return status;
};
/** Entre la 1.0.3 et la 1.0.4, le témoin de session change de nom : la page demande de se reconnecter, et la personne le fait. Compté, jamais tu. */
let reconnections = 0, entering;
const signInAgain = () => entering ??= enter('/api/auth/login').then(status => { if (status === 200) reconnections += 1; }).finally(() => { entering = undefined; });
// Sans session, le serveur répond 200 et « personne ».
const gone = ({ status, body }) => status === 401 || status === 200 && !body?.user;
const signedIn = async () => { if (gone(await call(base, 'GET', '/api/auth/me', { headers }))) await signInAgain(); };
const board = async (name, again = true) => { const { status, body } = await call(base, 'POST', '/api/boards/import', { headers, body: { name, objects: [sticky(name, 0, 0)] } }); if (status === 401 && again) { await signInAgain(); return board(name, false); } return status === 201 ? { id: body.board.id, name } : undefined; };
// Un pod qui s’arrête sert encore sa dernière connexion : la reconnexion peut n’être demandée qu’ensuite.
const intact = async list => { await signedIn(); for (const { id, name } of list) { const { status, body } = await call(base, 'GET', `/api/boards/${id}`, { headers }); if (status !== 200 || body.objects.length !== 1 || body.objects[0].text !== name) return false; } return list.length > 0; };
const sql = text => kube('-n', space, 'exec', `${named()}-postgres-0`, '-c', 'postgres', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', text);
const added = () => sql("SELECT to_regclass('public.cv_steps') IS NOT NULL") === 't' ? sql("SELECT string_agg(name, ' ' ORDER BY name) FROM cv_steps") : 'aucune';
// Un pod qui s’arrête ne sert déjà plus : le Service l’a quitté.
const serves = from => servesVersion(short(from));
const servesVersion = version => { const pods = JSON.parse(kube('-n', space, 'get', 'pods', '-l', `app.kubernetes.io/name=${named()}`, '-o', 'json')).items.filter(({ metadata }) => !metadata.deletionTimestamp); return pods.length === (several ? 2 : 1) && pods.every(({ spec }) => spec.containers[0].image.endsWith(`canevif:${tagOf(version)}`)); };
/** Pendant `action`, une lecture neuve toutes les 200 ms et un tableau de plus par seconde. À un pod, la coupure se mesure ; à plusieurs, rien ne doit être refusé. */
async function during(action) {
  const start = performance.now(), made = [], why = {}, no = error => { refused += 1; const reason = `à ${((performance.now() - start) / 1000).toFixed(1)} s, ${error.message}`.slice(0, 90); why[reason] = (why[reason] ?? 0) + 1; }; let refused = 0, asked = 0; const entered = reconnections; let over = false, longest = 0, since = performance.now();
  const reading = (async () => { while (!over) { asked += 1; try { const answer = await call(base, 'GET', '/api/auth/me', { headers }), { status } = answer; if (gone(answer)) { await signInAgain(); continue; } if (status !== 200) throw new Error(status); longest = Math.max(longest, performance.now() - since); since = performance.now(); } catch (error) { no(new Error(`lecture ${error.code ?? ''} ${error.message}`)); } await delay(200); } longest = Math.max(longest, performance.now() - since); })();
  const writing = (async () => { for (let rank = 1; !over; rank += 1) { try { const one = await board(`${randomUUID().slice(0, 6)} ${rank}`); if (one) made.push(one); else no(new Error('écriture refusée')); } catch (error) { no(new Error(`écriture ${error.code ?? ''} ${error.message}`)); } await delay(1000); } })();
  const result = await action();
  over = true;
  await Promise.all([reading, writing]);
  await signedIn();
  const connected = reconnections - entered;
  return { ...result, made, connected, said: `${asked} lectures, ${made.length} tableaux écrits, ${refused} refus, ${connected} reconnexions, ${(longest / 1000).toFixed(1)} s sans réponse au plus${refused && refused < 10 ? ` ; refus : ${JSON.stringify(why)}` : ''}`, refused, longest };
}
// Le guide l’annonce : une reconnexion par personne, deux au plus à plusieurs pods.
const calm = ({ refused, longest, connected }) => connected <= (several ? 2 : 1) && (!several || passage || (renewed ? longest < 30_000 : refused === 0));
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
  check('version ancienne installée, base vide', first.status === 0 && /Canevif (?:est prêt|is ready)/u.test(first.text) && serves(oldFiles), first.text);
  check('compte créé', await enter('/api/auth/register') === 201);
  const kept = [await board('Avant la mise à jour')];
  given.push(await handOut(base, headers, kept[0].id));
  const before = added();
  site.spoil(true);
  const refused = await paste();
  check(`${way}, somme fausse : refusée, rien n’a changé`, refused.status !== 0 && refused.text.includes(refusal) && !existsSync(placed) && serves(oldFiles) && await intact(kept), refused.text);
  site.spoil(false);
  const updated = await during(paste);
  kept.push(...updated.made);
  check(`mise à jour par ${way} (${updated.said}) ; étapes ${before} → ${added()}`, updated.status === 0 && serves(files) && calm(updated) && await reconnected() && await intact(kept), updated.text + updated.said);
  await open('mise à jour');
  // Sur un autre tableau : un nouveau lien remplacerait celui d’avant.
  kept.push(await board('Depuis la mise à jour'));
  given.push(await handOut(base, headers, kept.at(-1).id));
  const administration = await play(current, ['-Administrateur', person.email]);
  check('administration générale confiée', administration.status === 0, administration.text);
  const again = await play(current, []);
  const same = again.status === 0 && serves(files) && await intact(kept);
  check(`même commande relancée : rien ne se perd ; ${reconnections} reconnexions depuis la version ancienne`, same && reconnections <= (several ? 2 : 1), again.text);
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
    check(`démonstration : pod arrêté net, puis tous remplacés (${shown.said})`, shown.status === 0 && shown.text.includes('Every pod is new') && serves(files) && await intact(kept), shown.text);
  }
  // Comme le dit le guide, depuis le dossier où la commande a décompressé cette version.
  const latest = await play(placed, ['-MettreAJour']);
  check('-MettreAJour, déjà à jour : rien ne change', latest.status === 0 && latest.text.includes('already up to date') && serves(files), latest.text);
  site.publishNext();
  // Fabriquer cette version fige ce programme : il voit d’abord les connexions que les pods ont fermées entre-temps, au lieu d’y envoyer sa première demande.
  await delay(2000);
  const onward = await during(() => run(placed, [join(placed, 'canevif-kubernetes.ps1'), '-MettreAJour']));
  kept.push(...onward.made);
  check(`-MettreAJour vers une version suivante (${onward.said})`, onward.status === 0 && servesVersion(site.next) && (!several || onward.refused === 0) && await intact(kept), onward.text + onward.said);
  await open('version suivante');
  const home = await play(current, []);
  check('retour à cette version', home.status === 0 && serves(files) && await intact(kept), home.text);
  const removed = await play(current, ['-Desinstaller']);
  check('désinstallation : les données restent', removed.status === 0 && kube('-n', space, 'get', 'pvc', '-o', 'name').includes('canevif-postgres'), removed.text);
  await delay(3000);
  const returned = await play(current, []);
  check('réinstallé : mêmes données, même compte', returned.status === 0 && await enter('/api/auth/login') === 200 && await intact(kept), returned.text);
} finally {
  clearInterval(opening); closed = true;
  door?.close();
  await site.close();
  kube('delete', 'namespace', space, '--ignore-not-found', '--wait=false');
  rmSync(work, { recursive: true, force: true });
}
process.exit();

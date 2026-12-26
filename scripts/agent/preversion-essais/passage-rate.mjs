// Une mise à jour qui échoue, sur un vrai cluster jetable : ce qui a été confirmé pendant l’échec doit suivre, ou le script le dire (lot 83).
//   KUBECONFIG=… node scripts/agent/preversion-essais/passage-rate.mjs <dossier> <dossier de la dixième> <essai> [pods]
// Même préparation que script-kubernetes.mjs, un seul essai à la fois par cluster. Vrais ZIP, vraies images ; rien de Windows. Les essais :
//   servi       la nouvelle version sert, des écritures sont confirmées, puis elle tombe (un pod) ou n’est jamais jugée prête (plusieurs) : tout revient
//   sauvegarde  la sauvegarde d’avant la mise à jour échoue : rien ne change ; puis celle d’avant le retour
//   muette      après la mise à jour, la base ne répond plus : refus ; accord, mais l’ancienne version ne démarre pas ; accord, puis script tué pendant
//               qu’elle démarre, quelqu’un y écrit : le script demande quelles données garder
//   sale        base coupée net pendant son arrêt : le retour la relance, elle se répare, tout suit sans question
//   linux       passage-ancien-nom.sh : la nouvelle version sert sans qu’il la voie prête, écritures ; puis base muette, réparée ensuite
// Seul changement aux scripts : l’attente de douze minutes ramenée à ATTENTE_MINUTES s’il est donné. Le journal dit laquelle a servi.
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sealedName } from '../../../server/former-name.mjs';
import { call, docker, handOut, note, sticky, stillOpen } from './banc.mjs';

const [files, oldFiles, trial, mode] = process.argv.slice(2);
const several = mode === 'pods', space = several ? 'canevif-pods' : 'canevif', port = Number(process.env.PORT_ESSAI ?? (several ? 8445 : 8444));
const kube = (...args) => execFileSync('kubectl', ['--context', 'docker-desktop', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = (...args) => { try { return kube(...args); } catch { return ''; } };
const cluster = process.env.CLUSTER ?? 'bureau';
const node = docker('ps', '--filter', `label=io.x-k8s.kind.cluster=${cluster}`, '--format', '{{.Names}}');
if (!node) throw new Error(`Le cluster jetable « ${cluster} » manque.`);
if (kube('get', 'namespace', space, '--ignore-not-found')) throw new Error(`L’espace ${space} existe déjà : rien n’a été touché.`);
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-2500)}`); if (!right) process.exitCode = 1; return right; };
const work = mkdtempSync(join(tmpdir(), 'canevif-rate-'));
const unpack = (from, to) => { mkdirSync(join(work, to)); execFileSync('unzip', ['-q', join(from, readdirSync(from).find(name => name.endsWith('.zip'))), '-d', join(work, to)]); return join(work, to); };
const current = unpack(files, 'nouvelle'), older = unpack(oldFiles, 'ancienne');
const minutes = process.env.ATTENTE_MINUTES;
if (minutes) {
  const path = join(current, 'canevif-kubernetes.ps1'), text = readFileSync(path, 'utf8'), shorter = text.replace('AddMinutes(12)', `AddMinutes(${Number(minutes)})`);
  if (shorter === text) throw new Error('L’attente de douze minutes est introuvable.');
  writeFileSync(path, shorter);
}
note('attente du script avant de déclarer l’échec', `${minutes ?? 12} min`);

const inside = docker('inspect', '-f', '{{.NetworkSettings.Networks.kind.IPAddress}}', node);
const family = () => (quiet('-n', space, 'get', 'deployment', 'canevif', '--ignore-not-found', '-o', 'name') ? 'canevif' : sealedName);
// Docker Desktop ouvre le port du Service tant qu’il existe ; ici, un relais vers le nœud.
let door, doorTarget;
const opening = setInterval(() => {
  let target;
  try { target = kube('-n', space, 'get', 'service', family(), '--ignore-not-found', '-o', 'jsonpath={.spec.ports[0].nodePort}'); } catch { return; }
  if (target === doorTarget) return;
  door?.close(); door = undefined; doorTarget = target;
  if (!target) return;
  door = createServer(client => {
    const server = connect(Number(target), inside);
    client.pipe(server).pipe(client);
    for (const end of [client, server]) end.on('error', () => {}).on('close', () => { client.destroy(); server.destroy(); });
  }).on('error', () => { doorTarget = undefined; }).listen(port, '127.0.0.1');
}, 1000);

const children = [];
const spoken = (program, args, { cwd = current, input = '', env = {} } = {}) => new Promise(resolve => {
  const child = spawn(program, args, { cwd, env: { ...process.env, XDG_DATA_HOME: join(work, 'profil'), ...env } });
  children.push(child);
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { text += part; });
  child.stdin.end(input);
  child.on('close', status => { writeFileSync(join(work, `sortie-${Date.now()}.txt`), text); resolve({ status, text }); });
});
const play = (folder, args = [], input = '') => spoken('pwsh', ['-NoProfile', '-File', join(folder, 'canevif-kubernetes.ps1'), ...args, ...several ? ['-PlusieursPods'] : []], { cwd: folder, input });

const base = `https://localhost:${port}`;
const person = { name: 'Camille Essai', email: `camille-${randomUUID()}@example.test`, password: randomUUID() };
let headers;
const enter = async path => {
  const name = family() === 'canevif' ? 'X-Canevif-Account' : `X-${sealedName}-Account`;
  const { status, cookies, body } = await call(base, 'POST', path, { body: person });
  if (cookies[0] && body?.user) headers = { Cookie: cookies[0].split(';')[0], [name]: body.user.id };
  return status;
};
const board = async name => { try { const { status, body } = await call(base, 'POST', '/api/boards/import', { headers, body: { name, objects: [sticky(name, 0, 0)] } }); return status === 201 ? { id: body.board.id, name } : undefined; } catch { return undefined; } };
const missing = async list => { const lost = []; for (const { id, name } of list) { const { status, body } = await call(base, 'GET', `/api/boards/${id}`, { headers }).catch(() => ({ status: 0 })); if (status !== 200 || body.objects.length !== 1 || body.objects[0].text !== name) lost.push(`${name} ${status}`); } return lost; };
const until = async (what, right, limit = 400) => { let last; const end = Date.now() + limit * 1000; while (Date.now() < end) { try { if (await right()) return true; } catch (error) { last = error; } await delay(500); } check(what, false, `jamais arrivé ; ${last?.message ?? ''}`); return false; };
const ready = async () => (await call(base, 'GET', '/api/ready')).status === 200;
const version = () => quiet('-n', space, 'get', 'deployment', family(), '--ignore-not-found', '-o', 'jsonpath={.spec.template.spec.containers[0].image}');
const short = from => /canevif-essai-(\w+)\.zip/u.exec(readdirSync(from).join(' '))[1];
const volumes = () => quiet('-n', space, 'get', 'pvc', '-o', 'jsonpath={range .items[*]}{.metadata.name}={.metadata.uid} {end}');
/** L’ancienne version sert, avec tout ce qui a été confirmé, et ce qui a été retiré le reste. */
async function whole(label, list, { from = oldFiles, given = [], closed = [] } = {}) {
  await until(`${label} : sert`, ready, 120);
  const status = await enter('/api/auth/login'), lost = await missing(list);
  check(`${label} : ${list.length} tableaux confirmés, tous là`, status === 200 && !lost.length && version().endsWith(short(from)), `connexion ${status} ; ${version()} ; manquent : ${lost.join(', ')}`);
  for (const one of given) { const seen = await stillOpen(base, one); check(`${label} : jeton et lien d’avant ouvrent encore`, !seen, seen); }
  for (const one of closed) { const { status: seen } = await call(base, 'GET', `/api/v1/boards/${one.board}`, { headers: { Authorization: `Bearer ${one.token}` } }); check(`${label} : jeton retiré pendant l’échec, toujours refusé`, seen === 401 || seen === 403 || seen === 404, seen); }
}
const grants = async id => (await call(base, 'GET', `/api/boards/${id}/read-grants`, { headers })).body;
async function revoke(one) {
  const list = await grants(one.board), found = (list.grants ?? list.readGrants ?? list)[0];
  const { status, body } = await call(base, 'DELETE', `/api/boards/${one.board}/read-grants/${found.id}`, { headers });
  check('jeton retiré pendant l’échec', status >= 200 && status < 300, `${status} ${JSON.stringify(body)}`);
}
/** La nouvelle version sert, mais n’est jamais jugée prête par le cluster ; à un pod, elle tombe ensuite. */
async function failing(list, given) {
  await until('nouveau Deployment posé', () => quiet('-n', space, 'get', 'deployment', 'canevif', '--ignore-not-found', '-o', 'name'), 900);
  kube('-n', space, 'patch', 'deployment', 'canevif', '-p', '{"spec":{"minReadySeconds":3600,"progressDeadlineSeconds":7200}}');
  await until('nouvelle version : sert', async () => family() === 'canevif' && await ready() && await enter('/api/auth/login') === 200);
  const during = [];
  if (given) await revoke(given);
  const fall = Date.now() + 40_000;
  for (let rank = 1, silent = 0; silent < 8; rank += 1) {
    if (!several && Date.now() > fall && during.length) { kube('-n', space, 'set', 'image', 'deployment/canevif', 'canevif=canevif:absente'); break; }
    const one = await board(`Pendant l’échec ${rank}`);
    if (one) { during.push(one); silent = 0; } else silent += 1;
    await delay(several ? 2000 : 1000);
  }
  note('écritures confirmées pendant l’échec', String(during.length));
  list.push(...during);
}
const pg = 'canevif-postgres';
const sqlAnswers = () => kube('-n', space, 'exec', `${pg}-0`, '-c', 'postgres', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', 'SELECT 1') === '1';
const inBase = script => kube('-n', space, 'exec', `${pg}-0`, '-c', 'postgres', '--', 'bash', '-c', script);

try {
  const first = await play(older, ['-Port', String(port)]);
  check('dixième installée', first.status === 0, first.text);
  await until('dixième : sert', ready);
  check('compte créé', await enter('/api/auth/register') === 201);
  const kept = [await board('Avant la mise à jour'), await board('Jeton à retirer')];
  const given = [await handOut(base, headers, kept[0].id)], closed = [await handOut(base, headers, kept[1].id)];
  const before = volumes();

  if (trial === 'servi') {
    const [failed] = await Promise.all([play(current), failing(kept, closed[0])]);
    check('échec dit, et données reprises dites', failed.status === 1 && failed.text.includes('ce qui y a été écrit est repris') && failed.text.includes('sert de nouveau, avec ses données'), failed.text);
    await whole('ancienne version après l’échec', kept, { given, closed });
    check('base de la version ratée arrêtée, volume gardé', !quiet('-n', space, 'get', 'statefulset', pg, '--ignore-not-found', '-o', 'name') && volumes().includes(`${pg}=`));
    const updated = await play(current);
    check('mise à jour suivante, saine', updated.status === 0, updated.text);
    await whole('nouvelle version', kept, { from: files, given, closed });
    kept.push(await board('Depuis la mise à jour saine'));
    const back = await play(current, ['-Retour']);
    check('retour', back.status === 0, back.text);
    await whole('retour', kept, { given, closed });
  } else if (trial === 'sauvegarde') {
    const job = `${sealedName}-postgres-sauvegarde`;
    const spoil = name => kube('-n', space, 'patch', 'cronjob', name, '--type', 'json', '-p', '[{"op":"replace","path":"/spec/jobTemplate/spec/template/spec/containers/0/command","value":["false"]},{"op":"replace","path":"/spec/jobTemplate/spec/backoffLimit","value":0}]');
    const original = kube('-n', space, 'get', 'cronjob', job, '-o', 'jsonpath={.spec.jobTemplate.spec.template.spec.containers[0].command}');
    spoil(job);
    const refused = await play(current);
    check('sauvegarde ratée : mise à jour refusée, et dite', refused.status === 1 && refused.text.includes('La sauvegarde a échoué, rien n\'a changé'), refused.text);
    await whole('ancienne version, jamais arrêtée', kept, { given });
    check('aucun nouveau volume', volumes() === before, volumes());
    kube('-n', space, 'patch', 'cronjob', job, '--type', 'json', '-p', JSON.stringify([{ op: 'replace', path: '/spec/jobTemplate/spec/template/spec/containers/0/command', value: JSON.parse(original) }]));
    const updated = await play(current);
    check('sauvegarde rétablie : mise à jour', updated.status === 0, updated.text);
    await whole('nouvelle version', kept, { from: files, given });
    kept.push(await board('Depuis la mise à jour'));
    spoil(`${pg}-sauvegarde`);
    const kepton = await play(current, ['-Retour']);
    check('sauvegarde ratée avant le retour : refusé, et dit', kepton.status === 1 && kepton.text.includes('La sauvegarde a échoué, rien n\'a changé'), kepton.text);
    await whole('nouvelle version, toujours là', kept, { from: files, given });
  } else if (trial === 'muette' || trial === 'sale') {
    const updated = await play(current);
    check('mise à jour', updated.status === 0, updated.text);
    await until('nouvelle version : sert', ready);
    await enter('/api/auth/login');
    kept.push(await board('Depuis la mise à jour'));
    await revoke(closed[0]);
    if (trial === 'sale') {
      // Figée, la base ne peut pas s’arrêter ; le cluster la coupe net à la fin de son délai.
      docker('exec', node, 'pkill', '-STOP', '-x', 'postgres');
      const gone = await play(current, ['-Desinstaller']);
      check('désinstallation, base coupée net', gone.status === 0, gone.text);
      await until('base coupée', () => !quiet('-n', space, 'get', 'pod', `${pg}-0`, '--ignore-not-found', '-o', 'name'), 200);
      const back = await play(current, ['-Retour']);
      check('retour : base relancée, réparée, aucune question', back.status === 0 && back.text.includes('relancée pour se réparer') && !back.text.includes('ATTENTION'), back.text);
      await whole('retour', kept, { given, closed });
    } else {
      inBase('mv /var/lib/pgsql/data/userdata/global/pg_control /var/lib/pgsql/data/pg_control.essai');
      docker('exec', node, 'pkill', '-KILL', '-x', 'postgres');
      await delay(5000);
      const refused = await play(current, ['-Retour'], 'non\n');
      check('base muette, refus : arrêté, et le script dit où sont les données', refused.status === 1 && /ATTENTION[^]*accès retiré[^]*Canevif est arrêté[^]*« canevif-postgres »/u.test(refused.text) && !refused.text.includes('Rien n\'a changé'), refused.text);
      check('rien ne sert', !version(), version());
      // L’ancienne version ne démarre pas non plus : son Deployment sera cassé dès qu’il est posé.
      const breaking = (async () => { if (await until('ancienne version posée', () => quiet('-n', space, 'get', 'deployment', sealedName, '--ignore-not-found', '-o', 'name'), 1200)) kube('-n', space, 'set', 'image', `deployment/${sealedName}`, `${sealedName}=canevif:absente`); })();
      const neither = await play(current, ['-Retour'], 'OUI\n');
      await breaking;
      check('accord, mais l’ancienne ne démarre pas : dit, sans « Rien n’a changé »', neither.status === 1 && neither.text.includes('ne démarre pas non plus') && !neither.text.includes('Rien n\'a changé'), neither.text);
      check('les données d’aujourd’hui restent la référence', kube('get', 'namespace', space, '-o', 'jsonpath={.metadata.annotations.canevif/donnees}') === 'canevif' && !version());
      const cutting = play(current, ['-Retour'], 'OUI\n');
      await until('ancienne version posée de nouveau', () => quiet('-n', space, 'get', 'deployment', sealedName, '--ignore-not-found', '-o', 'name'), 1200);
      children.at(-1).kill('SIGKILL');
      const cut = await cutting;
      check('script tué pendant que l’ancienne version démarre', cut.status === null, cut.text);
      await until('elle finit par servir seule', async () => await ready() && await enter('/api/auth/login') === 200);
      const former = [...kept.slice(0, 2), await board('Dans l’ancienne, après la coupure')];
      for (const args of [[], ['-Retour']]) {
        const unsure = await play(current, args, '\n');
        check(`sans réponse${args.length ? ', -Retour' : ''} : rien ne change`, unsure.status === 1 && unsure.text.includes('Taper ANCIENNE ou NOUVELLE') && unsure.text.includes('Rien n\'a changé'), unsure.text);
      }
      await whole('ancienne version, toujours en service', former, { given });
      const chosen = await play(current, ['-Retour'], 'ANCIENNE\n');
      check('ANCIENNE : le retour se termine', chosen.status === 0, chosen.text);
      await whole('ancienne version, avec ce qui y a été écrit', former, { given });
    }
  } else if (trial === 'linux') {
    const overlay = join(work, 'surcouche'), kubectl = join(work, 'kubectl-aveugle'), script = join(current, 'scripts/passage-ancien-nom.sh');
    mkdirSync(overlay);
    writeFileSync(join(overlay, 'kustomization.yaml'), `apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: ${space}
resources: [../nouvelle/kubernetes/overlays/docker-desktop${several ? '-plusieurs-pods' : ''}]
components: [../nouvelle/kubernetes/components/adresse]
images: [{ name: canevif, newName: canevif, newTag: recette-${short(files)} }]
configMapGenerator:
  - { name: canevif, behavior: merge, literals: ['CANEVIF_PUBLIC_ORIGIN=https://localhost:${port}'] }
patches:
  - { target: { kind: Service, name: canevif }, patch: '- { op: replace, path: /spec/ports/0/port, value: ${port} }' }
`);
    // Le cluster ne dit jamais prêt le nouveau pod, qui sert pourtant.
    writeFileSync(kubectl, `#!/bin/bash\ncase "$*" in *'get deployment canevif '*readyReplicas*) exit 0 ;; esac\nexec kubectl "$@"\n`, { mode: 0o755 });
    const pass = (action, input = '', env = {}) => spoken('bash', [script, ...action], { input, env: { KUBECTL: kubectl, CONTEXTE: 'docker-desktop', ESPACE: space, ATTENTE: '90', ...env } });
    const writing = async list => {
      await until('nouvelle version : sert', async () => family() === 'canevif' && await ready() && await enter('/api/auth/login') === 200, 600);
      const during = [];
      for (let silent = 0; silent < 6; await delay(1000)) { const one = await board(`Pendant l’échec ${during.length}`); if (one) { during.push(one); silent = 0; } else silent += 1; }
      note('écritures confirmées pendant l’échec', String(during.length));
      list.push(...during);
    };
    const [failed] = await Promise.all([pass(['passer', overlay]), writing(kept)]);
    check('échec dit, retour avec ce qui a été écrit', failed.status === 1 && failed.text.includes('sa base a changé depuis la copie'), failed.text);
    await whole('ancienne version après l’échec', kept, { given });
    // Comme le script le demande, avant un nouveau passage : la personne efface elle-même les nouveaux volumes.
    kube('-n', space, 'delete', 'pvc', ...volumes().split(' ').map(one => one.split('=')[0]).filter(name => name.startsWith('canevif')));
    const mute = async () => {
      const list = [];
      await until('nouvelle version : sert', async () => family() === 'canevif' && await ready() && await enter('/api/auth/login') === 200, 600);
      list.push(await board('Confirmé, puis base muette'));
      inBase('mv /var/lib/pgsql/data/userdata/global/pg_control /var/lib/pgsql/data/pg_control.essai');
      docker('exec', node, 'pkill', '-KILL', '-x', 'postgres');
      return list;
    };
    const [silent, unheard] = await Promise.all([pass(['passer', overlay]), mute()]);
    check('base muette : arrêté, et le script dit les deux issues', silent.status === 1 && silent.text.includes('quelqu’un a pu y écrire') && silent.text.includes('--donnees-du-passage'), silent.text);
    check('rien ne sert sans choix', quiet('-n', space, 'get', 'pods', '-l', `app.kubernetes.io/name in (canevif,${sealedName})`, '-o', 'name') === '');
    // La base réparée, « revenir » rapporte aussi ce qui avait été confirmé.
    kube('-n', space, 'scale', `statefulset/${pg}`, '--replicas=0');
    await until('base arrêtée', () => !quiet('-n', space, 'get', 'pod', `${pg}-0`, '--ignore-not-found', '-o', 'name'));
    const repair = { apiVersion: 'v1', kind: 'Pod', metadata: { name: 'reparer' }, spec: { restartPolicy: 'Never', securityContext: JSON.parse(kube('-n', space, 'get', 'statefulset', pg, '-o', 'json')).spec.template.spec.securityContext,
      containers: [{ name: 'r', securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } }, image: kube('-n', space, 'get', 'statefulset', pg, '-o', 'jsonpath={.spec.template.spec.containers[0].image}'), command: ['mv', '/v/pg_control.essai', '/v/userdata/global/pg_control'], volumeMounts: [{ name: 'v', mountPath: '/v' }] }], volumes: [{ name: 'v', persistentVolumeClaim: { claimName: pg } }] } };
    writeFileSync(join(work, 'reparer.json'), JSON.stringify(repair));
    kube('-n', space, 'apply', '-f', join(work, 'reparer.json'));
    await until('fichier remis', () => kube('-n', space, 'get', 'pod', 'reparer', '-o', 'jsonpath={.status.phase}') === 'Succeeded');
    kube('-n', space, 'delete', 'pod', 'reparer');
    kube('-n', space, 'scale', `statefulset/${pg}`, '--replicas=1');
    await until('base réparée', () => sqlAnswers() && kube('-n', space, 'get', 'statefulset', pg, '-o', 'jsonpath={.status.readyReplicas}') === '1');
    const back = await pass(['revenir'], 'OUI\n');
    check('base réparée : revenir', back.status === 0, back.text);
    await whole('ancienne version, avec ce qui était dans la base réparée', [...kept, ...unheard], { given });
  } else throw new Error(`Essai inconnu : ${trial}`);
  const after = volumes();
  check('aucun volume d’avant effacé', before.split(' ').every(one => after.includes(one)), `${before} → ${after}`);
} finally {
  clearInterval(opening);
  door?.close();
  if (process.env.GARDER) note('gardé', work);
  else { quiet('delete', 'namespace', space, '--ignore-not-found', '--wait=true', '--timeout=100s'); rmSync(work, { recursive: true, force: true }); }
}
process.exit();

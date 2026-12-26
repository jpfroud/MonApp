// Ce qui reste de l’ancien nom après le passage, sur un vrai cluster jetable. Échoue si un objet non prévu le porte encore.
//   KUBECONFIG=… node scripts/agent/essais/reste-ancien-nom.mjs <dossier> <dossier de la dixième> [un | pods] [<dossier de la onzième>]
// Même préparation que script-kubernetes.mjs. Avec la onzième : l’installation y passe d’abord, comme celle qui l’a déjà, puis reçoit la version à juger.
// SCRIPT=linux : le passage, le retour et l’effacement se font par passage-ancien-nom.sh, comme sur un cluster d’organisation.
// Ensuite : retour et reprise, effacement refusé, effacement accepté, plus aucun objet à l’ancien nom, données intactes. Rien de Windows.
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sealedName } from '../../../server/former-name.mjs';
import { call, docker, handOut, note, sticky, stillOpen } from './banc.mjs';

const [files, oldFiles, mode = 'un', between] = process.argv.slice(2);
const several = mode === 'pods', space = several ? 'canevif-pods' : 'canevif', port = several ? 8445 : 8444;
const kube = (...args) => execFileSync('kubectl', ['--context', 'docker-desktop', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = (...args) => { try { return kube(...args); } catch { return ''; } };
const node = docker('ps', '--filter', `label=io.x-k8s.kind.cluster=${process.env.CLUSTER ?? 'bureau'}`, '--format', '{{.Names}}');
if (!node) throw new Error('Le cluster jetable « bureau » manque.');
if (kube('get', 'namespace', space, '--ignore-not-found')) throw new Error(`L’espace ${space} existe déjà : rien n’a été touché.`);
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-2500)}`); if (!right) process.exitCode = 1; return right; };
const work = mkdtempSync(join(tmpdir(), 'canevif-reste-'));
const unpack = (from, to) => { mkdirSync(join(work, to)); execFileSync('unzip', ['-q', join(from, readdirSync(from).find(name => name.endsWith('.zip'))), '-d', join(work, to)]); return join(work, to); };
const current = unpack(files, 'nouvelle'), older = unpack(oldFiles, 'dixieme'), middle = between && unpack(between, 'onzieme');

const kinds = kube('api-resources', '--namespaced', '--verbs=list', '-o', 'name').split('\n').filter(name => !name.startsWith('events')).join(',');
/** Tout objet de l’espace, et tout volume du cluster qui lui appartient, dont le nom ou le contenu porte l’ancien nom. */
function left() {
  const all = [...JSON.parse(kube('-n', space, 'get', kinds, '-o', 'json')).items, JSON.parse(kube('get', 'namespace', space, '-o', 'json')),
    ...JSON.parse(kube('get', 'persistentvolume', '-o', 'json')).items.filter(one => one.spec.claimRef?.namespace === space)];
  const word = new RegExp(sealedName, 'iu'), read = one => (one.kind === 'Secret' ? { ...one, data: Object.values(one.data ?? {}).map(value => Buffer.from(value, 'base64').toString('latin1')) } : one);
  return all.filter(one => word.test(JSON.stringify(read(one)))).map(one => (one.kind === 'PersistentVolume' ? `Disque de ${one.spec.claimRef.name}` : `${one.kind}/${one.metadata.name}`)).sort();
}
const volumes = [...several ? [] : [`${sealedName}-data`], `${sealedName}-postgres`, `${sealedName}-postgres-sauvegarde`];
const planned = [...volumes.map(name => `Disque de ${name}`), ...volumes.map(name => `PersistentVolumeClaim/${name}`)].sort();
const only = (label, expected) => { const seen = left(); check(label, JSON.stringify(seen) === JSON.stringify(expected), `reste : ${seen.join(', ')}`); };

const inside = docker('inspect', '-f', '{{.NetworkSettings.Networks.kind.IPAddress}}', node);
const family = () => (quiet('-n', space, 'get', 'deployment', 'canevif', '--ignore-not-found', '-o', 'name') ? 'canevif' : sealedName);
// Docker Desktop ouvre le port du Service tant qu’il existe ; ici, un relais vers le nœud.
let door, doorTarget;
const opening = setInterval(() => {
  const target = quiet('-n', space, 'get', 'service', family(), '--ignore-not-found', '-o', 'jsonpath={.spec.ports[0].nodePort}');
  if (target === doorTarget) return;
  door?.close(); door = undefined; doorTarget = target;
  if (!target) return;
  door = createServer(client => {
    const server = connect(Number(target), inside);
    client.pipe(server).pipe(client);
    for (const end of [client, server]) end.on('error', () => {}).on('close', () => { client.destroy(); server.destroy(); });
  }).on('error', () => { doorTarget = undefined; }).listen(port, '127.0.0.1');
}, 1000);

const spoken = (program, args, input, env, cwd) => new Promise(resolve => {
  const child = spawn(program, args, { cwd, env: { ...process.env, ...env } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { text += part; });
  child.stdin.end(input);
  child.on('close', status => resolve({ status, text }));
});
const play = (folder, args = [], input = '') => spoken('pwsh', ['-NoProfile', '-File', join(folder, 'canevif-kubernetes.ps1'), ...args, ...several ? ['-PlusieursPods'] : []], input, { XDG_DATA_HOME: join(work, 'profil') }, folder);
const base = `https://localhost:${port}`;
const person = { name: 'Camille Essai', email: `camille-${randomUUID()}@example.test`, password: randomUUID() };
let headers;
const enter = async path => {
  const { status, cookies, body } = await call(base, 'POST', path, { body: person });
  if (cookies[0] && body?.user) headers = { Cookie: cookies[0].split(';')[0], [family() === 'canevif' ? 'X-Canevif-Account' : `X-${sealedName}-Account`]: body.user.id };
  return status;
};
const board = async name => (await call(base, 'POST', '/api/boards/import', { headers, body: { name, objects: [sticky(name, 0, 0)] } })).body.board.id;
const ready = async () => { for (let i = 0; i < 90; i += 1) { try { if ((await call(base, 'GET', '/api/ready')).status === 200) return; } catch { /* pas encore */ } await delay(1000); } throw new Error('Canevif ne répond pas.'); };
const kept = [];
let given;
async function whole(label) {
  await ready();
  const status = await enter('/api/auth/login'), lost = [];
  for (const id of kept) if ((await call(base, 'GET', `/api/boards/${id}`, { headers })).status !== 200) lost.push(id);
  const seen = await stillOpen(base, given);
  check(`${label} : ${kept.length} tableaux, jeton et lien visiteur d’avant`, status === 200 && !lost.length && !seen, `connexion ${status} ; manquent ${lost} ; ${seen}`);
}
const updated = async (label, folder, args, input) => { const done = await play(folder, args, input); check(label, done.status === 0, done.text); return done.text; };

/** L’ancienne base s’est arrêtée après sa copie : elle a servi de son côté. Refus, puis la sortie que le script propose. */
async function servedApart() {
  const base = JSON.parse(kube('-n', space, 'get', 'statefulset', 'canevif-postgres', '-o', 'json')).spec.template.spec;
  const put = async (name, command) => {
  const pod = { apiVersion: 'v1', kind: 'Pod', metadata: { name }, spec: { restartPolicy: 'Never', securityContext: base.securityContext,
    containers: [{ name: 's', image: base.containers[0].image, securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } }, command, volumeMounts: [{ name: 'v', mountPath: '/v' }] }],
    volumes: [{ name: 'v', persistentVolumeClaim: { claimName: `${sealedName}-postgres` } }] } };
  writeFileSync(join(work, 'servie.json'), JSON.stringify(pod));
  kube('-n', space, 'apply', '-f', join(work, 'servie.json'));
  for (let i = 0; i < 60 && kube('-n', space, 'get', 'pod', name, '-o', 'jsonpath={.status.phase}') !== 'Succeeded'; i += 1) await delay(1000);
  kube('-n', space, 'delete', 'pod', name);
  };
  await put('servie', ['bash', '-c', 'touch -r /v/userdata/global/pg_control /v/userdata/date-essai && touch /v/userdata/global/pg_control']);
  const refused = await play(current, ['-EffacerAncienNom'], 'EFFACER\n');
  check('ancienne base qui a servi après la copie : refusé, et la suite est dite', refused.status === 1 && refused.text.includes('a changé après le passage') && refused.text.includes(middle ? 'Les laisser : ils ne gênent pas' : '-Retour jusqu\'au bout'), refused.text);
  only('après ce refus : tout est là', planned);
  // Déjà passée par une version au nouveau nom, l’installation ne revient plus à l’ancienne : le refus reste, et rien ne part. L’essai remet la date.
  if (middle) return await put('remise', ['bash', '-c', 'touch -r /v/userdata/date-essai /v/userdata/global/pg_control && rm /v/userdata/date-essai']);
  await updated('la suite dite : retour', current, ['-Retour']);
  await updated('la suite dite : reprise', current, ['-Retour']);
}

/** Tant que rien n’est demandé, l’ancienne installation reste entière : c’est elle que « revenir » relance. */
async function byHand() {
  const overlay = join(work, 'surcouche');
  mkdirSync(overlay);
  writeFileSync(join(overlay, 'kustomization.yaml'), `apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: ${space}
resources: [../nouvelle/kubernetes/overlays/docker-desktop${several ? '-plusieurs-pods' : ''}]
components: [../nouvelle/kubernetes/components/adresse]
images: [{ name: canevif, newName: canevif, newTag: ${/'canevif:([\w.-]+)'/u.exec(readFileSync(join(current, 'canevif.ps1'), 'utf8'))[1]} }]
configMapGenerator:
  - { name: canevif, behavior: merge, literals: ['CANEVIF_PUBLIC_ORIGIN=https://localhost:${port}'] }
patches:
  - { target: { kind: Service, name: canevif }, patch: '- { op: replace, path: /spec/ports/0/port, value: ${port} }' }
`);
  const run = (action, input = '', env = {}) => spoken('bash', [join(current, 'scripts/passage-ancien-nom.sh'), ...action], input, { CONTEXTE: 'docker-desktop', ESPACE: space, ...env }, current);
  const done = async (label, action, input, env) => { const { status, text } = await run(action, input, env); check(label, status === 0, text); return text; };
  const refused = async (label, reason, input) => { const before = left(), { status, text } = await run(['effacer'], input); check(`${label} : effacement refusé, rien ne part`, status === 1 && reason.test(text) && JSON.stringify(left()) === JSON.stringify(before), text); };
  await refused('avant le passage', /aucun passage fait par ce script/u);
  await done('passage', ['passer', overlay]);
  await whole('passage');
  kept.push(await board('Depuis le passage'));
  await done('retour', ['revenir'], 'OUI\n');
  await whole('retour');
  await refused('ancienne version en service', /rien n’a été effacé/u, 'EFFACER\n');
  // Comme le script le demande, avant un nouveau passage : la personne efface elle-même les nouveaux volumes.
  kube('-n', space, 'delete', 'pvc', ...volumes.map(name => name.replace(sealedName, 'canevif')));
  await done('second passage', ['passer', overlay]);
  await whole('second passage');
  for (const answer of ['', 'effacer\n', 'OUI\n']) await refused(`sans l’accord exact (« ${answer.trim()} »)`, /Taper EFFACER|rien n’a été effacé/u, answer);
  kube('-n', space, 'scale', `statefulset/${sealedName}-postgres`, '--replicas=1');
  await refused('ancienne base relancée', /ancienne base n’est pas arrêtée/u, 'EFFACER\n');
  kube('-n', space, 'scale', `statefulset/${sealedName}-postgres`, '--replicas=0');
  for (let i = 0; i < 90 && quiet('-n', space, 'get', 'pod', `${sealedName}-postgres-0`, '--ignore-not-found', '-o', 'name'); i += 1) await delay(1000);
  await refused('ancienne base qui a servi après la copie', /a tourné après la copie[^]*ANCIENNE_VUE=1/u, 'EFFACER\n');
  note('réponse', await done('effacement accepté', ['effacer'], 'EFFACER\n', { ANCIENNE_VUE: '1' }));
  for (let i = 0; i < 60 && left().length; i += 1) await delay(1000);
  only('après l’effacement : plus aucun objet à l’ancien nom', []);
  await whole('après l’effacement');
  const back = await run(['revenir'], 'OUI\n');
  check('« revenir » se refuse, et rien ne change', back.status === 1, back.text);
  await whole('après ce refus');
}

try {
  await updated('dixième installée', older, ['-Port', String(port)]);
  await ready();
  check('compte créé', await enter('/api/auth/register') === 201);
  kept.push(await board('Avant la mise à jour'));
  given = await handOut(base, headers, kept[0]);
  if (process.env.SCRIPT === 'linux') await byHand(); else {
  if (middle) { await updated('onzième installée', middle); note('ce que la onzième laisse', left().join(', ')); }
  await updated('mise à jour', current);
  only('après la mise à jour : les anciens volumes, et rien d’autre', planned);
  await whole('mise à jour');
  kept.push(await board('Depuis la mise à jour'));

  await updated('retour à la version d’avant', current, ['-Retour']);
  await whole('retour');
  kept.push(await board('Pendant le retour'));
  await updated('de nouveau la nouvelle', current, ['-Retour']);
  await whole('reprise');
  only('après un aller-retour : les anciens volumes, et rien d’autre', planned);

  if (!several) await servedApart();
  for (const answer of ['', 'effacer\n', 'OUI\n']) {
    const refused = await play(current, ['-EffacerAncienNom'], answer);
    check(`effacement sans l’accord exact (« ${answer.trim()} ») : refusé`, refused.status === 1 && refused.text.includes('Rien n\'a été effacé') && refused.text.includes(`volume ${sealedName}-postgres`), refused.text);
  }
  only('après un refus : tout est là', planned);
  let missed = 0, over = false;
  const watching = (async () => { while (!over) { try { if ((await call(base, 'GET', '/api/ready')).status !== 200) missed += 1; } catch { missed += 1; } await delay(250); } })();
  const erased = await updated('effacement accepté', current, ['-EffacerAncienNom'], 'EFFACER\n');
  over = true; await watching;
  note('réponse', erased);
  check('sans aucune coupure', missed === 0, `${missed} refus`);
  // Le cluster efface le contenu d’un volume juste après le volume.
  for (let i = 0; i < 60 && left().length; i += 1) await delay(1000);
  only('après l’effacement : plus aucun objet à l’ancien nom', []);
  await whole('après l’effacement');
  if (middle) {
    // Le chemin de qui avait déjà la onzième : elle ne porte pas l’ancien nom, le retour vers elle reste possible, avec les données d’aujourd’hui.
    kept.push(await board('Depuis l’effacement'));
    await updated('retour à la onzième après l’effacement', current, ['-Retour']);
    check('la onzième sert', kube('-n', space, 'get', 'deployment', 'canevif', '-o', 'json').includes(`canevif:${/'(recette-[0-9a-f]{7})'/u.exec(readFileSync(join(middle, 'canevif.ps1'), 'utf8').replace("'canevif:", "'"))[1]}`));
    await whole('onzième après l’effacement');
    only('la onzième n’a rien reposé à l’ancien nom', []);
    await updated('puis de nouveau la nouvelle', current, ['-Retour']);
  } else {
    const back = await play(current, ['-Retour']);
    check('le retour à la dixième se refuse, et rien ne change', back.status === 1 && back.text.includes('Aucune version d\'avant'), back.text);
  }
  await updated('relancé après l’effacement', current);
  only('toujours aucun objet à l’ancien nom', []);
  await whole('relancé');
  const nothing = await play(current, ['-EffacerAncienNom']);
  check('rien à effacer : dit, sans question', nothing.status === 0 && nothing.text.includes('rien à effacer'), nothing.text);
  }
} finally {
  clearInterval(opening);
  door?.close();
  if (!process.env.GARDER) { quiet('delete', 'namespace', space, '--ignore-not-found', '--wait=true', '--timeout=100s'); rmSync(work, { recursive: true, force: true }); }
}
process.exit();

// kubectl et docker imités pour script.mjs : l’état du cluster tient dans un fichier, chaque appel s’ajoute au journal.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const [program, ...args] = process.argv.slice(2);
const here = dirname(process.argv[1]);
const file = join(here, 'cluster.json');
const cluster = JSON.parse(readFileSync(file, 'utf8'));
// Windows refuse de remplacer un fichier qu’un autre lit au même instant, et l’essai lit celui-ci en boucle : on insiste cinq secondes.
const save = () => {
  writeFileSync(`${file}.neuf`, JSON.stringify(cluster));
  for (const start = Date.now(); ;) {
    try { return renameSync(`${file}.neuf`, file); } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || Date.now() - start > 5000) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
};
const say = value => { if (value) process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); };
const fail = text => { process.stderr.write(text); process.exit(1); };
appendFileSync(join(here, 'journal.jsonl'), `${JSON.stringify([program, ...args])}\n`);

if (program === 'docker') {
  if (args[0] === 'context' && args[1] === 'show') say('essai');
  else if (process.env.DOCKER_CONTEXT !== 'essai') fail('docker sans contexte fixé');
  else if (args[0] === 'context') say(cluster.docker);
  else if (args[0] === 'load') say('Loaded image');
  else if (args[0] === 'image' && args[1] === 'rm') { (cluster.retirees ??= []).push(args.at(-1)); save(); }
  else if (args[0] === 'image' && (cluster.effacees ?? []).includes(args.at(-1))) fail('No such image');
  else if (args[0] === 'image') say({ 'org.opencontainers.image.revision': cluster.commits[args.at(-1)] });
  else fail(`docker ${args.join(' ')} : non prévu`);
} else if (args[0] === 'config') {
  say({ contexts: [{ name: 'docker-desktop', context: { cluster: 'dd' } }], clusters: [{ name: 'dd', cluster: { server: cluster.server } }] });
} else {
  if (args[0] !== '--context' || args[1] !== 'docker-desktop') fail('contexte absent');
  const rest = args.slice(2);
  // Les deux installations, à un pod et à plusieurs, vivent dans deux espaces du même cluster.
  let place = 'canevif';
  if (rest[0] === '-n') { place = rest[1]; if (!['canevif', 'canevif-pods'].includes(place)) fail('mauvais espace'); rest.splice(0, 2); }
  const [verb, kind, name] = rest;
  if (remains(place, rest) || renamed(place, rest)) save();
  else if (place === 'canevif-pods' || name === 'canevif-pods' || verb === 'apply' && readFileSync(join(name, 'kustomization.yaml'), 'utf8').includes('namespace: canevif-pods')) several(rest);
  else single(rest);
}
/** Réglages et Secrets de l’espace, tels qu’un vrai cluster les garde : ce que chaque version pose, ce qui est cité, ce qui s’efface. */
function remains(place, rest) {
  const [verb, kind, name] = rest;
  const file = verb === 'apply' && kind === '-k' ? readFileSync(join(name, 'kustomization.yaml'), 'utf8') : '';
  const there = (cluster.espaces ??= {})[file.includes('namespace: canevif-pods') ? 'canevif-pods' : place] ??= { volumes: [], copies: [] };
  const maps = there.reglages ??= {}, secrets = there.secrets ??= {}, old = cluster.formerName;
  // Noms relevés sur un vrai cluster après la dixième, puis la onzième : l’empreinte d’un même contenu ne change pas d’un nom à l’autre.
  const posed = (family, version) => [`canevif-${version.replace(/[^0-9a-z]/gu, '0').padEnd(10, '0').slice(0, 10)}`, `${family}-postgres-mfb4hfc25d`, `${family}-postgres-sauvegarde-k48ckdhfd8`];
  if (file && !rest.includes('--dry-run=client')) {
    const family = file.includes(`kind: Service, name: ${old} `) ? old : 'canevif';
    // Le programme des clés n’est un texte du cluster que dans les versions d’avant le lot 87.
    for (const one of [...posed(family, basename(dirname(name))), ...family === old ? ['canevif-cles-script'] : []]) maps[one] = family === old ? 'canevif' : 'canevif-reglages';
    for (const one of ['canevif-base', 'canevif-cles', `${family}-postgres-tls`]) secrets[one] ??= 'canevif-cles';
    there.cites = [...posed(family, basename(dirname(name))), `${family}-postgres-tls`, ...there.montes ?? []];
    return false;
  }
  const programs = verb === 'get' && kind === 'deployment,statefulset,cronjob,job,pod';
  if (programs && name === '-l') { say((there.restent ?? []).map(one => `${one}\n`).join('')); return true; }
  if (programs) { say({ items: [{ spec: { volumes: [...there.cites ?? [], ...there.montes ?? []].map(one => ({ configMap: { name: one }, persistentVolumeClaim: { claimName: one } })) } }] }); return true; }
  const listed = { configmap: maps, secret: secrets }[kind];
  if (verb === 'get' && listed && rest.includes('-l')) {
    const label = rest[rest.indexOf('-l') + 1], wanted = (/\((.+)\)/u.exec(label)?.[1] ?? label.split('=')[1]).split(',');
    const tls = one => !rest.includes('--field-selector') || one.endsWith('-tls');
    say(Object.keys(listed).filter(one => wanted.includes(listed[one]) && tls(one)).map(one => `${kind}/${one}\n`).join(''));
    return true;
  }
  if (verb === 'get' && kind === 'persistentvolumeclaim' && name === '-l') { say(there.volumes.filter(one => one !== there.sansEtiquette).map(one => `persistentvolumeclaim/${one}\n`).join('')); return true; }
  if (verb === 'get' && kind === 'persistentvolumeclaim' && name === '-o') { say(there.volumes.map(one => `persistentvolumeclaim/${one}\n`).join('')); return true; }
  if (verb === 'get' && kind === 'persistentvolume') { say({ items: there.volumes.map(one => ({ metadata: { name: `disque-${one}` }, spec: { persistentVolumeReclaimPolicy: cluster.garde ?? 'Delete', claimRef: { namespace: place, name: one } } })) }); return true; }
  if (verb === 'delete' && (listed || kind === 'persistentvolumeclaim')) {
    const gone = rest.slice(2).filter(one => !one.startsWith('--'));
    for (const one of gone) if (there.cites?.includes(one) || there.montes?.includes(one)) fail(`${one} sert encore`);
    if (listed) for (const one of gone) delete listed[one]; else there.volumes = there.volumes.filter(one => !gone.includes(one));
    return true;
  }
  // « Retirer » efface les réglages par leur étiquette, comme le reste.
  if (verb === 'delete' && kind.startsWith('deployment,')) {
    const wanted = /\((.+)\)/u.exec(rest.join(' '))[1].split(',');
    for (const one of Object.keys(maps)) if (wanted.includes(maps[one])) delete maps[one];
    return false;
  }
  if (verb === 'delete' && kind === 'pod' && name === '-l') return true;
  if (verb === 'logs' && kind === 'controle-processeur') { say(cluster.processeur || 'rien'); return true; }
  // Ce que -EffacerAncienNom lit de la base en service, puis des anciens volumes.
  const line = rest.join(' ');
  if (verb === 'exec' && line.includes('pg_controldata')) { say(`copie=${there.nee ?? 1800000100}\nDatabase system identifier:           7723521651232981024`); return true; }
  if (verb === 'exec' && line.includes('count(*)')) { say(there.compte ?? '2|7'); return true; }
  if (verb === 'exec' && line.includes('visitor-link-key')) { say(there.cle ?? 'c1e'); return true; }
  if (verb === 'logs' && there.lus?.[kind.slice('controle-'.length)]) { say(there.lus[kind.slice('controle-'.length)]); return true; }
  return false;
}
/** Ce qui suit les données d’un nom à l’autre : volumes, copies, note sur l’espace. Vrai si la commande est de celles-là. */
function renamed(place, rest) {
  const [verb, kind, name] = rest;
  if (verb === 'apply' && kind === '-k' && readFileSync(join(name, 'kustomization.yaml'), 'utf8').includes('namespace: canevif-pods')) place = 'canevif-pods';
  const there = (cluster.espaces ??= {})[verb === 'get' && kind === 'namespace' || verb === 'annotate' ? name : place] ??= { volumes: [], copies: [] };
  const pose = place === 'canevif-pods' ? cluster.pods : cluster.pose;
  if (verb === 'annotate') {
    const [, note, value] = /^canevif\/(donnees|essai)(?:=(\w+)|-)$/u.exec(rest[3]);
    if (value) there[note] = value; else delete there[note];
    return true;
  }
  if (verb === 'get' && kind === 'namespace' && name === 'canevif') { say({ metadata: { annotations: there.donnees && { 'canevif/donnees': there.donnees, ...there.essai && { 'canevif/essai': there.essai } } } }); return true; }
  if (verb === 'get' && kind === 'persistentvolumeclaim') { say(there.volumes.includes(name) && { metadata: { name, ...there.efface === name && { deletionTimestamp: '2026-01-01T00:00:00Z' } } }); return true; }
  const running = there.bases ??= [];
  if (verb === 'get' && kind === 'pod') {
    if (name.startsWith('copie-')) say({ status: { phase: cluster.copieRatee || cluster.arretSale && name === `copie-${cluster.formerName}-postgres` ? 'Failed' : 'Succeeded' } });
    else if (name === 'controle-processeur') say({ status: { phase: cluster.processeur ? 'Failed' : 'Succeeded' } });
    else if (name.startsWith('controle-')) say({ status: { phase: cluster.incomplet === name.slice('controle-'.length) ? 'Failed' : 'Succeeded' } });
    else say(running.includes(name.replace(/-0$/u, '')) && { metadata: { name }, spec: { nodeName: 'noeud-de-la-base' } });
    return true;
  }
  // Le compteur d’écritures de chaque base, qui suit ses données d’un volume à l’autre.
  const written = there.ecrits ??= {};
  if (verb === 'exec' && rest.some(word => /FROM (?:sessions|cv_meta)/u.test(word))) {
    if (cluster.baseMuette === kind || !running.includes(kind.replace(/-0$/u, ''))) fail('la base ne répond pas');
    if (rest.includes('DELETE FROM sessions')) cluster.sessions = 0;
    if (rest.includes('SELECT sum(writes) FROM cv_meta')) say(String(written[kind.replace(/-0$/u, '')] ?? 0));
    return true;
  }
  if (verb === 'delete' && kind === 'pod' && /^(?:copie|controle)-/u.test(name)) return true;
  // Le cluster ne répond plus dès que l’ancienne version a été refusée.
  if (verb === 'delete' && kind.startsWith('deployment,') && cluster.retraitRate && running.includes(`${cluster.formerName}-postgres`)) fail('le cluster ne répond pas');
  if (verb === 'delete' && kind.startsWith('deployment,')) there.bases = running.filter(name => !new RegExp(`[(,]${name}[,)]`, 'u').test(rest.join(' ')));
  if (verb === 'get' && kind === 'statefulset') { say(running.includes(name) && { metadata: { name }, spec: { template: { spec: { securityContext: {}, containers: [{ image: 'postgres' }], volumes: [{ name: 'tmp', emptyDir: {} }, { name: 'data', persistentVolumeClaim: { claimName: there.sert ?? name } }] } } } }); return true; }
  if (verb === 'get' && kind === 'deployment' && there.lesDeux) { say({ metadata: { name, annotations: { 'canevif/pose-par': 'canevif-kubernetes.ps1' } } }); return true; }
  if (verb === 'get' && ['deployment', 'service'].includes(kind) && pose && name !== (pose.famille ?? 'canevif')) return true;
  if (verb === 'delete' && kind.startsWith('deployment,') && pose && !new RegExp(`[(,]${pose.famille ?? 'canevif'}[,)]`, 'u').test(rest.join(' '))) return true;
  if (verb !== 'apply') return false;
  if (kind === '-f') {
    const object = JSON.parse(readFileSync(name, 'utf8'));
    if (object.kind === 'PersistentVolumeClaim') there.volumes.push(object.metadata.name);
    else if (object.metadata.name === 'controle-processeur') { there.noeud = object.spec.nodeName ?? ''; }
    else {
      const [from, to] = object.spec.volumes.map(volume => volume.persistentVolumeClaim.claimName);
      if (!to) return true; // Lecture seule : le contrôle d’un volume.
      if (pose?.version && pose.famille) fail('l’ancienne version tourne encore');
      for (const base of [from, to]) if (running.includes(base)) fail(`${base} tourne encore pendant sa copie`);
      there.copies.push(`${from} > ${to}`);
      if (!cluster.copieRatee && !(cluster.arretSale && to === `${cluster.formerName}-postgres`)) written[to] = written[from] ?? 0;
    }
    return true;
  }
  const family = readFileSync(join(name, 'kustomization.yaml'), 'utf8').includes(`kind: Service, name: ${cluster.formerName} `) ? cluster.formerName : 'canevif';
  const volume = `${family}-postgres`;
  if (rest.includes('--dry-run=client')) {
    say({ items: [{ kind: 'PersistentVolumeClaim', metadata: { name: volume } }, { kind: 'StatefulSet', spec: { template: { spec: { securityContext: {}, containers: [{ image: 'postgres' }], volumes: [{ persistentVolumeClaim: { claimName: volume } }] } } } }] });
    return true;
  }
  if (!there.volumes.includes(volume)) there.volumes.push(volume);
  if (!running.includes(volume)) running.push(volume);
  cluster.famille = family;
  // La base seule, sans l’application : coupée net, elle se répare en redémarrant, sauf si elle est abîmée.
  if (place === 'canevif' && rest.includes('-l')) { if (cluster.arretSale !== 'abîmée') cluster.arretSale = false; return true; }
  save(); // Posée, même si le cluster refuse ensuite l’application.
  return false;
}
function containers(name, version) { return { template: { spec: { securityContext: {}, containers: [{ name, image: `canevif:${/^[0-9a-f]{7}$/u.test(version) ? 'recette-' : ''}${version}` }] } } }; }
function several([verb, kind, name, ...more]) {
  const group = cluster.pods ??= { espace: false, schema: false, noms: [], voulus: 2, rang: 0, port: 0, version: '' };
  const fresh = () => { while (group.noms.length < group.voulus) group.noms.push(`canevif-${group.version}-${group.rang += 1}`); };
  const all = [verb, kind, name, ...more];
  if (verb === 'get' && kind === 'namespace') say(group.espace && { metadata: { name } });
  else if (verb === 'create' && kind === 'namespace') group.espace = true;
  else if (verb === 'apply') {
    if (!group.espace) fail('espace absent');
    const text = readFileSync(join(name, 'kustomization.yaml'), 'utf8');
    if (more[0] === '-l') { if (cluster.schemaRate) group.rate = true; else group.schema = true; }
    else {
      if (!group.schema) fail('pods posés avant leur schéma');
      Object.assign(group, { famille: cluster.famille, version: /newTag: (?:recette-)?([\w.]+)/u.exec(text)[1], port: Number(/https:\/\/localhost:(\d+)/u.exec(text)[1]), noms: [], attendre: 1 });
      fresh();
    }
  } else if (verb === 'delete' && kind === 'job') Object.assign(group, name === 'canevif-cles' ? { schema: false, rate: false } : {});
  else if (verb === 'delete' && kind === 'pod') { group.noms = group.noms.filter(pod => pod !== name); group.manque = 2; }
  else if (verb === 'delete') Object.assign(group, { version: '', noms: [] });
  else if (verb === 'rollout') { group.noms = []; fresh(); group.attendre = 1; }
  else if (verb === 'get' && kind === 'job') say(name === 'canevif-schema' ? { status: group.rate ? { failed: 5 } : { succeeded: 1 } } : { status: { conditions: [{ type: 'Complete', status: 'True' }] } });
  else if (verb === 'get' && kind === 'service') say(group.version && { spec: { ports: [{ port: group.port }] } });
  else if (verb === 'get' && kind === 'deployment') {
    if (group.manque > 0 && !(group.manque -= 1)) fresh();
    const ready = group.attendre > 0 ? 1 : group.noms.length;
    say(group.version && { metadata: { generation: 1, annotations: { 'canevif/pose-par': 'canevif-kubernetes.ps1' } }, spec: { replicas: group.voulus, ...containers(group.famille, group.version) },
      status: { observedGeneration: 1, updatedReplicas: group.voulus, replicas: group.voulus, availableReplicas: ready } });
    if (group.attendre > 0) group.attendre -= 1;
  } else if (verb === 'get' && kind === 'pods') say(all.includes('-l') && { items: group.noms.map(pod => ({ metadata: { name: pod }, status: { conditions: [{ type: 'Ready', status: 'True' }] } })) });
  else if (verb === 'create' && kind === 'job') say('job créé');
  else if (verb === 'logs') say('dit par le journal');
  else if (verb === 'exec' && kind === 'canevif-postgres-0') say(group.noms[1]);
  else fail(`kubectl ${all.join(' ')} : non prévu`);
  save();
}
function single(rest) {
  const [verb, kind, name] = rest;
  const deployment = cluster.pose && { metadata: { generation: 1, annotations: cluster.pose.marque ? { 'canevif/pose-par': cluster.pose.marque } : { autre: '1' } }, spec: containers(cluster.pose.famille, cluster.pose.version.replace(/-\d+$/u, '')),
    status: { observedGeneration: 1, updatedReplicas: 1, replicas: 1, availableReplicas: cluster.pose.attendre > 0 ? 0 : 1 } };
  if (verb === 'get' && kind === 'nodes') say('node/docker-desktop');
  else if (verb === 'get' && kind === 'namespace') say({ metadata: { uid: cluster.uid } });
  else if (verb === 'get' && kind === 'deployment') { say(deployment); if (cluster.pose?.attendre > 0) { cluster.pose.attendre--; save(); } }
  else if (verb === 'get' && kind === 'service') say(cluster.pose && { spec: { ports: [{ port: cluster.pose.port }] } });
  // Comme le vrai avec --ignore-not-found : aucune réponse quand il n’y a rien.
  else if (verb === 'get' && kind === 'pods') say('');
  else if (verb === 'get' && kind === 'job') say({ status: { conditions: [{ type: cluster.sauvegardeRatee ? 'Failed' : 'Complete', status: 'True' }] } });
  else if (verb === 'create' && kind === 'job') say('job créé');
  else if (verb === 'logs') say(kind.startsWith('controle-') ? 'incomplete volume' : cluster.arretSale && kind.startsWith('copie-') ? 'The database was not shut down cleanly.' : 'Sauvegarde : dit par le journal');
  else if (verb === 'delete') { if (kind.startsWith('deployment,')) { cluster.pose = null; save(); } }
  else if (verb === 'apply' && kind === '-k') {
    const version = basename(dirname(name)), text = readFileSync(join(name, 'kustomization.yaml'), 'utf8');
    if (cluster.refuse === version) fail('refusé par le cluster');
    cluster.pose = { famille: cluster.famille, version, port: Number(/https:\/\/localhost:(\d+)/u.exec(text)[1]), marque: 'canevif-kubernetes.ps1', attendre: 1 };
    // Son pod sert un instant, quelqu’un écrit, puis il tombe : plus aucun n’est prêt quand le script regarde.
    if (cluster.tombe === version) {
      const { ecrits } = cluster.espaces.canevif, base = `${cluster.famille}-postgres`;
      ecrits[base] = (ecrits[base] ?? 0) + 5;
      save();
      fail('refusé par le cluster');
    }
    save();
    // Le script est tué ici, une fois la version posée et avant qu’elle serve. Net : sinon PowerShell lance encore un appel, qui réécrit l’état après l’essai.
    if (cluster.couper === version) { cluster.couper = ''; save(); process.kill(Number(readFileSync(join(here, 'pid'), 'utf8')), 'SIGKILL'); }
  } else fail(`kubectl ${rest.join(' ')} : non prévu`);
}

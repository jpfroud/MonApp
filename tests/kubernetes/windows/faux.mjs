// kubectl et docker imités pour script.mjs : l’état du cluster tient dans un fichier, chaque appel s’ajoute au journal.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const [program, ...args] = process.argv.slice(2);
const here = dirname(process.argv[1]);
const file = join(here, 'cluster.json');
const cluster = JSON.parse(readFileSync(file, 'utf8'));
const save = () => { writeFileSync(`${file}.neuf`, JSON.stringify(cluster)); renameSync(`${file}.neuf`, file); };
const say = value => { if (value) process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); };
const fail = text => { process.stderr.write(text); process.exit(1); };
appendFileSync(join(here, 'journal.jsonl'), `${JSON.stringify([program, ...args])}\n`);

if (program === 'docker') {
  if (args[0] === 'context') say(cluster.docker);
  else if (args[0] === 'load') say('Loaded image');
  else if (args[0] === 'image') say({ 'org.opencontainers.image.revision': cluster.commits[args.at(-1)] });
  else fail(`docker ${args.join(' ')} : non prévu`);
} else if (args[0] === 'config') {
  say({ contexts: [{ name: 'docker-desktop', context: { cluster: 'dd' } }], clusters: [{ name: 'dd', cluster: { server: cluster.server } }] });
} else {
  if (args[0] !== '--context' || args[1] !== 'docker-desktop') fail('contexte absent');
  const rest = args.slice(2);
  if (rest[0] === '-n') { if (rest[1] !== 'canevif') fail('mauvais espace'); rest.splice(0, 2); }
  const [verb, kind, name] = rest;
  const deployment = cluster.pose && { metadata: { generation: 1, annotations: cluster.pose.marque ? { 'canevif/pose-par': cluster.pose.marque } : { autre: '1' } },
    status: { observedGeneration: 1, updatedReplicas: 1, replicas: 1, availableReplicas: cluster.pose.attendre > 0 ? 0 : 1 } };
  if (verb === 'get' && kind === 'nodes') say('node/docker-desktop');
  else if (verb === 'get' && kind === 'namespace') say({ metadata: { uid: cluster.uid } });
  else if (verb === 'get' && kind === 'deployment') { say(deployment); if (cluster.pose?.attendre > 0) { cluster.pose.attendre--; save(); } }
  else if (verb === 'get' && kind === 'service') say(cluster.pose && { spec: { ports: [{ port: cluster.pose.port }] } });
  // Comme le vrai avec --ignore-not-found : aucune réponse quand il n’y a rien.
  else if (verb === 'get' && kind === 'pods') say('');
  else if (verb === 'get' && kind === 'job') say({ status: { conditions: [{ type: cluster.sauvegardeRatee ? 'Failed' : 'Complete', status: 'True' }] } });
  else if (verb === 'create' && kind === 'job') say('job créé');
  else if (verb === 'logs') say('Sauvegarde : dit par le journal');
  else if (verb === 'delete') { if (kind.startsWith('deployment,')) { cluster.pose = null; save(); } }
  else if (verb === 'apply' && kind === '-k') {
    const version = basename(dirname(name)), text = readFileSync(join(name, 'kustomization.yaml'), 'utf8');
    if (cluster.refuse === version) fail('refusé par le cluster');
    cluster.pose = { version, port: Number(/https:\/\/localhost:(\d+)/u.exec(text)[1]), marque: 'canevif-kubernetes.ps1', attendre: 1 };
    save();
    // Le script est tué ici, une fois la version posée et avant qu’elle serve.
    if (cluster.couper === version) { cluster.couper = ''; save(); process.kill(Number(readFileSync(join(here, 'pid'), 'utf8'))); }
  } else fail(`kubectl ${rest.join(' ')} : non prévu`);
}

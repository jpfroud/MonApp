// docker imité pour canevif.mjs : conteneurs, base et copies tiennent dans un fichier, chaque appel s’ajoute au journal.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const args = process.argv.slice(2);
const here = dirname(process.argv[1]);
const file = join(here, 'docker.json');
const all = JSON.parse(readFileSync(file, 'utf8'));
// « #canevif » : la mise en service de Canevif, que rien d’autre ne distingue de celle de PostgreSQL seul.
const line = args.join(' ') + (args.includes('up') && args.at(-1) === '240' ? ' #canevif' : '');
appendFileSync(join(here, 'journal.jsonl'), `${JSON.stringify(args)}\n`);
const finish = (text = '', code = 0) => {
  if (code === 0 && all.couper && line.includes(all.couper)) {
    all.couper = '';
    writeFileSync(`${file}.neuf`, JSON.stringify(all)); renameSync(`${file}.neuf`, file);
    process.kill(Number(readFileSync(join(here, 'pid'), 'utf8')), 'SIGKILL'); // Net : sinon PowerShell finit ce qu’il a commencé.
  } else { writeFileSync(`${file}.neuf`, JSON.stringify(all)); renameSync(`${file}.neuf`, file); }
  (code ? process.stderr : process.stdout).write(text);
  process.exitCode = code;
};
const versionOf = image => image.split('-').at(-1);

function compose(rest) {
  if (rest[0] === 'version') return finish('2.40.0');
  const folder = rest[rest.indexOf('--project-directory') + 1];
  const command = rest.slice(rest.lastIndexOf('-f', rest.findIndex(word => word.endsWith('reglages.json'))) + 2);
  // Ce que Compose exige du fichier écrit par PowerShell : de vraies listes, même vides ou d’un élément.
  const settings = JSON.parse(readFileSync(join(folder, 'reglages.json'), 'utf8'));
  const { volumes, extra_hosts: hosts } = settings.services.monapp;
  if (!Array.isArray(volumes) || !Array.isArray(hosts) || process.env.CANEVIF_IMAGE !== settings['x-canevif'].image) return finish('reglages.json invalide', 1);
  const version = versionOf(settings['x-canevif'].image);
  const [verb] = command;
  if (verb === 'pull' || verb === 'logs') return finish();
  if (verb === 'stop') { if (all.monapp) all.monapp.sert = false; return finish(); }
  if (verb === 'cp') {
    const [, from, to] = command;
    if (from.startsWith('monapp:')) return finish('introuvable', 1);
    writeFileSync(to, JSON.stringify(all.copies[basename(from)]));
    return finish();
  }
  if (verb === 'up') {
    all.base ??= { etapes: [], ecrits: [] };
    all.postgres = { dossier: folder };
    if (command.at(-1) === 'postgres') return finish();
    if (all.abimee === version) return finish('unhealthy', 1);
    all.monapp = { image: settings['x-canevif'].image, sert: true, environnement: settings.services.monapp.environment, montages: volumes, acces: settings['x-canevif'] };
    return finish();
  }
  if (verb === 'run') {
    const unknown = all.base.etapes.find(name => name !== version);
    if (unknown) return finish(`La base PostgreSQL porte l’étape « ${unknown} », inconnue de cette version de Canevif.`, 1);
    if (all.etape === version) all.base.etapes.push(version);
    return finish();
  }
  if (line.includes('sauvegarder.sh')) {
    if (all.sauvegardeRatee) return finish('disque plein', 1);
    all.rang = (all.rang ?? 0) + 1;
    const name = `canevif-20260101-${String(all.rang).padStart(6, '0')}.dump`;
    all.copies[name] = structuredClone(all.base);
    return finish(`Sauvegarde : ${name}`);
  }
  if (line.includes('restaurer.sh')) { all.base = structuredClone(all.copies[command.at(-1)]); return finish('L’ancienne base : canevif_avant_20260101_000000'); }
  if (line.includes('sha256sum')) return finish(`${createHash('sha256').update(JSON.stringify(all.copies[basename(command.at(-1))])).digest('hex')}  x`);
  if (line.includes(' rm -f ')) { delete all.copies[basename(command.at(-1))]; return finish(); }
  if (line.includes('manage-accounts.mjs administrator')) return finish(line.includes('--add') ? all.administre = command.at(-2) : all.administre ?? 'Personne');
  return finish(`compose ${command.join(' ')} : non prévu`, 1);
}

const old = all.ancien && [{ Image: 'sha256:ancienne', Mounts: [{ Destination: '/var/lib/monapp', Type: 'volume', Name: 'canevif-donnees' }],
  Config: { Env: ['MONAPP_PUBLIC_ORIGIN=https://localhost:8443', ...all.ancien.environnement] }, HostConfig: { Binds: ['canevif-donnees:/var/lib/monapp', ...all.ancien.montages], ExtraHosts: null }, NetworkSettings: { Networks: { bridge: {} } } }];
const [verb] = args;
if (verb === 'compose') compose(args.slice(1));
else if (verb === 'version') finish('linux');
else if (verb === 'load') finish('Loaded image');
else if (verb === 'image') finish(line.includes('Labels') ? JSON.stringify({ 'org.opencontainers.image.revision': all.commits[args.at(-1)] }) : line.includes('Env') ? '["PATH=/bin"]' : 'sha256:connue');
else if (verb === 'volume') finish(all.base ? 'canevif-app_postgres-data' : '');
else if (verb === 'ps') {
  // cmd.exe retire « ^ » d’un argument sans guillemets.
  const name = /name=\^?\/\?(\S+?)\$/u.exec(line)[1], every = args[1] === '-aq';
  const there = { canevif: all.ancien && (every || all.ancien.sert), 'canevif-app-monapp-1': all.monapp && (every || all.monapp.sert), 'canevif-app-postgres-1': all.postgres }[name];
  finish(there ? 'abc123' : '');
} else if (verb === 'inspect') {
  if (args.at(-1) === 'canevif-app-postgres-1') finish(JSON.stringify({ 'com.docker.compose.project.working_dir': all.postgres.dossier }));
  else if (line.includes('PortBindings')) finish('{"4173/tcp":[{"HostIp":"127.0.0.1","HostPort":"8443"}]}');
  else if (line.includes('range')) finish(old[0].Config.Env.join('\n'));
  else if (line.includes('json .Config.Env')) finish(JSON.stringify(old[0].Config.Env));
  else finish(JSON.stringify(old));
} else if (verb === 'start' || verb === 'stop') { all.ancien.sert = verb === 'start'; finish(); }
else if (verb === 'exec') finish();
else finish(`docker ${line} : non prévu`, 1);

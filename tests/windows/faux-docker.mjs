// docker imité pour canevif.mjs : conteneurs, base et copies tiennent dans un fichier, chaque appel s’ajoute au journal.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const args = process.argv.slice(2);
const here = dirname(process.argv[1]);
const file = join(here, 'docker.json');
const all = JSON.parse(readFileSync(file, 'utf8'));
// « #canevif » : la mise en service de Canevif, que rien d’autre ne distingue de celle de PostgreSQL seul.
let line = args.join(' ') + (args.includes('up') && args.at(-1) === '240' ? ' #canevif' : '');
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
const cut = () => { all.couper = '#'; line = '#'; finish(); };
// Sous Windows, cmd.exe relaie ces appels : il couperait un argument sans espace, donc sans guillemets, à ces caractères.
if (args.some(arg => /[|&<>]/u.test(arg) && !/\s/u.test(arg))) { process.stderr.write('argument coupé par cmd.exe\n'); process.exit(1); }
// Le contexte se lit une fois ; ensuite, chaque appel le nomme.
if (args[0] === 'context') { finish(all.contexte ?? 'essai'); process.exit(); }
if (process.env.DOCKER_CONTEXT !== 'essai') { process.stderr.write('docker sans contexte fixé'); process.exit(1); }
const versionOf = image => image.split(':').at(-1);

function compose(rest) {
  if (rest[0] === 'version') return finish('2.40.0');
  const folder = rest[rest.indexOf('--project-directory') + 1];
  const command = rest.slice(rest.lastIndexOf('-f', rest.findIndex(word => word.endsWith('reglages.json'))) + 2);
  // Ce que Compose exige du fichier écrit par PowerShell : de vraies listes, même vides ou d’un élément.
  const settings = JSON.parse(readFileSync(join(folder, 'reglages.json'), 'utf8'));
  const [service] = Object.keys(settings.services);
  const { volumes, extra_hosts: hosts } = settings.services[service];
  if (!Array.isArray(volumes) || !Array.isArray(hosts) || process.env.CANEVIF_IMAGE !== settings['x-canevif'].image) return finish('reglages.json invalide', 1);
  const version = versionOf(settings['x-canevif'].image);
  const [verb] = command;
  if (verb === 'pull' || verb === 'logs') return finish();
  if (verb === 'stop') {
    if (command[1] && ![service, 'postgres'].includes(command[1])) return finish(`no such service: ${command[1]}`, 1);
    if (all.canevif?.service === service) all.canevif.sert = false;
    return finish();
  }
  if (verb === 'cp') {
    const [, from, to] = command;
    if (to.startsWith('postgres:')) { all.copies[basename(to)] = JSON.parse(readFileSync(from, 'utf8')); return finish(); }
    // Un disque plein laisse un fichier tronqué.
    if (all.disquePlein) { writeFileSync(to, ''); return finish('no space left on device', 1); }
    writeFileSync(to, JSON.stringify(all.copies[basename(from)]));
    return finish();
  }
  if (verb === 'rm') { all.postgres = null; return finish(); }
  if (verb === 'restart') return finish();
  if (['up', 'run'].includes(verb) && (all.effacees ?? []).includes(settings['x-canevif'].image)) return finish(`No such image: ${settings['x-canevif'].image}`, 1);
  if (line.includes(' chown 26:0 ')) return finish();
  if (verb === 'up' && all.vierge === 'abîmée') return finish('container canevif-app-postgres-1 is unhealthy', 1);
  if (verb === 'up' && all.couperBase) {
    all.couperBase = false; all.vierge = 'abîmée'; all.base = { etapes: [], ecrits: [] };
    return cut();
  }
  if (verb === 'up') {
    // first-keys.mjs : la base a ses clés, pas ce service.
    if (all.base && !all.volumes[`${service}-cles`]) return finish('Une installation à l’ancien nom est là', 1);
    all.volumes[`${service}-cles`] ??= ['mots de passe']; all.volumes[`${service}-data`] ??= [];
    all.base ??= { etapes: [], ecrits: [] };
    all.postgres = { dossier: folder };
    if (command.at(-1) === 'postgres') return finish();
    if (all.abimee === version && all.ecritAvantEchec) all.base.ecrits.push('pendant');
    if (all.abimee === version) return finish('unhealthy', 1);
    if (all.canevif?.sert && all.canevif.service !== service) return finish('deux Canevif sur une base', 1);
    // L’ancien service, sous un autre nom, laisse son conteneur arrêté.
    if (all.canevif && all.canevif.service !== service) all.arrete = all.canevif.service;
    if (all.arrete === service) all.arrete = '';
    all.canevif = { service, image: settings['x-canevif'].image, sert: true, environnement: settings.services[service].environment, montages: volumes, acces: settings['x-canevif'] };
    return finish();
  }
  if (verb === 'run') {
    const unknown = all.base.etapes.find(name => name !== version);
    // Une version d’avant la 1.0.12 le dit en français : le script comprend les deux.
    if (unknown) return finish(version === 'aaaaaaa' ? `La base PostgreSQL porte l’étape « ${unknown} », inconnue de cette version de Canevif.` : `The PostgreSQL database has the step "${unknown}", unknown to this version of Canevif.`, 1);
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
  // PostgreSQL garde le numéro d’une base qui change de nom ; une archive tronquée, ou d’ailleurs, se voit à la relecture.
  if (line.includes('SELECT oid') && all.enReprise > 0) { all.enReprise -= 1; return finish('the database system is in recovery mode', 1); }
  if (line.includes('canevif_neuve')) return finish();
  if (line.includes('SELECT oid')) return finish(String(all.numero ?? 16386));
  if (line.includes('pg_restore --file=/dev/null')) return finish(all.copies[basename(command.at(-1))].tronquee ? 'could not read from input file: end of file' : '', all.copies[basename(command.at(-1))].tronquee ? 1 : 0);
  if (line.includes('pg_restore --list')) return finish(`; Archive\n217; 1259 16400 TABLE public ${all.copies[basename(command.at(-1))].etrangere ? 'autre' : 'cv_schema'} canevif_proprietaire`);
  if (line.includes('restaurer.sh') && all.restaurationRatee === 'avant') { all.enReprise = all.repriseLongue ?? 0; return finish('disque plein', 1); }
  if (line.includes('restaurer.sh')) { all.avant = all.base; all.base = structuredClone(all.copies[command.at(-1)]); all.numero = (all.numero ?? 16386) + 1000; if (all.restaurationRatee) return finish('lien coupé', 1); return finish('L’ancienne base : canevif_avant_20260101_000000\nFermés : sessions : 2.'); }
  if (line.includes('ALTER DATABASE canevif_avant_')) { all.base = all.avant; all.numero -= 1000; return finish(); }
  if (line.includes('count(*) FROM users')) return finish(all.comptes === undefined ? '2|5' : all.comptes, all.comptes === '' ? 1 : 0);
  if (line.includes('sum(writes)')) return finish(all.compteurMuet ? '' : String(all.base.ecrits.length));
  if (line.includes('DELETE FROM sessions')) { all.sessions = 0; return finish(); }
  if (line.includes('sha256sum')) return finish(`${createHash('sha256').update(JSON.stringify(all.copies[basename(command.at(-1))])).digest('hex')}  x`);
  if (line.includes(' rm -f ')) { delete all.copies[basename(command.at(-1))]; return finish(); }
  if (line.includes('manage-accounts.mjs administrator')) return finish(line.includes('--add') ? all.administre = command.at(-2) : all.administre ?? 'Personne');
  return finish(`compose ${command.join(' ')} : non prévu`, 1);
}

const old = all.ancien && [{ Image: 'sha256:ancienne', Mounts: [{ Destination: `/var/lib/${all.formerName}`, Type: 'volume', Name: 'canevif-donnees' }],
  Config: { Env: [`${all.formerName.toUpperCase()}_PUBLIC_ORIGIN=https://localhost:8443`, ...all.ancien.environnement] }, HostConfig: { Binds: [`canevif-donnees:/var/lib/${all.formerName}`, ...all.ancien.montages], ExtraHosts: null }, NetworkSettings: { Networks: { bridge: {} } } }];
const [verb] = args;
if (verb === 'compose') compose(args.slice(1));
else if (verb === 'version') finish('linux');
else if (verb === 'info') finish(all.moteur ?? 'moteur-un');
else if (verb === 'volume' && args[1] === 'inspect') finish(all.baseNee ?? new Date(Date.now() + 1000).toISOString());
else if (verb === 'load') { const name = `canevif:${readFileSync(args.at(-1), 'utf8')}`; all.images = [...new Set([...(all.images ?? []), name])]; all.effacees = (all.effacees ?? []).filter(one => one !== name); finish('Loaded image'); }
else if (verb === 'image' && args[1] === 'ls') finish((all.images ?? []).join('\n'));
else if (verb === 'image' && args[1] === 'rm') { all.images = all.images.filter(name => name !== args.at(-1)); finish(); }
else if (verb === 'image' && (all.effacees ?? []).includes(args.at(-1))) finish('No such image', 1);
else if (verb === 'create') finish('abc123');
else if (verb === 'cp') {
  // Le conteneur jetable de la clé des liens visiteurs, sur le seul volume de données.
  const [from, to] = args.slice(1);
  if (to.includes(':/cle/')) { all.volumes['canevif-data'] = [readFileSync(from, 'utf8')]; finish(); }
  else if (all.cleIllisible) finish('permission denied', 1);
  else if (all.volumes['canevif-data']?.length) { writeFileSync(to, all.volumes['canevif-data'][0]); finish(); }
  else finish('Error response from daemon: Could not find the file /cle/visitor-link-key in container', 1);
}
else if (verb === 'image') finish(line.includes('Labels') ? JSON.stringify({ 'org.opencontainers.image.revision': all.commits[args.at(-1)] }) : line.includes('Env') ? '["PATH=/bin"]' : 'sha256:connue');
else if (verb === 'volume') {
  const name = /canevif-app_([\w-]+)/u.exec(line)[1];
  if (args[1] === 'rm' && args[2] === 'canevif-app_postgres-data' && all.postgres) finish('volume is in use', 1); else
  if (args[1] === 'rm' && args[2] === 'canevif-app_postgres-data') { all.base = null; all.postgres = null; all.vierge = ''; finish(); } else
  if (args[1] === 'rm') { for (const one of args.slice(2)) delete all.volumes[one.replace('canevif-app_', '')]; finish(); } else
  if (args[1] === 'create') { all.volumes[name] = []; finish(); } else finish((name === 'postgres-data' ? all.base : all.volumes[name]) && !(line.includes('label=') && all.sansEtiquette === name) ? name : '');
} else if (verb === 'run' && line.includes('chown 1000:0')) { all.cleRendue = true; finish(); }
else if (verb === 'run' && args.at(-2) === 'true') finish(all.processeur ?? '', all.processeur ? 127 : 0);
else if (verb === 'run') {
  // La comparaison de deux volumes : ce que l’un a et que l’autre n’a pas.
  if (line.includes('/comparer.sh')) {
    const [from, to] = ['de', 'vers'].map(place => all.volumes[new RegExp(`canevif-app_(\\S+):/${place}:ro`, 'u').exec(line)[1]]);
    const missing = from.find(piece => !to.includes(piece));
    finish(missing ? `manque : ${missing}` : '', missing ? 1 : 0);
  } else {
  // La copie d’un volume : ce qui manque s’ajoute.
  const [from, to] = ['de:ro', 'vers'].map(place => all.volumes[new RegExp(`canevif-app_(\\S+):/${place}(?: |$)`, 'u').exec(line)[1]]);
  if (all.canevif?.sert) finish('Canevif tourne encore', 1);
  else { to.push(...from.filter(piece => !to.includes(piece))); finish(); }
  }
}
else if (verb === 'rm' && all.restes?.includes(args.at(-1))) { all.restes = all.restes.filter(id => !args.includes(id)); finish(); }
else if (verb === 'rm' && (args.at(-1) === 'abc123' || args.at(-1).startsWith('canevif-cle-'))) finish();
else if (verb === 'rm') { if (args.at(-1) === `canevif-app-${all.arrete}-1`) { all.arrete = ''; finish(); } else finish('conteneur inconnu ou en marche', 1); }
else if (verb === 'ps') {
  // cmd.exe retire « ^ » d’un argument sans guillemets.
  const volume = /volume=canevif-app_(\S+)/u.exec(line)?.[1];
  if (line.includes('canevif-cle-')) finish((all.restes ?? []).join('\n'));
  else if (line.includes('publish=')) finish(all.tientPort ?? '');
  else if (volume === 'postgres-data') finish(all.postgres ? 'abc123' : '');
  else if (volume) finish(all.tient === volume || (all.arrete && volume.startsWith(all.arrete)) ? 'abc123' : '');
  else {
  const names = [...line.matchAll(/name=\^?\/\?(\S+?)\$/gu)].map(found => found[1]), every = args[1] === '-aq';
  const served = all.canevif && (every || all.canevif.sert);
  const there = { canevif: all.ancien && (every || all.ancien.sert), 'canevif-app-postgres-1': all.postgres, [`canevif-app-${all.canevif?.service}-1`]: served && !(line.includes('health=healthy') && all.muet), [`canevif-app-${all.arrete || '-'}-1`]: every };
  // Plusieurs noms : l’un ou l’autre suffit, comme avec le vrai docker.
  finish(names.some(name => there[name]) ? 'abc123' : '');
  }
} else if (verb === 'inspect') {
  if (args.at(-1) === 'canevif-app-postgres-1') finish(JSON.stringify({ 'com.docker.compose.project.working_dir': all.postgres.dossier }));
  else if (line.includes('.Mounts')) finish(['data', 'cles'].map(piece => `canevif-app_${all.canevif.service}-${piece}`).join('\n'));
  else if (line.includes('PortBindings')) finish('{"4173/tcp":[{"HostIp":"127.0.0.1","HostPort":"8443"}]}');
  else if (line.includes('range')) finish(old[0].Config.Env.join('\n'));
  else if (line.includes('json .Config.Env')) finish(JSON.stringify(old[0].Config.Env));
  else finish(JSON.stringify(old));
} else if (verb === 'stop' && args.at(-1).startsWith('canevif-app-')) { all.canevif.sert = false; finish(); }
else if (verb === 'start' || verb === 'stop') { all.ancien.sert = verb === 'start'; finish(); }
else if (verb === 'exec') finish();
else finish(`docker ${line} : non prévu`, 1);

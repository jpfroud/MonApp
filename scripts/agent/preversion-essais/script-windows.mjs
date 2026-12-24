// Éprouve canevif.ps1 dans un vrai PowerShell 7 sous Linux relié au Docker de la machine. Ne dit rien de Windows ni de Docker Desktop.
//   node scripts/agent/preversion-essais/script-windows.mjs <dossier des quatre fichiers> <neuf|pannes|coupures|retours> [ancienne image…]
// « neuf » : installation neuve, puis mise à jour et retour pour chaque ancienne image. « pannes » : chaque commande docker qui change
// quelque chose échoue une fois. « coupures » : PowerShell est tué à ces mêmes commandes, puis le script est relancé.
// « retours » : chaque commande docker de « -Retour » échoue une fois ; la version en place doit servir de nouveau, puis le retour aboutir.
// « avec-caddy:<image> » désigne cette ancienne image derrière le Caddy séparé des essais précédents.
// DEBUT et FIN limitent les pannes et les coupures jouées à ces rangs, pour répartir les essais entre plusieurs passes.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { call, docker, note, remove, sticky } from './banc.mjs';

const [files, mode, ...olders] = process.argv.slice(2);
if (!files || !['neuf', 'pannes', 'coupures', 'retours'].includes(mode)) throw new Error('Usage : script-windows.mjs <dossier> <neuf|pannes|coupures|retours> [ancienne image…]');
const containers = () => docker('ps', '-a', '--filter', 'name=^/?canevif', '--format', '{{.Names}} {{.Image}} {{.State}}').split('\n').filter(Boolean).sort();
const volumes = ['canevif-donnees', 'canevif-https'];
if (containers().length || volumes.some(name => docker('volume', 'ls', '-q', '--filter', `name=^${name}$`))) throw new Error('Un Canevif existe déjà sur cette machine : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-1200)}`); if (!right) process.exitCode = 1; };

const work = mkdtempSync(join(tmpdir(), 'canevif-script-'));
execFileSync('unzip', ['-q', join(files, readdirSync(files).find(name => name.endsWith('.zip'))), '-d', work]);
execFileSync('cp', [execFileSync('which', ['docker'], { encoding: 'utf8' }).trim(), join(work, 'docker-vrai')]);
const commit = /\$image = '(canevif:recette-\w+)'/u.exec(readFileSync(join(work, 'canevif.ps1'), 'utf8'))[1];
/** Passe tout au vrai docker, en comptant les commandes qui changent quelque chose. PANNE en fait échouer une ; COUPURE tue PowerShell juste après,
 * COUPURE_SUR le fait après la commande qui se termine ainsi. AVERTI ajoute un avertissement de docker à chaque commande. */
writeFileSync(join(work, 'docker'), `#!/bin/bash
vrai=${work}/docker-vrai
[ -z "$AVERTI" ] || echo 'WARNING: avertissement inventé' >&2
case "$1" in load|run|create|cp|rename|stop|start|rm|tag|pull) ;; volume|network) [ "$2" = create ] || exec $vrai "$@" ;; *) exec $vrai "$@" ;; esac
rang=$(( $(cat ${work}/rang 2>/dev/null || echo 0) + 1 )); echo $rang > ${work}/rang
echo "$rang $*" >> ${work}/journal
[ "$rang" != "$PANNE" ] || { echo "panne d'essai" >&2; exit 1; }
# L'image est déjà chargée : ne pas relire 90 Mo à chaque essai.
if [ "$1" = load ] && [ -n "$DEJA" ]; then code=0; else $vrai "$@"; code=$?; fi
[ "$rang" != "$COUPURE" ] || kill -9 $PPID
[ -z "$COUPURE_SUR" ] || [ "\${*: -\${#COUPURE_SUR}}" != "$COUPURE_SUR" ] || kill -9 $PPID
exit $code
`);
chmodSync(join(work, 'docker'), 0o755);
function play(args, env = {}, input = '') {
  rmSync(join(work, 'rang'), { force: true });
  rmSync(join(work, 'journal'), { force: true });
  const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '-i', '--init', '--network', 'host', '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${work}:${work}`, '-w', work,
    ...Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]), '-e', `PATH=${work}:/usr/bin:/bin`, 'mcr.microsoft.com/powershell:latest',
    'pwsh', '-NoProfile', '-File', join(work, 'canevif.ps1'), ...args], { encoding: 'utf8', input });
  return { status, text: stdout + stderr };
}

const secure = 'https://localhost:8443';
const ready = async base => { for (let tries = 0; tries < 120; tries += 1) { try { if ((await call(base, 'GET', '/api/ready')).status === 200) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
const cookies = answered => answered.cookies.map(line => line.split(';')[0]).join('; ');
async function person(base, name) {
  const account = { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const made = await call(base, 'POST', '/api/auth/register', { body: account });
  if (made.status !== 201) throw new Error(`Compte refusé : ${made.status} ${JSON.stringify(made.body)}`);
  return { ...account, id: made.body.user.id, headers: { 'X-MonApp-Account': made.body.user.id, Cookie: cookies(made) } };
}
/** Le cookie d'une adresse HTTP ne vaut pas en HTTPS : la personne se reconnecte, comme dans son navigateur. */
async function signIn(base, who) {
  const answered = await call(base, 'POST', '/api/auth/login', { body: { email: who.email, password: who.password } });
  return { ...who, headers: { 'X-MonApp-Account': who.id, Cookie: cookies(answered) } };
}
async function makeBoard(base, who) {
  const made = await call(base, 'POST', '/api/boards/import', { headers: who.headers, body: { name: 'Gardé', objects: [sticky('Toujours là', 0, 0)] } });
  return made.body.board.id;
}
const read = async (base, who, id) => JSON.stringify((await call(base, 'GET', `/api/boards/${id}`, { headers: who.headers })).body?.objects);
const administers = async (base, who) => (await call(base, 'GET', '/api/auth/me', { headers: who.headers })).body?.applicationAdministrator === true;
const plain = 'http://localhost:4173';
const caddy = 'caddy:2-alpine';
const alone = image => docker('run', '-d', '--name', 'canevif', '--restart', 'unless-stopped', '-p', '127.0.0.1:4173:4173', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_SECURE_COOKIES=0',
  '-e', 'MONAPP_AI_BASE_URL=http://host.docker.internal:11434/v1', '-e', 'MONAPP_AI_MODEL=essai', '-e', 'MONAPP_AI_PLAIN_HTTP_HOSTS=host.docker.internal', '-e', 'MONAPP_AI_KEY_FILE=/run/secrets/canevif-ai-key',
  '-v', `${work}/cle-ia.txt:/run/secrets/canevif-ai-key:ro`, '--add-host', 'host.docker.internal:host-gateway', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', image);
/** Le bloc HTTPS donné avant ce script, à l’identique : migration, réseau, Canevif sans port, Caddy devant. */
function behindCaddy(image) {
  docker('volume', 'create', 'canevif-donnees');
  docker('run', '-d', '--name', 'canevif', '-v', 'canevif-donnees:/var/lib/monapp', image);
  for (let tries = 0; tries < 60; tries += 1) { try { docker('exec', 'canevif', 'node', 'scripts/container-healthcheck.mjs'); break; } catch { execFileSync('sleep', ['0.5']); } }
  docker('stop', 'canevif');
  docker('run', '--rm', '-v', 'canevif-donnees:/var/lib/monapp', image, 'node', 'scripts/migrate-workspace-administration.mjs', '--db', '/var/lib/monapp/monapp.sqlite', '--backup', '/var/lib/monapp/avant-administration-20261224-120000.sqlite', '--legacy-drained', '--rollback-ready', '--application');
  docker('rm', 'canevif');
  docker('network', 'create', 'canevif-reseau');
  docker('run', '-d', '--name', 'canevif', '--restart', 'unless-stopped', '--network', 'canevif-reseau', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_SECURE_COOKIES=1', '-e', 'MONAPP_PUBLIC_ORIGIN=https://localhost:8443',
    '-e', 'MONAPP_VISITOR_LINKS=1', '-e', 'MONAPP_VISITOR_CONTRIBUTION=1', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', image);
  front();
}
const front = () => docker('run', '-d', '--name', 'canevif-https', '--restart', 'unless-stopped', '--network', 'canevif-reseau', '-p', '127.0.0.1:8443:8443', '-v', 'canevif-https:/data', caddy, 'caddy', 'reverse-proxy', '--from', 'https://localhost:8443', '--to', 'canevif:4173');
/** « avec-caddy:… » : l’image, son adresse et le nombre de conteneurs une fois la nouvelle version en place. */
function setup(name) {
  const fronted = name.startsWith('avec-caddy:'), image = name.replace('avec-caddy:', '');
  return { image, fronted, base: fronted ? secure : plain, kept: fronted ? 3 : 2, start: () => fronted ? behindCaddy(image) : alone(image) };
}
const serves = image => docker('inspect', '--format', '{{.Config.Image}}', 'canevif') === image;
function clean() {
  for (const line of containers()) remove('rm', '--force', line.split(' ')[0]);
  for (const name of volumes) remove('volume', 'rm', name);
  remove('network', 'rm', 'canevif-reseau');
}
// Les copies « avant-… » que la personne a gardées elle-même restent : seules celles du script doivent partir.
const inVolume = () => docker('run', '--rm', '--network', 'none', '-v', 'canevif-donnees:/d', '--entrypoint', 'node', commit, '-p', "require('node:fs').readdirSync('/d').filter(n=>/sqlite$/.test(n)&&!n.startsWith('avant-')).join()");
const copies = () => readdirSync(work).filter(name => name.endsWith('.sqlite'));

try {
  writeFileSync(join(work, 'cle-ia.txt'), randomUUID());
  chmodSync(join(work, 'cle-ia.txt'), 0o644);
  if (olders.some(name => name.startsWith('avec-caddy:'))) docker('image', 'inspect', caddy);
  if (mode === 'neuf') {
    const fresh = play(['-Adresse', 'personne@example.test']);
    check('neuf : installé, personne de désigné sans compte', fresh.status === 2 && fresh.text.includes('est prêt'), fresh.text);
    check('neuf : prêt en HTTPS', await ready(secure));
    check('neuf : l’adresse HTTP est fermée', await fetch(`${plain}/api/ready`).then(() => false, () => true));
    check('neuf : 8443 sur ce PC seulement', docker('port', 'canevif') === '4173/tcp -> 127.0.0.1:8443', docker('port', 'canevif'));
    check('neuf : un seul conteneur, rien d’autre', containers().length === 1 && !docker('volume', 'ls', '-q', '--filter', 'name=^canevif-https$'), containers());
    const keyFile = docker('run', '--rm', '--network', 'none', '-v', 'canevif-donnees:/d', '--entrypoint', 'node', commit, '-p', "const s=require('node:fs').statSync('/d/monapp.sqlite.https.pem');(s.mode&0o777).toString(8)+' '+s.uid");
    check('neuf : clé lisible du seul compte de Canevif, absente des journaux', keyFile === '600 1000' && !docker('logs', 'canevif').includes('PRIVATE'), keyFile);
    const owner = await person(secure, 'Camille Martin');
    const other = await person(secure, 'Autre Personne');
    check('neuf : personne n’administre', !await administers(secure, owner));
    const named = play(['-Administrer', '-Adresse', owner.email]);
    check('désignation', named.status === 0 && await administers(secure, owner) && !await administers(secure, other), named.text);
    const id = await makeBoard(secure, owner);
    const link = await call(secure, 'POST', `/api/boards/${id}/visitor-link`, { headers: owner.headers, body: { durationHours: 24, role: 'contribute' } });
    check('lien visiteur qui permet d’écrire', link.status === 201, JSON.stringify(link));
    const again = play([], { DEJA: 1 });
    check('relancé : même tableau, sans redemander qui administre', again.status === 0 && again.text.includes('déjà confiée') && await read(secure, owner, id) !== undefined, again.text);
    const network = play(['-Reseau', 'pc-essai'], { DEJA: 1 });
    check('ouvert au réseau', network.status === 0 && docker('port', 'canevif').includes('0.0.0.0:8443'), network.text);
    const kept = play([], { DEJA: 1 });
    check('mise à jour : l’adresse du réseau est gardée', kept.status === 0 && kept.text.includes('https://pc-essai:8443'), kept.text);
    const shut = play(['-Inscription', 'fermee'], { DEJA: 1 });
    const pc = await call(secure, 'GET', '/api/auth/oidc/config', { host: 'pc-essai', headers: { Host: 'pc-essai:8443', Origin: 'https://pc-essai:8443' } });
    check('inscription fermée, adresse du réseau gardée', shut.status === 0 && pc.body?.registration === false, `${shut.text}\n${JSON.stringify(pc)}`);
    const partial = play(['-IaModele', 'essai'], { DEJA: 1 });
    check('IA incomplète : refusée avant de toucher à quoi que ce soit', partial.status === 1 && !partial.text.includes('Arrêt de la version'), partial.text);
    const settings = () => docker('inspect', '--format', '{{json .Config.Env}}{{json .HostConfig.Binds}}{{json .HostConfig.ExtraHosts}}', 'canevif');
    const clever = play(['-IaAdresse', 'http://host.docker.internal:11434/v1', '-IaModele', 'modele-essai', '-IaCle', 'cle-ia.txt'], { DEJA: 1 });
    check('IA branchée, inscription toujours fermée', clever.status === 0 && ['MONAPP_AI_MODEL=modele-essai', '/run/secrets/canevif-ai-key:ro', 'host.docker.internal:host-gateway', 'MONAPP_PASSWORD_REGISTRATION=0'].every(part => settings().includes(part)), `${clever.text}\n${settings()}`);
    const plainAgain = play(['-SansIa', '-Inscription', 'ouverte'], { DEJA: 1 });
    check('IA retirée, inscription rouverte', plainAgain.status === 0 && !settings().includes('MONAPP_AI_BASE_URL') && !settings().includes('canevif-ai-key') && settings().includes('MONAPP_PASSWORD_REGISTRATION=1'), `${plainAgain.text}\n${settings()}`);
    const closed = play(['-Reseau', 'localhost'], { DEJA: 1 });
    check('refermé', closed.status === 0 && docker('port', 'canevif') === '4173/tcp -> 127.0.0.1:8443', closed.text);
    // Un retour ne rouvre rien sans le dire.
    clean();
    play(['-Reseau', 'pc-essai'], { DEJA: 1 });
    play(['-Inscription', 'fermee'], { DEJA: 1 });
    const silent = play(['-Retour'], { DEJA: 1 });
    check('retour qui rouvrirait l’inscription : refusé', silent.status === 1 && silent.text.includes('-Rouvrir') && settings().includes('MONAPP_PASSWORD_REGISTRATION=0'), silent.text);
    play(['-Reseau', 'localhost'], { DEJA: 1 });
    const wide = play(['-Retour'], { DEJA: 1 });
    check('retour qui rouvrirait au réseau : refusé', wide.status === 1 && wide.text.includes('-Rouvrir') && docker('port', 'canevif') === '4173/tcp -> 127.0.0.1:8443', wide.text);
    const accepted = play(['-Retour', '-Rouvrir'], { DEJA: 1 });
    check('retour accepté', accepted.status === 0 && docker('port', 'canevif').includes('0.0.0.0:8443'), accepted.text);
    // Un conteneur du même nom qui n'est pas le Caddy de Canevif ne se retire pas.
    const served = containers().join();
    docker('create', '--name', 'canevif-https', caddy, 'caddy', 'version');
    const foreign = play([], { DEJA: 1 });
    check('autre conteneur nommé canevif-https : refusé, rien n’a bougé', foreign.status === 1 && foreign.text.includes('pas celui que Canevif utilisait') && containers().filter(line => !line.startsWith('canevif-https ')).join() === served && containers().length === served.split(',').length + 1, foreign.text);
    remove('rm', 'canevif-https');
    // Le même refus avant un retour.
    docker('create', '--name', 'canevif-https', caddy, 'caddy', 'version');
    const foreignBack = play(['-Retour', '-Rouvrir'], { DEJA: 1 });
    check('le même avant un retour : refusé, rien n’a bougé', foreignBack.status === 1 && containers().length === served.split(',').length + 1 && docker('inspect', '--format', '{{.State.Status}}', 'canevif') === 'running', foreignBack.text);
    remove('rm', 'canevif-https');
    clean();
    docker('run', '-d', '--name', 'canevif', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_VISITOR_LINKS=0', commit);
    const chosen = play([], { DEJA: 1 });
    check('liens visiteurs fermés par l’exploitant : ils le restent', chosen.status === 0 && settings().includes('MONAPP_VISITOR_LINKS=0'), chosen.text);
    clean();
    for (const older of olders) {
      const { image, fronted, base, kept, start } = setup(older);
      start();
      check(`${older} : prête`, await ready(base));
      const who = await person(base, 'Camille Martin');
      const board = await makeBoard(base, who);
      const before = await read(base, who, board);
      if (fronted) {
        // Bloc collé deux fois : les conteneurs existent déjà, docker refuse les noms et rien ne change.
        try { front(); } catch { /* Attendu. */ }
        check(`${older} : personne n’administre encore`, !await administers(base, who));
      }
      const updated = play(['-Adresse', who.email], { DEJA: 1, AVERTI: 1 });
      check(`${older} : mise à jour`, updated.status === 0, updated.text);
      const signed = await signIn(secure, who);
      check(`${older} : tableau identique`, before && await read(secure, signed, board) === before);
      check(`${older} : administration générale`, await administers(secure, signed));
      const settings = docker('inspect', '--format', '{{json .Config.Env}}{{json .HostConfig.Binds}}{{json .HostConfig.ExtraHosts}}', 'canevif');
      if (!fronted) check(`${older} : IA gardée`, ['MONAPP_AI_MODEL=essai', 'cle-ia.txt:/run/secrets/canevif-ai-key:ro', 'host.docker.internal'].every(part => settings.includes(part)), settings);
      if (fronted) {
        check(`${older} : session gardée, même adresse`, await read(secure, who, board) === before);
        check(`${older} : ancien volume gardé et annoncé`, updated.text.includes('« canevif-https »') && docker('volume', 'ls', '-q', '--filter', 'name=^canevif-https$') === 'canevif-https', updated.text);
      }
      check(`${older} : conteneurs`, containers().length === kept, containers().join('\n'));
      check(`${older} : une copie sur le PC, une seule base dans le volume`, copies().length > 0 && inVolume() === 'monapp.sqlite', inVolume());
      const back = play(['-Retour'], { DEJA: 1 });
      check(`${older} : retour`, back.status === 0 && await ready(base) && serves(image), back.text);
      check(`${older} : tableau identique au retour`, await read(base, await signIn(base, who), board) === before);
      const forth = play(['-Retour'], { DEJA: 1 });
      check(`${older} : et de nouveau la nouvelle`, forth.status === 0 && await ready(secure) && await read(secure, await signIn(secure, who), board) === before, forth.text);
      if (fronted) {
        // Revenue à l’ancienne, la personne relance une mise à jour, coupée entre les deux renommages, puis demande un retour.
        play(['-Retour'], { DEJA: 1 });
        const cut = play([], { DEJA: 1, COUPURE_SUR: 'rename canevif-https canevif-https-remplace' });
        const refused = play(['-Retour'], { DEJA: 1 });
        check(`${older} : retour refusé après une mise à jour coupée`, cut.status !== 0 && containers().some(line => line.startsWith('canevif-https-remplace ')) && refused.status === 1 && refused.text.includes('interrompue'), `${cut.text}\n${refused.text}\n${containers().join('\n')}`);
        const again = play([], { DEJA: 1 });
        check(`${older} : relancée, elle aboutit`, again.status === 0 && await ready(secure) && containers().length === kept, again.text);
        const last = play(['-Retour'], { DEJA: 1 });
        check(`${older} : et l’ancienne répond encore`, last.status === 0 && serves(image) && await ready(base) && await read(base, await signIn(base, who), board) === before, last.text);
      }
      clean();
      for (const name of copies()) rmSync(join(work, name));
    }
  } else if (mode === 'retours') {
    const { image, base, kept: count, start } = setup(olders[0]);
    start();
    await ready(base);
    const who = await person(base, 'Camille Martin');
    const board = await makeBoard(base, who);
    const before = await read(base, who, board);
    check('mise à jour', play(['-Adresse', who.email], { DEJA: 1 }).status === 0);
    const line = () => containers().join();
    const steps = () => readFileSync(join(work, 'journal'), 'utf8').trim().split('\n');
    const newer = { image: commit, base: secure, name: 'la nouvelle' };
    const former = { image, base, name: 'celle d’avant' };
    const seen = () => `${line().replaceAll(',', '\n')}\n${inVolume()}`;
    const shows = async side => serves(side.image) && await ready(side.base) && await read(side.base, await signIn(side.base, who), board) === before && containers().length === count && inVolume() === 'monapp.sqlite';
    /** Ramène à la version de départ, quoi qu’un essai ait laissé. */
    const settle = async from => { for (let tries = 0; tries < 3 && !(serves(from.image) && line() === from.line); tries += 1) play(['-Retour'], { DEJA: 1 }); return line() === from.line && await shows(from); };
    for (const [from, to] of [[newer, former], [former, newer]]) {
      const way = `retour vers ${to.name}`;
      if (from === former) play(['-Retour'], { DEJA: 1 });
      from.line = line();
      const clear = play(['-Retour'], { DEJA: 1 });
      const all = steps();
      check(`${way} sans panne, ${all.length} commandes`, clear.status === 0 && await shows(to), `${clear.text}\n${seen()}`);
      check('  … puis dans l’autre sens', await settle(from), seen());
      for (let rank = 1; rank <= all.length; rank += 1) {
        const step = all[rank - 1].slice(0, 90);
        const broken = play(['-Retour'], { DEJA: 1, PANNE: rank });
        if (broken.status === 1 && serves(to.image)) {
          // L'autre version sert déjà : la même commande finit le rangement.
          const finished = play(['-Retour'], { DEJA: 1 });
          check(`${way}, panne ${step} → elle sert, puis tout est rangé`, finished.status === 0 && await shows(to), `${broken.text}\n${finished.text}\n${seen()}`);
        } else check(`${way}, panne ${step} → la version en place sert`, broken.status === 1 && line() === from.line && await shows(from), `${broken.text}\n${seen()}`);
        if (!await settle(from)) { check('  … remise en place', false, seen()); break; }
        const cut = play(['-Retour'], { DEJA: 1, COUPURE: rank });
        const resumed = play(['-Retour'], { DEJA: 1 });
        // Coupé après la dernière commande, le retour est complet : la même commande ramène alors à la version de départ.
        check(`${way}, coupure ${step} → relancé`, cut.status !== 0 && resumed.status === 0 && await shows(rank === all.length ? from : to), `${cut.status} ${resumed.text}\n${seen()}`);
        if (!await settle(from)) { check('  … remise en place', false, seen()); break; }
      }
      // La version demandée ne démarre pas, puis PowerShell est tué pendant l'annulation.
      const start = all.findIndex(step => / start canevif$/u.test(step)) + 1;
      for (let rank = start + 1; ; rank += 1) {
        const cut = play(['-Retour'], { DEJA: 1, PANNE: start, COUPURE: rank });
        const undone = steps();
        const complete = undone.length < rank;
        if (complete) { check(`${way}, annulation jouée en entier`, line() === from.line && await shows(from), `${cut.text}\n${seen()}`); break; }
        const resumed = play(['-Retour'], { DEJA: 1 });
        check(`${way}, annulation coupée à ${undone.at(-1).slice(0, 90)} → relancé`, cut.status !== 0 && resumed.status === 0 && await shows(to), `${resumed.text}\n${seen()}`);
        if (!await settle(from)) { check('  … remise en place', false, seen()); break; }
      }
      await settle(from);
    }
  } else {
    const { image, base, kept: count, start } = setup(olders[0]);
    start();
    await ready(base);
    const who = await person(base, 'Camille Martin');
    const board = await makeBoard(base, who);
    const before = await read(base, who, board);
    const initial = containers().join();
    const first = play(['-Adresse', who.email]);
    const steps = readFileSync(join(work, 'journal'), 'utf8').trim().split('\n');
    check(`mise à jour sans panne, ${steps.length} commandes`, first.status === 0, first.text);
    clean();
    let last = steps.length;
    for (let rank = Number(process.env.DEBUT ?? 1); rank <= Math.min(last, Number(process.env.FIN ?? last)); rank += 1) {
      const step = steps[rank - 1].slice(0, 90);
      start();
      await ready(base);
      const person1 = await person(base, 'Camille Martin');
      const kept = await makeBoard(base, person1);
      const wanted = await read(base, person1, kept);
      const broken = play(['-Adresse', person1.email], { DEJA: 1, [mode === 'pannes' ? 'PANNE' : 'COUPURE']: rank });
      if (mode === 'pannes') {
        const old = serves(image);
        if (old) check(`panne ${step} → ancienne version, telle quelle`, broken.status === 1 && await ready(base) && await read(base, person1, kept) === wanted && containers().join() === initial && inVolume() === 'monapp.sqlite', `${broken.text}\n${containers().join('\n')}\n${inVolume()}`);
        // Passé le point de réussite, l'installation est finie : la nouvelle version sert.
        else check(`panne ${step} → la nouvelle version sert`, await ready(secure) && await read(secure, await signIn(secure, person1), kept) === wanted, broken.text);
      } else {
        // Une version déjà servie a pu l'être des jours : ce qui y a été écrit doit survivre à la reprise.
        const late = containers().some(line => line === `canevif ${commit} running`) && await ready(secure) ? await makeBoard(secure, await signIn(secure, person1)) : null;
        const resumed = play(['-Adresse', person1.email], { DEJA: 1 });
        if (late) check('  … travail fait après la coupure gardé', (await read(secure, await signIn(secure, person1), late))?.includes('Toujours là'));
        check(`coupure ${step} → relancé`, broken.status !== 0 || rank === last, broken.text);
        check('  … nouvelle version, données identiques', resumed.status === 0 && await ready(secure) && await read(secure, await signIn(secure, person1), kept) === wanted && inVolume() === 'monapp.sqlite', `${resumed.text}\n${containers().join('\n')}\n${inVolume()}`);
      }
      clean();
      for (const name of copies()) rmSync(join(work, name));
    }
  }
} finally {
  clean();
  rmSync(work, { recursive: true, force: true });
}

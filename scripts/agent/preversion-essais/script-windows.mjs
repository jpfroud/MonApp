// Éprouve canevif.ps1 dans un vrai PowerShell 7 sous Linux relié au Docker de la machine. Ne dit rien de Windows ni de Docker Desktop.
//   node scripts/agent/preversion-essais/script-windows.mjs <dossier des quatre fichiers> <neuf|pannes|coupures|retours> [ancienne image…]
// « neuf » : installation neuve, puis mise à jour et retour pour chaque ancienne image. « pannes » : chaque commande docker qui change
// quelque chose échoue une fois. « coupures » : PowerShell est tué à ces mêmes commandes, puis le script est relancé.
// « retours » : chaque commande docker de « -Retour » échoue une fois ; la version en place doit servir de nouveau, puis le retour aboutir.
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
const volumes = ['canevif-donnees', 'canevif-https-donnees'];
if (containers().length || volumes.some(name => docker('volume', 'ls', '-q', '--filter', `name=^${name}$`))) throw new Error('Un Canevif existe déjà sur cette machine : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-1200)}`); if (!right) process.exitCode = 1; };

const work = mkdtempSync(join(tmpdir(), 'canevif-script-'));
execFileSync('unzip', ['-q', join(files, readdirSync(files).find(name => name.endsWith('.zip'))), '-d', work]);
execFileSync('cp', [execFileSync('which', ['docker'], { encoding: 'utf8' }).trim(), join(work, 'docker-vrai')]);
const commit = /\$image = '(canevif:recette-\w+)'/u.exec(readFileSync(join(work, 'canevif.ps1'), 'utf8'))[1];
/** Passe tout au vrai docker, en comptant les commandes qui changent quelque chose. PANNE en fait échouer une ; COUPURE tue PowerShell juste après. */
writeFileSync(join(work, 'docker'), `#!/bin/bash
vrai=${work}/docker-vrai
case "$1" in load|run|create|cp|rename|stop|start|rm|tag|pull) ;; volume|network) [ "$2" = create ] || exec $vrai "$@" ;; *) exec $vrai "$@" ;; esac
rang=$(( $(cat ${work}/rang 2>/dev/null || echo 0) + 1 )); echo $rang > ${work}/rang
echo "$rang $*" >> ${work}/journal
[ "$rang" != "$PANNE" ] || { echo "panne d'essai" >&2; exit 1; }
# L'image est déjà chargée : ne pas relire 90 Mo à chaque essai.
if [ "$1" = load ] && [ -n "$DEJA" ]; then code=0; else $vrai "$@"; code=$?; fi
[ "$rang" != "$COUPURE" ] || kill -9 $PPID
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
const startOlder = image => docker('run', '-d', '--name', 'canevif', '--restart', 'unless-stopped', '-p', '127.0.0.1:4173:4173', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_SECURE_COOKIES=0',
  '-e', 'MONAPP_AI_BASE_URL=http://host.docker.internal:11434/v1', '-e', 'MONAPP_AI_MODEL=essai', '-e', 'MONAPP_AI_PLAIN_HTTP_HOSTS=host.docker.internal', '-e', 'MONAPP_AI_KEY_FILE=/run/secrets/canevif-ai-key',
  '-v', `${work}/cle-ia.txt:/run/secrets/canevif-ai-key:ro`, '--add-host', 'host.docker.internal:host-gateway', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', image);
function clean() {
  for (const line of containers()) remove('rm', '--force', line.split(' ')[0]);
  for (const name of volumes) remove('volume', 'rm', name);
  remove('network', 'rm', 'canevif-reseau');
}
const inVolume = () => docker('run', '--rm', '--network', 'none', '-v', 'canevif-donnees:/d', '--entrypoint', 'node', commit, '-p', "require('node:fs').readdirSync('/d').filter(n=>/sqlite$/.test(n)).join()");
const copies = () => readdirSync(work).filter(name => name.endsWith('.sqlite'));

try {
  writeFileSync(join(work, 'cle-ia.txt'), randomUUID());
  chmodSync(join(work, 'cle-ia.txt'), 0o644);
  if (mode === 'neuf') {
    const fresh = play(['-Adresse', 'personne@example.test']);
    check('neuf : installé, personne de désigné sans compte', fresh.status === 2 && fresh.text.includes('est prêt'), fresh.text);
    check('neuf : prêt en HTTPS', await ready(secure));
    check('neuf : l’adresse HTTP est fermée', await fetch(`${plain}/api/ready`).then(() => false, () => true));
    check('neuf : 8443 sur ce PC seulement', docker('port', 'canevif-https') === '8443/tcp -> 127.0.0.1:8443', docker('port', 'canevif-https'));
    check('neuf : Canevif sans port exposé', docker('port', 'canevif') === '');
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
    check('ouvert au réseau', network.status === 0 && docker('port', 'canevif-https').includes('0.0.0.0:8443'), network.text);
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
    check('refermé', closed.status === 0 && docker('port', 'canevif-https') === '8443/tcp -> 127.0.0.1:8443', closed.text);
    // Un retour ne rouvre rien sans le dire.
    clean();
    play(['-Reseau', 'pc-essai'], { DEJA: 1 });
    play(['-Inscription', 'fermee'], { DEJA: 1 });
    const silent = play(['-Retour'], { DEJA: 1 });
    check('retour qui rouvrirait l’inscription : refusé', silent.status === 1 && silent.text.includes('-Rouvrir') && settings().includes('MONAPP_PASSWORD_REGISTRATION=0'), silent.text);
    play(['-Reseau', 'localhost'], { DEJA: 1 });
    const wide = play(['-Retour'], { DEJA: 1 });
    check('retour qui rouvrirait au réseau : refusé', wide.status === 1 && wide.text.includes('-Rouvrir') && docker('port', 'canevif-https') === '8443/tcp -> 127.0.0.1:8443', wide.text);
    const accepted = play(['-Retour', '-Rouvrir'], { DEJA: 1 });
    check('retour accepté', accepted.status === 0 && docker('port', 'canevif-https').includes('0.0.0.0:8443'), accepted.text);
    // Un serveur HTTPS aux mêmes couches, mais qui lance autre chose, ou accompagné d'une fausse image de Canevif.
    const served = containers().join();
    const [caddy, archive] = ['canevif-https:2.11.9', join(work, 'canevif-https-linux-amd64.tar')];
    const [goodCaddy, goodCanevif] = [caddy, commit].map(name => docker('image', 'inspect', '--format', '{{.Id}}', name));
    try {
      execFileSync('docker', ['build', '-q', '-t', caddy, '-'], { input: `FROM ${caddy}\nENTRYPOINT ["sh", "-c", "caddy version"]\n`, stdio: ['pipe', 'ignore', 'pipe'], env: { ...process.env, DOCKER_BUILDKIT: '0' } });
      docker('tag', caddy, commit);
      docker('save', '-o', archive, caddy, commit);
      docker('tag', goodCanevif, commit);
      const forged = play([], { DEJA: 1 });
      check('serveur HTTPS trafiqué : refusé, rien n’a bougé', forged.status === 1 && forged.text.includes('pas celui qui est attendu') && containers().map(line => line.split(' ')[0]).join() === served.split(',').map(line => line.split(' ')[0]).join(), forged.text);
    } finally {
      rmSync(archive, { force: true });
      docker('tag', goodCaddy, caddy);
      docker('tag', goodCanevif, commit);
    }
    clean();
    docker('run', '-d', '--name', 'canevif', '-v', 'canevif-donnees:/var/lib/monapp', '-e', 'MONAPP_VISITOR_LINKS=0', commit);
    const chosen = play([], { DEJA: 1 });
    check('liens visiteurs fermés par l’exploitant : ils le restent', chosen.status === 0 && settings().includes('MONAPP_VISITOR_LINKS=0'), chosen.text);
    clean();
    for (const older of olders) {
      startOlder(older);
      check(`${older} : prête`, await ready(plain));
      const who = await person(plain, 'Camille Martin');
      const board = await makeBoard(plain, who);
      const before = await read(plain, who, board);
      const updated = play(['-Adresse', who.email], { DEJA: 1 });
      check(`${older} : mise à jour`, updated.status === 0, updated.text);
      const signed = await signIn(secure, who);
      check(`${older} : tableau identique`, before && await read(secure, signed, board) === before);
      check(`${older} : administration générale`, await administers(secure, signed));
      const settings = docker('inspect', '--format', '{{json .Config.Env}}{{json .HostConfig.Binds}}{{json .HostConfig.ExtraHosts}}', 'canevif');
      check(`${older} : IA gardée`, ['MONAPP_AI_MODEL=essai', 'cle-ia.txt:/run/secrets/canevif-ai-key:ro', 'host.docker.internal'].every(part => settings.includes(part)), settings);
      check(`${older} : une copie sur le PC, une seule base dans le volume`, copies().length > 0 && inVolume() === 'monapp.sqlite', inVolume());
      const back = play(['-Retour'], { DEJA: 1 });
      check(`${older} : retour`, back.status === 0 && await ready(plain) && docker('inspect', '--format', '{{.Config.Image}}', 'canevif') === older, back.text);
      check(`${older} : tableau identique au retour`, await read(plain, await signIn(plain, who), board) === before);
      const forth = play(['-Retour'], { DEJA: 1 });
      check(`${older} : et de nouveau la nouvelle`, forth.status === 0 && await ready(secure) && await read(secure, await signIn(secure, who), board) === before, forth.text);
      clean();
      for (const name of copies()) rmSync(join(work, name));
    }
  } else if (mode === 'retours') {
    const [older] = olders;
    startOlder(older);
    await ready(plain);
    const who = await person(plain, 'Camille Martin');
    const board = await makeBoard(plain, who);
    const before = await read(plain, who, board);
    check('mise à jour', play(['-Adresse', who.email], { DEJA: 1 }).status === 0);
    const updated = containers().join();
    let last = 1;
    for (let rank = 1; rank <= last; rank += 1) {
      const broken = play(['-Retour'], { DEJA: 1, PANNE: rank });
      const steps = readFileSync(join(work, 'journal'), 'utf8').trim().split('\n');
      // Sans panne, le journal s'arrête au dernier rang : tous ont été joués.
      if (broken.status === 0) { check(`retour sans panne, ${steps.length} commandes, tableau identique`, await ready(plain) && await read(plain, await signIn(plain, who), board) === before, broken.text); break; }
      last = rank + 1;
      const step = steps[rank - 1].slice(0, 90);
      if (broken.status === 1 && docker('inspect', '--format', '{{.Config.Image}}', 'canevif') === older) {
        // La version d'avant sert déjà : la même commande finit le rangement, une autre ramène la nouvelle.
        const finished = play(['-Retour'], { DEJA: 1 });
        check(`retour, panne ${step} → version d’avant servie, puis rangée`, finished.status === 0 && await ready(plain) && await read(plain, await signIn(plain, who), board) === before && containers().length === 3 && inVolume() === 'monapp.sqlite', `${broken.text}\n${finished.text}\n${containers().join('\n')}`);
        play(['-Retour'], { DEJA: 1 });
      } else check(`retour, panne ${step} → la version en place sert`, broken.status === 1 && containers().join() === updated && await ready(secure)
        && await read(secure, await signIn(secure, who), board) === before && inVolume() === 'monapp.sqlite', `${broken.text}\n${containers().join('\n')}\n${inVolume()}`);
    }
    // PowerShell tué aux mêmes rangs, puis la même commande relancée : la version d'avant sert, puis l'autre revient.
    for (let rank = 1; rank < last; rank += 1) {
      if (containers().join() !== updated) play(['-Retour'], { DEJA: 1 });
      const cut = play(['-Retour'], { DEJA: 1, COUPURE: rank });
      const step = readFileSync(join(work, 'journal'), 'utf8').trim().split('\n').at(-1).slice(0, 90);
      const resumed = play(['-Retour'], { DEJA: 1 });
      // Coupé après la dernière commande, le retour est complet : la même commande ramène alors la nouvelle version.
      const [served, name] = rank === last - 1 ? [secure, 'la nouvelle'] : [plain, 'celle d’avant'];
      check(`retour, coupure ${step} → relancé, ${name} et tableau identique`, cut.status !== 0 && resumed.status === 0 && await ready(served) && await read(served, await signIn(served, who), board) === before
        && containers().length === 3 && inVolume() === 'monapp.sqlite', `${cut.status} ${resumed.text}\n${containers().join('\n')}\n${inVolume()}`);
    }
  } else {
    const [older] = olders;
    startOlder(older);
    await ready(plain);
    const who = await person(plain, 'Camille Martin');
    const board = await makeBoard(plain, who);
    const before = await read(plain, who, board);
    const initial = containers().join();
    const first = play(['-Adresse', who.email]);
    const steps = readFileSync(join(work, 'journal'), 'utf8').trim().split('\n');
    check(`mise à jour sans panne, ${steps.length} commandes`, first.status === 0, first.text);
    clean();
    let last = steps.length;
    for (let rank = Number(process.env.DEBUT ?? 1); rank <= Math.min(last, Number(process.env.FIN ?? last)); rank += 1) {
      const step = steps[rank - 1].slice(0, 90);
      startOlder(older);
      await ready(plain);
      const person1 = await person(plain, 'Camille Martin');
      const kept = await makeBoard(plain, person1);
      const wanted = await read(plain, person1, kept);
      const broken = play(['-Adresse', person1.email], { DEJA: 1, [mode === 'pannes' ? 'PANNE' : 'COUPURE']: rank });
      if (mode === 'pannes') {
        const old = docker('inspect', '--format', '{{.Config.Image}}', 'canevif') === older;
        if (old) check(`panne ${step} → ancienne version, telle quelle`, broken.status === 1 && await ready(plain) && await read(plain, person1, kept) === wanted && containers().join() === initial && inVolume() === 'monapp.sqlite', `${broken.text}\n${containers().join('\n')}\n${inVolume()}`);
        // Passé le point de réussite, l'installation est finie : la nouvelle version sert.
        else check(`panne ${step} → la nouvelle version sert`, await ready(secure) && await read(secure, await signIn(secure, person1), kept) === wanted, broken.text);
      } else {
        // Une version déjà servie a pu l'être des jours : ce qui y a été écrit doit survivre à la reprise.
        const late = containers().some(line => /^canevif-https \S+ running$/u.test(line)) && await ready(secure) ? await makeBoard(secure, await signIn(secure, person1)) : null;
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

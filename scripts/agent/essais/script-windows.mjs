// Éprouve canevif.ps1 dans un vrai PowerShell 7 sous Linux relié au Docker de la machine. Ne dit rien de Windows ni de Docker Desktop.
//   node scripts/agent/essais/script-windows.mjs <dossier des cinq fichiers> <neuf|suite|pannes|coupures|remises|versions|ancien-nom> [<dossier d’une version plus ancienne>]
// PAR=mettre-a-jour, avec « versions » : la mise à jour passe par le -MettreAJour de la version plus ancienne, 1.0.0 au moins.
// « versions » demande aussi pwsh et curl dans le PATH : la commande du guide y est collée telle quelle, vers des versions servies d’ici.
// « neuf » : installation neuve, réglages, IA, inscription, réseau, sauvegarde. « suite » : depuis la version sur SQLite, installée par son
// propre script, puis retour, reprise, version suivante et version suivante qui échoue. « pannes » : chaque commande docker qui change
// quelque chose échoue une fois, sur l’installation, la mise à jour et les retours. « coupures » : PowerShell est tué à ces mêmes commandes,
// puis la même commande est relancée. PARCOURS=installation|suivante|retour|reprise n’en joue qu’un, DEPUIS=10 reprend à la dixième commande. « remises » :
// une version abîmée change la base, et PowerShell est tué pendant chaque commande de la remise en place. « versions » : mise à jour et retour depuis une vraie version plus ancienne, déjà sur PostgreSQL ;
// « ancien-nom », depuis `4b48470` : tout conteneur ou volume qui garde l’ancien nom est prévu, puis l’effacement avec accord n’en laisse
// aucun ; ensuite la même chose par passage-ancien-nom.sh. Demande pwsh et jq.
// pour les autres modes, la version plus ancienne est sur SQLite.
import { sealedName } from '../../../server/former-name.mjs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { call, docker, handOut, note, remove, sticky, stillOpen } from './banc.mjs';
import { publishHere } from './publication.mjs';

const [files, mode, oldFiles] = process.argv.slice(2);
if (!files || !['neuf', 'suite', 'pannes', 'coupures', 'remises', 'versions', 'ancien-nom'].includes(mode) || mode !== 'neuf' && !oldFiles) throw new Error('Usage : script-windows.mjs <dossier> <neuf|suite|pannes|coupures> [<dossier d’une version sur SQLite>]');
const project = 'label=com.docker.compose.project=canevif-app';
const mine = () => [...docker('ps', '-aq', '--filter', project).split('\n'), ...docker('ps', '-aq', '--filter', 'name=^/?canevif(-(avant|https|remplace|preparation|copie))?$').split('\n')].filter(Boolean);
const volumes = () => [...docker('volume', 'ls', '-q', '--filter', project).split('\n'), docker('volume', 'ls', '-q', '--filter', 'name=^canevif-donnees$')].filter(Boolean);
if (mine().length || volumes().length) throw new Error('Un Canevif existe déjà sur cette machine : rien n’a été touché.');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${String(seen).slice(-1500)}`); if (!right) process.exitCode = 1; };

const work = mkdtempSync(join(tmpdir(), 'canevif-script-'));
const unpack = (from, to) => { mkdirSync(join(work, to)); execFileSync('unzip', ['-q', join(from, readdirSync(from).find(name => name.endsWith('.zip'))), '-d', join(work, to)]); return join(work, to); };
const current = unpack(files, 'nouvelle version'); // Une espace dans le chemin, comme chez beaucoup de monde.
const older = oldFiles && unpack(oldFiles, 'ancienne');
cpSync(execFileSync('which', ['docker'], { encoding: 'utf8' }).trim(), join(work, 'docker-vrai'));
mkdirSync(join(work, 'bin'));
/**
 * Passe tout au vrai docker, en comptant les commandes qui changent quelque chose. PANNE en fait échouer une ; COUPURE tue PowerShell juste après.
 * AVERTI ajoute un avertissement à chaque commande. ETAPE : cette version laisse dans la base une étape que les autres refusent.
 * FIGE : l’état ne s’écrit plus une fois la version en service.
 */
writeFileSync(join(work, 'bin/docker'), `#!/bin/bash
vrai="${work}/docker-vrai"
[ -z "$AVERTI" ] || echo 'WARNING: avertissement inventé' >&2
case "$1" in
  load|create|cp|rename|stop|start|rm|run) ;;
  compose) case " $* " in *' version '*|*' logs '*) exec "$vrai" "$@" ;; esac ;;
  *) exec "$vrai" "$@" ;;
esac
rang=$(( $(cat ${work}/rang 2>/dev/null || echo 0) + 1 )); echo $rang > ${work}/rang
texte="$*"; echo "$rang \${texte##*reglages.json }" >> ${work}/journal
[ "$rang" != "$PANNE" ] || { echo "panne d'essai" >&2; exit 1; }
# L'image est déjà chargée : ne pas relire 90 Mo à chaque essai.
if [ "$1" = load ] && [ -n "$DEJA" ]; then code=0; else "$vrai" "$@"; code=$?; fi
if [ -n "$ETAPE" ] && [ "$CANEVIF_IMAGE" = "canevif:$ETAPE" ]; then case "$*" in *' migrate '*) "$vrai" exec canevif-app-postgres-1 psql -q canevif -c "INSERT INTO cv_schema (name, digest) VALUES ('0099-essai', 'x')" ;; esac; fi
# Le fichier d'état ne peut plus s'écrire dès que la version sert.
if [ -n "$FIGE" ]; then case "$*" in *' up '*' 240') mkdir -p "$XDG_DATA_HOME/Canevif/etat.json.neuf" ;; esac; fi
[ "$rang" != "$COUPURE" ] || kill -9 $PPID
exit $code
`);
chmodSync(join(work, 'bin/docker'), 0o755);
const steps = () => readFileSync(join(work, 'journal'), 'utf8').trim().split('\n');
const plugins = ['/usr/libexec/docker/cli-plugins', '/usr/local/lib/docker/cli-plugins', '/usr/lib/docker/cli-plugins'].find(existsSync);
// Un conteneur neuf rendrait à PowerShell toujours le même numéro de processus : sur un PC, il change à chaque lancement, et des noms en dépendent.
let launched = 0;
function play(folder, args, env = {}, input = '') {
  launched += 1;
  for (const name of ['rang', 'journal']) rmSync(join(work, name), { force: true });
  const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '-i', '--init', '--network', 'host', '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${work}:${work}`, '-v', `${plugins}:/usr/libexec/docker/cli-plugins:ro`, '-w', folder,
    ...Object.entries({ DEJA: 1, XDG_DATA_HOME: join(work, 'profil'), ...env }).flatMap(([name, value]) => ['-e', `${name}=${value}`]), '-e', `PATH=${work}/bin:/usr/bin:/bin`, 'mcr.microsoft.com/powershell:latest',
    'bash', '-c', `for i in {1..${launched * 3}}; do /bin/true; done; pwsh "$@"; exit $?`, 'bash', '-NoProfile', '-File', join(folder, 'canevif.ps1'), ...args], { encoding: 'utf8', input });
  return { status, text: stdout + stderr };
}
/** Par le pwsh de cette machine, sans la bloquer : les versions sont servies d’ici, et l’image de PowerShell n’a pas curl. */
const spoken = (program, args, folder, input = '') => new Promise((resolve, reject) => {
  const child = spawn(program, args, { cwd: folder, env: { ...process.env, DEJA: '', XDG_DATA_HOME: join(work, 'profil'), PATH: `${work}/bin:${process.env.PATH}` } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', part => { text += part; });
  child.stdin.end(input);
  child.on('error', reject).on('close', status => resolve({ status, text }));
});
const playHere = (folder, script, ...args) => spoken('pwsh', ['-NoProfile', '-File', script, ...args], folder);
/** La même version sous un autre numéro : une mise à jour entre deux versions sur PostgreSQL. `broken` : son serveur ne démarre pas. */
function another(short, broken) {
  const folder = join(work, short), commit = short.padEnd(40, '0');
  cpSync(current, folder, { recursive: true });
  const before = /\$image = '(canevif:[\w.-]+)'/u.exec(readFileSync(join(current, 'canevif.ps1'), 'utf8'))[1];
  mkdirSync(join(work, `${short}-image`));
  writeFileSync(join(work, `${short}-image/index.mjs`), "console.error('version abîmée'); process.exit(1);\n");
  writeFileSync(join(work, `${short}-image/Dockerfile`), `FROM ${before}\nLABEL org.opencontainers.image.revision=${commit}\n${broken ? 'COPY index.mjs /opt/canevif/server/index.mjs\n' : ''}`);
  docker('build', '-q', '-t', `canevif:${short}`, join(work, `${short}-image`));
  const script = readFileSync(join(folder, 'canevif.ps1'), 'utf8').replaceAll(before.split(':').at(-1), short).replace(/\$commit = '[0-9a-f]{40}'/u, `$commit = '${commit}'`);
  writeFileSync(join(folder, 'canevif.ps1'), script);
  return folder;
}

const secure = 'https://localhost:8443';
const ready = async () => { for (let tries = 0; tries < 160; tries += 1) { try { if ((await call(secure, 'GET', '/api/ready')).status === 200) return true; } catch { /* Pas encore. */ } await delay(250); } return false; };
const cookies = answered => answered.cookies.map(line => line.split(';')[0]).join('; ');
/** Une version d’avant la onzième attend l’en-tête à l’ancien nom, et la nouvelle le refuse. */
let olderIsFormer;
function accountHeader() {
  if (!older || served() !== image(older)) return 'X-Canevif-Account';
  olderIsFormer ??= docker('image', 'inspect', '--format', '{{.Config.WorkingDir}}', image(older)) === `/opt/${sealedName}`;
  return olderIsFormer ? `X-${sealedName}-Account` : 'X-Canevif-Account';
}
async function person(name) {
  const account = { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const made = await call(secure, 'POST', '/api/auth/register', { body: account });
  if (made.status !== 201) throw new Error(`Compte refusé : ${made.status} ${JSON.stringify(made.body)}`);
  return { ...account, id: made.body.user.id, headers: { [accountHeader()]: made.body.user.id, Cookie: cookies(made) } };
}
async function signIn(who) {
  const answered = await call(secure, 'POST', '/api/auth/login', { body: { email: who.email, password: who.password } });
  return answered.status === 200 ? { ...who, headers: { [accountHeader()]: who.id, Cookie: cookies(answered) } } : undefined;
}
const makeBoard = async (who, text) => (await call(secure, 'POST', '/api/boards/import', { headers: who.headers, body: { name: 'Gardé', objects: [sticky(text, 0, 0)] } })).body.board.id;
/** Vrai si cette personne entre et retrouve son tableau. */
const finds = async ({ who, board, text }) => { if (!await ready()) return false; const signed = await signIn(who); return Boolean(signed) && JSON.stringify((await call(secure, 'GET', `/api/boards/${board}`, { headers: signed.headers })).body?.objects ?? '').includes(text); };
async function works(text) { if (!await ready()) throw new Error('Canevif ne répond pas'); const who = await person('Camille Martin'); return { who, text, board: await makeBoard(who, text) }; }
const administers = async who => (await call(secure, 'GET', '/api/auth/me', { headers: who.headers })).body?.applicationAdministrator === true;
const served = () => docker('ps', '--filter', 'publish=8443', '--format', '{{.Image}}');
const app = 'canevif-app-canevif-1';
const port = () => docker('port', app);
const settings = () => docker('inspect', '--format', '{{json .Config.Env}}{{json .Mounts}}{{json .HostConfig.ExtraHosts}}', app);
/** Sans fichier d’état, rien n’a encore changé : seule l’ancienne version peut servir. */
const stateFile = join(work, 'profil/Canevif/etat.json');
const state = () => existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { actuelle: '', avant: '', encours: '' };
const folders = () => existsSync(join(work, 'profil/Canevif')) ? readdirSync(join(work, 'profil/Canevif')).filter(name => !['etat.json', 'copies'].includes(name)) : [];
const copies = () => existsSync(join(work, 'profil/Canevif/copies')) ? readdirSync(join(work, 'profil/Canevif/copies')) : [];
const tidy = () => { const { actuelle, avant, encours } = state(); return !encours && folders().every(name => [actuelle, avant].includes(name)); };
/** L’empreinte du fichier SQLite : cette version ne le lit ni ne l’écrit. */
const image = folder => /\$image = '(canevif:[\w.-]+)'/u.exec(readFileSync(join(folder, 'canevif.ps1'), 'utf8'))[1];
const untouched = () => docker('run', '--rm', '--network', 'none', '-v', 'canevif-donnees:/d:ro', '--entrypoint', 'node', image(current), '-p', `const f=require('node:fs');f.readdirSync('/d').filter(n=>n.startsWith('${sealedName}.sqlite')&&!/-shm$|https/.test(n)).map(n=>n+require('node:crypto').createHash('sha256').update(f.readFileSync('/d/'+n)).digest('hex')).join()`);
function clean() {
  for (const id of mine()) remove('rm', '--force', '--volumes', id);
  for (const name of volumes()) remove('volume', 'rm', name);
  for (const id of docker('network', 'ls', '-q', '--filter', project).split('\n').filter(Boolean)) remove('network', 'rm', id);
  rmSync(join(work, 'profil'), { recursive: true, force: true });
  mkdirSync(join(work, 'profil'));
}
const installOld = () => { const done = play(older, [], {}, '\n'); if (done.status !== 0) throw new Error(`L’ancienne version ne s’installe pas : ${done.text}`); };

try {
  mkdirSync(join(work, 'profil'));
  docker('load', '-i', join(current, 'canevif-linux-amd64.tar'));
  if (older) docker('load', '-i', join(older, 'canevif-linux-amd64.tar'));
  if (mode === 'neuf') {
    const fresh = play(current, ['-Adresse', 'personne@example.test'], { AVERTI: 1 });
    check('neuf : installé, personne de désigné sans compte', fresh.status === 2 && fresh.text.includes('is ready'), fresh.text);
    check('neuf : prêt en HTTPS, sur ce PC seulement', await ready() && port() === '4173/tcp -> 127.0.0.1:8443', port());
    check('neuf : PostgreSQL n’est ouvert à personne', !docker('port', 'canevif-app-postgres-1'));
    const first = await works('Toujours là');
    const other = await person('Autre Personne');
    check('neuf : personne n’administre', !await administers(first.who));
    const named = play(current, ['-Administrer', '-Adresse', first.who.email]);
    check('désignation', named.status === 0 && await administers(first.who) && !await administers(other), named.text);
    const link = await call(secure, 'POST', `/api/boards/${first.board}/visitor-link`, { headers: first.who.headers, body: { durationHours: 24, role: 'contribute' } });
    check('lien visiteur qui permet d’écrire', link.status === 201, JSON.stringify(link));
    const saved = play(current, ['-Sauvegarder']);
    const copy = copies().find(name => name.startsWith('canevif-sauvegarde-'));
    check('sauvegarde sortie, avec la clé des liens', saved.status === 0 && copy && readdirSync(join(work, 'profil/Canevif/copies', copy)).length === 2 && !docker('exec', 'canevif-app-postgres-1', 'ls', '/sauvegardes'), saved.text);
    const altered = join(current, 'compose.yaml'), whole = readFileSync(altered);
    writeFileSync(altered, `${whole}# changé\n`);
    const refused = play(current, []);
    check('fichier du ZIP modifié : refusé, rien n’a bougé', refused.status === 1 && refused.text.includes('has changed') && await finds(first), refused.text);
    writeFileSync(altered, whole);
    const again = play(current, []);
    check('relancé : même tableau, sans redemander qui administre', again.status === 0 && again.text.includes('already given to') && await finds(first) && tidy(), again.text);
    const network = play(current, ['-Reseau', 'pc-essai']);
    check('ouvert au réseau, et le risque dit', network.status === 0 && port().includes('0.0.0.0:8443') && network.text.includes('Anyone'), network.text);
    const kept = play(current, []);
    check('mise à jour : l’adresse du réseau est gardée', kept.status === 0 && kept.text.includes('https://pc-essai:8443') && port().includes('0.0.0.0'), kept.text);
    const shut = play(current, ['-Inscription', 'fermee']);
    const pc = await call(secure, 'GET', '/api/auth/oidc/config', { host: 'pc-essai', headers: { Host: 'pc-essai:8443', Origin: 'https://pc-essai:8443' } });
    check('inscription fermée, adresse du réseau gardée', shut.status === 0 && pc.body?.registration === false, `${shut.text}\n${JSON.stringify(pc)}`);
    const partial = play(current, ['-IaModele', 'essai']);
    check('IA incomplète : refusée avant de toucher à quoi que ce soit', partial.status === 1 && !partial.text.includes('Stopping the current version'), partial.text);
    writeFileSync(join(current, 'clé $IA.txt'), randomUUID());
    const clever = play(current, ['-IaAdresse', 'http://host.docker.internal:11434/v1', '-IaModele', 'modele-$essai "7b"', '-IaCle', 'clé $IA.txt']);
    const wanted = ['CANEVIF_AI_MODEL=modele-$essai \\"7b\\"', '/run/secrets/canevif-ai-key', 'host.docker.internal', 'CANEVIF_PASSWORD_REGISTRATION=0'];
    check('IA branchée, dollar et guillemet compris, inscription toujours fermée', clever.status === 0 && wanted.every(part => settings().includes(part)), `${clever.text}\n${settings()}`);
    check('IA et inscription gardées', play(current, []).status === 0 && wanted.every(part => settings().includes(part)), settings());
    const plain = play(current, ['-SansIa', '-Inscription', 'ouverte']);
    check('IA retirée, inscription rouverte', plain.status === 0 && !settings().includes('CANEVIF_AI_') && !settings().includes('canevif-ai-key') && settings().includes('CANEVIF_PASSWORD_REGISTRATION=1'), `${plain.text}\n${settings()}`);
    const closed = play(current, ['-Reseau', 'localhost']);
    check('refermé', closed.status === 0 && port() === '4173/tcp -> 127.0.0.1:8443' && await finds(first), closed.text);
    const none = play(current, ['-Retour']);
    check('aucune version d’avant : le retour le dit', none.status === 1 && none.text.includes('No previous version') && await finds(first), none.text);
    docker('restart', 'canevif-app-postgres-1');
    rmSync(join(work, 'nouvelle version'), { recursive: true, force: true });
    docker('restart', app);
    check('dossier du ZIP effacé : Canevif redémarre', await finds(first));
  } else if (mode === 'suite') {
    installOld();
    const before = await works('Du temps de SQLite');
    const silent = play(current, [], {}, 'non\n');
    check('base vide annoncée ; sans « OUI », rien ne change', silent.status === 1 && silent.text.includes('EMPTY database') && silent.text.includes('canevif-donnees') && served() === image(older) && await finds(before), silent.text);
    docker('stop', 'canevif'); const file = untouched(); docker('start', 'canevif');
    const installed = play(current, [], {}, 'OUI\n\n');
    check('installée sur une base vide', installed.status === 0 && served() === image(current) && await ready() && !await finds(before), installed.text);
    check('le fichier SQLite est intact', untouched() === file && file.length > 60, `${file}\n${untouched()}`);
    const after = await works('Du temps de PostgreSQL');
    const back = play(current, ['-Retour'], {}, 'OUI\n');
    check('retour : l’ancienne version et ses données', back.status === 0 && back.text.includes('will not be in it') && served() === image(older) && await finds(before) && !await finds(after), back.text);
    const forth = play(current, ['-Retour']);
    check('et de nouveau PostgreSQL, comme quittée', forth.status === 0 && served() === image(current) && await finds(after), forth.text);
    play(current, ['-Retour', '-Oui']);
    const resumed = play(current, []);
    check('réinstallée après un retour : la base PostgreSQL reprend, sans question', resumed.status === 0 && await finds(after) && !resumed.text.includes('EMPTY'), resumed.text);
    const next = another('1111111');
    const updated = play(next, []);
    check('version suivante : données gardées, copie sortie', updated.status === 0 && served() === image(next) && await finds(after) && copies().some(name => name.startsWith('canevif-avant-mise-a-jour-')) && !docker('exec', 'canevif-app-postgres-1', 'ls', '/sauvegardes') && tidy(), updated.text);
    const former = play(next, ['-Retour']);
    check('retour à la version d’avant, données d’aujourd’hui', former.status === 0 && served() === image(current) && await finds(after), former.text);
    play(next, ['-Retour']);
    for (const [label, env] of [['ne démarre pas', {}], ['change la base puis ne démarre pas', { ETAPE: '2222222' }]]) {
      const bad = existsSync(join(work, '2222222')) ? join(work, '2222222') : another('2222222', true);
      const failed = play(bad, [], env);
      check(`version suivante qui ${label} : celle en place sert, données comprises`, failed.status === 1 && failed.text.includes(env.ETAPE ? 'canevif_avant_' : 'sert de nouveau') && served() === image(next) && await finds(after) && tidy(), failed.text);
      check('  … et se met encore à jour', play(next, []).status === 0 && await finds(after));
    }
    // Une version abîmée a changé la base, puis PowerShell est tué : à la reprise, la copie du premier essai reste la bonne.
    const abime = join(work, '2222222');
    play(abime, [], { ETAPE: '2222222' });
    const last = steps().findIndex(step => step.endsWith('--wait-timeout 240')) + 1;
    play(abime, [], { ETAPE: '2222222', COUPURE: last });
    const saved = play(abime, [], { ETAPE: '2222222' }, 'OUI\n');
    check('version abîmée, coupure, puis reprise : la copie d’origine est proposée et rend tout', saved.status === 1 && saved.text.includes('taken before the attempt') && served() === image(next) && await finds(after) && tidy(), saved.text);
    // L'état ne s'écrit plus alors que la nouvelle version sert déjà : ce qui s'y écrit ne doit pas être remplacé par la copie.
    const stuck = play(current, ['-Retour'], { FIGE: 1 });
    const written = await works('Écrit entre-temps');
    rmSync(join(work, 'profil/Canevif/etat.json.neuf'), { recursive: true });
    const ended = play(next, ['-Retour']);
    check('état impossible à écrire : rien n’est défait, la même commande termine', stuck.status === 1 && !stuck.text.includes('Putting the previous installation back') && ended.status === 0 && served() === image(current) && await finds(written) && await finds(after) && tidy(), `${stuck.text}\n${ended.text}`);
    // La nouvelle version sert sans que l'état le sache, change la forme de la base, puis une relance échoue : la copie ne prend rien sans accord.
    const unknown = play(next, [], { FIGE: 1 });
    const rank = steps().findIndex(step => step.includes('sauvegarder.sh')) + 1;
    rmSync(join(work, 'profil/Canevif/etat.json.neuf'), { recursive: true });
    const served2 = await works('Écrit sans que l’état le sache');
    const stage = query => docker('exec', 'canevif-app-postgres-1', 'psql', '-q', 'canevif', '-c', query);
    stage("INSERT INTO cv_schema (name, digest) VALUES ('0099-essai', 'x')");
    const asked = play(next, [], { PANNE: rank }, 'non\n');
    stage("DELETE FROM cv_schema WHERE name = '0099-essai'");
    const healed = play(next, []);
    check('nouvelle version déjà en service, relance qui échoue : la copie ne remplace rien sans accord', unknown.status === 1 && asked.status === 1 && asked.text.includes('taken before the attempt') && healed.status === 0 && await finds(served2) && tidy(), `${asked.text}\n${healed.text}`);
    // Coupé après l'arrêt de la version en place, puis une relance qui s'arrête aussitôt.
    const halt = play(next, []) && steps().findIndex(step => step.includes('sauvegarder.sh')) + 1;
    play(next, [], { COUPURE: halt });
    const file2 = join(next, 'compose.yaml'), good = readFileSync(file2);
    writeFileSync(file2, `${good}# changé\n`);
    const early = play(next, []);
    writeFileSync(file2, good);
    check('coupure, puis relance refusée aussitôt : Canevif sert de nouveau', early.status === 1 && early.text.includes('has changed') && await finds(served2) && tidy(), early.text);
    // L'ancienne version en service, une nouvelle change la base de réserve puis échoue.
    const first1 = play(next, ['-Retour', '-AvantPostgreSQL', '-Oui']);
    check('retour avant PostgreSQL, même après plusieurs mises à jour', first1.status === 0 && served() === image(older) && await finds(before), first1.text);
    const reserve = play(abime, ['-Oui'], { ETAPE: '2222222' });
    check('échec depuis l’ancienne version : elle sert', reserve.status === 1 && served() === image(older) && await finds(before) && tidy(), reserve.text);
    const usable = play(next, ['-Retour']);
    check('  … et la base de réserve se relit', usable.status === 0 && await finds(served2), usable.text);
    // L'ancien conteneur supprimé à la main alors qu'il servait.
    play(next, ['-Retour', '-Oui']);
    docker('rm', '--force', 'canevif');
    const gone = play(next, []);
    check('ancien conteneur supprimé : PostgreSQL reprend', gone.status === 0 && await finds(served2) && tidy(), gone.text);
    // État perdu, puis version abîmée.
    rmSync(stateFile);
    const both = play(abime, [], { ETAPE: '2222222' });
    check('état perdu, puis version qui échoue : celle en place sert', both.status === 1 && served() === image(next) && await finds(served2) && tidy(), both.text);
    play(next, ['-Reseau', 'pc-essai']);
    // Sans l'état, la base est encore là : copiée avant d'être reprise.
    rmSync(stateFile);
    const number = copies().length;
    const lost = play(current, []);
    const more = copies().length - number;
    // Les comptes de l’essai entrent par localhost.
    const home = play(current, ['-Reseau', 'localhost']);
    check('état perdu : la base est copiée, puis reprise, réglages compris', lost.status === 0 && more === 1 && home.status === 0 && lost.text.includes('https://pc-essai:8443') && await finds(served2), lost.text);
    writeFileSync(stateFile, '');
    const empty = play(current, []);
    check('état vidé par une coupure de courant : le script dit quoi faire', empty.status === 1 && empty.text.includes('cannot be read') && await finds(served2), empty.text);
    clean();
    // Un retour ne rouvre rien sans le dire.
    installOld();
    play(older, ['-Reseau', 'pc-essai'], {}, '\n');
    const first = play(current, ['-Oui']);
    check('base neuve : ouverte à ce PC seulement, et la suite dite', port() === '4173/tcp -> 127.0.0.1:8443' && first.text.includes('-Network pc-essai'), first.text);
    play(current, ['-Reseau', 'pc-essai', '-Inscription', 'fermee']);
    const reopening = play(current, ['-Retour', '-Oui']);
    check('retour qui rouvrirait l’inscription : refusé', reopening.status === 1 && reopening.text.includes('-Reopen') && served() === image(current), reopening.text);
    play(current, ['-Reseau', 'localhost']);
    const wide = play(current, ['-Retour', '-Oui']);
    check('retour qui rouvrirait au réseau : refusé', wide.status === 1 && wide.text.includes('-Reopen') && served() === image(current), wide.text);
    check('retour accepté', play(current, ['-Retour', '-Oui', '-Rouvrir']).status === 0 && served() === image(older));
    clean();
    installOld();
    play(current, ['-Oui', '-Inscription', 'fermee']);
    const local = play(current, ['-Retour', '-Oui']);
    check('retour qui rouvrirait l’inscription, sur ce PC : refusé aussi', local.status === 1 && local.text.includes('-Reopen') && served() === image(current), local.text);
  } else if (mode === 'versions') {
    const list = table => docker('exec', 'canevif-app-postgres-1', 'psql', '-qAt', 'canevif', '-c', `SELECT string_agg(name, ' ' ORDER BY name) FROM ${table}`);
    const stages = () => list('cv_schema');
    // Les étapes qui n’ont fait qu’ajouter sont à part : une version plus ancienne sert encore la base.
    const added = () => docker('exec', 'canevif-app-postgres-1', 'psql', '-qAt', 'canevif', '-c', "SELECT to_regclass('public.cv_steps') IS NOT NULL") === 't' ? list('cv_steps') : 'aucune';
    play(older, []);
    const before = await works('De la version d’avant');
    const given = [await handOut(secure, before.who.headers, before.board)];
    const open = async when => { const seen = []; for (const one of given) seen.push(await stillOpen(secure, one)); check(`${when} : jetons et liens visiteurs d’avant ouvrent encore`, seen.every(text => !text), seen.join('\n')); };
    const from = stages(), few = added();
    const version = image(current).split(':').at(-1), site = await publishHere({ files, folder: current, version, work });
    const own = process.env.PAR === 'mettre-a-jour' && site.own(older, 'canevif.ps1');
    const placed = own ? own.placed : site.placed, refusal = own ? own.refusal : 'Somme absente ou fausse', way = own ? '-MettreAJour de la version ancienne' : 'commande du guide';
    const paste = () => (own ? playHere(older, ...own.args) : playHere(site.home, join(work, 'colle.ps1')));
    writeFileSync(join(work, 'colle.ps1'), site.command);
    site.spoil(true);
    const refused = await paste();
    check(`${way}, somme fausse : refusée, rien n’a changé`, refused.status !== 0 && refused.text.includes(refusal) && !existsSync(placed) && served() === image(older) && await finds(before), refused.text);
    site.spoil(false);
    const updated = await paste();
    const to = stages();
    check(`mise à jour par ${way} : données gardées ; étapes ajoutées ${few} → ${added()}`, updated.status === 0 && served() === image(current) && await finds(before) && tidy(), updated.text);
    await open('mise à jour');
    const after = await works('De la nouvelle version');
    given.push(await handOut(secure, after.who.headers, after.board));
    const back = play(current, ['-Retour']);
    if (from === to) check('retour, étapes ajoutées comprises : l’ancienne sert, données d’aujourd’hui', back.status === 0 && served() === image(older) && await finds(after), back.text);
    else check('retour, schéma plus récent : refusé clairement, la nouvelle sert, rien de perdu', back.status === 1 && /unknown to this version|inconnue de cette version/u.test(back.text) && served() === image(current) && await finds(before) && await finds(after) && stages() === to && tidy(), back.text);
    if (from === to) await open('retour');
    const again = play(current, []);
    await open('nouvelle mise à jour');
    check('  … et se met encore à jour', again.status === 0 && await finds(after) && tidy(), again.text);
    // Comme le dit le guide, depuis le dossier où la commande a décompressé cette version.
    const same = await playHere(placed, join(placed, 'canevif.ps1'), '-MettreAJour');
    check('-MettreAJour, déjà à jour : rien ne change', same.status === 0 && same.text.includes('already up to date') && served() === image(current), same.text);
    site.publishNext();
    const onward = await playHere(placed, join(placed, 'canevif.ps1'), '-MettreAJour');
    check('-MettreAJour vers une version suivante : données gardées', onward.status === 0 && served() === `canevif:${site.next}` && await finds(after) && tidy(), onward.text);
    await open('version suivante');
    await site.close();
  } else if (mode === 'ancien-nom') {
    const left = () => [...docker('ps', '-a', '--filter', project, '--format', '{{.Names}}').split('\n'), ...volumes()].filter(name => name.includes(sealedName)).sort();
    const two = ['cles', 'data'].map(piece => `canevif-app_${sealedName}-${piece}`);
    const only = (label, expected) => { const seen = left(); check(label, seen.join() === expected.join(), `reste : ${seen.join(', ')}`); };
    const run = (args, input) => spoken('pwsh', ['-NoProfile', '-File', join(current, 'canevif.ps1'), ...args], current, input);
    let known, given;
    const whole = async label => check(`${label} : données, jeton et lien visiteur d’avant`, await finds(known) && !await stillOpen(secure, given));
    const steady = () => docker('inspect', '--format', '{{.State.StartedAt}}', app);
    const first = await spoken('pwsh', ['-NoProfile', '-File', join(older, 'canevif.ps1')], older);
    known = await works('De la dixième');
    given = await handOut(secure, known.who.headers, known.board);
    check('dixième installée', first.status === 0 && left().length > 2, first.text);
    const updated = await run([]);
    check('mise à jour', updated.status === 0, updated.text);
    only('après la mise à jour : les deux petits volumes, et rien d’autre', two);
    await whole('mise à jour');
    const back = await run(['-Retour']);
    check('retour', back.status === 0 && served() === image(older), back.text);
    await whole('retour');
    const again = await run(['-Retour']);
    check('reprise', again.status === 0 && served() === image(current), again.text);
    only('après un aller-retour : les deux petits volumes, et rien d’autre', two);
    for (const answer of ['', 'effacer\n', 'OUI\n']) {
      const refused = await run(['-EffacerAncienNom'], answer);
      check(`effacement sans l’accord exact (« ${answer.trim()} ») : refusé`, refused.status === 1 && refused.text.includes('Nothing was erased') && refused.text.includes(`volume ${two[1]}`), refused.text);
    }
    only('après un refus : tout est là', two);
    const since = steady(), erased = await run(['-EffacerAncienNom'], 'EFFACER\n');
    note('réponse', erased.text);
    check('effacement accepté, Canevif jamais arrêté', erased.status === 0 && steady() === since, erased.text);
    only('après l’effacement : plus aucun conteneur ni volume à l’ancien nom', []);
    await whole('après l’effacement');
    const no = await run(['-Retour']);
    check('le retour à la dixième se refuse, et rien ne change', no.status === 1 && served() === image(current), no.text);
    const relaunched = await run([]);
    check('relancé', relaunched.status === 0, relaunched.text);
    await whole('relancé');
    clean();

    // Une exploitation avec Docker Compose, sans les scripts Windows.
    const compose = ['-p', 'canevif-app', '-f', 'compose.yaml', '-f', 'compose.https.yaml', '-f', 'essai.yaml'];
    // L’image est déjà chargée : rien ne se construit.
    for (const [folder, service] of [[older, sealedName], [current, 'canevif']]) writeFileSync(join(folder, 'essai.yaml'), `services: { ${service}: { image: "${image(folder)}", build: !reset null } }\n`);
    const start = (folder, tag) => spoken('env', [`CANEVIF_IMAGE=${tag}`, 'docker', 'compose', ...compose, 'up', '--detach', '--wait'], folder);
    const pass = (action, input) => spoken('env', [`CANEVIF_IMAGE=${image(current)}`, 'SANS_CONSTRUCTION=1', 'bash', 'scripts/passage-ancien-nom.sh', 'docker', action, ...compose], current, input);
    const refusal = async (label, input = 'EFFACER\n') => { const before = left(), refused = await pass('effacer', input); check(`${label} : effacement refusé, rien ne part`, refused.status === 1 && refused.text.includes('nothing was erased') && left().join() === before.join(), refused.text); };
    const old = await start(older, image(older));
    known = await works('De la dixième, avec Compose');
    given = await handOut(secure, known.who.headers, known.board);
    check('dixième avec Compose', old.status === 0, old.text);
    await refusal('avant le passage');
    const passed = await pass('passer');
    check('passage', passed.status === 0, passed.text);
    await whole('passage');
    const returned = await pass('revenir', 'OUI\n');
    check('retour', returned.status === 0 && served() === image(older), returned.text);
    await refusal('ancienne version en service');
    for (const name of ['data', 'cles']) docker('volume', 'rm', `canevif-app_canevif-${name}`);
    const second = await pass('passer');
    check('second passage', second.status === 0, second.text);
    for (const answer of ['', 'effacer\n']) await refusal(`sans l’accord exact (« ${answer.trim()} »)`, answer);
    const at = steady(), gone = await pass('effacer', 'EFFACER\n');
    note('réponse', gone.text);
    check('effacement accepté, Canevif jamais arrêté', gone.status === 0 && steady() === at, gone.text);
    only('après l’effacement : plus aucun conteneur ni volume à l’ancien nom', []);
    await whole('après l’effacement');
    const never = await pass('revenir', 'OUI\n');
    check('« revenir » se refuse', never.status === 1 && served() === image(current), never.text);
  } else if (mode === 'remises') {
    const bad = another('2222222', true);
    play(current, []);
    const known = await works('Avant l’essai');
    play(bad, [], { ETAPE: '2222222' });
    const all = steps();
    const from = all.findIndex(step => step.endsWith('--wait-timeout 240')) + 2;
    for (let rank = from; rank <= all.length; rank += 1) {
      play(bad, [], { ETAPE: '2222222', COUPURE: rank });
      // Au plus deux relances de la version en place : la première rend la copie, avec accord, la seconde met à jour.
      let again = play(current, [], {}, 'OUI\n'), text = again.text;
      if (again.status !== 0) { again = play(current, []); text += again.text; }
      check(`remise, coupure ${all[rank - 1].slice(0, 100)} → relancé`, again.status === 0 && served() === image(current) && await finds(known) && tidy(), text);
    }
  } else {
    const next = another('1111111');
    const scenes = {
      installation: { prepare: () => {}, folder: current, args: ['-Oui'], from: older, to: current },
      suivante: { prepare: () => play(current, ['-Oui']), folder: next, args: [], from: current, to: next, postgres: true },
      retour: { prepare: () => play(current, ['-Oui']), folder: current, args: ['-Retour', '-Oui'], from: current, to: older },
      reprise: { prepare: () => { play(current, ['-Oui']); play(current, ['-Retour', '-Oui']); }, folder: current, args: ['-Retour', '-Oui'], from: older, to: current },
    };
    for (const [name, scene] of Object.entries(scenes).filter(([key]) => !process.env.PARCOURS || key === process.env.PARCOURS)) {
      const known = {};
      async function start() {
        clean();
        delete known.postgres;
        if (name !== 'suivante') {
          installOld();
          known.sqlite = await works('Du temps de SQLite');
        }
        scene.prepare();
        if (name !== 'installation') {
          if (served() === image(older)) { play(current, ['-Retour', '-Oui']); known.postgres = await works('Du temps de PostgreSQL'); play(current, ['-Retour', '-Oui']); }
          else known.postgres = await works('Du temps de PostgreSQL');
        }
      }
      /** Cette version sert, avec les données qui sont les siennes. */
      const shows = async side => served() === image(side) && await ready() && (side === older ? await finds(known.sqlite) : !known.postgres || await finds(known.postgres)) && tidy();
      const seen = () => `${served()}\n${JSON.stringify(state())}\n${folders()}`;
      await start();
      const clear = play(scene.folder, scene.args);
      const all = steps();
      check(`${name} sans panne, ${all.length} commandes`, clear.status === 0 && await shows(scene.to), `${clear.text}\n${seen()}`);
      for (let rank = Number(process.env.DEPUIS ?? 1); rank <= all.length; rank += 1) {
        const step = all[rank - 1].slice(0, 100);
        // Tout reprendre à neuf coûte une minute : garder une installation déjà revenue à son point de départ.
        if (['retour', 'reprise'].includes(name) && served() === image(scene.to)) play(scene.folder, scene.args);
        if (name === 'installation' || !await shows(scene.from)) await start();
        const broken = play(scene.folder, scene.args, { [mode === 'pannes' ? 'PANNE' : 'COUPURE']: rank });
        if (mode === 'pannes') {
          // Une fois la nouvelle version en service, une panne ne défait rien.
          const side = served() === image(scene.to) ? scene.to : scene.from;
          check(`${name}, panne ${step} → ${side === scene.to ? 'la nouvelle sert' : 'celle d’avant sert'}`, (side === scene.to || broken.status === 1) && await shows(side), `${broken.text}\n${seen()}`);
        } else {
          // Coupé après la dernière commande, un retour est complet : relancé, il ramènerait à la version de départ.
          const complete = state().encours === '' && state().actuelle !== '' && served() === image(scene.to);
          const resumed = complete && scene.args.includes('-Retour') ? { status: 0, text: '' } : play(scene.folder, scene.args);
          check(`${name}, coupure ${step} → relancé`, resumed.status === 0 && await shows(scene.to), `${resumed.text}\n${seen()}`);
        }
      }
    }
  }
} finally {
  clean();
  for (const short of ['1111111', '2222222']) remove('rmi', `canevif:${short}`);
  rmSync(work, { recursive: true, force: true });
}

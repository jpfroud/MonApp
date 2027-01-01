// Joue scripts/windows/canevif.ps1 pour de vrai, avec un docker imité : décisions, refus, copies, reprises, état gardé.
//   node --test tests/windows/canevif.mjs        POWERSHELL=powershell pour Windows PowerShell 5.1, pwsh sinon
// Avec un vrai Docker, sous Linux : scripts/agent/essais/script-windows.mjs.
import { sealedName as formerName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { currentDepot, fakePublication, formerDepot, pastedCommand, placeUpdater } from './fausse-publication.mjs';
import { holdFile, holdFolder, refusing, releaseOnce } from './tenir.mjs';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'canevif ps-')); // Une espace dans le chemin, comme chez beaucoup de monde.
const bin = join(root, 'bin'), windows = process.platform === 'win32';
// Deux versions d’avant la 1.0.0, nommées par leur commit, puis deux versions numérotées.
const versions = { aaaaaaa: 'a'.repeat(40), bbbbbbb: 'b'.repeat(40), '1.0.0': 'c'.repeat(40), '1.0.1': 'd'.repeat(40) };
let profile, publication, count = 0;

const fake = () => JSON.parse(readFileSync(join(bin, 'docker.json'), 'utf8'));
const change = values => writeFileSync(join(bin, 'docker.json'), JSON.stringify({ ...fake(), ...values }));
const write = text => { const all = fake(); all.base.ecrits.push(text); change(all); };
const calls = () => (existsSync(join(bin, 'journal.jsonl')) ? readFileSync(join(bin, 'journal.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line).join(' ')) : []);
const home = () => join(profile, 'Canevif');
const state = () => JSON.parse(readFileSync(join(home(), 'etat.json'), 'utf8'));
const serves = () => (fake().ancien?.sert ? 'ancien' : fake().canevif?.sert ? fake().canevif.image.split(':').at(-1) : '');

// Le PowerShell 7 qui lance ces essais en CI cacherait à Windows PowerShell 5.1 ses propres modules ; une fenêtre ouverte par une personne les a.
const shellEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^psmodulepath$/iu.test(name)));
async function play(version, options = [], input = '', script = 'canevif.ps1', watch = () => {}) {
  rmSync(join(bin, 'journal.jsonl'), { force: true });
  const child = spawn(process.env.POWERSHELL ?? 'pwsh', ['-NoProfile', ...(windows ? ['-ExecutionPolicy', 'Bypass'] : []), '-File', join(root, version, script), ...options],
    { cwd: join(root, version), env: { ...shellEnvironment, PATH: bin + delimiter + process.env.PATH, XDG_DATA_HOME: profile } });
  writeFileSync(join(bin, 'pid'), String(child.pid));
  child.stdin.on('error', () => {}); // Tué avant d’avoir lu.
  child.stdin.end(input);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; watch(output); });
  watch('', child);
  const code = await new Promise(resolve => child.on('close', resolve));
  return { code, output };
}
const succeeds = async (...given) => { const done = await play(...given); assert.equal(done.code, 0, done.output); return done.output; };
const fails = async (...given) => { const done = await play(...given); assert.equal(done.code, 1, done.output); return done.output; };

before(async () => {
  publication = await fakePublication();
  mkdirSync(bin);
  cpSync(new URL('faux-docker.mjs', import.meta.url), join(bin, 'faux-docker.mjs'));
  if (windows) writeFileSync(join(bin, 'docker.cmd'), `@"${process.execPath}" "%~dp0faux-docker.mjs" %*\r\n`);
  else writeFileSync(join(bin, 'docker'), `#!/bin/sh\nexec "${process.execPath}" "${bin}/faux-docker.mjs" "$@"\n`, { mode: 0o755 });
  const script = readFileSync(join(repository, 'scripts/windows/canevif.ps1'), 'utf8');
  const files = [...script.slice(script.indexOf('$fichiers = @('), script.indexOf(')', script.indexOf('$fichiers = @('))).matchAll(/'([^']+)'/gu)].map(([, name]) => name);
  assert.ok(files.includes('compose.yaml') && files.length > 5);
  for (const [version, commit] of Object.entries(versions)) {
    const folder = join(root, version);
    for (const name of files) { mkdirSync(dirname(join(folder, name)), { recursive: true }); cpSync(join(repository, name), join(folder, name)); }
    cpSync(join(repository, 'scripts/windows/ancien-nom.ps1'), join(folder, 'ancien-nom.ps1'));
    placeUpdater(publication, repository, folder);
    writeFileSync(join(folder, 'canevif-linux-amd64.tar'), version);
    writeFileSync(join(folder, 'canevif.ps1'), script.replaceAll('@NUMERO@', version).replaceAll('@COMMIT@', commit));
    writeFileSync(join(folder, 'SHA256SUMS'), ['canevif-linux-amd64.tar', ...files].map(name => `${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}  ${name}\n`).join(''));
  }
});
after(async () => { await publication.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => {
  // Windows ne laisse pas déplacer ce dossier : l’essai s’y joue, et seulement sur une machine de CI, qui n’a pas de vrai Canevif.
  assert.ok(!windows || process.env.CI, 'sous Windows, cet essai efface le dossier Canevif : CI seulement');
  profile = windows ? process.env.LOCALAPPDATA : join(root, `profil-${count += 1}`);
  mkdirSync(profile, { recursive: true });
  rmSync(home(), { recursive: true, force: true });
  writeFileSync(join(bin, 'docker.json'), JSON.stringify({ commits: Object.fromEntries(Object.entries(versions).map(([version, commit]) => [`canevif:${version}`, commit])),
    formerName, volumes: {}, base: null, copies: {}, canevif: null, postgres: null, ancien: null }));
});

test('installation neuve, réglages gardés, fichier abîmé refusé, sauvegarde', async () => {
  const output = await succeeds('aaaaaaa');
  assert.match(output, /Canevif aaaaaaa is ready: https:\/\/localhost:8443/u, 'lu');
  assert.match(output, /No one was named/u);
  assert.equal(fake().canevif.acces.ecoute, '127.0.0.1');
  const key = join(root, 'aaaaaaa', 'clé $IA.txt');
  writeFileSync(key, 'essai');
  await succeeds('aaaaaaa', ['-IaAdresse', 'http://host.docker.internal:11434/v1', '-IaModele', 'modele $essai', '-IaCle', 'clé $IA.txt', '-Inscription', 'fermee', '-Reseau', 'pc-essai']);
  await succeeds('bbbbbbb', [], '\n');
  const { environnement, montages, acces } = fake().canevif;
  assert.deepEqual([environnement.CANEVIF_AI_MODEL, environnement.CANEVIF_PASSWORD_REGISTRATION, acces.hote, acces.ecoute], ['modele $$essai', '0', 'pc-essai', '0.0.0.0']);
  assert.equal(montages.length, 1);
  assert.ok(montages[0].source.endsWith('clé $$IA.txt') && montages[0].read_only === true, JSON.stringify(montages));
  rmSync(key);
  assert.match(await fails('bbbbbbb'), /-NoAi/u);
  assert.equal(serves(), 'bbbbbbb', 'signalé avant tout arrêt');
  await succeeds('bbbbbbb', ['-SansIa']);
  assert.deepEqual(fake().canevif.montages, []);
  const compose = join(root, 'bbbbbbb', 'compose.yaml'), good = readFileSync(compose);
  writeFileSync(compose, `${good}# changé\n`);
  assert.match(await fails('bbbbbbb'), /has changed/u);
  writeFileSync(compose, good);
  const before = readdirSync(join(home(), 'copies')).length;
  await succeeds('bbbbbbb', ['-Sauvegarder']);
  assert.equal(readdirSync(join(home(), 'copies')).length, before + 1);
  assert.deepEqual(fake().copies, {}, 'rien ne reste dans le volume');
  await succeeds('bbbbbbb', ['-Administrer', '-Adresse', 'personne@example.test']);
  assert.equal(fake().administre, 'personne@example.test');
});

test('les options et les réponses anglaises font la même chose que les françaises', async () => {
  const key = join(root, 'aaaaaaa', 'key.txt');
  writeFileSync(key, 'essai');
  await succeeds('aaaaaaa', ['-AiAddress', 'https://ai.example.test/v1', '-AiModel', 'm', '-AiKey', 'key.txt', '-Registration', 'closed', '-Network', 'pc-essai', '-Email', 'one@example.test']);
  const { environnement, acces } = fake().canevif;
  assert.deepEqual([environnement.CANEVIF_AI_MODEL, environnement.CANEVIF_PASSWORD_REGISTRATION, acces.ecoute, fake().administre], ['m', '0', '127.0.0.1', 'one@example.test']);
  await succeeds('bbbbbbb', ['-NoAi', '-Registration', 'open', '-Network', 'pc-essai']);
  assert.deepEqual([fake().canevif.montages, fake().canevif.environnement.CANEVIF_PASSWORD_REGISTRATION, fake().canevif.acces.ecoute], [[], '1', '0.0.0.0']);
  await fails('bbbbbbb', ['-Rollback']);
  await succeeds('bbbbbbb', ['-Rollback', '-Reopen']);
  assert.equal(serves(), 'aaaaaaa');
  await succeeds('aaaaaaa', ['-Backup']);
  await succeeds('aaaaaaa', ['-Admin', '-Email', 'two@example.test']);
  assert.equal(fake().administre, 'two@example.test');
  const folder = join(home(), 'copies', readdirSync(join(home(), 'copies')).find(name => name.startsWith('canevif-sauvegarde-')));
  assert.match(await fails('aaaaaaa', ['-Restore', folder], 'no\n'), /Nothing was changed/u);
  await succeeds('aaaaaaa', ['-Restore', folder], 'yes\n');
  await succeeds('aaaaaaa', ['-Restore', folder, '-Yes']);
  assert.match(await succeeds('aaaaaaa', ['-EraseOldName']), /nothing to erase/u);
});

test('depuis l’ancienne version : accord, retour, reprise, conteneur supprimé', async () => {
  change({ ancien: { sert: true, environnement: [`${formerName.toUpperCase()}_VISITOR_LINKS=0`, 'AUTRE=1'], montages: ['certificats:/certs'] } });
  const refused = await fails('aaaaaaa', [], 'non\n');
  assert.match(refused, /EMPTY database/u);
  assert.match(refused, /AUTRE, volume certificats/u);
  assert.equal(serves(), 'ancien');
  await succeeds('aaaaaaa', [], 'OUI\n\n');
  assert.equal(serves(), 'aaaaaaa');
  assert.equal(fake().canevif.environnement.CANEVIF_VISITOR_LINKS, '0');
  write('PostgreSQL');
  await succeeds('bbbbbbb');
  await succeeds('bbbbbbb', ['-Rollback', '-BeforePostgreSQL'], 'YES\n');
  assert.equal(serves(), 'ancien');
  await succeeds('bbbbbbb', ['-Retour']);
  assert.equal(serves(), 'bbbbbbb');
  await succeeds('bbbbbbb', ['-Retour', '-Oui']);
  // La base PostgreSQL disparue : l’ancienne, qui a ses propres données, sert toujours.
  const whole = fake();
  change({ base: null, volumes: {} });
  await fails('bbbbbbb', ['-Oui']);
  assert.deepEqual([serves(), fake().base], ['ancien', null]);
  change(whole);
  change({ ancien: null });
  await succeeds('bbbbbbb');
  assert.deepEqual(fake().base.ecrits, ['PostgreSQL']);
  assert.ok(!calls().some(call => /\bvolume (rm|prune)|down\b/u.test(call)));
});

test('une version qui change la base puis ne démarre pas : la copie revient, sauf si on a pu écrire depuis', async () => {
  await succeeds('aaaaaaa');
  write('avant');
  change({ etape: 'bbbbbbb', abimee: 'bbbbbbb' });
  assert.match(await fails('bbbbbbb'), /canevif_avant_/u);
  assert.equal(serves(), 'aaaaaaa');
  assert.deepEqual(fake().base, { etapes: [], ecrits: ['avant'] });
  assert.deepEqual([state().encours, state().archive], ['', '']);

  // La nouvelle version démarre, PowerShell est tué avant de l’écrire : on s’en sert, puis une relance échoue.
  change({ abimee: '', couper: '#canevif' });
  const cut = await play('bbbbbbb');
  assert.notEqual(cut.code, 0);
  assert.equal(serves(), 'bbbbbbb');
  assert.ok(state().encours && state().archive, JSON.stringify(state()));
  write('après');
  change({ sauvegardeRatee: true });
  assert.match(await fails('bbbbbbb', [], 'non\n'), /taken before the attempt/u);
  assert.deepEqual(fake().base.ecrits, ['avant', 'après'], 'rien ne se remplace sans accord');
  change({ sauvegardeRatee: false });
  await succeeds('bbbbbbb');
  assert.deepEqual([serves(), fake().base.ecrits], ['bbbbbbb', ['avant', 'après']]);
});

test('coupure puis relance refusée, état perdu, état vidé', async () => {
  await succeeds('aaaaaaa', ['-Inscription', 'fermee']);
  change({ couper: 'sauvegarder.sh' });
  assert.notEqual((await play('bbbbbbb')).code, 0);
  assert.equal(serves(), '');
  const compose = join(root, 'bbbbbbb', 'compose.yaml'), good = readFileSync(compose);
  writeFileSync(compose, `${good}# changé\n`);
  await fails('bbbbbbb');
  writeFileSync(compose, good);
  assert.equal(serves(), 'aaaaaaa', 'Canevif repart quand même');
  rmSync(join(home(), 'etat.json'));
  await succeeds('bbbbbbb');
  assert.equal(fake().canevif.environnement.CANEVIF_PASSWORD_REGISTRATION, '0', 'réglages retrouvés par Docker');
  writeFileSync(join(home(), 'etat.json'), '');
  assert.match(await fails('bbbbbbb'), /cannot be read/u);
  assert.equal(serves(), 'bbbbbbb');
});

test('un retour qui remettrait une IA retirée la nomme et demande un accord', async () => {
  const key = join(root, 'aaaaaaa', 'cle.txt');
  writeFileSync(key, 'essai');
  await succeeds('aaaaaaa', ['-IaAdresse', 'https://ia.example.test/v1', '-IaModele', 'modele', '-IaCle', 'cle.txt']);
  await succeeds('bbbbbbb', ['-SansIa']);
  assert.match(await fails('bbbbbbb', ['-Retour']), /previous value: CANEVIF_AI_BASE_URL, CANEVIF_AI_KEY_FILE, CANEVIF_AI_MODEL/u);
  assert.equal(serves(), 'bbbbbbb');
  await succeeds('bbbbbbb', ['-Retour', '-Rouvrir']);
  assert.equal(serves(), 'aaaaaaa');
});

/** L’installation en place telle que la laisse une version d’avant la onzième : son service, ses volumes et ses réglages à l’ancien nom. */
function age() {
  const all = fake(), folder = join(home(), state().actuelle), old = name => name.replace(/^[A-Z]+_/u, `${formerName.toUpperCase()}_`);
  const settings = JSON.parse(readFileSync(join(folder, 'reglages.json'), 'utf8')), { canevif } = settings.services;
  canevif.environment = Object.fromEntries(Object.entries(canevif.environment).map(([name, value]) => [old(name), value]));
  writeFileSync(join(folder, 'reglages.json'), JSON.stringify({ ...settings, services: { [formerName]: canevif } }));
  const volumes = Object.fromEntries(Object.entries(all.volumes).map(([name, pieces]) => [name.replace('canevif', formerName), pieces]));
  volumes[`${formerName}-data`].push('clé des liens');
  change({ volumes, sessions: 3, canevif: { ...all.canevif, service: formerName, environnement: canevif.environment } });
}

test('une installation à l’ancien nom : réglages fermés gardés, volumes suivis, retour et reprise', async () => {
  await succeeds('aaaaaaa', ['-Inscription', 'fermee']);
  age();
  write('avant');
  const kept = structuredClone(fake().volumes);
  await succeeds('bbbbbbb');
  assert.deepEqual([serves(), fake().canevif.service, fake().sessions], ['bbbbbbb', 'canevif', 0]);
  assert.deepEqual(fake().canevif.environnement, { CANEVIF_PASSWORD_REGISTRATION: '0' });
  assert.deepEqual(fake().volumes, { ...kept, 'canevif-data': ['clé des liens'], 'canevif-cles': ['mots de passe'] }, 'les anciens volumes restent');
  assert.deepEqual(fake().base.ecrits, ['avant']);

  // L’inscription rouverte depuis : le retour la referme, et l’inverse se refuse.
  await succeeds('bbbbbbb', ['-Retour']);
  assert.deepEqual([serves(), fake().canevif.service], ['aaaaaaa', formerName]);
  await succeeds('bbbbbbb', ['-Retour']);
  assert.deepEqual([serves(), fake().canevif.service], ['bbbbbbb', 'canevif']);

  // Sans dossier ni état, seuls les volumes disent l’ancien nom : la base ne se coupe pas de ses mots de passe.
  await succeeds('bbbbbbb', ['-Retour']);
  rmSync(home(), { recursive: true, force: true });
  const { 'canevif-data': _, 'canevif-cles': __, ...only } = fake().volumes;
  change({ volumes: only });
  await succeeds('bbbbbbb', [], '\n');
  assert.deepEqual([serves(), fake().volumes['canevif-cles'], fake().base.ecrits], ['bbbbbbb', ['mots de passe'], ['avant']]);
  assert.ok(!calls().some(call => /\bvolume (rm|prune)|down\b/u.test(call)));
});

test('à l’ancien nom : retour refusé s’il rouvre l’inscription, version qui ne démarre pas, coupure puis reprise', async () => {
  await succeeds('aaaaaaa');
  age();
  change({ abimee: 'bbbbbbb' });
  await fails('bbbbbbb');
  assert.deepEqual([serves(), fake().canevif.service], ['aaaaaaa', formerName]);
  change({ abimee: '', couper: 'copie.sh' });
  assert.notEqual((await play('bbbbbbb')).code, 0);
  await succeeds('bbbbbbb', ['-Inscription', 'fermee']);
  assert.deepEqual([serves(), fake().volumes['canevif-data']], ['bbbbbbb', ['clé des liens']]);
  assert.match(await fails('bbbbbbb', ['-Retour']), /lets anyone create an account/u);
  assert.equal(serves(), 'bbbbbbb');
});

test('après le passage, seuls deux petits volumes gardent l’ancien nom ; -EffacerAncienNom les efface, après accord et sans doute', async () => {
  const old = () => Object.keys(fake().volumes).filter(name => name.includes(formerName)).sort(), both = [`${formerName}-cles`, `${formerName}-data`];
  const refuses = async (reason, input = 'EFFACER\n') => {
    const said = await fails('bbbbbbb', ['-EffacerAncienNom'], input);
    assert.match(said, reason);
    assert.match(said, /Nothing was erased/u);
    assert.deepEqual(old(), both);
    assert.ok(!calls().some(call => /\bvolume rm\b/u.test(call)));
    return said;
  };
  await succeeds('aaaaaaa', ['-Inscription', 'fermee']);
  assert.match(await succeeds('aaaaaaa', ['-EffacerAncienNom']), /nothing to erase/u);
  age();
  await refuses(/former version is running/u);
  assert.match(await succeeds('bbbbbbb'), /container canevif-app-\S+-1[^]*-EraseOldName/u);
  assert.deepEqual([fake().arrete, old()], ['', both], 'le conteneur arrêté part seul, les volumes restent');
  await succeeds('bbbbbbb', ['-Retour']);
  assert.deepEqual([serves(), fake().canevif.service], ['aaaaaaa', formerName]);
  await refuses(/former version is running/u);
  await succeeds('bbbbbbb', ['-Retour']);
  assert.deepEqual([serves(), fake().arrete, old()], ['bbbbbbb', '', both]);

  for (const [values, reason] of [[{ muet: true }, /does not answer/u], [{ sansEtiquette: both[0] }, /does not carry the Canevif label/u], [{ tient: both[1] }, /container still uses/u], [{ comptes: '' }, /database does not answer/u], [{ comptes: '0|0' }, /no account/u], [{ sauvegardeRatee: true }, /disque plein/u]]) {
    change(values);
    const said = await play('bbbbbbb', ['-EffacerAncienNom'], 'EFFACER\n');
    assert.equal(said.code, 1, said.output);
    assert.match(said.output, reason);
    assert.deepEqual(old(), both);
    change({ muet: false, sansEtiquette: '', tient: '', comptes: '2|5', sauvegardeRatee: false });
  }
  const { volumes } = fake();
  change({ volumes: { ...volumes, [both[1]]: [...volumes[both[1]], 'autre pièce'] } });
  await refuses(/missing: autre pièce/u);
  change({ volumes });
  for (const answer of ['', '\n', 'oui\n', 'effacer\n']) assert.match(await refuses(/READ THIS/u, answer), /2 account\(s\) and 5 board\(s\)/u);
  assert.equal(state().avant.startsWith('aaaaaaa'), true, 'un refus garde le retour');

  const said = await succeeds('bbbbbbb', ['-EffacerAncienNom'], 'EFFACER\n');
  assert.match(said, /change of name will no longer be possible[^]*Erased/u);
  assert.deepEqual([old(), Object.keys(fake().volumes).sort(), serves()], [[], ['canevif-cles', 'canevif-data'], 'bbbbbbb']);
  assert.deepEqual(calls().filter(call => call.startsWith('volume rm')), [`volume rm canevif-app_${both[1]} canevif-app_${both[0]}`]);
  assert.ok(!calls().some(call => /\bvolume prune|down\b|--force/u.test(call)));
  await fails('bbbbbbb', ['-Retour']);
  assert.equal(serves(), 'bbbbbbb');
  await succeeds('bbbbbbb');
  assert.match(await succeeds('bbbbbbb', ['-EffacerAncienNom']), /nothing to erase/u);
});

const copies = () => readdirSync(join(home(), 'copies')).sort();

test('fenêtre fermée pendant une copie de la clé : le lancement suivant retire le conteneur resté là', async () => {
  change({ restes: ['reste1', 'reste2'] });
  await succeeds('1.0.1');
  assert.deepEqual(fake().restes, []);
  assert.ok(calls().some(call => /ps -aq --filter name=\S*canevif-cle-\S* --filter status=created$/u.test(call)), 'jamais un conteneur qui sert');
});

test('port pris : refusé avant tout, sauf s’il est tenu par ce Canevif', async () => {
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const port = String(holder.address().port);
  try {
    assert.match(await fails('aaaaaaa', ['-Port', port]), new RegExp(`[Pp]ort ${port} is already in use[^]*-Port ${Number(port) + 1}`, 'u'));
    assert.ok(!loaded(), 'rien n’est chargé ni lancé');
    change({ tientPort: 'canevif-app-canevif-1' });
    await succeeds('aaaaaaa', ['-Port', port]);
  } finally { holder.close(); }
});

test('volumes disparus, réseau ou clé d’IA faux, inscription fermée d’emblée : rien ne se tait', async () => {
  for (const wrong of ['192.168.1.300', '10.0.0', '1.2.3.4.5']) assert.match(await fails('aaaaaaa', ['-Reseau', wrong]), /is not an IPv4 address/u);
  assert.match(await fails('aaaaaaa', ['-Reseau', 'PC_MARIE']), /ipconfig/u);
  writeFileSync(join(root, 'aaaaaaa', 'vide.txt'), ' \n');
  assert.match(await fails('aaaaaaa', ['-IaAdresse', 'https://ia.example.test/v1', '-IaModele', 'm', '-IaCle', 'vide.txt']), /is empty/u);
  assert.match(await succeeds('aaaaaaa', ['-Inscription', 'fermee']), /no account[^]*canevif\.ps1" -Registration open/u);
  await succeeds('aaaaaaa', ['-Reseau', '192.168.1.20']);
  write('avant');
  change({ base: null, volumes: {} });
  assert.match(await fails('bbbbbbb', ['-Sauvegarder']), /is not in this Docker/u);
  assert.equal(fake().base, null, 'aucune base vide créée pour la copier');
  assert.match(await fails('bbbbbbb', ['-Retour']), /is not in this Docker|No previous version/u);
  assert.equal(fake().base, null);
  // Ni installation, ni retour, même avec -Oui : la base est peut-être dans un autre Docker.
  const folder = join(home(), state().actuelle);
  for (const options of [[], ['-Oui'], ['-Inscription', 'ouverte']]) {
    const refused = await fails('bbbbbbb', options, 'OUI\n');
    assert.match(refused, /is not in this Docker[^]*docker context ls[^]*rename the folder/u);
    assert.deepEqual([fake().base, existsSync(folder), calls().some(call => /\bup\b|\bload\b/u.test(call))], [null, true, false]);
  }
  // Une opération coupée avant : la remise en place ne sert pas une base vide non plus.
  writeFileSync(join(home(), 'etat.json'), JSON.stringify({ ...state(), encours: state().actuelle }));
  change({ canevif: { ...fake().canevif, sert: false } });
  await fails('bbbbbbb');
  assert.deepEqual([fake().base, serves()], [null, '']);
  // Le dossier renommé, comme le script le dit : une base neuve, ouverte à ce PC seulement.
  rmSync(home(), { recursive: true });
  const said = await succeeds('bbbbbbb');
  assert.ok(!said.includes('Copie de vos données'), said);
  assert.equal(fake().canevif.acces.ecoute, '127.0.0.1');
});

test('image d’avant effacée par un nettoyage : la mise à jour passe ; les images de trop partent', async () => {
  await succeeds('aaaaaaa');
  write('avant');
  change({ effacees: ['canevif:aaaaaaa'], images: ['canevif:0.9.0', 'autre:1.0.0', 'canevif:essai'] });
  const others = ['canevif:0.9.0', 'autre:1.0.0', 'canevif:essai'];
  await succeeds('bbbbbbb');
  assert.deepEqual([serves(), fake().base.ecrits], ['bbbbbbb', ['avant']]);
  assert.deepEqual(fake().images, [...others, 'canevif:bbbbbbb'], 'ce que ce script n’a pas posé reste');
  assert.match(await fails('bbbbbbb', ['-Retour']), /is no longer in Docker/u);
  await succeeds('1.0.0');
  assert.deepEqual(fake().images, [...others, 'canevif:bbbbbbb', 'canevif:1.0.0'], 'celle du retour reste');
  await succeeds('1.0.1');
  assert.deepEqual(fake().images, [...others, 'canevif:1.0.0', 'canevif:1.0.1'], 'seule celle qui sort du retour part');
  await succeeds('1.0.1', ['-Retour']);
  assert.equal(serves(), '1.0.0');
  // L’installation Kubernetes de ce PC est seule à nommer l’image qui sort : elle reste, et part une fois que plus rien ne la nomme.
  const cluster = join(profile, 'Canevif-Kubernetes', 'un-cluster', 'plusieurs-pods');
  mkdirSync(cluster, { recursive: true });
  writeFileSync(join(cluster, 'etat.json'), JSON.stringify({ actuelle: '1.0.1-8445', avant: 'aaaaaaa-8445' }));
  const leaving = async kept => {
    for (const version of ['aaaaaaa', 'bbbbbbb', '1.0.0']) await succeeds(version);
    assert.equal(fake().images.includes('canevif:aaaaaaa'), kept);
  };
  await leaving(true);
  rmSync(join(profile, 'Canevif-Kubernetes'), { recursive: true });
  await leaving(false);
});

test('disque plein pendant la copie, clé illisible : ni archive trompeuse, ni reste ; -Restaurer remet base et clé', async () => {
  await succeeds('aaaaaaa');
  write('un');
  change({ disquePlein: true });
  assert.match(await fails('aaaaaaa', ['-Sauvegarder']), /disk space/u);
  assert.deepEqual([copies(), fake().copies], [[], {}]);
  change({ disquePlein: false, cleIllisible: true });
  assert.match(await fails('aaaaaaa', ['-Sauvegarder']), /key of the visitor links could not/u);
  change({ cleIllisible: false });
  assert.match(await succeeds('aaaaaaa', ['-Sauvegarder']), /no key to copy/u);
  rmSync(join(home(), 'copies'), { recursive: true });
  change({ volumes: { ...fake().volumes, 'canevif-data': ['clé une'] } });
  await succeeds('aaaaaaa', ['-Sauvegarder']);
  const [first] = copies(), folder = join(home(), 'copies', first);
  assert.equal(readFileSync(join(folder, 'visitor-link-key'), 'utf8'), 'clé une');
  write('deux');
  change({ volumes: { ...fake().volumes, 'canevif-data': ['clé deux'] } });
  assert.match(await fails('aaaaaaa', ['-Restaurer', join(home(), 'absent')]), /Give the folder of a copy/u);
  await fails('aaaaaaa', ['-Restaurer', folder], 'non\n');
  assert.deepEqual(fake().base.ecrits, ['un', 'deux']);
  const homonym = readdirSync(folder).find(name => name.endsWith('.dump'));
  change({ copies: { [homonym]: 'à garder' } });
  await succeeds('aaaaaaa', ['-Restaurer', folder], 'OUI\n');
  assert.deepEqual([serves(), fake().base.ecrits, fake().volumes['canevif-data'], fake().cleRendue, fake().copies], ['aaaaaaa', ['un'], ['clé une'], true, { [homonym]: 'à garder' }], 'une archive du même nom reste');
  change({ copies: {} });
  assert.equal(copies().filter(name => name.includes('avant-restauration')).length, 1, 'la base quittée est copiée aussi');

  // Une copie d’une version plus récente : la base d’avant revient.
  await succeeds('bbbbbbb');
  change({ base: { etapes: ['1.0.1'], ecrits: ['plus récent'] } });
  const newer = join(root, 'copie-recente');
  mkdirSync(newer, { recursive: true });
  writeFileSync(join(newer, 'canevif-20260101-000099.dump'), JSON.stringify({ etapes: ['1.0.1'], ecrits: ['plus récent'] }));
  change({ base: { etapes: [], ecrits: ['un'] } });
  assert.match(await fails('bbbbbbb', ['-Restaurer', newer, '-Oui']), /running again on your former data/u);
  assert.deepEqual([serves(), fake().base.ecrits], ['bbbbbbb', ['un']]);
});

test('écrit pendant l’essai raté, ou compteur muet : la copie ne remplace rien sans accord', async () => {
  for (const doubt of [{ ecritAvantEchec: true }, { compteurMuet: true }]) {
    rmSync(home(), { recursive: true, force: true });
    change({ base: null, volumes: {}, canevif: null, postgres: null, etape: '', abimee: '', ecritAvantEchec: false, compteurMuet: false });
    await succeeds('aaaaaaa');
    write('avant');
    change({ etape: 'bbbbbbb', abimee: 'bbbbbbb', ...doubt });
    assert.match(await fails('bbbbbbb', [], 'non\n'), /was not restored/u);
    assert.deepEqual(fake().base.etapes, ['bbbbbbb'], 'la base reste');
    assert.ok(state().archive && Object.keys(fake().copies).length, 'la copie aussi');
  }
});

test('-Restaurer coupé ou raté pendant l’échange : rien n’est annoncé ni servi, et la même commande finit', async () => {
  await succeeds('aaaaaaa');
  write('un');
  await succeeds('aaaaaaa', ['-Sauvegarder']);
  const folder = join(home(), 'copies', copies()[0]);
  for (const trouble of [{ couper: 'restaurer.sh' }, { restaurationRatee: 'pendant' }]) {
    write('deux');
    change(trouble);
    const stopped = await play('aaaaaaa', ['-Restaurer', folder, '-Oui']);
    assert.notEqual(stopped.code, 0);
    assert.doesNotMatch(stopped.output, /vos données d'avant|Copie remise/u);
    assert.equal(serves(), '');
    change({ restaurationRatee: false });
    for (const options of [[], ['-Sauvegarder'], ['-Retour']]) assert.match(await fails('aaaaaaa', options), /Restoring a copy was interrupted/u);
    assert.equal(serves(), '');
    await succeeds('aaaaaaa', ['-Restaurer', folder, '-Oui']);
    assert.deepEqual([serves(), fake().base.ecrits, state().restauration], ['aaaaaaa', ['un'], '']);
  }
});

test('-Restaurer : copie tronquée ou d’une autre application, disque plein avant l’échange : Canevif sert ses données d’aujourd’hui', async () => {
  await succeeds('aaaaaaa');
  await succeeds('aaaaaaa', ['-Sauvegarder']);
  const good = join(home(), 'copies', copies()[0]);
  write('depuis');
  const wrong = join(root, `copie-abimee-${count}`);
  mkdirSync(wrong, { recursive: true });
  for (const spoiled of [{ tronquee: true }, { etrangere: true }]) {
    writeFileSync(join(wrong, 'canevif-20260101-000098.dump'), JSON.stringify({ etapes: [], ecrits: [], ...spoiled }));
    assert.match(await fails('aaaaaaa', ['-Restaurer', wrong, '-Oui']), /cannot be restored[^]*The database did not change/u);
    assert.ok(!calls().some(call => / stop\b|restaurer\.sh/u.test(call)), 'Canevif n’est pas arrêté');
    assert.deepEqual([serves(), fake().base.ecrits, state().restauration, fake().copies], ['aaaaaaa', ['depuis'], '', {}]);
  }
  // PostgreSQL repart, disque plein : il répond après un moment.
  change({ restaurationRatee: 'avant', repriseLongue: 3 });
  assert.match(await fails('aaaaaaa', ['-Restaurer', good, '-Oui']), /running again on your former data/u);
  assert.deepEqual([serves(), fake().base.ecrits, state().restauration, fake().copies], ['aaaaaaa', ['depuis'], '', {}]);
  // Après une coupure, la base peut déjà être celle de la copie : une mauvaise copie ne remet rien en service.
  // Tué pendant la copie préalable : la commande qui suit dit que Canevif est arrêté, et comment le relancer.
  change({ restaurationRatee: '', couper: 'sauvegarder.sh' });
  await play('aaaaaaa', ['-Restaurer', good, '-Oui']);
  assert.deepEqual([serves(), state().restauration], ['', '']);
  assert.match(await fails('aaaaaaa', ['-Restaurer', wrong, '-Oui']), /Canevif is stopped; to start it again/u);
  await succeeds('aaaaaaa');
  assert.deepEqual([serves(), fake().base.ecrits], ['aaaaaaa', ['depuis']]);
  change({ copies: {}, couper: 'restaurer.sh' });
  await play('aaaaaaa', ['-Restaurer', good, '-Oui']);
  assert.match(await fails('aaaaaaa', ['-Restaurer', wrong, '-Oui']), /stays stopped[^]*canevif-avant-restauration/u);
  assert.equal(serves(), '');
  await succeeds('aaaaaaa', ['-Restaurer', good, '-Oui']);
  assert.equal(serves(), 'aaaaaaa');
});

test('un autre Docker, avec son propre Canevif : aucune commande n’y fait rien', async () => {
  await succeeds('aaaaaaa');
  await succeeds('aaaaaaa', ['-Sauvegarder']);
  await succeeds('bbbbbbb');
  assert.equal(state().moteur, 'moteur-un');
  const folder = join(home(), 'copies', copies()[0]), kept = readFileSync(join(home(), 'etat.json'), 'utf8'), { moteur, ...former } = JSON.parse(kept);
  const every = [[], ['-Restaurer', folder, '-Oui'], ['-Sauvegarder'], ['-Retour', '-Rouvrir'], ['-EffacerAncienNom'], ['-MettreAJour'], ['-Administrer', '-Adresse', 'a@example.test']];
  const acts = call => /^(load|create|cp|run|start|stop|rm|exec|volume (create|rm)|image rm)|^compose (?!version)/u.test(call);
  const refused = async label => {
    for (const options of every) {
      assert.match(await fails('bbbbbbb', options, 'OUI\n'), /in another Docker/u, `${label} ${options[0]}`);
      assert.deepEqual(calls().filter(acts), [], `${label} ${options[0]}`);
    }
  };
  change({ moteur: 'moteur-deux' });
  await refused('noté');
  // Une mise à jour coupée là-bas ne se défait pas ici.
  writeFileSync(join(home(), 'etat.json'), JSON.stringify({ ...JSON.parse(kept), encours: state().actuelle }));
  change({ canevif: { ...fake().canevif, sert: false } });
  await refused('coupé');
  // L’état d’une version d’avant ne nomme aucun Docker : la base en place dit de quel dossier elle vient.
  const own = fake().postgres;
  writeFileSync(join(home(), 'etat.json'), JSON.stringify(former));
  change({ postgres: { dossier: join(root, '1.0.0-20250101-000000-1') } });
  await refused('non noté');
  change({ postgres: own });
  await succeeds('bbbbbbb');
  assert.equal(state().moteur, 'moteur-deux');
});

test('première installation coupée pendant la création de la base : la relance la refait ; une base servie, jamais', async () => {
  change({ couperBase: true });
  assert.notEqual((await play('aaaaaaa')).code, 0);
  assert.match(state().vierge, /^moteur-un\|/u);
  // Un autre Docker, ou un volume plus ancien que cette installation : rien ne s’efface.
  for (const [doubt, sure] of [[{ moteur: 'autre' }, { moteur: 'moteur-un' }], [{ baseNee: '2026-01-01T00:00:00Z' }, { baseNee: undefined }]]) {
    const kept = readFileSync(join(home(), 'etat.json')), docker = fake();
    change(doubt);
    await play('aaaaaaa');
    assert.ok(!calls().some(call => /\bvolume rm\b/u.test(call)));
    writeFileSync(join(home(), 'etat.json'), kept);
    change({ ...docker, ...sure });
  }
  // Le script n’efface jamais une base : il donne la commande.
  for (const answer of ['', 'EFFACER\n']) {
    assert.match(await fails('aaaaaaa', [], answer), /Nothing was erased[^]*docker volume rm canevif-app_postgres-data/u);
    assert.ok(!calls().some(call => /\bvolume rm\b/u.test(call)) && fake().base);
  }
  change({ base: null, postgres: null, vierge: '' });
  await succeeds('aaaaaaa');
  assert.deepEqual([serves(), state().vierge], ['aaaaaaa', '']);
  write('à garder');
  await succeeds('bbbbbbb');
  assert.deepEqual(fake().base.ecrits, ['à garder']);
  // La fenêtre fermée pendant le premier démarrage : Canevif a servi sans que ce soit noté, puis ses conteneurs ont été retirés.
  rmSync(home(), { recursive: true, force: true });
  change({ base: null, volumes: {}, canevif: null, postgres: null, couper: '#canevif' });
  assert.notEqual((await play('aaaaaaa')).code, 0);
  write('des semaines');
  change({ canevif: null, postgres: null });
  await succeeds('aaaaaaa');
  assert.deepEqual(fake().base.ecrits, ['des semaines'], 'une base qui a servi ne s’efface jamais');
  assert.ok(!calls().some(call => /\bvolume rm\b/u.test(call)));
});

test('après un retour, un réglage seul ne remet pas la version quittée sans accord', async () => {
  await succeeds('1.0.0');
  await succeeds('1.0.1');
  await succeeds('1.0.1', ['-Retour']);
  assert.match(await fails('1.0.1', ['-Inscription', 'fermee'], 'non\n'), /1\.0\.0 has been running since a rollback/u);
  assert.equal(serves(), '1.0.0');
  await succeeds('1.0.1', ['-Inscription', 'fermee'], 'OUI\n');
  assert.equal(serves(), '1.0.1');
});

const update = ['-MettreAJour'];
const loaded = () => calls().some(call => /^load\b|\bup\b/u.test(call));
const beside = () => readdirSync(root).filter(name => name.startsWith('canevif-')).sort();
const publishBoth = () => {
  publication.clear();
  // Dans le désordre, comme GitHub. Ni une version non contrôlée, ni une préversion, ni un ancien nom ne se prend, même plus récents.
  publication.publish('1.0.0', '2026-12-28T10:00:00Z');
  publication.publish('1.0.1', '2026-12-26T10:00:00Z', join(root, '1.0.1'));
  publication.publish('1.0.2', '2026-12-29T10:00:00Z', undefined, { body: 'Non contrôlée.' });
  publication.publish('1.0.3', '2026-12-29T10:00:00Z', undefined, { prerelease: true });
  publication.publish('1.0.4-rc.1', '2026-12-29T10:00:00Z');
  publication.releases.push({ ...publication.releases[0], tag_name: 'recette-canevif-fffffff' }, { ...publication.releases[0], tag_name: 'v1.0.5', draft: true });
  for (const name of beside()) rmSync(join(root, name), { recursive: true, force: true });
};

test('-MettreAJour : somme fausse ou absente, redirection étrangère, réseau coupé, rien ne s’installe ni ne reste', async () => {
  publishBoth();
  const none = await play('1.0.0', update);
  assert.equal(none.code, 3, 'rien à mettre à jour');
  assert.match(none.output, /is not installed/u);
  await succeeds('1.0.0');
  const zip = 'v1.0.1/canevif-1.0.1.zip', sums = 'v1.0.1/SHA256SUMS.txt';
  const { [zip]: data, [sums]: sum } = publication.files;
  const stops = async reason => {
    assert.match(await fails('1.0.0', update), reason);
    assert.ok(!loaded(), 'rien n’est lancé');
    assert.deepEqual([serves(), beside()], ['1.0.0', []]);
  };
  publication.files[zip] = Buffer.concat([data, Buffer.from('ajout')]);
  await stops(/sa somme diffère/u);
  publication.files[zip] = data;
  publication.files[sums] = sum.replace('1.0.1', '1.0.0');
  await stops(/n'est pas publiée/u);
  delete publication.files[sums];
  await stops(/404/u);
  publication.files[sums] = sum;
  publication.elsewhere = 'http://203.0.113.7/ailleurs';
  await stops(/Address refused: http:\/\/203\.0\.113\.7/u);
  publication.elsewhere = '';
  // Sans la marque d’une version contrôlée, page vide comprise, rien n’est pris.
  const { releases } = publication;
  for (const body of ['', null, 'Version.']) {
    publication.releases = releases.map(release => ({ ...release, body }));
    await stops(/Aucune version contrôlée/u);
  }
  publication.releases = releases;
  // Réseau coupé : plus personne n’écoute à cette adresse.
  const script = join(root, '1.0.0', 'mise-a-jour.ps1'), good = readFileSync(script);
  writeFileSync(script, good.toString().replaceAll(new URL(publication.base).port, '1'));
  await stops(/Vérifier l'accès à Internet/u);
  writeFileSync(script, good);
});

test('une version d’avant le renommage du dépôt se met à jour par la redirection de GitHub, et seulement chez lui', async () => {
  publishBoth();
  const script = join(root, '1.0.0', 'mise-a-jour.ps1'), today = readFileSync(script, 'utf8');
  const old = today.replace(`$depot = '${currentDepot}'`, `$depot = '${formerDepot}'`);
  assert.notEqual(old, today);
  writeFileSync(script, old);
  await succeeds('1.0.0');
  publication.movedTo = 'http://203.0.113.7';
  assert.match(await fails('1.0.0', update), /Address refused: http:\/\/203\.0\.113\.7/u);
  assert.deepEqual([serves(), beside()], ['1.0.0', []]);
  publication.movedTo = '';
  assert.match(await succeeds('1.0.0', update), /1\.0\.1 is published[^]*Canevif 1\.0\.1 is ready/u);
  assert.ok(publication.asked.includes('/repositories/42/releases'));
  assert.ok(publication.asked.includes(`/${formerDepot}/releases/download/v1.0.1/canevif-1.0.1.zip`));
  writeFileSync(script, today);
});

test('-MettreAJour installe la dernière contrôlée avec les mêmes réglages, sans toucher un dossier déjà là, puis se dit à jour', async () => {
  publishBoth();
  await succeeds('1.0.0', ['-Inscription', 'fermee', '-Port', '9443']);
  // Un dossier incomplet, avec un fichier de la personne.
  mkdirSync(join(root, 'canevif-1.0.1'));
  writeFileSync(join(root, 'canevif-1.0.1', 'cle-ia.txt'), 'essai');
  const output = await succeeds('1.0.0', update);
  assert.match(output, /1\.0\.0 is installed; 1\.0\.1 is published[^]*Canevif 1\.0\.1 is ready: https:\/\/localhost:9443/u);
  assert.equal(fake().canevif.environnement.CANEVIF_PASSWORD_REGISTRATION, '0');
  assert.deepEqual(beside(), ['canevif-1.0.1', 'canevif-1.0.1-2'], 'ZIP effacé, dossiers gardés');
  assert.deepEqual(readdirSync(join(root, 'canevif-1.0.1')), ['cle-ia.txt']);

  publication.asked = [];
  assert.match(await succeeds('1.0.0', update), /already up to date: 1\.0\.1/u);
  assert.ok(!loaded());
  assert.equal(publication.asked.length, 1, 'rien n’est téléchargé');

  // Un dossier entier ressert ; une version plus récente que la dernière contrôlée reste en place.
  await succeeds('1.0.1', ['-Retour']);
  assert.equal(serves(), '1.0.0');
  await succeeds('1.0.0', update);
  assert.deepEqual([serves(), beside()], ['1.0.1', ['canevif-1.0.1', 'canevif-1.0.1-2']]);
  // Plus ancienne, mais mise en ligne après : elle ne remplace pas celle en place.
  publication.releases.find(({ tag_name: tag }) => tag === 'v1.0.1').body = '**Version non contrôlée**';
  assert.match(await succeeds('1.0.0', update), /newer than the latest/u);
  assert.ok(!loaded());
  assert.equal(serves(), '1.0.1');

  // Un ZIP d’un autre contenu, déjà là : il n’est ni employé, ni changé.
  publishBoth();
  await succeeds('1.0.1', ['-Retour']);
  const own = join(root, 'canevif-1.0.1.zip');
  writeFileSync(own, 'à moi');
  await succeeds('1.0.0', update);
  assert.equal(readFileSync(own, 'utf8'), 'à moi');
  assert.deepEqual([serves(), beside()], ['1.0.1', ['canevif-1.0.1', 'canevif-1.0.1.zip']]);
  rmSync(own);
});

test('-MettreAJour retire ce qu’un téléchargement coupé a laissé, et rien d’autre', async () => {
  publishBoth();
  await succeeds('1.0.0');
  const digest = 'a'.repeat(32), gone = [`canevif-1.0.1.zip.${digest}.partiel`, 'canevif-1.0.1.neuf-999999999', 'canevif-1.0.1-2.neuf-999999999'];
  // Un dossier qu’un autre PowerShell, encore là, est en train de remplir ; puis des noms voisins, qui sont à la personne.
  const kept = [`canevif-1.0.1.neuf-${process.pid}`, 'canevif-1.0.1.zip.partiel', `canevif-notes.zip.${digest}.partiel`, 'canevif-1.0.1.neuf-essai', `mes canevif-1.0.1.zip.${digest}.partiel`];
  for (const name of [...gone, ...kept]) {
    if (name.includes('.neuf-')) { mkdirSync(join(root, name)); writeFileSync(join(root, name, 'x'), 'x'); } else writeFileSync(join(root, name), 'x');
  }
  try {
    await succeeds('1.0.0', update);
    assert.equal(serves(), '1.0.1');
    for (const name of gone) assert.ok(!existsSync(join(root, name)), `${name} part`);
    for (const name of kept) assert.ok(existsSync(join(root, name)), `${name} reste`);
  } finally { for (const name of [...gone, ...kept]) rmSync(join(root, name), { recursive: true, force: true }); }
});

test('-MettreAJour range les numéros comme des nombres, après toute version d’avant la 1.0.0', async () => {
  publishBoth();
  // La 1.0.10 vient après la 1.0.9, et toutes deux après la 1.0.1.
  for (const version of ['1.0.9', '1.0.10', '1.0.2']) publication.publish(version, '2026-12-20T10:00:00Z');
  await succeeds('aaaaaaa');
  assert.match(await fails('aaaaaaa', update), /aaaaaaa is installed; 1\.0\.10 is published/u);
  assert.equal(serves(), 'aaaaaaa');
  publishBoth();
  await succeeds('aaaaaaa', update);
  assert.equal(serves(), '1.0.1');
  await succeeds('1.0.1', ['-Retour']);
  assert.equal(serves(), 'aaaaaaa');
});

test('un processeur trop ancien pour PostgreSQL : dit avant tout arrêt, et rien ne change', async () => {
  await succeeds('aaaaaaa');
  const before = state();
  change({ processeur: 'Fatal glibc error: CPU does not support x86-64-v3' });
  assert.match(await fails('1.0.0'), /processor of this PC is too old[^]*AVX2[^]*Nothing changed/u);
  assert.deepEqual([serves(), state()], ['aaaaaaa', before]);
  assert.ok(!calls().some(call => /\bstop\b|\bup\b/u.test(call)), 'la version en place n’a pas été arrêtée');
  change({ processeur: 'autre panne' });
  assert.match(await fails('1.0.0'), /does not start on this PC[^]*autre panne/u);
  change({ processeur: '' });
  await succeeds('1.0.0');
  assert.equal(serves(), '1.0.0');
});

test('la commande à coller vérifie, reconnaît l’installation en place, ou propose d’installer', async () => {
  const place = join(root, 'canevif-colle');
  const paste = input => play('1.0.1', [], input, 'coller.ps1');
  const ready = () => { publication.clear(); publication.publish('1.0.1', '2026-12-26T10:00:00Z', join(root, '1.0.1'), { installer: place, repository }); };
  ready();
  // Laissé sur la machine de CI par les essais de Kubernetes : la question se poserait.
  rmSync(join(profile, 'Canevif-Kubernetes'), { recursive: true, force: true });
  await succeeds('aaaaaaa');
  writeFileSync(join(root, '1.0.1', 'coller.ps1'), `\uFEFF${pastedCommand(repository, publication)}\n`);
  const sums = 'v1.0.1/SHA256SUMS.txt', good = publication.files[sums];
  publication.files[sums] = good.replace(/^./u, digit => (digit === '0' ? '1' : '0'));
  const refused = await paste('');
  assert.notEqual(refused.code, 0);
  assert.match(refused.output, /Checksum missing or wrong/u);
  // Une redirection vers un autre protocole que celui de l’adresse n’est pas suivie.
  const installer = publication.files['v1.0.1/installer.ps1'];
  publication.files['v1.0.1/SHA256SUMS.txt'] = good;
  assert.ok(installer.includes("'--proto-redir', '=http'"));
  delete publication.files['v1.0.1/canevif-1.0.1.zip'];
  assert.match((await paste('')).output, /nothing was started/u);
  assert.equal(serves(), 'aaaaaaa');
  assert.ok(!existsSync(place));
  ready();
  const done = await paste('');
  assert.equal(done.code, 0, done.output);
  assert.equal(serves(), '1.0.1', done.output);
  assert.deepEqual(readdirSync(join(place, 'Canevif')), ['canevif-1.0.1']);

  // Collée de nouveau : à jour, dans le même dossier, sans télécharger le ZIP. Changé depuis, il est laissé, et un autre se fait.
  // La ligne copiée avant le renommage du dépôt mène au même endroit.
  writeFileSync(join(root, '1.0.1', 'coller.ps1'), `\uFEFF${pastedCommand(repository, publication).replace(currentDepot, formerDepot)}\n`);
  const again = await paste('');
  assert.ok(publication.asked.includes(`/${formerDepot}/releases/latest/download/installer.ps1`));
  assert.match(again.output, /already up to date: 1\.0\.1/u);
  assert.deepEqual(readdirSync(join(place, 'Canevif')), ['canevif-1.0.1']);
  const first = join(place, 'Canevif', 'canevif-1.0.1', 'compose.yaml');
  writeFileSync(first, `${readFileSync(first)}# à moi\n`);
  assert.match((await paste('')).output, /already up to date: 1\.0\.1/u);
  assert.deepEqual(readdirSync(join(place, 'Canevif')).sort(), ['canevif-1.0.1', 'canevif-1.0.1-2']);
  assert.match(readFileSync(first, 'utf8'), /# à moi/u);

  // Un PC sans Canevif : rien sans réponse, puis Docker.
  rmSync(home(), { recursive: true, force: true });
  change({ volumes: {}, base: null, copies: {}, canevif: null, postgres: null });
  const asked = await paste('\n');
  assert.notEqual(asked.code, 0);
  assert.match(asked.output, /No Canevif to update[^]*1\. With Docker[^]*3\. [^]*several pods[^]*Nothing was done/u);
  assert.equal(serves(), '');
  // Un premier essai raté laisse un état vide : la même ligne propose encore d’installer.
  change({ abimee: '1.0.1' });
  assert.notEqual((await paste('1\n')).code, 0);
  assert.deepEqual([serves(), state().actuelle], ['', '']);
  change({ abimee: '' });
  const fresh = await paste('1\n\n');
  assert.equal(fresh.code, 0, fresh.output);
  assert.equal(serves(), '1.0.1', fresh.output);
  rmSync(join(root, '1.0.1', 'coller.ps1'));
});

// Les essais qui suivent rejouent le refus vu chez une personne avec la 1.0.9 : un autre programme tient un fichier à peine décompressé.
const flag = join(root, 'tenu'), provisional = /^canevif-1\.0\.1\.neuf-\d+$/u, waiting = /Windows still refuses/u;
/** Une version assez lourde pour que sa décompression dure : l’essai a le temps d’y prendre un fichier, ou de la couper. */
function heavyVersion() {
  const folder = join(root, 'lourde'), name = 'zz-lourd.bin';
  if (existsSync(folder)) return folder;
  cpSync(join(root, '1.0.1'), folder, { recursive: true });
  const data = Buffer.alloc(96 << 20, 'canevif');
  writeFileSync(join(folder, name), data);
  writeFileSync(join(folder, 'SHA256SUMS'), `${readFileSync(join(folder, 'SHA256SUMS'), 'utf8')}${createHash('sha256').update(data).digest('hex')}  ${name}\n`);
  return folder;
}
const move = '[IO.Directory]::Move($essai, $dossier)';
function pasteFrom(name, alter = text => refusing(text, move, flag)) {
  const place = join(root, name), at = join(place, 'Canevif'), key = 'v1.0.1/installer.ps1';
  publication.clear();
  publication.publish('1.0.1', '2026-12-26T10:00:00Z', heavyVersion(), { installer: place, repository });
  publication.files[key] = alter(publication.files[key]);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(root, '1.0.1', 'coller.ps1'), `\uFEFF${pastedCommand(repository, publication)}\n`);
  return { at, folders: () => readdirSync(at).sort(), paste: watch => play('1.0.1', [], '', 'coller.ps1', watch) };
}
const marked = folder => existsSync(join(folder, '.zip-verifie'));

test('la commande à coller : un fichier tenu quelques secondes n’arrête pas l’installation', async () => {
  await succeeds('aaaaaaa');
  const { at, folders, paste } = pasteFrom('tenu-un-temps');
  const hold = await holdFolder(at, provisional, flag);
  try {
    const done = await paste(releaseOnce(hold, waiting));
    assert.ok(hold.held, 'le fichier a bien été tenu');
    assert.equal(done.code, 0, done.output);
    assert.match(done.output, waiting);
  } finally { await hold.release(); }
  assert.equal(serves(), '1.0.1');
  assert.deepEqual(folders(), ['canevif-1.0.1']);
  assert.ok(marked(join(at, 'canevif-1.0.1')));
});

test('la commande à coller : un fichier tenu jusqu’au bout, l’installation aboutit, et ses restes partent au lancement suivant', async () => {
  await succeeds('aaaaaaa');
  const { at, folders, paste } = pasteFrom('tenu-longtemps');
  const hold = await holdFolder(at, provisional, flag);
  try {
    const done = await paste();
    assert.ok(hold.held, 'le fichier a bien été tenu');
    assert.equal(done.code, 0, done.output);
    assert.match(done.output, waiting);
  } finally { await hold.release(); }
  assert.equal(serves(), '1.0.1');
  const folder = join(at, 'canevif-1.0.1');
  assert.ok(marked(folder));
  assert.ok(!existsSync(join(folder, '.en-cours')));
  for (const line of readFileSync(join(folder, 'SHA256SUMS'), 'utf8').trim().split('\n')) assert.equal(createHash('sha256').update(readFileSync(join(folder, line.slice(66)))).digest('hex'), line.slice(0, 64), line);
  // Ce qu’une fois précédente a laissé part ; ce qu’un autre PowerShell remplit, ou ce qui est à la personne, reste.
  const gone = ['canevif-1.0.9.neuf-999999999', 'canevif-1.0.1-2.neuf-999999999'], kept = [`canevif-1.0.1.neuf-${process.pid}`, 'canevif-1.0.1.neuf-essai'];
  for (const name of [...gone, ...kept]) { mkdirSync(join(at, name)); writeFileSync(join(at, name, 'x'), 'x'); }
  publication.asked = [];
  assert.match((await paste()).output, /already up to date: 1\.0\.1/u);
  assert.deepEqual(folders(), ['canevif-1.0.1', ...kept].sort());
  assert.ok(!publication.asked.some(path => path.endsWith('.zip')), 'le dossier ressert');
});

test('la commande à coller : coupée pendant qu’elle remplit le dossier final, il est écarté au lancement suivant', async () => {
  await succeeds('aaaaaaa');
  const { at, folders, paste } = pasteFrom('coupee');
  const hold = await holdFolder(at, provisional, flag), first = join(at, 'canevif-1.0.1');
  let timer;
  try {
    const cut = await paste((text, child) => { if (child) timer = setInterval(() => { if (existsSync(first)) { clearInterval(timer); child.kill('SIGKILL'); } }, 1); });
    assert.notEqual(cut.code, 0, cut.output);
  } finally { clearInterval(timer); await hold.release(); }
  assert.ok(existsSync(first) && !marked(first), 'un dossier incomplet est resté, sans sa marque');
  assert.equal(serves(), 'aaaaaaa');
  writeFileSync(join(first, 'a-moi.txt'), 'essai');
  const done = await paste();
  assert.equal(done.code, 0, done.output);
  assert.equal(serves(), '1.0.1');
  assert.deepEqual(folders(), ['canevif-1.0.1', 'canevif-1.0.1-2'], 'l’incomplet est laissé tel quel');
  assert.ok(!marked(first) && existsSync(join(first, 'a-moi.txt')) && marked(join(at, 'canevif-1.0.1-2')));
});

test('la commande à coller, deux fois dans la même fenêtre : le reste du premier essai ne gêne pas le second', async () => {
  await succeeds('aaaaaaa');
  const { at, folders, paste } = pasteFrom('meme-fenetre'), script = join(root, '1.0.1', 'coller.ps1');
  writeFileSync(script, readFileSync(script, 'utf8').replace('\uFEFF', () => `\uFEFF$reste = New-Item -ItemType Directory -Force "${at}/canevif-1.0.1.neuf-$PID"; Set-Content "$reste/mise-a-jour.ps1" 'reste'\n`));
  const done = await paste();
  assert.equal(done.code, 0, done.output);
  assert.equal(serves(), '1.0.1');
  assert.deepEqual(folders(), ['canevif-1.0.1']);
  // Le même reste, que le ménage n’a pas pu effacer.
  rmSync(join(at, 'canevif-1.0.1'), { recursive: true, force: true });
  const key = 'v1.0.1/installer.ps1', own = '$qui -eq "$PID" -or ';
  assert.equal(publication.files[key].split(own).length, 2);
  publication.files[key] = publication.files[key].replace(own, () => '');
  const direct = await paste();
  assert.equal(direct.code, 0, direct.output);
  assert.match(direct.output, /Unpacking straight/u);
  assert.deepEqual(folders(), ['canevif-1.0.1']);
  assert.ok(marked(join(at, 'canevif-1.0.1')) && !existsSync(join(at, 'canevif-1.0.1', '.en-cours')));
});

test('la commande à coller : le dossier qu’une autre fenêtre vient de poser n’est ni complété, ni effacé', async () => {
  const create = '[IO.Directory]::CreateDirectory($dossier) | Out-Null';
  // Un dossier entier, posé par renommage ; puis un dossier qu’elle est en train de remplir.
  for (const [place, name] of [['posee', 'a-elle.txt'], ['remplie', '.en-cours']]) {
    const { at, folders, paste } = pasteFrom(place, text => { assert.equal(text.split(create).length, 2); return refusing(text, move, flag).replace(create, () => `${create}; [IO.File]::WriteAllText((Join-Path $dossier '${name}'), 'x')`); });
    const hold = await holdFolder(at, provisional, flag);
    try {
      const { code, output } = await paste();
      assert.notEqual(code, 0);
      assert.match(output.replace(/\s+/gu, ' '), /Paste the same line again/u);
      assert.doesNotMatch(output, /place sur le disque/u);
    } finally { await hold.release(); }
    assert.ok(folders().includes('canevif-1.0.1'));
    assert.deepEqual(readdirSync(join(at, 'canevif-1.0.1')), [name]);
  }
});

test('la commande à coller : un accès refusé ne se dit pas manque de place, et inversement', async () => {
  const extract = '& $decompresser $essai';
  const failing = code => text => { assert.equal(text.split(extract).length, 2); return text.replace(extract, () => `throw (New-Object System.IO.IOException 'panne', ${code})`); };
  for (const [name, code, says, never] of [['refus', -2147024891, /refuses access[^]*Wait[^]*the same line/u, /disk space/u], ['plein', -2147024784, /disk space/u, /refuses access/u]]) {
    const { folders, paste } = pasteFrom(name, failing(code)), { output, code: exit } = await paste();
    const said = output.replace(/\s+/gu, ' ');
    assert.notEqual(exit, 0);
    assert.match(said, says);
    assert.doesNotMatch(said, never);
    assert.doesNotMatch(said, /(couper|desactiver|arreter|suspendre) l antivirus/iu);
    assert.deepEqual(folders(), []);
  }
});

test('-MettreAJour : un fichier tenu dans le dossier provisoire n’arrête pas la mise à jour', async () => {
  const script = join(root, '1.0.0', 'mise-a-jour.ps1'), today = readFileSync(script, 'utf8');
  writeFileSync(script, refusing(today, move, flag));
  try {
    for (const brief of [true, false]) {
      publishBoth();
      publication.publish('1.0.1', '2026-12-26T10:00:00Z', heavyVersion());
      await succeeds('1.0.0');
      const hold = await holdFolder(root, provisional, flag);
      try {
        assert.match(await succeeds('1.0.0', update, '', 'canevif.ps1', brief ? releaseOnce(hold, waiting) : undefined), waiting);
        assert.ok(hold.held, 'le fichier a bien été tenu');
      } finally { await hold.release(); }
      assert.equal(serves(), '1.0.1');
      assert.ok(beside().includes('canevif-1.0.1') && !beside().some(name => /^canevif-1\.0\.1-2|\.partiel$/u.test(name)), beside().join());
      rmSync(home(), { recursive: true, force: true });
      change({ volumes: {}, base: null, copies: {}, canevif: null, postgres: null });
    }
  } finally {
    writeFileSync(script, today);
    for (const name of beside().filter(name => name.startsWith('canevif-1.0.1'))) rmSync(join(root, name), { recursive: true, force: true });
  }
});

test('copie des données et état de l’installation : un fichier tenu un instant n’arrête rien ; tenu trop longtemps, c’est dit', async () => {
  await succeeds('aaaaaaa');
  const script = join(root, 'aaaaaaa', 'canevif.ps1'), today = readFileSync(script, 'utf8');
  const folder = join(home(), 'copies'), incomplete = /\.incomplete$/u;
  try {
    writeFileSync(script, refusing(today, '[IO.Directory]::Move($essai, $lieu)', flag));
    let hold = await holdFolder(folder, incomplete, flag);
    try { assert.match(await succeeds('aaaaaaa', ['-Sauvegarder'], '', 'canevif.ps1', releaseOnce(hold, waiting)), waiting); assert.ok(hold.held); } finally { await hold.release(); }
    assert.equal(copies().length, 1);
    assert.doesNotMatch(copies()[0], incomplete);
    hold = await holdFolder(folder, incomplete, flag);
    try {
      const said = await fails('aaaaaaa', ['-Sauvegarder']);
      assert.ok(hold.held);
      assert.match(said, /refuses access/u);
      assert.doesNotMatch(said, /place sur le disque/u);
    } finally { await hold.release(); }
    assert.deepEqual([serves(), copies().filter(name => !incomplete.test(name)).length, fake().copies], ['aaaaaaa', 1, {}]);

    writeFileSync(script, refusing(today, '[IO.File]::Replace($neuf, $fichierEtat, [NullString]::Value)', flag));
    const file = await holdFile(join(home(), 'etat.json'), flag);
    try {
      const done = await play('aaaaaaa', ['-Inscription', 'fermee'], '', 'canevif.ps1', releaseOnce(file, waiting));
      assert.equal(done.code, 0, done.output);
      assert.match(done.output, waiting);
    } finally { await file.release(); }
    assert.equal(fake().canevif.environnement.CANEVIF_PASSWORD_REGISTRATION, '0');
    assert.ok(!existsSync(join(home(), 'etat.json.neuf')));
  } finally { writeFileSync(script, today); }
});

test('les trois scripts insistent de la même façon', () => {
  const [one, ...others] = ['mise-a-jour.ps1', 'canevif.ps1', 'canevif-kubernetes.ps1'].map(name => /^function Acces-Refuse[^]*?^function Insister[^]*?^\}$/mu.exec(readFileSync(join(repository, 'scripts/windows', name), 'utf8'))?.[0]);
  assert.ok(one);
  for (const other of others) assert.equal(other, one);
});

test('une adresse de proxy recopiée par docker s’affiche sans son mot de passe', () => {
  for (const name of ['mise-a-jour.ps1', 'canevif.ps1', 'canevif-kubernetes.ps1']) {
    const script = readFileSync(join(repository, 'scripts/windows', name), 'utf8');
    const patterns = [.../function Sans-Secret.*$/mu.exec(script)[0].matchAll(/-replace '((?:[^']|'')+)', '\$1\*\*\*@'/gu)].map(([, pattern]) => new RegExp(pattern.replaceAll("''", "'").replace('(?i)', ''), 'giu'));
    assert.equal(patterns.length, 2, name);
    const shown = text => patterns.reduce((left, pattern) => left.replace(pattern, '$1***@'), text);
    assert.equal(shown('parse "http://nom:a/b@c#d@proxy.test:8080": invalid port'), 'parse "http://***@proxy.test:8080": invalid port');
    assert.equal(shown('HTTP_PROXY=nom:mot@proxy.test:8080'), 'HTTP_PROXY=***@proxy.test:8080');
    for (const kept of ['https://localhost:8443', 'pull quay.io/a/b:1.0@sha256:abcd', 'https://ghcr.io/a@sha256:abcd', 'postgres:/sauvegardes/x']) assert.equal(shown(kept), kept);
    assert.match(script, /Write-Host \(Sans-Secret \$texte\)/u, name);
  }
});

test('le script livré : seuls hôtes permis, marque d’une version contrôlée, lecture en UTF-8', () => {
  const updater = readFileSync(join(repository, 'scripts/windows/mise-a-jour.ps1'), 'utf8');
  const allowed = new RegExp(/\$hotesPermis = '([^']+)'/u.exec(updater)[1], 'u');
  for (const good of ['https://api.github.com/repos/a', 'https://github.com/a', 'https://release-assets.githubusercontent.com/a?b=c']) assert.match(good, allowed);
  for (const bad of ['http://github.com/', 'https://github.com.evil.test/', 'https://github.com@evil.test/', 'https://evil.test/?https://github.com/', 'https://a.b.githubusercontent.com.evil.test/', 'https://github.com:8443/', 'file:///github.com/']) assert.doesNotMatch(bad, allowed);
  const marker = /\$marqueControlee = '([^']+)'/u.exec(updater)[1];
  assert.ok(readFileSync(join(repository, 'scripts/agent/bouton/preparer.mjs'), 'utf8').includes(`page += '\\n\\n${marker}'`));
  // Lu par « irm … | iex » : ni marque, ni accent, que Windows PowerShell 5.1 lirait mal.
  assert.ok(readFileSync(join(repository, 'scripts/windows/installer.ps1')).every(byte => byte < 0x80));
  for (const name of ['mise-a-jour.ps1', 'canevif.ps1', 'ancien-nom.ps1']) assert.deepEqual([...readFileSync(join(repository, 'scripts/windows', name)).subarray(0, 3)], [0xef, 0xbb, 0xbf], name);
});

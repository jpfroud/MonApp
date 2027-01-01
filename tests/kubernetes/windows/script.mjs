// Joue scripts/windows/canevif-kubernetes.ps1 pour de vrai, avec un kubectl et un docker imités : décisions, refus, reprises, état gardé.
//   node --test tests/kubernetes/windows/script.mjs        POWERSHELL=powershell pour Windows PowerShell 5.1, pwsh sinon
import { sealedName as formerName } from '../../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, relative, sep } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareHttps } from '../../../server/https.mjs';
import { fakePublication, pastedCommand, placeUpdater } from '../../windows/fausse-publication.mjs';
import { holdFile, refusing, releaseOnce } from '../../windows/tenir.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'canevif-ps-'));
const bin = join(root, 'bin'), windows = process.platform === 'win32';
const versions = { aaaaaaa: 'a'.repeat(40), bbbbbbb: 'b'.repeat(40), ccccccc: 'c'.repeat(40), '1.0.0': 'd'.repeat(40), '1.0.1': 'e'.repeat(40) };
const uid = '11111111-2222-3333-4444-555555555555';
let port, server, profile, publication, count = 0;
let watch = () => {}; // Ce que l’essai fait pendant que le script parle.
let typed = '\n\n'; // La démonstration attend deux fois Entrée.

const cluster = () => JSON.parse(readFileSync(join(bin, 'cluster.json'), 'utf8'));
const change = values => writeFileSync(join(bin, 'cluster.json'), JSON.stringify({ ...cluster(), ...values }));
const calls = () => (existsSync(join(bin, 'journal.jsonl')) ? readFileSync(join(bin, 'journal.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
const did = word => calls().some(call => call.includes(word));
const state = (id = uid) => JSON.parse(readFileSync(join(profile, 'Canevif-Kubernetes', id, 'etat.json'), 'utf8').replace(/^\uFEFF/u, ''));

const play = (version, ...options) => run(version, 'canevif-kubernetes.ps1', ...options);
async function run(version, name, ...options) {
  rmSync(join(bin, 'journal.jsonl'), { force: true });
  const script = join(root, version, name);
  const shell = process.env.POWERSHELL ?? 'pwsh';
  const child = spawn(shell, ['-NoProfile', ...(windows ? ['-ExecutionPolicy', 'Bypass'] : []), '-File', script, ...options],
    { env: { ...process.env, PATH: bin + delimiter + process.env.PATH, LOCALAPPDATA: profile, XDG_DATA_HOME: profile } });
  writeFileSync(join(bin, 'pid'), String(child.pid));
  child.stdin.end(typed);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; watch(output); });
  const code = await new Promise(resolve => child.on('close', resolve));
  return { code, output };
}
const install = version => play(version, '-Port', String(port));

before(async () => {
  publication = await fakePublication();
  mkdirSync(bin);
  cpSync(new URL('faux.mjs', import.meta.url), join(bin, 'faux.mjs'));
  for (const name of ['kubectl', 'docker']) {
    if (windows) writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "%~dp0faux.mjs" ${name} %*\r\n`);
    else writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${bin}/faux.mjs" ${name} "$@"\n`, { mode: 0o755 });
  }
  for (const [version, commit] of Object.entries(versions)) {
    const folder = join(root, version);
    cpSync(join(repository, 'kubernetes'), join(folder, 'kubernetes'), { recursive: true });
    cpSync(join(repository, 'scripts/windows/ancien-nom.ps1'), join(folder, 'ancien-nom.ps1'));
    placeUpdater(publication, repository, folder);
    writeFileSync(join(folder, 'canevif-linux-amd64.tar'), version);
    writeFileSync(join(folder, 'canevif-kubernetes.ps1'), readFileSync(join(repository, 'scripts/windows/canevif-kubernetes.ps1'), 'utf8').replaceAll('@NUMERO@', version).replaceAll('@COMMIT@', commit)
      .replace('AddMinutes($minutes)', 'AddSeconds(4)')); // La base muette de l’essai ne répondra jamais.
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
    writeFileSync(join(folder, 'SHA256SUMS'), files.map(path => `${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${relative(folder, path).split(sep).join('/')}\n`).join(''));
  }
  // Le vrai HTTPS de Canevif, avec son certificat inconnu du poste : le script doit savoir le lire.
  const https = await prepareHttps({ ownFile: join(root, 'https.pem'), name: 'localhost' });
  server = https.createServer((request, response) => response.end(request.url === '/api/ready' ? '{"ok":true}' : ''));
  const free = createServer();
  await new Promise(resolve => free.listen(0, '127.0.0.1', resolve));
  ({ port } = free.address());
  await new Promise(resolve => free.close(resolve));
});
const listen = () => new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
const close = async () => { if (server?.listening) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); };
after(async () => { await close(); await publication.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(async () => {
  await close();
  // Windows ne laisse pas déplacer ce dossier : l’essai s’y joue, et seulement sur une machine de CI, qui n’a pas de vrai Canevif.
  assert.ok(!windows || process.env.CI, 'sous Windows, cet essai efface le dossier Canevif-Kubernetes : CI seulement');
  profile = windows ? process.env.LOCALAPPDATA : join(root, `profil-${count += 1}`);
  mkdirSync(profile, { recursive: true });
  rmSync(join(profile, 'Canevif-Kubernetes'), { recursive: true, force: true });
  writeFileSync(join(bin, 'cluster.json'), JSON.stringify({ server: 'https://127.0.0.1:6443', docker: 'npipe:////./pipe/dockerDesktopLinuxEngine', uid, formerName, pose: null,
    commits: Object.fromEntries(Object.entries(versions).map(([version, commit]) => [`canevif:${version.includes('.') ? '' : 'recette-'}${version}`, commit])) }));
});

test('un autre cluster, ou un Docker distant, est refusé sans rien changer', async () => {
  for (const [values, reason] of [[{ server: 'https://203.0.113.7:6443' }, /not the one of Docker Desktop/u], [{ docker: 'ssh://ailleurs' }, /another computer/u]]) {
    const before = cluster();
    change(values);
    const { code, output } = await install('aaaaaaa');
    assert.equal(code, 1, output);
    assert.match(output, reason);
    assert.ok(!did('apply') && !did('load') && !did('delete'));
    writeFileSync(join(bin, 'cluster.json'), JSON.stringify(before));
  }
});

test('un Canevif posé autrement n’est ni mis à jour, ni ramené, ni retiré', async () => {
  // L’état d’un autre cluster ne change rien : il est rangé à part.
  change({ uid: uid.replaceAll('1', '9') });
  // Personne n’écoute encore : le script le dit et finit bien.
  const first = await install('aaaaaaa');
  assert.equal(first.code, 0, first.output);
  assert.match(first.output, /port-forward/u);
  change({ uid, pose: { version: 'ailleurs', port: 443, marque: '', attendre: 0 } });
  for (const options of [['-Port', String(port)], ['-Retour'], ['-Desinstaller']]) {
    const { code, output } = await play('bbbbbbb', ...options);
    assert.equal(code, 1, output);
    assert.ok(!did('apply') && !did('delete'), output);
  }
  assert.equal(cluster().pose.version, 'ailleurs');
});

test('première installation coupée : la même commande la reprend, sans sauvegarde impossible', async () => {
  change({ couper: `aaaaaaa-${port}` });
  const cut = await install('aaaaaaa');
  assert.notEqual(cut.code, 0);
  assert.ok(cluster().pose, cut.output);
  assert.equal(state().servi, '');
  change({ sauvegardeRatee: true });
  await listen();
  const { code, output } = await install('aaaaaaa');
  assert.equal(code, 0, output);
  assert.match(output, /Canevif is ready: https:\/\/localhost:/u, 'HTTPS lu');
  assert.ok(!output.includes('WARNING'), 'ouvert sur ce PC seulement');
  assert.ok(!did('--from=cronjob/canevif-postgres-sauvegarde'));
  assert.equal(state().servi, 'oui');
});

test('installation finie par Kubernetes seul, la fenêtre fermée : la suite sauvegarde, et un échec ramène la version d’avant', async () => {
  change({ couper: `aaaaaaa-${port}` });
  assert.notEqual((await install('aaaaaaa')).code, 0);
  assert.equal(state().servi, '');
  const { espaces } = cluster();
  espaces.canevif.ecrits = { 'canevif-postgres': 7 };
  // Muette, elle ne dit pas si elle a servi : rien ne se pose sans accord.
  change({ espaces, baseMuette: 'canevif-postgres-0' });
  await listen();
  const silent = await install('bbbbbbb');
  assert.equal(silent.code, 1);
  assert.match(silent.output, /without a backup[^]*Nothing was changed|Nothing was changed/u);
  assert.ok(!did('apply'));
  change({ baseMuette: '', refuse: `bbbbbbb-${port}` });
  const refused = await install('bbbbbbb');
  assert.equal(refused.code, 1);
  assert.ok(did('--from=cronjob/canevif-postgres-sauvegarde'), refused.output);
  assert.equal(cluster().pose.version, `aaaaaaa-${port}`);
});

test('image d’avant effacée, port changé, sauvegarde à la demande, données disparues', async () => {
  await listen();
  const [a, b] = Object.keys(versions).map(version => `${version}-${port}`);
  assert.match((await play('aaaaaaa', '-Administrateur', 'moi@example.test')).output, /is not installed in this cluster/u);
  assert.match((await play('aaaaaaa', '-Desinstaller')).output, /nothing to remove/u);
  await close();
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const fresh = await install('aaaaaaa');
  assert.equal(fresh.code, 0, fresh.output);
  await opening;
  assert.equal((await play('aaaaaaa', '-Sauvegarder')).code, 0);
  assert.equal((await play('bbbbbbb')).code, 0);
  change({ effacees: ['canevif:recette-aaaaaaa'] });
  const missing = await play('bbbbbbb', '-Retour');
  assert.equal(missing.code, 1);
  assert.match(missing.output, /is no longer in Docker, nor in the cluster/u);
  assert.ok(!did('apply'), 'rien ne s’arrête');
  assert.equal(cluster().pose.version, b);
  change({ effacees: [] });
  assert.equal((await play('bbbbbbb', '-Port', String(port + 1))).code, 0);
  assert.deepEqual([state().actuelle, state().avant], [`bbbbbbb-${port + 1}`, a], 'changer de port garde la version d’avant');
  // L’espace effacé, l’état de ce PC resté : jamais « prêt » sur une base vide sans accord.
  change({ pose: null, espaces: {} });
  const emptied = await play('bbbbbbb');
  assert.equal(emptied.code, 1);
  assert.match(emptied.output, /EMPTY database[^]*Nothing was changed/u);
  assert.ok(!did('apply'));
  // La note restée, le volume effacé ; puis deux bases sans note : aucune ne se choisit d’office.
  const old = `${formerName}-postgres`;
  for (const [left, reason] of [[{ donnees: 'canevif', volumes: [] }, /EMPTY database/u], [{ donnees: 'canevif', volumes: [old] }, /no longer in the namespace[^]*annotate/u],
    [{ volumes: [old, 'canevif-postgres'] }, /Two databases[^]*annotate/u], [{ volumes: [old, 'canevif-postgres'], lesDeux: true }, /Two databases[^]*annotate/u],
    [{ donnees: 'canevif', volumes: ['canevif-postgres'], efface: 'canevif-postgres' }, /asked to erase the volume 'canevif-postgres'[^]*pg_dump[^]* cp /u]]) {
    change({ pose: null, espaces: { canevif: { copies: [], ...left } } });
    const doubtful = await play('bbbbbbb');
    assert.equal(doubtful.code, 1);
    assert.match(doubtful.output, reason);
    assert.ok(!did('apply'));
    assert.deepEqual(place().copies, []);
    if (!left.efface) continue;
    // Le retirer du cluster arrêterait la base, donc effacerait le volume.
    change({ pose: { version: 'bbbbbbb', port, marque: 'canevif-kubernetes.ps1' } });
    const removed = await play('bbbbbbb', '-Desinstaller');
    assert.equal(removed.code, 1);
    assert.match(removed.output, /do not stop anything[^]*pg_dump/u);
    assert.ok(!did('delete'));
  }
});

test('après une mise à jour, l’image qui sort du retour s’efface, elle seule, et pas si une autre installation la nomme', async () => {
  await listen();
  const three = Object.keys(versions).slice(0, 3), name = version => `canevif:${version.includes('.') ? '' : 'recette-'}${version}`;
  // Le port est celui de l’essai, tenu par le faux Canevif : la première pose s’y fait pendant qu’il est fermé.
  const through = async named => {
    rmSync(join(profile, 'Canevif-Kubernetes', uid), { recursive: true, force: true });
    change({ pose: null, espaces: {}, retirees: [] });
    await close();
    const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
    for (const version of three) {
      const done = await install(version);
      assert.equal(done.code, 0, done.output);
      if (version === three[1]) assert.deepEqual(cluster().retirees, [], 'celle du retour reste');
    }
    await opening;
    assert.deepEqual(cluster().retirees, named ? [] : [name(three[0])]);
    assert.ok(!calls().some(call => call.includes('rm') && call.some(word => /^(?:-f|--force)$/u.test(word))));
  };
  await through(false);
  // Avec canevif.ps1, puis sur un autre cluster.
  for (const [folder, file, text] of [[['Canevif', '1.0.0-20260101-000000-1'], 'reglages.json', { 'x-canevif': { image: name(three[0]) } }], [['Canevif-Kubernetes', 'un-autre'], 'etat.json', { actuelle: `${three[0]}-8443` }]]) {
    const place = join(profile, ...folder);
    mkdirSync(place, { recursive: true });
    writeFileSync(join(place, file), JSON.stringify(text));
    await through(true);
    rmSync(place, { recursive: true });
  }
});

test('mise à jour, retour coupé puis repris, version refusée, retrait', async () => {
  const [a, b, c] = Object.keys(versions).map(version => `${version}-${port}`);
  // Le port ne s’ouvre qu’une fois Canevif posé, comme le fait Docker Desktop.
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const fresh = await install('aaaaaaa');
  assert.equal(fresh.code, 0, fresh.output);
  await opening;
  // Sans sauvegarde, rien ne change.
  change({ sauvegardeRatee: true });
  assert.equal((await install('bbbbbbb')).code, 1);
  assert.ok(!did('apply'));
  assert.equal(cluster().pose.version, a);
  change({ sauvegardeRatee: false });
  assert.equal((await play('bbbbbbb')).code, 0, 'le port se retrouve seul');
  assert.deepEqual([cluster().pose.version, state().actuelle, state().avant], [b, b, a]);

  change({ couper: a });
  assert.notEqual((await play('bbbbbbb', '-Retour')).code, 0);
  const resumed = await play('bbbbbbb', '-Retour');
  assert.equal(resumed.code, 0, resumed.output);
  assert.deepEqual([cluster().pose.version, state().actuelle, state().avant], [a, a, b], 'le retour repris va bien à l’ancienne');

  change({ refuse: c });
  const refused = await install('ccccccc');
  assert.equal(refused.code, 1);
  assert.match(refused.output, /The previous version is running again/u);
  assert.deepEqual([cluster().pose.version, state().actuelle, state().avant], [a, a, b]);

  change({ refuse: b });
  assert.match((await play('aaaaaaa', '-Retour')).output, /Nothing changed/u);
  assert.deepEqual([cluster().pose.version, state().actuelle, state().avant], [a, a, b]);

  // Le dossier de ce PC a disparu : l’installation se reconnaît à sa marque, et se sauvegarde quand même.
  rmSync(join(profile, 'Canevif-Kubernetes'), { recursive: true });
  change({ refuse: '' });
  const found = await play('bbbbbbb');
  assert.equal(found.code, 0, found.output);
  assert.equal(cluster().pose.port, port);
  assert.ok(did('--from=cronjob/canevif-postgres-sauvegarde'));

  assert.equal((await play('bbbbbbb', '-Desinstaller')).code, 0);
  const [removed] = calls().filter(call => call.includes('delete'));
  assert.ok(!/secret|persistentvolumeclaim|pvc|namespace/iu.test(removed.join(' ').replace('--context', '')), removed.join(' '));
});

test('plusieurs pods : une installation à part, le schéma avant les pods, la version d’avant gardée pour les pages ouvertes', async () => {
  const several = (version, ...options) => play(version, '-PlusieursPods', ...options);
  const written = name => readFileSync(join(profile, 'Canevif-Kubernetes', uid, 'plusieurs-pods', name, 'installation/kustomization.yaml'), 'utf8');
  const [a, b] = ['aaaaaaa', 'bbbbbbb'].map(version => `${version}-${port}`);
  /** Le port s’ouvre dès que `placed` : une installation neuve refuse un port déjà pris. */
  const opened = async (placed, work) => {
    await close();
    const opening = (async () => { while (!placed()) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
    const answer = await work;
    await opening;
    return answer;
  };
  assert.equal((await opened(() => cluster().pose, install('aaaaaaa'))).code, 0);
  assert.match((await several('aaaaaaa', '-Demonstration')).output, /Install first/u);
  assert.match((await play('aaaaaaa', '-Demonstration')).output, /add -MultiplePods/u);
  assert.match((await play('aaaaaaa', '-MultiplePods', '-Demo')).output, /Install first/u, 'les mêmes, en anglais');

  await close();
  const fresh = await opened(() => cluster().pods?.version, several('aaaaaaa', '-Port', String(port)));
  assert.equal(fresh.code, 0, fresh.output);
  assert.match(fresh.output, /-MultiplePods -Admin YOUR-ADDRESS/u);
  assert.match(written(a), /docker-desktop-plusieurs-pods/u);
  assert.ok(!written(a).includes('canevif-precedent'), 'aucune version d’avant à la première');
  assert.equal(cluster().pods.version, 'aaaaaaa');

  assert.equal((await several('bbbbbbb')).code, 0);
  assert.match(written(b), /version-precedente.*canevif-precedent, newName: canevif, newTag: recette-aaaaaaa/su);
  assert.ok(did('--from=cronjob/canevif-postgres-sauvegarde'));

  // Un schéma refusé laisse les pods d’avant, puis le retour les remet.
  change({ schemaRate: true });
  const stopped = await several('aaaaaaa');
  assert.equal(stopped.code, 1);
  assert.match(stopped.output, /the pods did not change/u);
  assert.equal(cluster().pods.version, 'bbbbbbb');
  change({ schemaRate: false });
  assert.equal((await play('bbbbbbb', '-MultiplePods', '-Rollback')).code, 0);
  assert.equal(cluster().pods.version, 'aaaaaaa');
  assert.match(written(a), /canevif-precedent, newName: canevif, newTag: recette-bbbbbbb/u);

  const before = cluster().pods.noms, [, holder] = before;
  const shown = await several('aaaaaaa', '-Demonstration');
  assert.equal(shown.code, 0, shown.output);
  assert.match(shown.output, new RegExp(`2\\. ${holder} is stopped[^]*Another one took its place: (?!.*${holder}\\b)[^]*Every pod is new`, 'u'));
  assert.equal(cluster().pods.noms.filter(name => before.includes(name)).length, 0);

  assert.equal((await play('aaaaaaa', '-Context', 'docker-desktop', '-OtherCluster', '-MultiplePods', '-Uninstall')).code, 0);
  assert.deepEqual([cluster().pods.version, cluster().pose.version], ['', a], 'l’autre installation n’a pas bougé');
});

test('une installation à l’ancien nom : données copiées une fois, échec sans perte, retour, coupure en pleine copie', async () => {
  const [a, b] = ['aaaaaaa', 'bbbbbbb'].map(version => `${version}-${port}`), old = `${formerName}-postgres`;
  const place = () => cluster().espaces.canevif;
  // Le port ne s’ouvre qu’une fois Canevif posé ; sinon le script l’attend 30 s à chaque lancement.
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const placed = await install('aaaaaaa');
  assert.equal(placed.code, 0, placed.output);
  await opening;
  // Telle que la laisse une version d’avant la onzième.
  const written = join(profile, 'Canevif-Kubernetes', uid, a, 'installation/kustomization.yaml');
  writeFileSync(written, readFileSync(written, 'utf8').replace('kind: Service, name: canevif', `kind: Service, name: ${formerName}`));
  change({ sessions: 3, espaces: { canevif: { volumes: [old], copies: [], bases: [old] } }, pose: { ...cluster().pose, famille: formerName } });

  change({ copieRatee: true });
  const failed = await play('bbbbbbb');
  assert.equal(failed.code, 1, failed.output);
  assert.match(failed.output, /could not be copied/u);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille, place().donnees], [a, formerName, formerName], 'l’ancienne sert, sur ses volumes');

  change({ copieRatee: false, espaces: { canevif: { ...place(), copies: [] } } });
  // La copie est faite, puis le cluster refuse la nouvelle version : personne n’y a écrit.
  change({ refuse: b });
  assert.equal((await play('bbbbbbb')).code, 1);
  assert.deepEqual([cluster().pose.version, place().donnees, place().copies], [a, formerName, [`${old} > canevif-postgres`]]);

  change({ refuse: '', espaces: { canevif: { ...place(), copies: [] } } });
  const passed = await play('bbbbbbb');
  assert.equal(passed.code, 0, passed.output);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille, place().donnees, cluster().sessions], [b, 'canevif', 'canevif', 0]);
  assert.deepEqual([place().copies, place().volumes], [[`${old} > canevif-postgres`], [old, 'canevif-postgres']]);
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.equal(place().copies.length, 1, 'une mise à jour suivante ne copie rien');

  assert.equal((await play('bbbbbbb', '-Retour')).code, 0);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille, place().copies.at(-1)], [a, formerName, `canevif-postgres > ${old}`], 'le retour emporte les données d’aujourd’hui');

  // Coupé en pleine copie, plus rien n’est en place : les deux chemins restent ouverts.
  change({ pose: null, espaces: { canevif: { ...place(), donnees: formerName } } });
  const states = join(profile, 'Canevif-Kubernetes', uid, 'etat.json');
  writeFileSync(states, JSON.stringify({ actuelle: b, avant: a, servi: 'oui' }));
  const back = await play('bbbbbbb', '-Retour');
  assert.equal(back.code, 0, back.output);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille], [a, formerName]);
  assert.ok(!calls().some(call => /persistentvolumeclaim|secret/u.test(call.join(' ')) && call.includes('delete')));
});

test('une version qui a servi un instant puis est tombée : ce qui y a été écrit suit, ou le script dit où c’est', async () => {
  const [a, b] = ['aaaaaaa', 'bbbbbbb'].map(version => `${version}-${port}`), old = `${formerName}-postgres`;
  const place = () => cluster().espaces.canevif;
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const placed = await install('aaaaaaa');
  assert.equal(placed.code, 0, placed.output);
  await opening;
  const written = join(profile, 'Canevif-Kubernetes', uid, a, 'installation/kustomization.yaml');
  writeFileSync(written, readFileSync(written, 'utf8').replace('kind: Service, name: canevif', `kind: Service, name: ${formerName}`));
  const posed = cluster().pose;
  const start = () => change({ tombe: '', refuse: '', baseMuette: '', espaces: { canevif: { volumes: [old], copies: [], bases: [old], ecrits: { [old]: 40 } } }, pose: { ...posed, version: a, famille: formerName } });

  start();
  change({ tombe: b });
  const carried = await play('bbbbbbb');
  assert.equal(carried.code, 1, carried.output);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille, place().donnees], [a, formerName, formerName], carried.output);
  assert.equal(place().ecrits[old], 45, `les cinq écritures suivent\n${carried.output}`);
  assert.match(carried.output, /what was written in it is kept[^]*The previous version is running again/u);

  // Personne n’a écrit : les volumes d’avant servent tels quels, sans seconde copie.
  start();
  change({ refuse: b });
  const untouched = await play('bbbbbbb');
  assert.equal(untouched.code, 1, untouched.output);
  assert.deepEqual([place().copies, place().ecrits[old]], [[`${old} > canevif-postgres`], 40]);
  assert.ok(!/est repris|ATTENTION/u.test(untouched.output), untouched.output);
  assert.deepEqual(place().bases, [old], 'la base de l’essai manqué ne tourne plus');
  // Laissée en marche par un script d’avant, elle s’arrête avant que la copie suivante change ses fichiers.
  change({ refuse: '', espaces: { canevif: { ...place(), bases: [old, 'canevif-postgres'] } } });
  const again = await play('bbbbbbb');
  assert.equal(again.code, 0, again.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits['canevif-postgres']], [b, 'canevif', 40]);

  writeFileSync(join(profile, 'Canevif-Kubernetes', uid, 'etat.json'), JSON.stringify({ actuelle: a, avant: '', servi: 'oui' }));

  // La nouvelle base ne répond plus : rien ne peut suivre, et le script le dit.
  start();
  change({ tombe: b, baseMuette: 'canevif-postgres-0' });
  const asked = await play('bbbbbbb');
  assert.equal(asked.code, 1, asked.output);
  assert.match(asked.output, /WARNING[^]*access removed[^]*Canevif is stopped[^]*First error: /u);
  assert.deepEqual([cluster().pose, place().donnees, place().ecrits], [null, 'canevif', { [old]: 40, 'canevif-postgres': 45 }], 'sans accord, les données d’avant ne servent pas');

  // Un refus n’enferme pas : -Retour repose la question, et l’ancienne version sert dès l’accord.
  assert.equal((await play('bbbbbbb', '-Retour')).code, 1);
  assert.equal(place().donnees, 'canevif');
  typed = 'YES\n';
  const mute = await play('bbbbbbb', '-Retour');
  typed = '\n\n';
  assert.equal(mute.code, 0, mute.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits], [a, formerName, { [old]: 40, 'canevif-postgres': 45 }], 'rien n’est effacé');
  assert.match(mute.output, /WARNING[^]*'canevif-postgres'/u);

  // Le même refus, puis la base répond de nouveau : -Retour rapporte tout, sans question.
  start();
  writeFileSync(join(profile, 'Canevif-Kubernetes', uid, 'etat.json'), JSON.stringify({ actuelle: a, avant: '', servi: 'oui' }));
  change({ tombe: b, baseMuette: 'canevif-postgres-0' });
  assert.equal((await play('bbbbbbb')).code, 1);
  change({ baseMuette: '' });
  const healed = await play('bbbbbbb', '-Retour');
  assert.equal(healed.code, 0, healed.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits[old]], [a, formerName, 45]);
});

test('base neuve perdue : même après une mise à jour relancée ou une désinstallation, -Retour ramène l’ancienne version, avec accord', async () => {
  const [a, b] = ['aaaaaaa', 'bbbbbbb'].map(version => `${version}-${port}`), old = `${formerName}-postgres`;
  const place = () => cluster().espaces.canevif;
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const begun = await install('bbbbbbb');
  assert.equal(begun.code, 0, begun.output);
  await opening;
  const former = join(profile, 'Canevif-Kubernetes', uid, a, 'installation');
  mkdirSync(former, { recursive: true });
  writeFileSync(join(former, 'kustomization.yaml'), readFileSync(join(profile, 'Canevif-Kubernetes', uid, b, 'installation/kustomization.yaml'), 'utf8').replace('kind: Service, name: canevif', `kind: Service, name: ${formerName}`));
  const posed = cluster().pose, ecrits = { [old]: 40, 'canevif-postgres': 45 };
  const states = () => writeFileSync(join(profile, 'Canevif-Kubernetes', uid, 'etat.json'), JSON.stringify({ actuelle: b, avant: a, servi: 'oui' }));
  const back = async () => {
    typed = 'YES\n';
    const answer = await play('bbbbbbb', '-Retour');
    typed = '\n\n';
    assert.equal(answer.code, 0, answer.output);
    assert.match(answer.output, /WARNING[^]*access removed/u);
    assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits], [a, formerName, ecrits], answer.output);
  };

  // La mise à jour relancée a reposé l’application : la sauvegarde du retour échoue sur la base muette.
  states();
  change({ sauvegardeRatee: true, baseMuette: 'canevif-postgres-0', pose: posed, espaces: { canevif: { volumes: [old, 'canevif-postgres'], copies: [], ecrits, donnees: 'canevif', bases: ['canevif-postgres'] } } });
  await back();

  // Base retirée après un arrêt brutal, et trop abîmée pour se réparer : la copie la refuse avant d’avoir touché aux volumes d’avant.
  states();
  change({ sauvegardeRatee: false, baseMuette: '', arretSale: 'abîmée', pose: null, espaces: { canevif: { volumes: [old, 'canevif-postgres'], copies: [], ecrits, donnees: 'canevif', bases: [] } } });
  await back();

  // Seulement coupée net : relancée, elle se répare, et tout suit sans question.
  states();
  const stopped = { volumes: [old, 'canevif-postgres'], copies: [], donnees: 'canevif', bases: [] };
  change({ arretSale: true, pose: null, espaces: { canevif: { ...stopped, ecrits } } });
  const repaired = await play('bbbbbbb', '-Retour');
  assert.equal(repaired.code, 0, repaired.output);
  assert.ok(!repaired.output.includes('WARNING'), repaired.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits[old]], [a, formerName, 45], repaired.output);

  // Accord donné, puis script tué pendant que l’ancienne version démarre : elle finit par servir, et quelqu’un y écrit. Rien ne se choisit seul.
  const cut = async () => {
    states();
    change({ couper: a, baseMuette: 'canevif-postgres-0', arretSale: false, pose: null, espaces: { canevif: { ...stopped, ecrits, bases: ['canevif-postgres'] } } });
    typed = 'YES\n';
    await play('bbbbbbb', '-Retour');
    typed = '\n\n';
    assert.deepEqual([cluster().pose.version, place().donnees, place().essai], [a, 'canevif', formerName]);
    change({ baseMuette: '', espaces: { canevif: { ...place(), ecrits: { ...ecrits, [old]: 47 } } } });
  };
  const choose = async (word, ...options) => { typed = `${word}\n`; const chosen = await play('bbbbbbb', ...options); typed = '\n\n'; return chosen; };
  await cut();
  for (const options of [[], ['-Retour']]) {
    const unsure = await play('bbbbbbb', ...options);
    assert.equal(unsure.code, 1, unsure.output);
    assert.match(unsure.output, /WARNING: a rollback was interrupted[^]*Nothing changed/u);
    assert.deepEqual([cluster().pose.version, place().essai, place().copies], [a, formerName, []], 'l’ancienne sert toujours');
  }
  // Une base muette ne se choisit pas : elle bloquerait la suite. La question revient.
  change({ baseMuette: `${old}-0` });
  const silent = await choose('ANCIENNE');
  assert.equal(silent.code, 1, silent.output);
  assert.match(silent.output, /does not answer[^]*NEW/u);
  assert.deepEqual([place().donnees, place().essai], ['canevif', formerName]);
  // Port pris, donc arrêt juste après la réponse : l’ancienne ne reçoit déjà plus rien.
  change({ baseMuette: '' });
  const halted = await choose('NEW');
  assert.match(halted.output, /[Pp]ort \d+ is already in use/u);
  assert.deepEqual([cluster().pose, place().donnees, place().essai, place().ecrits], [null, 'canevif', undefined, { [old]: 47, 'canevif-postgres': 45 }]);
  await close();
  const opened = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const newer = await play('bbbbbbb');
  await opened;
  assert.equal(newer.code, 0, newer.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().essai, place().ecrits, place().copies], [b, 'canevif', undefined, { [old]: 47, 'canevif-postgres': 45 }, []], newer.output);
  await cut();
  const formerKept = await choose('ANCIENNE');
  assert.equal(formerKept.code, 0, formerKept.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().essai, place().ecrits['canevif-postgres']], [b, 'canevif', undefined, 47], formerKept.output);
  await cut();
  const stays = await choose('OLD', '-Retour');
  assert.equal(stays.code, 0, stays.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().essai, place().ecrits[old], place().copies], [a, formerName, undefined, 47, []], stays.output);

  // Accord donné, mais l’ancienne version ne démarre pas non plus : ses données ne prennent jamais la place de celles d’aujourd’hui.
  // Même si le cluster refuse aussi de la retirer.
  for (const [broken, bases] of [[{ baseMuette: 'canevif-postgres-0', arretSale: false, retraitRate: true }, ['canevif-postgres']], [{ baseMuette: 'canevif-postgres-0', arretSale: false }, ['canevif-postgres']], [{ baseMuette: '', arretSale: 'abîmée' }, []]]) {
    states();
    change({ ...broken, refuse: a, pose: null, espaces: { canevif: { ...stopped, ecrits, bases } } });
    typed = 'YES\n';
    const neither = await play('bbbbbbb', '-Retour');
    typed = '\n\n';
    assert.equal(neither.code, 1, neither.output);
    assert.match(neither.output, /does not start either[^]*current data is in the volume 'canevif-postgres'/u);
    assert.doesNotMatch(neither.output, /Nothing changed/u);
    assert.deepEqual([cluster().pose, place().donnees, place().ecrits, place().bases], [null, 'canevif', ecrits, broken.retraitRate ? [old] : []], neither.output);
    assert.equal(place().essai, broken.retraitRate ? formerName : undefined);
    change({ retraitRate: false });
    assert.ok(!place().copies.includes(`${old} > canevif-postgres`), neither.output);
  }
  // Et la mise à jour relancée les retrouve, sans rien copier.
  change({ refuse: '', baseMuette: '', arretSale: false });
  await close(); // Rien ne sert : le port est libre jusqu’à ce que Canevif soit posé.
  const reopening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const resumed = await play('bbbbbbb');
  await reopening;
  assert.equal(resumed.code, 0, resumed.output);
  assert.deepEqual([cluster().pose.version, place().donnees, place().ecrits], [b, 'canevif', ecrits]);

  // Un refus laisse tout en place, et ne relance ni ne copie rien derrière.
  states();
  change({ sauvegardeRatee: true, baseMuette: 'canevif-postgres-0', pose: posed, espaces: { canevif: { ...stopped, ecrits, bases: ['canevif-postgres'] } } });
  const declined = await play('bbbbbbb', '-Retour');
  assert.equal(declined.code, 1, declined.output);
  assert.match(declined.output, /Canevif is stopped[^]*without options, it starts version bbbbbbb/u);
  assert.doesNotMatch(declined.output, /Nothing changed/u);
  assert.deepEqual([cluster().pose, place().donnees, place().copies], [null, 'canevif', []]);

  // Le volume d’avant porte la marque d’une copie coupée : pas même la question.
  states();
  change({ incomplet: old, espaces: { canevif: { ...stopped, ecrits, bases: ['canevif-postgres'] } } });
  typed = 'YES\n';
  const partial = await play('bbbbbbb', '-Retour');
  typed = '\n\n';
  assert.equal(partial.code, 1, partial.output);
  assert.match(partial.output, /is incomplete/u);
  assert.deepEqual([cluster().pose, place().donnees, place().ecrits], [null, 'canevif', ecrits], partial.output);

  // Une base qui répond, elle, ne se quitte pas sans sauvegarde.
  states();
  change({ sauvegardeRatee: true, baseMuette: '', incomplet: '', arretSale: false, pose: posed, espaces: { canevif: { volumes: [old, 'canevif-postgres'], copies: [], ecrits, donnees: 'canevif', bases: ['canevif-postgres'] } } });
  assert.equal((await play('bbbbbbb', '-Retour')).code, 1);
  assert.deepEqual([cluster().pose.version, place().donnees], [b, 'canevif']);
});

/** Une installation de la dixième, avec tout ce qu’un vrai cluster en montre. */
async function former() {
  const a = `aaaaaaa-${port}`, names = ['data', 'postgres', 'postgres-sauvegarde'].map(name => `${formerName}-${name}`);
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  const placed = await install('aaaaaaa');
  assert.equal(placed.code, 0, placed.output);
  await opening;
  const written = join(profile, 'Canevif-Kubernetes', uid, a, 'installation/kustomization.yaml');
  writeFileSync(written, readFileSync(written, 'utf8').replace('kind: Service, name: canevif', `kind: Service, name: ${formerName}`));
  change({ espaces: { canevif: { volumes: names, copies: [], bases: [`${formerName}-postgres`], ecrits: { [`${formerName}-postgres`]: 40 },
    reglages: { 'canevif-gm59b2hk25': 'canevif', 'canevif-cles-script': 'canevif', [`${formerName}-postgres-mfb4hfc25d`]: 'canevif', [`${formerName}-postgres-sauvegarde-k48ckdhfd8`]: 'canevif' },
    secrets: { 'canevif-base': 'canevif-cles', 'canevif-cles': 'canevif-cles', [`${formerName}-postgres-tls`]: 'canevif-cles' } } }, pose: { ...cluster().pose, famille: formerName } });
  return names;
}
const place = () => cluster().espaces.canevif;
/** Tout ce que l’espace garde, sauf ce qui porte le nom d’aujourd’hui et sert. */
const leftovers = () => [...Object.keys(place().reglages), ...Object.keys(place().secrets), ...place().volumes].filter(name => name.includes(formerName)).sort();

test('après le passage, seuls les anciens volumes gardent l’ancien nom ; le retour repose le reste', async () => {
  const names = await former();
  // Une version qui ne démarre pas ne range rien : celle d’avant sert, avec ses réglages.
  change({ refuse: `bbbbbbb-${port}` });
  assert.equal((await play('bbbbbbb')).code, 1);
  assert.ok(place().secrets[`${formerName}-postgres-tls`] && place().reglages[`${formerName}-postgres-mfb4hfc25d`]);
  change({ refuse: '' });
  const passed = await play('bbbbbbb');
  assert.equal(passed.code, 0, passed.output);
  assert.deepEqual(leftovers(), names, `un objet non prévu garde l’ancien nom\n${passed.output}`);
  assert.match(passed.output, /were no longer used: [^]*volumes from before the change of name are kept[^]*-EraseOldName/u);
  const mine = `canevif-bbbbbbb0${String(port).slice(0, 2)}`;
  assert.deepEqual(Object.keys(place().reglages).sort(), [mine, 'canevif-postgres-mfb4hfc25d', 'canevif-postgres-sauvegarde-k48ckdhfd8']);

  const back = await play('bbbbbbb', '-Retour');
  assert.equal(back.code, 0, back.output);
  assert.equal(cluster().pose.famille, formerName);
  assert.ok(place().secrets[`${formerName}-postgres-tls`] && place().reglages[`${formerName}-postgres-mfb4hfc25d`], 'le retour repose ce qui était parti');
  const forth = await play('bbbbbbb', '-Retour');
  assert.equal(forth.code, 0, forth.output);
  assert.deepEqual(leftovers(), names);

  // Qui a déjà la onzième, et ses restes : la même commande relancée suffit.
  change({ espaces: { canevif: { ...place(), reglages: { ...place().reglages, [`${formerName}-postgres-mfb4hfc25d`]: 'canevif', 'canevif-gm59b2hk25': 'canevif', 'mes-reglages': 'canevif' }, secrets: { ...place().secrets, [`${formerName}-postgres-tls`]: 'canevif-cles' } } } });
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.deepEqual([leftovers(), place().reglages['canevif-gm59b2hk25'], place().reglages['mes-reglages']], [names, undefined, 'canevif'], 'ce que Canevif n’a pas nommé reste');
  // Encore cité par un Job d’une version d’avant : il reste.
  change({ espaces: { canevif: { ...place(), reglages: { ...place().reglages, 'canevif-cles-script': 'canevif-reglages' }, montes: ['canevif-cles-script'] } } });
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.ok(place().reglages['canevif-cles-script']);
  change({ espaces: { canevif: { ...place(), montes: [] } } });
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.equal(place().reglages['canevif-cles-script'], undefined);
  // Un certificat fourni par quelqu’un d’autre reste.
  change({ espaces: { canevif: { ...place(), secrets: { ...place().secrets, [`${formerName}-postgres-tls`]: 'ailleurs' } } } });
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.equal(place().secrets[`${formerName}-postgres-tls`], 'ailleurs');
});

test('-EffacerAncienNom : refuse au moindre doute, demande un accord exact, puis n’efface que les anciens volumes', async () => {
  const names = await former(), [data, base] = names;
  const erase = async word => { typed = `${word}\n`; const done = await play('bbbbbbb', '-EffacerAncienNom'); typed = '\n\n'; return done; };
  // La dixième sert encore.
  const early = await erase('EFFACER');
  assert.equal(early.code, 1, early.output);
  assert.deepEqual(place().volumes, names);

  const passed = await play('bbbbbbb');
  assert.equal(passed.code, 0, passed.output);
  const read = 'base=7723521651232981024\njour=2026-12-26 08:10 UTC\narret=1800000000\ncotes=1\netat=lu', all = [...names, 'canevif-postgres'];
  change({ espaces: { canevif: { ...place(), lus: { [base]: read, [data]: 'cle=c1e\netat=lu' } } } });
  const sound = cluster();
  const doubts = [
    ['retour coupé', { essai: formerName }, /rollback to the previous version was interrupted/u],
    ['données notées ailleurs', { donnees: formerName }, /is not recorded/u],
    ['programme d’avant', { restent: [`statefulset.apps/${base}`] }, /still there: /u],
    ['volume sans étiquette', { sansEtiquette: data }, /without the Canevif label/u],
    ['volume encore monté', { montes: [data] }, /still uses/u],
    ['base dans un autre volume', { sert: 'ailleurs' }, /is not in the volume/u],
    ['aucun compte', { compte: '0|0' }, /no account/u],
    ['autre base', { lus: { ...place().lus, [base]: read.replace('base=7', 'base=8') } }, /does not come from the one/u],
    ['ancien volume incomplet', { lus: { ...place().lus, [base]: 'etat=incomplet' } }, /is incomplete[^]*-Rollback to the end/u],
    ['date de la copie inconnue', { nee: 0 }, /does not say when the copy was made/u],
    ['ancienne base qui a servi depuis', { nee: 1799999999 }, /changed after the move[^]*-Rollback to the end/u],
    ['arrêt illisible', { lus: { ...place().lus, [base]: read.replace(/arret=\d+/u, 'arret=') } }, /could not be read/u],
    ['autre clé des liens', { cle: 'autre' }, /key of the visitor links/u],
  ];
  for (const [label, values, reason] of doubts) {
    writeFileSync(join(bin, 'cluster.json'), JSON.stringify({ ...sound, espaces: { canevif: { ...sound.espaces.canevif, ...values } } }));
    const refused = await erase('EFFACER');
    assert.equal(refused.code, 1, `${label}\n${refused.output}`);
    assert.match(refused.output, reason, label);
    assert.match(refused.output, /Nothing was erased/u, label);
    assert.deepEqual(place().volumes, all, label);
  }
  writeFileSync(join(bin, 'cluster.json'), JSON.stringify({ ...sound, sauvegardeRatee: true }));
  const unsaved = await erase('EFFACER');
  assert.equal(unsaved.code, 1, unsaved.output);
  assert.deepEqual(place().volumes, all, 'sans sauvegarde relue, rien ne s’efface');
  change({ sauvegardeRatee: false });
  for (const word of ['', 'OUI', 'effacer']) {
    const refused = await erase(word);
    assert.equal(refused.code, 1, refused.output);
    assert.match(refused.output, /2 account\(s\) and 7 board\(s\)[^]*erased for good[^]*2026-12-26[^]*1 database\(s\)[^]*no longer be possible[^]*Nothing was erased/u);
    assert.deepEqual([place().volumes, state().avant], [all, `aaaaaaa-${port}`]);
  }

  change({ garde: 'Retain' });
  const erased = await erase('ERASE');
  assert.equal(erased.code, 0, erased.output);
  assert.deepEqual([place().volumes, leftovers(), state().avant, cluster().pose.famille], [['canevif-postgres'], [], '', 'canevif'], erased.output);
  assert.match(erased.output, /keeps the content[^]*disque-/u);
  const [gone, ...others] = calls().filter(call => call.includes('delete') && call.includes('persistentvolumeclaim'));
  assert.deepEqual([gone.filter(word => word.includes('postgres') || word.includes('data')), others], [names, []], 'par leur nom exact, une seule fois');

  const back = await play('bbbbbbb', '-Retour');
  assert.equal(back.code, 1);
  assert.match(back.output, /No previous version/u);
  assert.match((await erase('EFFACER')).output, /nothing to erase/u);
  assert.equal((await play('bbbbbbb')).code, 0);
  assert.deepEqual(leftovers(), []);
});

test('-EffacerAncienNom, après une version de plus au nouveau nom : le retour reste possible, et un refus ne promet pas une sortie qui n’existe pas', async () => {
  const names = await former(), [data, base] = names;
  for (const version of ['bbbbbbb', 'ccccccc']) { const done = await play(version); assert.equal(done.code, 0, done.output); }
  const erase = async () => { typed = 'EFFACER\n'; const done = await play('ccccccc', '-EffacerAncienNom'); typed = '\n\n'; return done; };
  const lus = { [base]: 'base=7723521651232981024\njour=2026-12-26 08:10 UTC\narret=1800000000\ncotes=0\netat=lu', [data]: 'cle=c1e\netat=lu' };
  // L’ancienne base a servi depuis la copie : -Retour ne mène plus à elle.
  change({ espaces: { canevif: { ...place(), lus, nee: 1799999999 } } });
  const refused = await erase();
  assert.equal(refused.code, 1, refused.output);
  assert.match(refused.output, /changed after the move[^]*Leave them: they do not get in the way/u);
  assert.doesNotMatch(refused.output, /-Retour jusqu'au bout/u);
  assert.deepEqual(place().volumes, [...names, 'canevif-postgres']);
  change({ espaces: { canevif: { ...place(), nee: undefined } } });
  const erased = await erase();
  assert.equal(erased.code, 0, erased.output);
  assert.deepEqual([place().volumes, state().avant], [['canevif-postgres'], `bbbbbbb-${port}`]);
  const back = await play('ccccccc', '-Retour');
  assert.equal(back.code, 0, back.output);
  assert.deepEqual([cluster().pose.version, cluster().pose.famille, place().volumes], [`bbbbbbb-${port}`, 'canevif', ['canevif-postgres']]);
});

test('-MettreAJour reconnaît l’installation en place, à un ou plusieurs pods, et n’en crée pas une autre', async () => {
  publication.clear();
  publication.publish('1.0.1', '2026-12-26T10:00:00Z', join(root, '1.0.1'));
  publication.publish('1.0.0', '2026-12-25T10:00:00Z');
  const none = await play('aaaaaaa', '-MettreAJour');
  assert.equal(none.code, 3, 'rien à mettre à jour');
  assert.match(none.output, /is not installed/u);

  const opening = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await play('aaaaaaa', '-Port', String(port), '-PlusieursPods')).code, 0);
  await opening;
  const done = await play('aaaaaaa', '-MettreAJour');
  assert.equal(done.code, 0, done.output);
  assert.deepEqual([cluster().pods.version, cluster().pods.port, cluster().pose], ['1.0.1', port, null], done.output);
  const same = await play('aaaaaaa', '-MettreAJour');
  assert.equal(same.code, 0, same.output);
  assert.match(same.output, /already up to date: 1\.0\.1/u);
  assert.ok(!did('apply') && !did('load'));

  // Deux installations : la question se pose, et rien ne change sans réponse.
  await close();
  const placed = await install('aaaaaaa');
  assert.equal(placed.code, 0, placed.output);
  const asked = await play('aaaaaaa', '-MettreAJour');
  assert.equal(asked.code, 1);
  assert.match(asked.output, /1\. Kubernetes with one pod, aaaaaaa[^]*2\. Kubernetes with several pods, 1\.0\.1[^]*Nothing was done/u);
  assert.match((await play('aaaaaaa', '-MettreAJour', '-PlusieursPods')).output, /already up to date/u);
  change({ pose: { ...cluster().pose, marque: 'autre' }, pods: { ...cluster().pods, version: '' } });
  assert.match((await play('aaaaaaa', '-MettreAJour')).output, /did not install/u);
  rmSync(join(root, 'canevif-1.0.1'), { recursive: true, force: true });
});

test('la commande à coller met à jour l’installation à plusieurs pods, et aucune autre', async () => {
  const place = join(root, 'colle');
  publication.clear();
  publication.publish('1.0.1', '2026-12-26T10:00:00Z', join(root, '1.0.1'), { installer: place, repository });
  const opening = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await play('aaaaaaa', '-Port', String(port), '-PlusieursPods')).code, 0);
  await opening;
  const sums = 'v1.0.1/SHA256SUMS.txt', good = publication.files[sums];
  // Sa marque d’ordre des octets : Windows PowerShell 5.1 lirait mal un fichier sans elle. Collée, la commande n’en a pas besoin.
  writeFileSync(join(root, 'aaaaaaa', 'coller.ps1'), `\uFEFF${pastedCommand(repository, publication)}\n`);
  publication.files[sums] = good.replace(/^./u, digit => (digit === '0' ? '1' : '0'));
  const refused = await run('aaaaaaa', 'coller.ps1');
  assert.notEqual(refused.code, 0);
  assert.match(refused.output, /Checksum missing or wrong/u);
  assert.deepEqual([existsSync(place), cluster().pods.version], [false, 'aaaaaaa']);
  publication.files[sums] = good;
  const done = await run('aaaaaaa', 'coller.ps1');
  assert.equal(done.code, 0, done.output);
  assert.deepEqual([cluster().pods.version, cluster().pods.port, cluster().pose], ['1.0.1', port, null], done.output);
  // Retirée, il ne reste que son état : la même ligne propose d’installer, et reprend.
  await close();
  assert.equal((await play('1.0.1', '-PlusieursPods', '-Desinstaller')).code, 0);
  const returning = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  typed = '3\n';
  const again = await run('aaaaaaa', 'coller.ps1');
  typed = '\n\n';
  assert.equal(again.code, 0, again.output);
  await returning;
  assert.match(again.output, /No Canevif to update/u);
  assert.equal(cluster().pods.version, '1.0.1');
  rmSync(join(root, 'aaaaaaa', 'coller.ps1'));
});

test('l’état de l’installation tenu un instant par un autre programme : la mise à jour attend et finit', async () => {
  const first = await install('aaaaaaa');
  assert.equal(first.code, 0, first.output);
  await listen();
  const script = join(root, 'bbbbbbb', 'canevif-kubernetes.ps1'), today = readFileSync(script, 'utf8'), flag = join(root, 'tenu');
  writeFileSync(script, refusing(today, '[IO.File]::Replace($neuf, $fichierEtat, [NullString]::Value)', flag));
  const file = await holdFile(join(profile, 'Canevif-Kubernetes', uid, 'etat.json'), flag);
  watch = releaseOnce(file, /Windows still refuses/u);
  try {
    const done = await install('bbbbbbb');
    assert.equal(done.code, 0, done.output);
    assert.match(done.output, /Windows still refuses/u);
    assert.match(state().actuelle, /^bbbbbbb/u);
  } finally { watch = () => {}; await file.release(); writeFileSync(script, today); }
});

test('un processeur trop ancien pour PostgreSQL : dit avant de toucher à la version en place, sur le nœud de sa base', async () => {
  const first = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await play('aaaaaaa', '-Port', String(port), '-PlusieursPods')).code, 0);
  await first;
  await close();
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await install('aaaaaaa')).code, 0);
  await opening;
  for (const options of [[], ['-PlusieursPods']]) {
    change({ processeur: 'Fatal glibc error: CPU does not support x86-64-v3' });
    const before = state(), { pose, pods } = cluster();
    const { code, output } = await play('1.0.0', ...options);
    assert.equal(code, 1, output);
    assert.match(output, /processor of this cluster is too old[^]*was not touched/u);
    assert.deepEqual([state(), cluster().pose, cluster().pods.version], [before, pose, pods.version]);
    assert.ok(!calls().some(call => call.includes('apply') && call.includes('-k') && !call.includes('--dry-run=client')), 'rien n’est posé');
    assert.equal(cluster().espaces[options.length ? 'canevif-pods' : 'canevif'].noeud, 'noeud-de-la-base');
    change({ processeur: '' });
  }
  const done = await play('1.0.0');
  assert.equal(done.code, 0, done.output);
  assert.equal(cluster().pose.version, `1.0.0-${port}`);
  // Le retour repose l’image sous son nom d’avant la 1.0.0.
  assert.equal((await play('1.0.0', '-Retour')).code, 0);
  assert.match(readFileSync(join(profile, 'Canevif-Kubernetes', uid, `aaaaaaa-${port}`, 'installation', 'kustomization.yaml'), 'utf8'), /newTag: recette-aaaaaaa/u);
  assert.match(readFileSync(join(profile, 'Canevif-Kubernetes', uid, `1.0.0-${port}`, 'installation', 'kustomization.yaml'), 'utf8'), /newTag: 1\.0\.0 /u);
});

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

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'canevif-ps-'));
const bin = join(root, 'bin'), windows = process.platform === 'win32';
const versions = { aaaaaaa: 'a'.repeat(40), bbbbbbb: 'b'.repeat(40), ccccccc: 'c'.repeat(40) };
const uid = '11111111-2222-3333-4444-555555555555';
let port, server, profile, publication, count = 0;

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
  child.stdin.end('\n\n'); // La démonstration attend deux fois Entrée.
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; });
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
    writeFileSync(join(folder, 'canevif-kubernetes.ps1'), readFileSync(join(repository, 'scripts/windows/canevif-kubernetes.ps1'), 'utf8').replaceAll('@COURT@', version).replaceAll('@COMMIT@', commit));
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
    commits: Object.fromEntries(Object.entries(versions).map(([version, commit]) => [`canevif:recette-${version}`, commit])) }));
});

test('un autre cluster, ou un Docker distant, est refusé sans rien changer', async () => {
  for (const [values, reason] of [[{ server: 'https://203.0.113.7:6443' }, /pas celui de Docker Desktop/u], [{ docker: 'ssh://ailleurs' }, /autre ordinateur/u]]) {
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
  assert.match(output, /Canevif est prêt : https:\/\/localhost:/u, 'accents et HTTPS lus');
  assert.ok(!output.includes('ATTENTION'), 'ouvert sur ce PC seulement');
  assert.ok(!did('--from=cronjob/canevif-postgres-sauvegarde'));
  assert.equal(state().servi, 'oui');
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
  assert.match(refused.output, /La version d'avant sert de nouveau/u);
  assert.deepEqual([cluster().pose.version, state().actuelle, state().avant], [a, a, b]);

  change({ refuse: b });
  assert.match((await play('aaaaaaa', '-Retour')).output, /Rien n'a changé/u);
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
  assert.match((await several('aaaaaaa', '-Demonstration')).output, /Installer d'abord/u);
  assert.match((await play('aaaaaaa', '-Demonstration')).output, /ajouter -PlusieursPods/u);

  await close();
  const fresh = await opened(() => cluster().pods?.version, several('aaaaaaa', '-Port', String(port)));
  assert.equal(fresh.code, 0, fresh.output);
  assert.match(fresh.output, /-PlusieursPods -Administrateur VOTRE-ADRESSE/u);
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
  assert.match(stopped.output, /les pods n'ont pas changé/u);
  assert.equal(cluster().pods.version, 'bbbbbbb');
  change({ schemaRate: false });
  assert.equal((await several('bbbbbbb', '-Retour')).code, 0);
  assert.equal(cluster().pods.version, 'aaaaaaa');
  assert.match(written(a), /canevif-precedent, newName: canevif, newTag: recette-bbbbbbb/u);

  const before = cluster().pods.noms, [, holder] = before;
  const shown = await several('aaaaaaa', '-Demonstration');
  assert.equal(shown.code, 0, shown.output);
  assert.match(shown.output, new RegExp(`2\\. ${holder} est arrêté[^]*Un autre a pris sa place : (?!.*${holder}\\b)[^]*Tous les pods sont neufs`, 'u'));
  assert.equal(cluster().pods.noms.filter(name => before.includes(name)).length, 0);

  assert.equal((await several('aaaaaaa', '-Desinstaller')).code, 0);
  assert.deepEqual([cluster().pods.version, cluster().pose.version], ['', a], 'l’autre installation n’a pas bougé');
});

test('une installation à l’ancien nom : données copiées une fois, échec sans perte, retour, coupure en pleine copie', async () => {
  const [a, b] = ['aaaaaaa', 'bbbbbbb'].map(version => `${version}-${port}`), old = `${formerName}-postgres`;
  const place = () => cluster().espaces.canevif;
  // Le port ne s’ouvre qu’une fois Canevif posé ; sinon le script l’attend 30 s à chaque lancement.
  const opening = (async () => { while (!cluster().pose) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await install('aaaaaaa')).code, 0);
  await opening;
  // Telle que la laisse une version d’avant la onzième.
  const written = join(profile, 'Canevif-Kubernetes', uid, a, 'installation/kustomization.yaml');
  writeFileSync(written, readFileSync(written, 'utf8').replace('kind: Service, name: canevif', `kind: Service, name: ${formerName}`));
  change({ sessions: 3, espaces: { canevif: { volumes: [old], copies: [] } }, pose: { ...cluster().pose, famille: formerName } });

  change({ copieRatee: true });
  const failed = await play('bbbbbbb');
  assert.equal(failed.code, 1, failed.output);
  assert.match(failed.output, /n'a pas pu être copié/u);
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

test('-MettreAJour reconnaît l’installation en place, à un ou plusieurs pods, et n’en crée pas une autre', async () => {
  publication.clear();
  publication.publish('bbbbbbb', '2026-12-26T10:00:00Z', join(root, 'bbbbbbb'));
  publication.publish('aaaaaaa', '2026-12-25T10:00:00Z');
  const none = await play('aaaaaaa', '-MettreAJour');
  assert.equal(none.code, 1);
  assert.match(none.output, /n'est pas installé/u);

  const opening = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await play('aaaaaaa', '-Port', String(port), '-PlusieursPods')).code, 0);
  await opening;
  const done = await play('aaaaaaa', '-MettreAJour');
  assert.equal(done.code, 0, done.output);
  assert.deepEqual([cluster().pods.version, cluster().pods.port, cluster().pose], ['bbbbbbb', port, null], done.output);
  const same = await play('aaaaaaa', '-MettreAJour');
  assert.equal(same.code, 0, same.output);
  assert.match(same.output, /déjà à jour : bbbbbbb/u);
  assert.ok(!did('apply') && !did('load'));

  // Deux installations : la question se pose, et rien ne change sans réponse.
  await close();
  assert.equal((await install('aaaaaaa')).code, 0);
  const asked = await play('aaaaaaa', '-MettreAJour');
  assert.equal(asked.code, 1);
  assert.match(asked.output, /1\. Kubernetes à un pod, aaaaaaa[^]*2\. Kubernetes à plusieurs pods, bbbbbbb[^]*Rien n'a été fait/u);
  assert.match((await play('aaaaaaa', '-MettreAJour', '-PlusieursPods')).output, /déjà à jour/u);
  change({ pose: { ...cluster().pose, marque: 'autre' }, pods: { ...cluster().pods, version: '' } });
  assert.match((await play('aaaaaaa', '-MettreAJour')).output, /n'a pas installé/u);
  rmSync(join(root, 'canevif-bbbbbbb'), { recursive: true, force: true });
});

test('la commande à coller du guide met à jour l’installation à plusieurs pods, et aucune autre', async () => {
  publication.clear();
  publication.publish('aaaaaaa', '2026-12-25T10:00:00Z');
  publication.publish('bbbbbbb', '2026-12-26T10:00:00Z', join(root, 'bbbbbbb'));
  const opening = (async () => { while (!cluster().pods?.version) await new Promise(resolve => setTimeout(resolve, 50)); await listen(); })();
  assert.equal((await play('aaaaaaa', '-Port', String(port), '-PlusieursPods')).code, 0);
  await opening;
  const place = join(root, 'colle'), sums = 'recette-canevif-bbbbbbb/SHA256-TELECHARGEMENTS.txt', good = publication.files[sums];
  // Sa marque d’ordre des octets : Windows PowerShell 5.1 lirait mal un fichier sans elle. Collée, la commande n’en a pas besoin.
  writeFileSync(join(root, 'aaaaaaa', 'coller.ps1'), `\uFEFF${pastedCommand(repository, publication, 'bbbbbbb', place)}\n`);
  publication.files[sums] = good.replace(/^./u, digit => (digit === '0' ? '1' : '0'));
  const refused = await run('aaaaaaa', 'coller.ps1');
  assert.notEqual(refused.code, 0);
  assert.match(refused.output, /Somme absente ou fausse/u);
  assert.deepEqual([existsSync(place), cluster().pods.version], [false, 'aaaaaaa']);
  publication.files[sums] = good;
  const done = await run('aaaaaaa', 'coller.ps1');
  assert.equal(done.code, 0, done.output);
  assert.deepEqual([cluster().pods.version, cluster().pods.port, cluster().pose], ['bbbbbbb', port, null], done.output);
  rmSync(join(root, 'aaaaaaa', 'coller.ps1'));
});

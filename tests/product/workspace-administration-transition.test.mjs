import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore, inspectWorkspaceAdministrationMigration, installFacilitatorV3Migration, installVisitorHistoryV13Migration,
  installVisitorOptionsMigration, installWorkspaceAdministrationMigration } from '../../server/store.mjs';
import { inspectWorkspaceAdministrationObjects, workspaceAdministrationContract, workspaceAdministrationObjects } from '../../server/workspace-administration-schema.mjs';
import { spaceOpeningsObjects } from '../../server/space-openings-schema.mjs';
import { backupMonApp } from '../../scripts/backup.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { account, request, temporaryDatabase } from './support.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const consent = { legacyDrained: true, rollbackReady: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const schemaOf = db => db.prepare('SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
/** Les deux préversions publiées avant ce contrat, prises dans l’historique et exécutées telles quelles. */
const previousReleases = ['21e63d8', 'e45dd7c'];
const known = commit => { try { git('cat-file', '-e', `${commit}^{commit}`); return true; } catch { return false; } };
const extracted = [];
after(() => Promise.all(extracted.map(directory => rm(directory, { recursive: true, force: true }))));

async function previousStore(commit) {
  const directory = await mkdtemp(join(tmpdir(), `monapp-${commit}-`));
  extracted.push(directory);
  await writeFile(join(directory, 'release.tar'), git('archive', commit, 'server', 'package.json'));
  execFileSync('tar', ['-xf', 'release.tar'], { cwd: directory });
  await symlink(join(root, 'node_modules'), join(directory, 'node_modules'));
  return (await import(pathToFileURL(join(directory, 'server/store.mjs')).href)).createStore;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const opened = new Set();
  t.after(async () => { for (const resource of opened) resource.close(); await database.close(); });
  const track = resource => { opened.add(resource); return resource; };
  const close = resource => { opened.delete(resource); resource.close(); };
  const open = (create = createStore, options = {}) => track(create(database.path, {}, {}, undefined, options));
  const store = open();
  const [owner, admin, member] = ['Nour', 'Camille', 'Luc'].map(name => store.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const organization = store.organizations.create(owner.id, 'Atelier');
  const join = (target, person, digit) => {
    target.organizations.createInvite(organization.id, owner.id, digit.repeat(64), Date.now() + 60_000);
    return target.organizations.redeemInvite(digit.repeat(64), person.id);
  };
  join(store, admin, 'a');
  join(store, member, 'b');
  close(store);
  const db = track(new DatabaseSync(database.path));
  const roles = target => target.organizations.members(organization.id, owner.id).map(person => [person.name, person.role]);
  const appoint = person => db.prepare('INSERT INTO organization_admins VALUES (?, ?, ?, 1)').run(organization.id, person.id, owner.id);
  return { path: database.path, db, open, close, track, owner, admin, member, organization, join, roles, appoint };
}

test('a classic start never installs the contract, and refuses one that is partial or altered', async t => {
  const f = await fixture(t);
  const before = schemaOf(f.db);
  f.close(f.open());
  assert.deepEqual(schemaOf(f.db), before);
  assert.equal(inspectWorkspaceAdministrationObjects(f.db), 'absent');
  await assert.rejects(migrateWorkspaceAdministration(f.path, f.path + '.refus', { legacyDrained: true }), /image de retour/u);
  assert.equal(existsSync(f.path + '.refus'), false);
  assert.deepEqual(await migrateWorkspaceAdministration(f.path, f.path + '.avant', consent), { migrated: true });
  assert.deepEqual(await migrateWorkspaceAdministration(f.path, f.path + '.encore', consent), { migrated: false });
  assert.equal(inspectWorkspaceAdministrationObjects(f.db), workspaceAdministrationContract);
  const after = schemaOf(f.db);
  assert.deepEqual(after.filter(({ name }) => ![...workspaceAdministrationObjects, 'organization_visitor_options', ...spaceOpeningsObjects].includes(name)), before, 'aucun objet existant ne change');
  f.close(f.open());
  assert.deepEqual(schemaOf(f.db), after);
  f.db.exec('DROP TRIGGER organization_suspension_bars_membership');
  assert.throws(() => f.open(), incompatible);
  assert.throws(() => f.open(createStore, { rolling: true }), incompatible);
});

test('the database keeps guests and administrators apart, whichever is written first', async t => {
  const f = await fixture(t);
  await migrateWorkspaceAdministration(f.path, f.path + '.avant', consent);
  const guest = person => f.db.prepare('INSERT INTO organization_guests VALUES (?, ?, ?, 1)').run(f.organization.id, person.id, f.owner.id);
  f.appoint(f.admin);
  for (const person of [f.admin, f.owner]) assert.throws(() => guest(person), /monapp_guest_administrator/u);
  guest(f.member);
  assert.throws(() => f.appoint(f.member), /monapp_guest_administrator/u);
});

test('backup and restore carry every table of the contract', async t => {
  const f = await fixture(t);
  await migrateWorkspaceAdministration(f.path, f.path + '.avant', consent);
  f.appoint(f.admin);
  f.db.prepare("INSERT INTO organization_color_palettes VALUES (?, 1, '[\"#112233\"]')").run(f.organization.id);
  await backupMonApp(f.path, f.path + '.copie');
  await backupMonApp(f.path + '.copie', f.path + '.restauree');
  const restored = f.track(createStore(f.path + '.restauree'));
  assert.equal(restored.administrationInstalled(), true);
  assert.deepEqual(f.roles(restored), [['Nour', 'owner'], ['Camille', 'administrator'], ['Luc', 'member']]);
  const copy = f.track(new DatabaseSync(f.path + '.restauree'));
  assert.equal(copy.prepare('SELECT colors FROM organization_color_palettes').get().colors, '["#112233"]');
});

test('running processes observe the activation, in any order with the other optional contracts', async t => {
  for (const administrationFirst of [true, false]) await t.test(administrationFirst ? 'administration first' : 'administration last', async child => {
    const f = await fixture(child);
    const serving = f.open(createStore, { rolling: true });
    const successor = f.open(createStore, { rolling: true });
    const others = [installVisitorHistoryV13Migration, installFacilitatorV3Migration];
    for (const install of administrationFirst ? [installWorkspaceAdministrationMigration, ...others] : [...others, installWorkspaceAdministrationMigration]) {
      assert.equal(install(f.db), true);
      assert.equal(serving.isDatabaseReady(), true);
      assert.equal(successor.isDatabaseReady(), true);
    }
    assert.equal(inspectWorkspaceAdministrationMigration(f.db).hasAdministration, true);
    f.appoint(f.admin);
    for (const store of [serving, successor, f.open(createStore, { rolling: true }), f.open()]) {
      assert.equal(store.administrationInstalled(), true);
      assert.deepEqual(f.roles(store)[1], ['Camille', 'administrator']);
    }
    // Un retrait à chaud n’est pas une transition prévue : les processus cessent d’écrire.
    f.db.exec('DROP TABLE organization_color_palettes');
    assert.equal(serving.isDatabaseReady(), false);
  });
});

/** Première image qui connaît le contrat, publiée avant les invités et les fichiers fermés. */
const beforeGuests = '43a657c5';
test(`${beforeGuests} takes guests for members while it serves, and gives them back`, { skip: known(beforeGuests) ? false : `Historique Git sans ${beforeGuests}` }, async t => {
  const previous = await previousStore(beforeGuests);
  const f = await fixture(t);
  installWorkspaceAdministrationMigration(f.db);
  const { organization, owner, member: person } = f;
  const principal = account => ({ kind: 'member', accountId: account.id, sessionHash: account.id.replaceAll('-', '').padEnd(64, '0') });
  for (const account of [owner, person]) f.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(principal(account).sessionHash, account.id, Date.now() + 3_600_000);
  f.db.prepare('INSERT INTO organization_guests VALUES (?, ?, ?, 1)').run(organization.id, person.id, owner.id);
  f.db.prepare('INSERT INTO organization_guest_invites VALUES (?, ?, ?, ?)').run('e'.repeat(64), organization.id, owner.id, Date.now() + 60_000);
  const now = f.open();
  now.organizationFilePolicy.change(organization.id, principal(owner), { mode: 'none', kinds: [], expectedRevision: 0 });
  const space = now.organizations.createSpace(organization.id, owner.id, 'Recherche', principal(owner));
  now.organizations.changeSpaceMember(space.id, owner.id, person.id, 'editor', principal(owner), null);
  const shared = now.createBoard(owner.id, 'Partagé', space.id, principal(owner));
  const refused = { code: 'guest_forbidden' };
  assert.throws(() => now.createBoard(person.id, 'Refusé', space.id, principal(person)), refused);
  assert.equal(now.organizationFilePolicy.blockedFor(shared.id, person.id)('application/pdf'), true);
  f.close(now);
  const installed = schemaOf(f.db);

  for (const rolling of [false, true]) {
    const old = f.open(previous, { rolling });
    assert.equal(old.isDatabaseReady(), true);
    assert.deepEqual(f.roles(old).find(([name]) => name === 'Luc'), ['Luc', 'member']);
    assert.throws(() => old.organizations.redeemInvite('e'.repeat(64), old.createUser('Zoé', `zoe-${rolling}@example.test`, 'fixture-unused').id), { status: 404 });
    if (rolling) old.createBoard(person.id, 'Créé entre-temps', space.id, principal(person));
    f.close(old);
  }
  assert.deepEqual(schemaOf(f.db), installed);

  // Les réglages des visiteurs en plus, cette image sert encore après un arrêt, sans le relais entre deux processus.
  assert.equal(installVisitorOptionsMigration(f.db), true);
  assert.throws(() => f.open(previous, { rolling: true }), incompatible);
  const stopped = f.open(previous);
  assert.equal(stopped.isDatabaseReady(), true);
  f.close(stopped);

  const back = f.open();
  assert.deepEqual(f.roles(back).find(([name]) => name === 'Luc'), ['Luc', 'guest']);
  assert.equal(back.organizationFilePolicy.read(organization.id, principal(owner)).mode, 'none');
  assert.equal(back.organizationFilePolicy.blockedFor(shared.id, person.id)('application/pdf'), true);
  assert.throws(() => back.createBoard(person.id, 'Refusé', space.id, principal(person)), refused);
  const kept = f.db.prepare("SELECT id FROM boards WHERE name = 'Créé entre-temps' AND owner_id = ?").get(person.id);
  assert.equal(back.organizations.isBoardGuest(kept.id, person.id), true, 'il garde son tableau, sans pouvoir le partager');
  assert.equal(f.db.prepare('PRAGMA foreign_key_check').get(), undefined);
});

for (const commit of previousReleases) {
  test(`${commit} opens the database with and without the contract, then the current version returns`, { skip: known(commit) ? false : `Historique Git sans ${commit}` }, async t => {
    const previous = await previousStore(commit);
    const f = await fixture(t);
    const legacy = f.open(previous);
    assert.equal(legacy.isDatabaseReady(), true);
    assert.deepEqual(f.roles(legacy).map(([, role]) => role), ['owner', 'member', 'member']);
    f.close(legacy);
    // Sans le contrat, l’ancienne et la nouvelle version se relaient aussi en mode roulant.
    const relay = f.open(previous, { rolling: true });
    const next = f.open(createStore, { rolling: true });
    for (const store of [relay, next]) assert.equal(store.isDatabaseReady(), true);
    f.close(relay);
    f.close(next);

    await migrateWorkspaceAdministration(f.path, f.path + '.avant', consent);
    f.appoint(f.admin);
    const { organization, admin, member, owner } = f;
    f.db.exec('BEGIN');
    f.db.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(organization.id, member.id);
    f.db.prepare("INSERT INTO organization_member_suspensions VALUES (?, ?, ?, 1, '{}')").run(organization.id, member.id, owner.id);
    f.db.exec('COMMIT');
    f.db.prepare('INSERT INTO organization_guest_invites VALUES (?, ?, ?, ?)').run('d'.repeat(64), organization.id, owner.id, Date.now() + 60_000);
    const installed = schemaOf(f.db);

    // Retour : l’administrateur redevient simple membre, la personne désactivée reste dehors, même avec un lien valable.
    const old = f.open(previous);
    assert.equal(old.isDatabaseReady(), true);
    assert.deepEqual(f.roles(old), [['Nour', 'owner'], ['Camille', 'member']]);
    assert.throws(() => old.organizations.members(organization.id, admin.id), { code: 'forbidden' });
    assert.throws(() => f.join(old, member, 'c'), /monapp_member_suspended/u);
    assert.deepEqual(old.organizations.list(member.id), []);
    const guest = old.createUser('Zoé', 'zoe@example.test', 'fixture-unused');
    assert.throws(() => old.organizations.redeemInvite('d'.repeat(64), guest.id), { status: 404 }, 'une invitation d’invité ne fait pas entrer un membre');
    old.organizations.create(owner.id, 'Créé par la version précédente');
    f.close(old);
    assert.deepEqual(schemaOf(f.db), installed, 'la version précédente ne touche pas au contrat');
    assert.throws(() => f.open(previous, { rolling: true }), incompatible, 'en mode roulant, elle refuse de démarrer sans rien écrire');

    // Retour en avant : tout est encore là.
    const current = f.open();
    assert.deepEqual(f.roles(current), [['Nour', 'owner'], ['Camille', 'administrator']]);
    assert.equal(current.organizations.members(organization.id, admin.id).length, 2);
    assert.equal(f.db.prepare('SELECT count(*) AS count FROM organization_member_suspensions').get().count, 1);
    assert.equal(f.db.prepare('PRAGMA foreign_key_check').get(), undefined);
  });
}

test('two processes hand over on a database that carries the contract, activated while the first one serves', { skip: process.platform !== 'linux', timeout: 45_000 }, async t => {
  const database = await temporaryDatabase();
  const processes = [];
  t.after(async () => {
    for (const child of processes.reverse()) if (child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); }
    await database.close();
  });
  createStore(database.path).close();
  const assets = database.path + '.dist';
  await mkdir(join(assets, 'assets'), { recursive: true });
  await writeFile(join(assets, 'index.html'), '<!doctype html><title>Canevif</title>');
  async function launch() {
    const child = fork(new URL('../support/rolling-release-worker.mjs', import.meta.url), [database.path, assets], { execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    processes.push(child);
    const [{ port }] = await once(child, 'message');
    return `http://127.0.0.1:${port}`;
  }
  const first = await launch();
  const [owner, admin] = [await account(first, 'Nour'), await account(first, 'Camille')];
  const call = async (url, person, path, method = 'GET', body) => {
    const { status, data } = await request(url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
    return { status, data };
  };
  const { organization } = (await call(first, owner, '/api/organizations', 'POST', { name: 'Atelier' })).data;
  const path = `/api/organizations/${organization.id}`;
  const { token } = (await call(first, owner, `${path}/invites`, 'POST', {})).data;
  assert.equal((await call(first, admin, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  const name = url => call(url, owner, `${path}/administrators/${admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  assert.equal((await name(first)).status, 404);
  assert.deepEqual(await migrateWorkspaceAdministration(database.path, database.path + '.avant', consent), { migrated: true });
  assert.equal((await name(first)).status, 200, 'le processus en service reconnaît l’activation sans redémarrer');

  const second = await launch();
  for (const url of [first, second]) assert.equal((await call(url, admin, `${path}/overview`)).status, 200, 'l’ancien processus relaie, le nouveau sert');
  assert.equal((await call(second, owner, `${path}/administrators/${admin.id}`, 'PUT', { role: 'member', expectedRole: 'administrator' })).status, 200);
  const third = await launch();
  assert.equal((await call(third, admin, `${path}/overview`)).status, 403);
  assert.equal((await call(third, owner, `${path}/overview`)).status, 200);
});

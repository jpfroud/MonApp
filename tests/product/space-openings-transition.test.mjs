import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { inspectSpaceOpeningsObjects, spaceOpeningsContract } from '../../server/space-openings-schema.mjs';
import { createStore, installSpaceOpeningsMigration, installVisitorOptionsMigration, installWorkspaceAdministrationMigration } from '../../server/store.mjs';
import { missingRelease, publishedReleases, releaseModule, startRelease } from './previous-release.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const consent = { legacyDrained: true, rollbackReady: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const schemaOf = db => db.prepare('SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const open = (path, options, create = createStore) => create(path, {}, {}, undefined, options);

test('the command adds the openings after any earlier contract, and a serving process follows without a restart', async t => {
  const steps = [installWorkspaceAdministrationMigration, installVisitorOptionsMigration];
  for (const count of [0, 1, 2]) await t.test(`${count} contract(s) already there`, async child => {
    const database = await temporaryDatabase();
    const stores = [];
    child.after(async () => { for (const store of stores) store.close(); await database.close(); });
    open(database.path).close();
    const db = new DatabaseSync(database.path);
    stores.push(db);
    assert.throws(() => installSpaceOpeningsMigration(db), incompatible, 'jamais sans les réglages des visiteurs');
    for (const install of steps.slice(0, count)) assert.equal(install(db), true);
    open(database.path).close();
    assert.equal(inspectSpaceOpeningsObjects(db), 'absent', 'un démarrage n’installe rien');
    const before = schemaOf(db);
    const serving = open(database.path, { rolling: true });
    stores.push(serving);
    const user = serving.createUser('Nour', 'nour@example.test', 'fixture-unused');
    assert.deepEqual(serving.notifications.preferences(user.id), { cardAssignments: true });
    assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent), { migrated: true });
    assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.encore`, consent), { migrated: false });
    assert.equal(inspectSpaceOpeningsObjects(db), spaceOpeningsContract);
    const after = schemaOf(db);
    for (const item of before) assert.ok(after.some(({ name, sql }) => name === item.name && sql === item.sql), `${item.name} ne change pas`);
    assert.equal(serving.isDatabaseReady(), true);
    assert.equal(serving.notifications.preferences(user.id).choices.mention, true);
    assert.equal(db.prepare('SELECT count(*) AS total FROM organization_openings').get().total, 0);
    db.exec('DROP TABLE account_notices');
    for (const options of [undefined, { rolling: true }]) assert.throws(() => open(database.path, options), incompatible, 'un contrat partiel ne se sert pas');
  });
});

for (const commit of publishedReleases) test(`a return to ${commit} shows no opening and admits nobody, then nothing is lost`, { skip: missingRelease(commit), timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  const db = { current: null };
  t.after(async () => { await app?.close(); db.current?.close(); await database.close(); });
  open(database.path).close();
  await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent);
  app = await startServer(database.path);
  const [owner, lea, max] = await Promise.all(['owner', 'lea', 'max'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${JSON.stringify(data)}`); return data; };
  const { organization } = await ok(owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const openings = `/api/organizations/${organization.id}/openings`;
  await ok(owner, openings, 'PUT', { listed: true, openEntry: false, expectedRevision: 0 });
  await ok(lea, `/api/organization-openings/${organization.id}`, 'POST', { action: 'ask' });
  await ok(lea, '/api/notifications/preferences', 'PUT', { kind: 'mention', enabled: false });
  const { board } = await ok(owner, '/api/boards', 'POST', { name: 'Essai' });
  const invited = async person => ok(person, '/api/invites/redeem', 'POST', { token: (await ok(owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'editor' })).token });
  await invited(lea);
  await app.close();
  app = null;
  db.current = new DatabaseSync(database.path);
  const schema = schemaOf(db.current);

  const { createStore: previous } = await releaseModule(commit, 'store.mjs');
  assert.throws(() => open(database.path, { rolling: true }, previous), incompatible, 'en mode roulant, elle refuse de démarrer');
  app = await startRelease(commit, database.path);
  assert.equal((await call(lea, '/api/organization-openings')).status, 404);
  assert.equal((await call(lea, `/api/organization-openings/${organization.id}`, 'POST', { action: 'ask' })).status, 404);
  assert.deepEqual((await ok(owner, '/api/notifications')).notifications, []);
  await ok(owner, `/api/boards/${board.id}/comments`, 'POST', { text: 'Bonjour', mentions: [lea.id] });
  assert.equal((await ok(lea, '/api/notifications')).unreadCount, 1, 'elle envoie tous les avis');
  await invited(max);
  // Une personne invitée sous l’ancienne version, puis retirée : la demande gardée ne la fait pas entrer.
  const { token } = await ok(owner, `/api/organizations/${organization.id}/invites`, 'POST', {});
  await ok(lea, '/api/organization-invites/redeem', 'POST', { token });
  await app.close();
  assert.deepEqual(schemaOf(db.current), schema);

  app = await startServer(database.path);
  const { opening: back } = await ok(owner, openings);
  assert.deepEqual([back.listed, back.openEntry, back.requests], [true, false, []], 'elle est déjà membre');
  assert.equal((await ok(lea, '/api/notifications/preferences')).choices.mention, false);
  assert.deepEqual((await ok(owner, '/api/notifications')).notifications.map(({ kind, authorName }) => [kind, authorName]), [['invitation-used', 'lea']]);
  assert.equal(db.current.prepare('PRAGMA foreign_key_check').get(), undefined);
});

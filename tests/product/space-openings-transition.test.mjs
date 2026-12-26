import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { inspectSpaceOpeningsObjects, spaceOpeningsContract } from '../../server/space-openings-schema.mjs';
import { createStore } from '../../server/store.mjs';
import { installAdministration, installContracts } from '../support/contracts.mjs';
import { temporaryDatabase } from './support.mjs';

const incompatible = { code: 'schema_incompatible' };
const schemaOf = db => db.prepare('SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const open = path => createStore(path);

test('the command adds the openings after any earlier contract, and the next start serves them', async t => {
  const steps = ['workspace-administration', 'visitor-options'];
  for (const count of [0, 1, 2]) await t.test(`${count} contract(s) already there`, async child => {
    const database = await temporaryDatabase();
    const stores = [];
    child.after(async () => { for (const store of stores) store.close(); await database.close(); });
    open(database.path).close();
    const db = new DatabaseSync(database.path);
    stores.push(db);
    for (const name of steps.slice(0, count)) assert.equal(installContracts(db, name), true);
    open(database.path).close();
    assert.equal(inspectSpaceOpeningsObjects(db), 'absent', 'un démarrage n’installe rien');
    const before = schemaOf(db);
    let serving = open(database.path);
    stores.push(serving);
    const user = serving.createUser('Nour', 'nour@example.test', 'fixture-unused');
    assert.deepEqual(serving.notifications.preferences(user.id), { cardAssignments: true });
    stores.pop().close();
    assert.equal(installAdministration(database.path), true);
    assert.equal(installAdministration(database.path), false);
    assert.equal(inspectSpaceOpeningsObjects(db), spaceOpeningsContract);
    const after = schemaOf(db);
    for (const item of before) assert.ok(after.some(({ name, sql }) => name === item.name && sql === item.sql), `${item.name} ne change pas`);
    serving = open(database.path);
    stores.push(serving);
    assert.equal(serving.isDatabaseReady(), true);
    assert.equal(serving.notifications.preferences(user.id).choices.mention, true);
    assert.equal(db.prepare('SELECT count(*) AS total FROM organization_openings').get().total, 0);
    db.exec('DROP TABLE account_notices');
    assert.throws(() => open(database.path), incompatible, 'un contrat partiel ne se sert pas');
  });
});

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { inspectWorkspaceAdministrationObjects, workspaceAdministrationContract, workspaceAdministrationObjects } from '../../server/workspace-administration-schema.mjs';
import { spaceOpeningsObjects } from '../../server/space-openings-schema.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { temporaryDatabase } from './support.mjs';

const incompatible = { code: 'schema_incompatible' };
const schemaOf = db => db.prepare('SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
async function fixture(t) {
  const database = await temporaryDatabase();
  const opened = new Set();
  t.after(async () => { for (const resource of opened) resource.close(); await database.close(); });
  const track = resource => { opened.add(resource); return resource; };
  const close = resource => { opened.delete(resource); resource.close(); };
  const open = () => track(createStore(database.path));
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
  assert.equal(installAdministration(f.path), true);
  assert.equal(installAdministration(f.path), false);
  assert.equal(inspectWorkspaceAdministrationObjects(f.db), workspaceAdministrationContract);
  const after = schemaOf(f.db);
  assert.deepEqual(after.filter(({ name }) => ![...workspaceAdministrationObjects, 'organization_visitor_options', ...spaceOpeningsObjects].includes(name)), before, 'aucun objet existant ne change');
  f.close(f.open());
  assert.deepEqual(schemaOf(f.db), after);
  f.db.exec('DROP TRIGGER organization_suspension_bars_membership');
  assert.throws(() => f.open(), incompatible);
});

test('the database keeps guests and administrators apart, whichever is written first', async t => {
  const f = await fixture(t);
  installAdministration(f.path);
  const guest = person => f.db.prepare('INSERT INTO organization_guests VALUES (?, ?, ?, 1)').run(f.organization.id, person.id, f.owner.id);
  f.appoint(f.admin);
  for (const person of [f.admin, f.owner]) assert.throws(() => guest(person), /canevif_guest_administrator/u);
  guest(f.member);
  assert.throws(() => f.appoint(f.member), /canevif_guest_administrator/u);
});

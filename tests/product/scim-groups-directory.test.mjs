import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { scimDirectorySchema } from '../../server/scim-directory.mjs';
import { createScimGroups, scimGroupsSchema } from '../../server/scim-groups-directory.mjs';

const primary = { id: 'directory-a', organizationId: 'org-a', oidcIssuer: 'https://id-a.example.test' };
const secondary = { id: 'directory-b', organizationId: 'org-b', oidcIssuer: null };
const query = { startIndex: 1, count: 100, filter: null };
const epoch = Date.parse('2026-01-01T00:00:00.000Z');
const unique = { status: 409, scimType: 'uniqueness' };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organizations (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE sessions (user_id TEXT NOT NULL REFERENCES users(id)) STRICT;
    CREATE TABLE board_members (board_id TEXT, user_id TEXT REFERENCES users(id), role TEXT NOT NULL, PRIMARY KEY (board_id, user_id)) STRICT;
    INSERT INTO organizations VALUES ('org-a'), ('org-b');
    ${scimDirectorySchema}
    ${scimGroupsSchema}
  `);
  function transaction(work, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try { const value = work(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const insertDirectory = db.prepare('INSERT INTO scim_directories VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING');
  const ensureDirectory = scope => {
    assert.equal(db.isTransaction, true);
    insertDirectory.run(scope.id, scope.organizationId, scope.oidcIssuer);
  };
  const createUser = db.prepare('INSERT INTO users VALUES (?)');
  const manageUser = db.prepare(`INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified)
    VALUES (?, ?, ?, '2026-01-01', '2026-01-01')`);
  const user = (scope, active = true) => {
    const id = randomUUID();
    createUser.run(id);
    if (scope) manageUser.run(id, scope.id, Number(active));
    return id;
  };
  const groups = createScimGroups(db, { transaction, ensureDirectory, now: () => epoch });
  const audit = () => db.prepare('SELECT directory_id, group_id, type, created_at FROM scim_group_audit ORDER BY ordinal').all();
  return { db, groups, user, audit, transaction };
}

test('SCIM Groups scope discovery, stable pagination and uniqueness to the configured directory', t => {
  const { db, groups, audit } = fixture(t);
  assert.deepEqual(groups.list(primary, query), { rows: [], totalResults: 0 });
  assert.equal(db.prepare('SELECT count(*) AS count FROM scim_directories').get().count, 0);
  assert.throws(() => groups.create(primary, { displayName: 'Groupe provisoire', members: [randomUUID()] }), { status: 400, scimType: 'invalidValue' });
  assert.equal(db.prepare('SELECT count(*) AS count FROM scim_directories').get().count, 0);
  let first = groups.create(primary, { displayName: '  E\u0301quipe  ', externalId: 'External-1' });
  assert.deepEqual(first, { id: first.id, displayName: 'Équipe', externalId: 'External-1', createdAt: new Date(epoch).toISOString(),
    lastModified: new Date(epoch).toISOString(), members: [] });
  assert.deepEqual(groups.read(primary, first.id), first);
  const sibling = groups.create(primary, { displayName: 'Atelier', externalId: 'external-1' });
  assert.throws(() => groups.create(primary, { displayName: ' ÉQUIPE ' }), unique);
  assert.throws(() => groups.create(primary, { displayName: 'Autre groupe', externalId: 'External-1' }), unique);
  const foreign = groups.create(secondary, { displayName: 'Équipe', externalId: 'External-1' });
  assert.throws(() => groups.read(primary, foreign.id), { status: 404 });
  assert.throws(() => groups.read(secondary, first.id), { status: 404 });
  for (const badScope of [{ ...primary, oidcIssuer: null }, { ...primary, organizationId: 'org-b' }]) {
    assert.throws(() => groups.list(badScope, query), { status: 404 });
    assert.throws(() => groups.read(badScope, first.id), { status: 404 });
    assert.throws(() => groups.create(badScope, { displayName: 'Autre groupe' }), { status: 404 });
    assert.throws(() => groups.patch(badScope, first.id, [{ kind: 'set-name', value: 'Autre groupe' }]), { status: 404 });
    assert.throws(() => groups.remove(badScope, first.id), { status: 404 });
  }
  assert.deepEqual(groups.list(primary, { ...query, count: 0 }), { rows: [], totalResults: 2 });
  assert.deepEqual(groups.list(primary, { ...query, count: 1, startIndex: 2 }), { rows: [first], totalResults: 2 });
  assert.deepEqual(groups.list(primary, { ...query, filter: { attribute: 'displayName', value: '  E\u0301QUIPE ' } }), { rows: [first], totalResults: 1 });
  assert.deepEqual(groups.list(primary, { ...query, filter: { attribute: 'externalId', value: 'external-1' } }), { rows: [sibling], totalResults: 1 });
  assert.throws(() => groups.patch(primary, first.id, [{ kind: 'set-name', value: 'atelier' }]), unique);
  assert.throws(() => groups.patch(primary, first.id, [
    { kind: 'set-name', value: 'atelier' }, { kind: 'set-name', value: 'Autre nom libre' },
  ]), unique);
  assert.throws(() => groups.patch(primary, first.id, [{ kind: 'set-external-id', value: sibling.externalId }]), unique);
  assert.equal(audit().length, 3);
  first = groups.patch(primary, first.id, [{ kind: 'set-external-id', value: null }]);
  assert.equal(first.externalId, null);
  assert.ok(first.lastModified > first.createdAt);
  const reused = groups.create(primary, { displayName: 'Autre groupe', externalId: 'External-1' });
  assert.equal(reused.externalId, 'External-1');
});

test('direct SCIM memberships are idempotent and atomic even for suspended accounts, independently of board roles', t => {
  const { db, groups, user, audit } = fixture(t);
  const empty = groups.create(primary, { displayName: 'Bureau' });
  const remoteGroup = groups.create(secondary, { displayName: 'Équipe distante' });
  const suspended = user(primary, false);
  const active = user(primary);
  const remote = user(secondary);
  const localUnmanaged = user();
  const add = members => ({ kind: 'add-members', members });
  const remove = members => ({ kind: 'remove-members', members });
  const replace = members => ({ kind: 'replace-members', members });
  db.prepare(`INSERT INTO board_members VALUES ('private', ?, 'viewer'), ('private', ?, 'owner')`).run(active, suspended);
  const boardRights = () => db.prepare('SELECT * FROM board_members ORDER BY user_id').all();
  const rights = boardRights();

  const present = groups.patch(primary, empty.id, [add([suspended.toUpperCase(), active, suspended])]);
  assert.deepEqual(present.members, [active, suspended].sort());
  assert.equal(groups.list(primary, { ...query, includeMembers: false }).rows[0].members.length, 0);
  assert.deepEqual(groups.patch(primary, empty.id, [add([suspended]), remove([remote, randomUUID()])]), present);
  assert.equal(audit().length, 3);
  for (const invalidId of [remote, localUnmanaged, remoteGroup.id]) {
    assert.throws(() => groups.patch(primary, empty.id, [remove([active]), add([invalidId])]), { status: 400, scimType: 'invalidValue' });
    assert.throws(() => groups.patch(primary, empty.id, [replace([suspended, invalidId])]), { status: 400, scimType: 'invalidValue' });
    assert.deepEqual(groups.read(primary, empty.id), present);
  }
  db.exec(`CREATE TRIGGER simulate_group_audit_failure BEFORE INSERT ON scim_group_audit
    BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;`);
  assert.throws(() => groups.patch(primary, empty.id, [{ kind: 'set-name', value: 'Bureau déplacé' }, replace([suspended])]), /synthetic audit failure/u);
  assert.throws(() => groups.remove(primary, empty.id), /synthetic audit failure/u);
  assert.deepEqual(groups.read(primary, empty.id), present);
  db.exec('DROP TRIGGER simulate_group_audit_failure');
  const replaced = groups.patch(primary, empty.id, [replace([suspended])]);
  assert.deepEqual(replaced.members, [suspended]);
  assert.ok(replaced.lastModified > present.lastModified);
  assert.equal(groups.remove(primary, empty.id), undefined);
  assert.throws(() => groups.remove(primary, empty.id), { status: 404 });
  assert.equal(db.prepare('SELECT count(*) AS count FROM scim_group_members').get().count, 0);
  assert.deepEqual(boardRights(), rights);
  assert.equal(db.prepare('SELECT active FROM scim_directory_users WHERE user_id = ?').get(suspended).active, 0);
  const events = audit().filter(event => event.group_id === empty.id);
  assert.deepEqual(events.map(event => event.type), ['scim.group.created', 'scim.group.updated', 'scim.group.updated', 'scim.group.deleted']);
  assert.deepEqual(Object.keys(events.at(-1)).sort(), ['created_at', 'directory_id', 'group_id', 'type']);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('SCIM Groups enforce both 2000 ceilings and keep group creations out of reach of repeated updates', t => {
  const { db, groups, user, transaction } = fixture(t);
  const group = groups.create(primary, { displayName: 'Complet' });
  const users = transaction(() => Array.from({ length: 2001 }, () => user(primary)));
  const trimmed = users.slice(0, 2000);
  const filled = groups.patch(primary, group.id, [{ kind: 'replace-members', members: trimmed }]);
  assert.equal(filled.members.length, 2000);
  assert.deepEqual(groups.patch(primary, group.id, [{ kind: 'add-members', members: trimmed }]), filled);
  assert.throws(() => groups.patch(primary, group.id, [{ kind: 'add-members', members: [users[2000]] }]), { status: 400, scimType: 'invalidValue' });
  assert.throws(() => groups.create(primary, { displayName: 'Excès de membres', members: users }), { status: 400, scimType: 'invalidValue' });
  assert.deepEqual(groups.read(primary, group.id), filled);
  for (let index = 1; index < 2000; index++) groups.create(primary, { displayName: `Groupe ${index}` });
  assert.equal(groups.list(primary, { ...query, count: 0 }).totalResults, 2000);
  assert.throws(() => groups.create(primary, { displayName: 'Excès de groupes' }), { status: 409 });
  const independent = groups.create(secondary, { displayName: 'Autre annuaire' });
  const first = groups.catalog(primary.organizationId, null);
  const second = groups.catalog(primary.organizationId, first.nextCursor);
  assert.equal(first.groups.length, 100);
  assert.equal(second.groups.length, 100);
  const catalog = [...first.groups, ...second.groups];
  for (let next = second.nextCursor; next;) {
    const page = groups.catalog(primary.organizationId, next);
    catalog.push(...page.groups);
    next = page.nextCursor;
  }
  assert.equal(new Set(catalog.map(row => row.id)).size, 2000);
  assert.equal(catalog.find(row => row.id === group.id).memberCount, 2000);
  assert.equal(groups.catalog(primary.organizationId, independent.id), null);
  db.prepare(`WITH RECURSIVE n(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM n WHERE value < 10000)
    INSERT INTO scim_group_audit (directory_id, group_id, type, created_at)
      SELECT ?, ?, 'scim.group.updated', '2026-01-01' FROM n`).run(primary.id, group.id);
  groups.patch(primary, group.id, [{ kind: 'set-name', value: 'Renommé après rétention' }]);
  for (let index = 0; index < 100; index++) groups.patch(primary, group.id, [{ kind: 'set-name', value: `Renommé ${index}` }]);
  const auditCount = db.prepare('SELECT count(*) AS count FROM scim_group_audit WHERE directory_id = ? AND type = ?');
  assert.equal(auditCount.get(primary.id, 'scim.group.created').count, 2000);
  const { count: updates } = auditCount.get(primary.id, 'scim.group.updated');
  assert.ok(updates >= 10_000 && updates <= 10_100, `${updates} modifications gardées`);
  assert.equal(auditCount.get(secondary.id, 'scim.group.created').count, 1);
  assert.deepEqual(groups.read(secondary, independent.id), independent);
});

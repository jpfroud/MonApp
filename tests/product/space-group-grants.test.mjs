import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardGroupGrantsSchema } from '../../server/board-group-grants.mjs';
import { organizationSchema } from '../../server/organizations.mjs';
import { scimDirectorySchema } from '../../server/scim-directory.mjs';
import { createScimGroups, scimGroupsSchema } from '../../server/scim-groups-directory.mjs';
import { createSpaceGroupGrants, spaceGroupGrantsSchema } from '../../server/space-group-grants.mjs';

const roleLevels = new Map([['viewer', 1], ['commenter', 2], ['editor', 3], ['owner', 4]]);
const time = '2026-01-01T00:00:00.000Z';
const plainRows = rows => rows.map(row => ({ ...row }));

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE sessions (user_id TEXT NOT NULL REFERENCES users(id)) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, archived INTEGER NOT NULL CHECK (archived IN (0, 1))) STRICT;
    ${organizationSchema}
    ${scimDirectorySchema}
    ${scimGroupsSchema}
    ${boardGroupGrantsSchema}
    ${spaceGroupGrantsSchema}
  `);
  const primary = { id: randomUUID(), organizationId: randomUUID(), oidcIssuer: 'https://annuaire.example.test' };
  const rotated = { ...primary, id: randomUUID(), oidcIssuer: 'https://nouvel-annuaire.example.test' };
  const foreign = { id: randomUUID(), organizationId: randomUUID(), oidcIssuer: null };
  const addOrganization = db.prepare('INSERT INTO organizations VALUES (?, ?)');
  addOrganization.run(primary.organizationId, 'Organisation locale');
  addOrganization.run(foreign.organizationId, 'Organisation distante');
  const addDirectory = db.prepare('INSERT INTO scim_directories VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING');
  const ensureDirectory = scope => addDirectory.run(scope.id, scope.organizationId, scope.oidcIssuer);
  for (const scope of [primary, rotated, foreign]) ensureDirectory(scope);
  function transaction(work, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try { const value = work(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const groups = createScimGroups(db, { transaction, ensureDirectory, now: () => Date.parse(time) });
  const grants = createSpaceGroupGrants(db, { roleLevels });
  const addUser = db.prepare('INSERT INTO users VALUES (?)');
  const addManaged = db.prepare(`INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified)
    VALUES (?, ?, ?, ?, ?)`);
  const addMember = db.prepare('INSERT INTO organization_members VALUES (?, ?, ?)');
  const addSpace = db.prepare('INSERT INTO private_spaces VALUES (?, ?, ?)');
  const addSpaceMember = db.prepare('INSERT INTO private_space_members (organization_id, space_id, user_id, role) VALUES (?, ?, ?, ?)');
  const addBoard = db.prepare('INSERT INTO boards VALUES (?, ?)');
  const attachBoard = db.prepare('INSERT INTO organization_boards (board_id, organization_id, space_id) VALUES (?, ?, ?)');
  const user = ({ scope, organizationId = scope?.organizationId, role = 'member', active = true } = {}) => {
    const id = randomUUID();
    addUser.run(id);
    if (scope) addManaged.run(id, scope.id, Number(active), time, time);
    if (organizationId) addMember.run(organizationId, id, role);
    return id;
  };
  const space = (organizationId = primary.organizationId) => {
    const id = randomUUID();
    addSpace.run(id, organizationId, 'Espace de recette');
    return { id, organizationId };
  };
  const board = (space, archived = false, organizationId = space?.organizationId ?? primary.organizationId) => {
    const id = randomUUID();
    addBoard.run(id, Number(archived));
    attachBoard.run(id, organizationId, space?.id ?? null);
    return id;
  };
  return {
    db, primary, rotated, foreign, user, space, board, groups, grants,
    direct(space, userId, role) { addSpaceMember.run(space.organizationId, space.id, userId, role); },
    list(space, scope = primary, canAdd = true) { return grants.list(space.id, space.organizationId, scope, canAdd); },
    change(space, group, role, expectedRole, scope = primary, canAdd = true) {
      return grants.change(space.id, space.organizationId, group.id, role, expectedRole, scope, canAdd);
    },
  };
}

test('space role is the strongest current source and excludes identities outside the organization', t => {
  const f = fixture(t);
  const space = f.space();
  const active = f.user({ scope: f.primary });
  const suspended = f.user({ scope: f.primary, active: false });
  const removedFromOrganization = f.user({ scope: f.primary, organizationId: f.foreign.organizationId });
  const directOnly = f.user({ organizationId: f.primary.organizationId });
  const orgOwner = f.user({ organizationId: f.primary.organizationId, role: 'owner' });
  const viewers = f.groups.create(f.primary, { displayName: 'Lecteurs', members: [active, suspended, removedFromOrganization] });
  const editors = f.groups.create(f.primary, { displayName: 'Éditeurs', members: [active] });
  assert.equal(f.grants.effectiveRole(space.id, active), null);
  assert.equal(f.grants.effectiveRole(space.id, orgOwner), null);
  f.direct(space, active, 'commenter');
  f.direct(space, directOnly, 'editor');
  f.change(space, viewers, 'viewer', null);
  assert.equal(f.grants.effectiveRole(space.id, active), 'commenter');
  f.change(space, editors, 'editor', null);
  assert.equal(f.grants.effectiveRole(space.id, active), 'editor');
  assert.equal(f.grants.effectiveRole(space.id, suspended), 'viewer');
  assert.equal(f.grants.effectiveRole(space.id, removedFromOrganization), null);
  assert.deepEqual(f.grants.roster(space.id), [
    { userId: active, role: 'editor' }, { userId: suspended, role: 'viewer' }, { userId: directOnly, role: 'editor' },
  ].sort((left, right) => left.userId.localeCompare(right.userId)));
  assert.deepEqual(f.grants.roster(f.space().id), []);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM private_space_members WHERE space_id = ?').get(space.id).count, 2);

  f.change(space, editors, null, 'editor');
  assert.equal(f.grants.effectiveRole(space.id, active), 'commenter');
  f.db.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(f.primary.organizationId, active);
  assert.equal(f.grants.effectiveRole(space.id, active), null);
  assert.ok(!f.grants.roster(space.id).some(entry => entry.userId === active));
  assert.ok(f.groups.read(f.primary, viewers.id).members.includes(active));
  f.groups.patch(f.primary, viewers.id, [{ kind: 'remove-members', members: [suspended] }]);
  assert.equal(f.grants.effectiveRole(space.id, suspended), null);
});

test('space group changes use role CAS and a historical grant remains readable and removable', t => {
  const f = fixture(t);
  const space = f.space();
  const user = f.user({ scope: f.primary });
  const local = f.groups.create(f.primary, { displayName: 'Équipe', members: [user] });
  const replacement = f.groups.create(f.rotated, { displayName: 'Équipe' });
  const foreignGroup = f.groups.create(f.foreign, { displayName: 'Équipe' });
  const expected = { id: local.id, displayName: local.displayName, memberCount: 1 };
  assert.deepEqual(plainRows(f.list(space).groups), [expected]);
  assert.deepEqual(f.grants.list(space.id, f.foreign.organizationId, f.foreign, true), { canAdd: false, groups: [], grants: [] });
  assert.throws(() => f.change(space, local, 'owner', null), { status: 400, code: 'invalid_request' });
  assert.throws(() => f.change(space, foreignGroup, 'viewer', null), { status: 404, code: 'space_group_not_found' });
  assert.throws(() => f.change(space, local, 'viewer', null, f.primary, false), { status: 403, code: 'space_group_unavailable' });
  assert.deepEqual(f.change(space, local, 'viewer', null), { previousRole: null, userIds: [user], changed: true });
  assert.deepEqual(f.change(space, local, 'viewer', null), { previousRole: 'viewer', userIds: [], changed: false });
  assert.throws(() => f.change(space, local, 'editor', null), { status: 409, code: 'space_group_changed' });
  assert.deepEqual(f.change(space, local, 'editor', 'viewer'), { previousRole: 'viewer', userIds: [user], changed: true });
  assert.deepEqual(f.list(space), { canAdd: true, groups: [], grants: [{ ...expected, role: 'editor' }] });

  for (const disabled of [null, { ...f.primary, oidcIssuer: null }]) {
    assert.deepEqual(f.list(space, disabled), { canAdd: false, groups: [], grants: [{ ...expected, role: 'editor', readOnly: true }] });
  }
  const rotated = f.list(space, f.rotated);
  assert.equal(rotated.canAdd, true);
  assert.deepEqual(plainRows(rotated.groups), [{ id: replacement.id, displayName: replacement.displayName, memberCount: 0 }]);
  assert.deepEqual(rotated.grants, [{ ...expected, role: 'editor', readOnly: true }]);
  assert.throws(() => f.change(space, local, 'viewer', 'editor', f.rotated), { status: 403, code: 'space_group_unavailable' });
  assert.equal(f.grants.effectiveRole(space.id, user), 'editor');
  assert.deepEqual(f.change(space, local, null, 'editor', null, false), { previousRole: 'editor', userIds: [user], changed: true });
  assert.deepEqual(f.change(space, local, null, 'editor', null, false), { previousRole: null, userIds: [], changed: false });
  f.change(space, replacement, 'commenter', null, f.rotated);
  assert.deepEqual(f.list(space, f.rotated).grants, [{ id: replacement.id, displayName: 'Équipe', memberCount: 0, role: 'commenter' }]);
});

test('space grant foreign keys enforce directory, group and organization and group deletion detaches every space', t => {
  const f = fixture(t);
  const first = f.space();
  const second = f.space();
  const foreignSpace = f.space(f.foreign.organizationId);
  const local = f.groups.create(f.primary, { displayName: 'Local' });
  const foreignGroup = f.groups.create(f.foreign, { displayName: 'Distant' });
  const insert = f.db.prepare('INSERT INTO space_group_grants (organization_id, space_id, directory_id, group_id, role) VALUES (?, ?, ?, ?, ?)');
  const foreignKey = /FOREIGN KEY constraint failed/u;
  assert.throws(() => insert.run(f.primary.organizationId, foreignSpace.id, f.primary.id, local.id, 'editor'), foreignKey);
  assert.throws(() => insert.run(f.primary.organizationId, first.id, f.foreign.id, foreignGroup.id, 'editor'), foreignKey);
  assert.throws(() => insert.run(f.primary.organizationId, first.id, f.rotated.id, local.id, 'editor'), foreignKey);
  assert.throws(() => insert.run(f.primary.organizationId, first.id, f.primary.id, local.id, 'owner'), /CHECK constraint failed/u);

  f.change(first, local, 'editor', null);
  f.change(second, local, 'viewer', null);
  f.change(foreignSpace, foreignGroup, 'viewer', null, f.foreign);
  const boardFirst = f.board(first);
  f.board(first, true);
  const boardSecond = f.board(second);
  f.board(foreignSpace);
  f.board(null);
  assert.deepEqual(f.grants.linkedSpaces(f.primary.id, local.id), [first.id, second.id].sort());
  assert.deepEqual(f.grants.linkedSpaces(f.rotated.id, local.id), []);
  assert.deepEqual(f.grants.boardsForSpaces([first.id, second.id, first.id]), [boardFirst, boardSecond].sort());
  assert.deepEqual(f.grants.boardsForSpaces([]), []);
  f.db.exec(spaceGroupGrantsSchema);
  f.groups.remove(f.primary, local.id);
  assert.deepEqual(f.grants.linkedSpaces(f.primary.id, local.id), []);
  assert.deepEqual(f.list(first).grants, []);
  assert.deepEqual(f.list(second).grants, []);
  assert.equal(f.list(foreignSpace, f.foreign).grants[0].id, foreignGroup.id);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('twenty grants cap new sources per space while role updates and removals remain available', t => {
  const f = fixture(t);
  const space = f.space();
  const another = f.space();
  const groups = Array.from({ length: 21 }, (_, index) => f.groups.create(f.primary, { displayName: `Groupe ${index + 1}` }));
  for (const group of groups.slice(0, 20)) f.change(space, group, 'viewer', null);
  assert.equal(f.list(space).grants.length, 20);
  assert.throws(() => f.change(space, groups[20], 'viewer', null), { status: 409, code: 'space_group_limit' });
  assert.equal(f.change(another, groups[20], 'viewer', null).changed, true);
  assert.equal(f.change(space, groups[0], 'editor', 'viewer').changed, true);
  assert.equal(f.change(space, groups[1], null, 'viewer').changed, true);
  assert.equal(f.change(space, groups[20], 'viewer', null).changed, true);
  assert.equal(f.list(space).grants.length, 20);
});

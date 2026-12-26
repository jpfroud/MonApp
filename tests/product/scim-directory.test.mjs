import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSchema } from '../../server/organizations.mjs';
import { createScimDirectory, scimDirectorySchema } from '../../server/scim-directory.mjs';

const issuer = 'https://synthetic-idp.invalid';
const directory = { id: 'directory-a', organizationId: 'org-a', oidcIssuer: issuer };
const another = { id: 'directory-b', organizationId: 'org-b', oidcIssuer: null };
const take = { startIndex: 1, count: 100, filter: null };
const account = (userName, externalId, active = true) => ({ userName, displayName: 'Compte de test', externalId, active });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL) STRICT;
    CREATE TABLE oidc_identities (
      issuer TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), linked_at TEXT NOT NULL,
      PRIMARY KEY (issuer, subject), UNIQUE (issuer, user_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL) STRICT;
    CREATE TABLE session_metadata (token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE) STRICT;
    CREATE TABLE user_draft_keys (user_id TEXT PRIMARY KEY REFERENCES users(id), draft_key TEXT NOT NULL) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), archived INTEGER NOT NULL) STRICT;
    CREATE TABLE board_members (board_id TEXT REFERENCES boards(id), user_id TEXT REFERENCES users(id), role TEXT NOT NULL,
      PRIMARY KEY (board_id, user_id)) STRICT, WITHOUT ROWID;
    CREATE TABLE board_draft_scopes (board_id TEXT NOT NULL, user_id TEXT NOT NULL, draft_scope TEXT NOT NULL UNIQUE,
      PRIMARY KEY (board_id, user_id), FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE board_operation_rejections (draft_scope TEXT PRIMARY KEY REFERENCES board_draft_scopes(draft_scope) ON DELETE CASCADE) STRICT;
    CREATE TABLE board_visitor_links (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id)) STRICT;
    CREATE TABLE board_visitor_sessions (id TEXT PRIMARY KEY, link_id TEXT REFERENCES board_visitor_links(id) ON DELETE CASCADE) STRICT;
    ${organizationSchema}
    ${scimDirectorySchema}
    INSERT INTO organizations VALUES ('org-a', 'Organisation A'), ('org-b', 'Organisation B');
    INSERT INTO users VALUES ('existing', 'Compte local', 'existing@example.invalid', 'fixture');
    INSERT INTO oidc_identities VALUES ('${issuer}', 'Existing-subject', 'existing', '2026-01-01');
  `);
  const faults = { enroll: false, revoke: false };
  const addMember = db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')");
  const deleteLinks = db.prepare('DELETE FROM board_visitor_links WHERE owner_id = ?');
  const scim = createScimDirectory(db, {
    transaction(work, mode = 'IMMEDIATE') {
      db.exec(`BEGIN ${mode}`);
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    enrollOrganizationMember(orgId, userId) {
      assert.equal(db.isTransaction, true);
      addMember.run(orgId, userId);
      if (faults.enroll) throw new Error('Synthetic enrollment failure');
    },
    revokeOwnedVisitorLinks(userId) {
      assert.equal(db.isTransaction, true);
      deleteLinks.run(userId);
      if (faults.revoke) throw new Error('Synthetic visitor revocation failure');
    },
  });
  return { db, scim, faults };
}

test('SCIM provisions a new account, scopes lookups and rejects identity adoption atomically', (t) => {
  const { db, scim, faults } = fixture(t);
  const conflict = { status: 409, scimType: 'uniqueness' };
  assert.equal(scim.managed('existing'), undefined);
  assert.deepEqual(scim.list(directory, take), { totalResults: 0, rows: [] });
  assert.throws(() => scim.create(directory, account('missing@example.invalid', null)), { status: 400, scimType: 'invalidValue' });
  assert.throws(() => scim.create(directory, account('unicode@example.invalid', 'Sujet accentué')), { status: 400 });
  assert.throws(() => scim.create({ ...directory, organizationId: 'absent' }, account('orphan@example.invalid', 'Orphan')), { status: 404 });
  assert.throws(() => scim.create(directory, account('existing@example.invalid', 'Unbound')), conflict);
  assert.throws(() => scim.create(directory, account('colliding@example.invalid', 'Existing-subject')), conflict);
  faults.enroll = true;
  assert.throws(() => scim.create(directory, account('rollback@example.invalid', 'Rollback-subject')), /Synthetic enrollment failure/);
  faults.enroll = false;
  assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1);
  assert.equal(db.prepare('SELECT count(*) AS count FROM scim_directories').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM scim_directory_audit').get().count, 0);

  const z = scim.create(directory, account('zeta@example.invalid', 'Subject-Case'));
  const a = scim.create(directory, account('alpha@example.invalid', 'subject-case', false));
  const remote = scim.create(another, account('remote@example.invalid', 'Subject-Case'));
  assert.match(z.id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
  assert.deepEqual(scim.managed(z.id), { active: true });
  assert.deepEqual(scim.managed(a.id), { active: false });
  assert.equal(db.prepare('SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?').get('org-a', z.id).role, 'member');
  assert.match(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(z.id).password_hash, /^[a-f0-9]{32}:[a-f0-9]{128}$/u);
  assert.equal(db.prepare('SELECT subject FROM oidc_identities WHERE user_id = ? AND issuer = ?').get(z.id, issuer).subject, 'Subject-Case');
  assert.equal(db.prepare('SELECT 1 FROM oidc_identities WHERE user_id = ?').get(remote.id), undefined);
  assert.deepEqual(scim.read(directory, z.id), z);
  assert.throws(() => scim.read(directory, remote.id), { status: 404 });
  assert.throws(() => scim.read({ ...directory, organizationId: 'org-b' }, z.id), { status: 404 });
  assert.throws(() => scim.patch({ ...directory, oidcIssuer: null }, z.id, { active: false }), { status: 404 });
  assert.throws(() => scim.create({ ...directory, oidcIssuer: null }, account('confused@example.invalid', null)), conflict);
  assert.throws(() => scim.create(directory, account('duplicate@example.invalid', 'Subject-Case')), conflict);
  assert.throws(() => scim.create({ ...another, id: 'collision', oidcIssuer: issuer }, account('duplicate@example.invalid', 'Subject-Case')), conflict);
  assert.equal(db.prepare('SELECT 1 FROM users WHERE email = ?').get('duplicate@example.invalid'), undefined);

  assert.deepEqual(scim.list(directory, { ...take, count: 1, startIndex: 2 }),
    { totalResults: 2, rows: [[a, z].sort((left, right) => left.id < right.id ? -1 : 1)[1]] });
  assert.deepEqual(scim.list(directory, { ...take, count: 0 }), { totalResults: 2, rows: [] });
  assert.deepEqual(scim.list(directory, { ...take, filter: { attribute: 'externalId', value: 'subject-case' } }), { totalResults: 1, rows: [a] });
  assert.deepEqual(scim.list(another, { ...take, filter: { attribute: 'userName', value: 'zeta@example.invalid' } }), { totalResults: 0, rows: [] });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('SCIM suspension revokes credentials without removing ownership, then renews only current editable scopes', (t) => {
  const { db, scim, faults } = fixture(t);
  const row = scim.create(directory, account('managed@example.invalid', 'Managed-subject'));
  const { id } = row;
  const board = db.prepare('INSERT INTO boards VALUES (?, ?, ?)');
  for (const [boardId, ownerId, archived] of [['owned', id, 0], ['editable', 'existing', 0], ['reader', 'existing', 0], ['archived', id, 1]]) {
    board.run(boardId, ownerId, archived);
  }
  const member = db.prepare('INSERT INTO board_members VALUES (?, ?, ?)');
  const draft = db.prepare('INSERT INTO board_draft_scopes VALUES (?, ?, ?)');
  for (const [boardId, role] of [['owned', 'owner'], ['editable', 'editor'], ['reader', 'viewer'], ['archived', 'owner']]) {
    member.run(boardId, id, role);
    if (role !== 'viewer') draft.run(boardId, id, `old-${boardId}`);
  }
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)').run('hash-a', id, 10, 'hash-b', id, 20, 'unrelated', 'existing', 30);
  db.exec("INSERT INTO session_metadata VALUES ('hash-a'), ('hash-b'), ('unrelated'); INSERT INTO board_operation_rejections VALUES ('old-owned');");
  db.prepare('INSERT INTO user_draft_keys VALUES (?, ?)').run(id, 'synthetic-key');
  db.prepare('INSERT INTO board_visitor_links VALUES (?, ?), (?, ?)').run('owned-link', id, 'unrelated-link', 'existing');
  db.exec("INSERT INTO board_visitor_sessions VALUES ('owned-guest', 'owned-link'), ('unrelated-guest', 'unrelated-link');");

  faults.revoke = true;
  assert.throws(() => scim.patch(directory, id, { displayName: 'Compte suspendu', active: false }), /Synthetic visitor revocation failure/);
  assert.deepEqual(scim.read(directory, id), row);
  assert.equal(db.prepare('SELECT count(*) AS count FROM sessions').get().count, 3);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_draft_scopes').get().count, 3);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_visitor_links').get().count, 2);
  faults.revoke = false;

  const suspended = scim.patch(directory, id, { displayName: 'Compte suspendu', active: false });
  assert.deepEqual(suspended.endedSessionHashes.toSorted(), ['hash-a', 'hash-b']);
  assert.deepEqual(scim.managed(id), { active: false });
  assert.equal(suspended.row.displayName, 'Compte suspendu');
  assert.ok(suspended.row.lastModified > row.lastModified);
  assert.deepEqual(scim.patch(directory, id, { active: false }), { row: suspended.row, endedSessionHashes: [] });
  assert.equal(db.prepare('SELECT token_hash FROM session_metadata').get().token_hash, 'unrelated');
  assert.equal(db.prepare('SELECT count(*) AS count FROM user_draft_keys').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_operation_rejections').get().count, 0);
  assert.equal(db.prepare('SELECT id FROM board_visitor_sessions').get().id, 'unrelated-guest');
  assert.equal(db.prepare("SELECT owner_id FROM boards WHERE id = 'owned'").get().owner_id, id);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_members WHERE user_id = ?').get(id).count, 4);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_draft_scopes').get().count, 0);
  assert.throws(() => db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('legacy-attempt', id, 50), /SCIM account is suspended/);

  draft.run('owned', id, 'stale-backfill');
  db.prepare("UPDATE board_members SET role = 'viewer' WHERE board_id = 'editable' AND user_id = ?").run(id);
  const reactivated = scim.patch(directory, id, { active: true });
  assert.deepEqual(reactivated.endedSessionHashes, []);
  assert.ok(reactivated.row.lastModified > suspended.row.lastModified);
  assert.deepEqual(scim.managed(id), { active: true });
  const renewed = db.prepare('SELECT board_id, draft_scope FROM board_draft_scopes WHERE user_id = ?').all(id);
  assert.deepEqual(renewed.map(({ board_id }) => board_id), ['owned']);
  assert.match(renewed[0].draft_scope, /^[a-f0-9]{32}$/u);
  assert.equal(db.prepare('SELECT count(*) AS count FROM sessions WHERE user_id = ?').get(id).count, 0);
  assert.equal(db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('fresh-attempt', id, 60).changes, 1);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_visitor_links WHERE owner_id = ?').get(id).count, 0);
  assert.deepEqual(db.prepare('SELECT type FROM scim_directory_audit ORDER BY ordinal').all().map(({ type }) => type), [
    'scim.user.created', 'scim.user.name_changed', 'scim.user.suspended', 'scim.user.reactivated',
  ]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('importing thousands of accounts never pushes a suspension out of the directory audit', t => {
  const { db, scim } = fixture(t);
  const person = scim.create(directory, account('partie@example.invalid', 'Partie'));
  scim.patch(directory, person.id, { active: false });
  const fill = db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 20000)
    INSERT INTO scim_directory_audit (directory_id, subject_user_id, type, created_at) SELECT ?, ?, 'scim.user.created', '2026-01-01' FROM rows`);
  fill.run(directory.id, person.id);
  for (let index = 0; index < 100; index++) scim.create(directory, account(`import-${index}@example.invalid`, `Import-${index}`));
  const count = type => db.prepare('SELECT count(*) AS count FROM scim_directory_audit WHERE type = ?').get(type).count;
  assert.equal(count('scim.user.suspended'), 1);
  assert.ok(count('scim.user.created') >= 10_000 && count('scim.user.created') <= 10_100);
});

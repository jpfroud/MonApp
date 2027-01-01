import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { closedOrganizationReport } from '../../server/organization-sso-runtime.mjs';
import { createStore } from '../../server/store.mjs';
import { workspaceAdministrationSchema } from '../../server/workspace-administration-schema.mjs';
import { temporaryDatabase } from './support.mjs';

const time = Date.UTC(2026, 11, 23, 9);
const issuer = 'https://identity.example.test/oidc';
const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
const denied = { code: 'organization_sso_required', message: /fermé pour le moment/ };

/** Deux espaces en connexion obligatoire, chacun avec son propriétaire, un membre commun et un tableau. */
async function installation(t, { administration = false } = {}) {
  const database = await temporaryDatabase();
  t.mock.method(Date, 'now', () => time);
  let db, store = createStore(database.path);
  t.after(async () => { store?.close(); db?.close(); await database.close(); });
  const [gone, present, member] = ['Nour', 'Camille', 'Luc'].map(name => store.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const closed = store.organizations.create(gone.id, 'Atelier fermé'), open = store.organizations.create(present.id, 'Atelier ouvert');
  const boards = {};
  for (const [key, owner, organization] of [['closed', gone, closed], ['open', present, open]]) {
    const space = store.organizations.createSpace(organization.id, owner.id, 'Salon');
    boards[key] = store.createBoard(owner.id, `Tableau ${key}`, space.id).id;
  }
  const personal = store.createBoard(member.id, 'Personnel').id;
  store.close();
  store = undefined;
  db = new DatabaseSync(database.path);
  db.exec(organizationSsoPolicySchema);
  if (administration) db.exec(workspaceAdministrationSchema);
  const directory = { id: '00000000-0000-4000-8000-000000000001', organizationId: closed.id, oidcIssuer: issuer }, iso = new Date(time).toISOString();
  db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?)').run(directory.id, closed.id, issuer);
  db.prepare('INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified) VALUES (?, ?, 1, ?, ?)').run(gone.id, directory.id, iso, iso);
  for (const { id } of [closed, open]) {
    db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, 3600)`).run(id, issuer, profile.fingerprint, time / 1000);
    db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(id, member.id);
  }
  for (const id of Object.values(boards)) db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'editor')").run(id, member.id);
  for (const person of [gone, present, member]) db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(issuer, `sujet-${person.id}`, person.id, iso);
  let digit = 0;
  return { db, gone, present, member, closed, open, boards, personal, directory,
    get store() { return store; },
    restart() {
      store?.close();
      store = undefined;
      store = createStore(database.path, undefined, undefined, undefined, { organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => time,
        directoryScope: directory });
      return store;
    },
    verified(person) {
      const [first, second] = [++digit, ++digit].map(value => value.toString(16).padStart(64, '0'));
      store.replaceSession(null, first, person.id, time, time + 86_400_000, 'password');
      assert.ok(store.replaceVerifiedOidcSession(first, second, person.id, time, time + 86_400_000, { issuer, authTime: time / 1000, verifiedAt: time,
        profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, `sujet-${person.id}`) }));
      return { kind: 'member', accountId: person.id, sessionHash: second, accountPins: [person.id] };
    } };
}

test('an owner suspended by the directory closes that space alone, until the directory brings the owner back', async t => {
  const f = await installation(t);
  f.restart();
  assert.deepEqual(f.store.closedOrganizations, []);
  f.store.scimDirectory.patch(f.directory, f.gone.id, { active: false });
  const store = f.restart();
  assert.deepEqual(store.closedOrganizations, [{ organizationId: f.closed.id, reason: 'owner_suspended' }]);

  const member = f.verified(f.member);
  const refused = [
    () => store.snapshot(f.boards.closed, f.member.id, undefined, member),
    () => store.organizations.listSpaces(f.closed.id, f.member.id, member),
    () => store.boardLocalDataKey(f.boards.closed, member, 'table-views'),
  ];
  for (const attempt of refused) assert.throws(attempt, denied);
  assert.deepEqual(store.organizations.list(f.member.id, member).map(({ id }) => id), [f.open.id]);
  assert.deepEqual(store.searchLibrary(f.member.id, 'Tableau closed', member), []);
  assert.equal(store.searchLibrary(f.member.id, 'Tableau open', member).length, 1);
  assert.equal(store.boards(f.member.id, member).some(({ id }) => id === f.boards.closed), false);
  assert.ok(store.snapshot(f.boards.open, f.member.id, undefined, member), 'l’autre espace est servi');
  assert.ok(store.snapshot(f.personal, f.member.id, undefined, member), 'les tableaux personnels aussi');
  // Fermer n’est pas transmettre : personne ne gagne le rôle du propriétaire.
  assert.equal(store.organizations.roleOf(f.closed.id, f.gone.id), 'owner');
  assert.equal(store.organizations.roleOf(f.closed.id, f.member.id), 'member');
  assert.throws(() => store.organizations.members(f.closed.id, f.member.id, member), { code: 'forbidden' });

  // L’annuaire doit pouvoir régler la situation pendant que l’espace est fermé.
  store.scimDirectory.patch(f.directory, f.gone.id, { active: true });
  for (const attempt of refused) assert.doesNotThrow(attempt);
  const unproved = { ...f.verified(f.gone), sessionHash: 'f'.repeat(64) };
  assert.throws(() => store.organizations.listSpaces(f.closed.id, f.gone.id, unproved), { code: 'organization_sso_required', message: /Vérifiez votre identité/ });
  store.scimDirectory.patch(f.directory, f.gone.id, { active: false });
  for (const attempt of refused) assert.throws(attempt, denied);
});

test('an unlinked or missing owner closes the space too; an unreadable identity table still stops the startup', async t => {
  const f = await installation(t);
  f.db.prepare('DELETE FROM oidc_identities WHERE user_id = ?').run(f.gone.id);
  assert.deepEqual(f.restart().closedOrganizations, [{ organizationId: f.closed.id, reason: 'owner_unlinked' }]);
  f.db.prepare("DELETE FROM organization_members WHERE organization_id = ? AND role = 'owner'").run(f.closed.id);
  assert.deepEqual(f.restart().closedOrganizations, [{ organizationId: f.closed.id, reason: 'owner_missing' }]);
  assert.throws(() => f.store.organizations.listSpaces(f.closed.id, f.member.id, f.verified(f.member)), denied);
  for (const reason of ['owner_suspended', 'owner_unlinked', 'owner_missing']) {
    const line = closedOrganizationReport({ organizationId: f.closed.id, reason });
    assert.match(line, new RegExp(`organization_sso_${reason} · workspace ${f.closed.id} closed`, 'u'));
    assert.doesNotMatch(line, /undefined|\n|Atelier|Nour/u);
  }
  f.db.exec('PRAGMA foreign_keys = OFF; DROP TABLE oidc_identities;');
  assert.throws(() => f.restart(), { code: 'organization_sso_runtime_owner_unavailable' });
});

test('deactivating, asking to come back and reactivating each need a fresh identity proof', async t => {
  const f = await installation(t, { administration: true });
  const store = f.restart();
  const unproven = (person, digit) => {
    const hash = digit.repeat(64);
    store.replaceSession(null, hash, person.id, time, time + 86_400_000, 'password');
    return { kind: 'member', accountId: person.id, sessionHash: hash, accountPins: [person.id] };
  };
  const [owner, member] = [f.verified(f.present), f.verified(f.member)];
  const [weakOwner, weakMember] = [unproven(f.present, 'e'), unproven(f.member, 'f')];
  const { organizationSuspensions: suspensions } = store;
  const required = { code: 'organization_sso_required' };
  assert.throws(() => suspensions.suspend(f.open.id, weakOwner, [f.member.id]), required);
  suspensions.suspend(f.open.id, owner, [f.member.id]);
  assert.throws(() => store.snapshot(f.boards.open, f.member.id, undefined, member), { status: 404 });
  assert.deepEqual(suspensions.mine(weakMember), [], 'sans preuve, l’espace n’est pas annoncé');
  assert.deepEqual(suspensions.mine(member).map(({ id }) => id), [f.open.id]);
  assert.throws(() => suspensions.request(f.open.id, weakMember), required);
  assert.deepEqual(suspensions.request(f.open.id, member), { request: 'pending' });
  assert.throws(() => suspensions.preview(f.open.id, weakOwner, f.member.id), required);
  const { token } = suspensions.preview(f.open.id, owner, f.member.id);
  suspensions.reactivate(f.open.id, owner, f.member.id, token);
  assert.equal(store.organizations.roleOf(f.open.id, f.member.id), 'member');
});

test('a board is not born in a workspace without the identity proof it requires', async t => {
  const f = await installation(t);
  const store = f.restart();
  const proved = f.verified(f.member);
  const unproved = { ...proved, sessionHash: 'f'.repeat(64) };
  const count = () => f.db.prepare('SELECT count(*) AS n FROM boards').get().n, before = count();
  assert.throws(() => store.createBoard(f.member.id, 'Sans preuve', undefined, unproved, f.open.id), { code: 'organization_sso_required' });
  assert.throws(() => store.createBoard(f.member.id, 'Sans personne', undefined, undefined, f.open.id), { code: 'organization_sso_required' });
  assert.equal(count(), before);
  assert.equal(store.createBoard(f.member.id, 'Avec preuve', undefined, proved, f.open.id).organizationId, f.open.id);
});

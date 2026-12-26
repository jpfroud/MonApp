import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { attachDirectoryAccounts, recoverOwnership } from '../../server/manage-accounts.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { workspaceAdministrationSchema } from '../../server/workspace-administration-schema.mjs';
import { temporaryDatabase } from './support.mjs';

const run = promisify(execFile);
const command = fileURLToPath(new URL('../../server/manage-accounts.mjs', import.meta.url));

async function installation(t, { administration = true } = {}) {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  const people = Object.fromEntries(['gone', 'admin', 'member', 'guest', 'suspended', 'deactivated', 'outsider']
    .map(name => [name, store.createUser(name, `${name}@example.test`, 'fixture-unused')]));
  const organization = store.organizations.create(people.gone.id, 'Atelier');
  const board = store.createBoard(people.gone.id, 'Le sien', store.organizations.createSpace(organization.id, people.gone.id, 'Salon').id).id;
  store.close();
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await database.close(); });
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const join = person => db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, person.id);
  for (const name of ['admin', 'member', 'guest', 'suspended']) join(people[name]);
  const iso = new Date().toISOString(), directory = '00000000-0000-4000-8000-000000000001';
  db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, NULL)').run(directory, organization.id);
  db.prepare('INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified) VALUES (?, ?, 0, ?, ?)').run(people.suspended.id, directory, iso, iso);
  if (administration) {
    db.exec(workspaceAdministrationSchema);
    db.prepare('INSERT INTO organization_admins VALUES (?, ?, ?, 1)').run(organization.id, people.admin.id, people.gone.id);
    db.prepare('INSERT INTO organization_guests VALUES (?, ?, ?, 1)').run(organization.id, people.guest.id, people.gone.id);
    db.prepare("INSERT INTO organization_member_suspensions VALUES (?, ?, ?, 1, '{}')").run(organization.id, people.deactivated.id, people.gone.id);
    db.prepare('INSERT INTO organization_ownership_offers VALUES (?, ?, ?, 1, 9007199254740991)').run(organization.id, people.gone.id, people.member.id);
  }
  const roles = () => Object.fromEntries(db.prepare('SELECT user_id, role FROM organization_members WHERE organization_id = ?').all(organization.id).map(row => [row.user_id, row.role]));
  const journal = () => db.prepare("SELECT actor_id, subject_id, previous_role, role FROM organization_audit WHERE type = 'organization.ownership.assigned' ORDER BY ordinal").all().map(row => ({ ...row }));
  return { ...people, database, db, organization, board, roles, journal,
    assign: (to, options) => recoverOwnership(database.path, organization.id, { from: people.gone.id, to: to.id, ownerGone: true, ...options }) };
}

test('the space goes to an active member, with a trace, and nobody gains access to a board', async t => {
  const f = await installation(t);
  const { owner, candidates } = recoverOwnership(f.database.path, f.organization.id);
  assert.equal(owner.id, f.gone.id);
  assert.deepEqual(Object.fromEntries(candidates.map(({ name, role, obstacle }) => [name, [role, obstacle && String(obstacle)]])), {
    admin: ['administrator', null], member: ['member', null], guest: ['guest', 'invité de l’espace'], suspended: ['member', 'compte suspendu par l’annuaire'] });
  assert.deepEqual(f.journal(), [], 'lire n’écrit rien');

  f.assign(f.admin);
  assert.equal(f.roles()[f.admin.id], 'owner');
  assert.equal(f.roles()[f.gone.id], 'member');
  assert.deepEqual(f.journal(), [
    { actor_id: 'exploitation', subject_id: f.gone.id, previous_role: 'owner', role: 'member' },
    { actor_id: 'exploitation', subject_id: f.admin.id, previous_role: 'administrator', role: 'owner' }]);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM organization_admins').get().count, 0, 'ni le nouveau propriétaire ni l’ancien ne reste administrateur');
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM organization_ownership_offers').get().count, 0);
  assert.deepEqual(f.db.prepare('SELECT user_id, role FROM board_members WHERE board_id = ?').all(f.board).map(row => ({ ...row })), [{ user_id: f.gone.id, role: 'owner' }]);

  const store = createStore(f.database.path);
  t.after(() => store.close());
  assert.equal(store.organizations.roleOf(f.organization.id, f.admin.id), 'owner');
  assert.equal(store.organizations.roleOf(f.organization.id, f.gone.id), 'member');
  const { events } = store.organizationAudit.list(f.organization.id, f.admin.id, { limit: 5 });
  assert.equal(events[0].actorId, 'exploitation', 'le nouveau propriétaire lit la trace');
});

test('every refusal leaves the space as it was', async t => {
  const f = await installation(t);
  const before = f.roles();
  const refused = [
    [() => f.assign(f.member, { ownerGone: false }), /--owner-gone/],
    [() => f.assign(f.member, { from: undefined }), /--from/],
    [() => f.assign(f.member, { from: f.admin.id }), /n’est pas celui que vous indiquez/],
    [() => f.assign(f.gone), /pas un membre actif/],
    [() => f.assign(f.outsider), /pas un membre actif/],
    [() => f.assign(f.deactivated), /pas un membre actif/],
    [() => f.assign(f.guest), /invité/],
    [() => f.assign(f.suspended), /suspendu par l’annuaire/],
    [() => recoverOwnership(f.database.path, 'inconnu', { from: f.gone.id, to: f.member.id, ownerGone: true }), /Aucun espace/],
  ];
  for (const [attempt, message] of refused) assert.throws(attempt, message);
  for (let index = 0; index < 20; index += 1) {
    f.db.prepare('INSERT INTO organizations VALUES (?, ?)').run(`autre-${index}`, 'Autre');
    f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'owner')").run(`autre-${index}`, f.member.id);
  }
  assert.throws(() => f.assign(f.member), /possède déjà 20 espaces/);
  assert.deepEqual(f.roles(), before);
  assert.deepEqual(f.journal(), []);
  f.db.exec('DROP TRIGGER organization_guest_never_administers');
  assert.throws(() => f.assign(f.admin), /incomplet ou modifié/);
  assert.deepEqual(f.roles(), before);
});

test('under required single sign-on, a space closed by its owner’s departure reopens with a linked person', async t => {
  const f = await installation(t, { administration: false });
  const issuer = 'https://identity.example.test/oidc', time = Date.now(), iso = new Date(time).toISOString();
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  f.db.exec(organizationSsoPolicySchema);
  f.db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 1, ?, ?, ?, 3600)`).run(f.organization.id, issuer, profile.fingerprint, Math.floor(time / 1000) - 60);
  f.db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(issuer, 'sujet-admin', f.admin.id, iso);
  const store = createStore(f.database.path, undefined, undefined, undefined, { organizationSsoProfile: profile, organizationSsoRuntime: true });
  t.after(() => store.close());
  assert.deepEqual(store.closedOrganizations.map(({ reason }) => reason), ['owner_unlinked']);
  assert.throws(() => f.assign(f.member), /pas encore connecté/);
  f.assign(f.admin);

  const [first, proved] = ['1', '2'].map(digit => digit.repeat(64));
  store.replaceSession(null, first, f.admin.id, time, time + 86_400_000, 'password');
  assert.ok(store.replaceVerifiedOidcSession(first, proved, f.admin.id, time, time + 86_400_000, { issuer, authTime: Math.floor(time / 1000), verifiedAt: time,
    profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, 'sujet-admin') }));
  const principal = { kind: 'member', accountId: f.admin.id, sessionHash: proved, accountPins: [f.admin.id] };
  assert.equal(store.organizations.requireMembership(f.organization.id, f.admin.id, principal, 'owner').role, 'owner', 'sans relance');
});

test('the directory never takes a guest for a member', async t => {
  const f = await installation(t);
  const issuer = 'https://identity.example.test/oidc', iso = new Date().toISOString();
  f.db.prepare('UPDATE scim_directories SET oidc_issuer = ?').run(issuer);
  f.db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(issuer, 'sujet-invite', f.guest.id, iso);
  const directory = { id: '00000000-0000-4000-8000-000000000001', organizationId: f.organization.id, oidcIssuer: issuer };
  assert.throws(() => attachDirectoryAccounts(f.database.path, directory, { apply: true, accountIds: [f.guest.id] }), /invité dans l’espace/);
  f.db.prepare("UPDATE users SET password_hash = '!oidc' WHERE id = ?").run(f.guest.id);
  assert.deepEqual(attachDirectoryAccounts(f.database.path, directory, { apply: true }), { attached: [], kept: 1 });
});

test('the command shows before it acts, and no route of the server can reach it', async t => {
  const f = await installation(t);
  const call = (...args) => run(process.execPath, [command, 'owner', '--db', f.database.path, ...args]);
  const shown = (await call('--organization', f.organization.id)).stdout;
  assert.match(shown, /Propriétaire : .*gone/);
  assert.match(shown, /guest.*ne peut pas le recevoir : invité/);
  assert.deepEqual(f.journal(), []);
  for (const args of [[], ['--organization', f.organization.id, '--email', 'gone@example.test']]) await assert.rejects(call(...args), { code: 2 });
  await assert.rejects(call('--organization', f.organization.id, '--from', f.gone.id, '--to', f.member.id), { code: 1 });
  const done = await call('--organization', f.organization.id, '--from', f.gone.id, '--to', f.member.id, '--owner-gone');
  assert.match(done.stdout, /confié à : .*member/);
  assert.equal(f.roles()[f.member.id], 'owner');

  const directory = new URL('../../server/', import.meta.url);
  const users = [];
  for (const file of (await readdir(directory)).sort()) {
    // Le refus de démarrer cite cette commande à l’exploitant ; toute autre mention compte.
    if (file.endsWith('.mjs') && /organization-ownership-recovery|manage-accounts/u.test((await readFile(new URL(file, directory), 'utf8')).replace('with: node server/manage-accounts.mjs administrator --repair (', ''))) users.push(file);
  }
  // L’administration générale l’appelle aussi, une fois son rôle et l’absence du propriétaire vérifiés : application-administration.test.mjs.
  assert.deepEqual(users, ['application-administration.mjs', 'manage-accounts.mjs']);
});

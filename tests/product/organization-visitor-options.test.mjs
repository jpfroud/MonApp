import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { inspectVisitorOptionsObjects, visitorOptionsContract } from '../../server/organization-visitor-options-schema.mjs';
import { createStore, inspectVisitorOptionsMigration, installVisitorOptionsMigration, installWorkspaceAdministrationMigration } from '../../server/store.mjs';
import { visitorLinkIssue, visitorSessionHash } from '../../server/visitor-links.mjs';
import { temporaryDatabase } from './support.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const oneHour = 3_600_000, day = 24 * oneHour;
const time = Date.UTC(2026, 11, 23, 9);
const issuer = 'https://identity.example.test/oidc';
const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
const consent = { legacyDrained: true, rollbackReady: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const closedLink = { status: 404, code: 'visitor_link_unavailable' };
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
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

/** Une organisation en connexion obligatoire : propriétaire, administrateur, membre qui possède un tableau classé « Ouvert ». */
async function installation(t, { contract = true, guarded = true } = {}) {
  const database = await temporaryDatabase();
  let clock = time;
  t.mock.method(Date, 'now', () => clock);
  const opened = new Set();
  t.after(async () => { for (const resource of opened) resource.close(); await database.close(); });
  const track = resource => { opened.add(resource); return resource; };
  const first = track(createStore(database.path));
  const [owner, admin, member] = ['Nour', 'Camille', 'Luc'].map(name => first.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const organization = first.organizations.create(owner.id, 'Atelier');
  // Un second espace garde la connexion obligatoire active quand le premier la lève.
  const witness = first.organizations.create(owner.id, 'Témoin');
  opened.delete(first);
  first.close();
  if (contract) assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent), { migrated: true });
  const db = track(new DatabaseSync(database.path));
  const iso = new Date(time).toISOString();
  for (const person of [admin, member]) db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, person.id);
  if (contract) db.prepare('INSERT INTO organization_admins VALUES (?, ?, ?, 1)').run(organization.id, admin.id, owner.id);
  db.exec(organizationSsoPolicySchema);
  for (const person of [owner, admin, member]) db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(issuer, `sujet-${person.id}`, person.id, iso);
  function enforce(enforced, version, organizationId = organization.id) {
    db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, ?, ?, ?, ?, ?, 3600) ON CONFLICT (organization_id) DO UPDATE SET enforced = excluded.enforced, version = excluded.version`)
      .run(organizationId, Number(enforced), version, issuer, profile.fingerprint, time / 1000);
  }
  enforce(guarded, 1);
  enforce(guarded, 1, witness.id);
  let store, digit = 0;
  const f = { path: database.path, db, owner, admin, member, organization, enforce, track,
    get store() { return store; },
    advance(delay) { clock += delay; },
    open: (create = createStore, options = {}) => track(create(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true,
      organizationSsoProfile: profile, organizationSsoRuntime: guarded, organizationSsoNow: () => clock, ...options })),
    close(resource) { opened.delete(resource); resource.close(); },
    restart() {
      if (store) f.close(store);
      store = f.open();
      return store;
    },
    verified(person, store = f.store) {
      const [plain, proved] = [++digit, ++digit].map(value => value.toString(16).padStart(64, '0'));
      store.replaceSession(null, plain, person.id, clock, clock + day, 'password');
      assert.ok(store.replaceVerifiedOidcSession(plain, proved, person.id, clock, clock + day, { issuer, authTime: clock / 1000, verifiedAt: clock,
        profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, `sujet-${person.id}`) }));
      return { kind: 'member', accountId: person.id, sessionHash: proved, accountPins: [person.id] };
    },
    configure: change => store.organizationVisitorOptions.change(organization.id, f.verified(owner), { visitorsUnderSso: true, maxHours: 168,
      expectedRevision: store.organizationVisitorOptions.read(organization.id, f.verified(owner)).revision, ...change }),
    issue: (board, end = oneHour, role = 'read') => store.visitorLinks.create(board.id, member.id, end, null, role, { principal: f.verified(member) }) };
  f.restart();
  const principal = f.verified(owner);
  const labels = [{ id: 'ouvert', name: 'Ouvert', description: '', color: 'teal', guidelineUrl: null, restrictReplication: false },
    { id: 'prive', name: 'Privé', description: '', color: 'red', guidelineUrl: null, restrictReplication: true }];
  db.prepare(`INSERT INTO organization_classifications (organization_id, version, published_version, published, draft) VALUES (?, 1, 1, ?, ?)`)
    .run(organization.id, JSON.stringify({ labels, defaultId: 'ouvert' }), JSON.stringify({ labels, defaultId: 'ouvert' }));
  const space = store.organizations.createSpace(organization.id, owner.id, 'Salon', principal);
  store.organizations.changeSpaceMember(space.id, owner.id, member.id, 'editor', principal, null);
  f.boards = ['Partagé', 'Voisin'].map(name => store.createBoard(member.id, name, space.id, f.verified(member)));
  f.policy = mode => {
    const { version } = store.organizationVisitorPolicy.read(organization.id, f.verified(owner));
    return store.organizationVisitorPolicy.change(organization.id, f.verified(owner), { mode, expectedVersion: version, allowedLabelIds: ['ouvert'] });
  };
  return f;
}
/** Ouvre une visite et rend de quoi la relire, comme la page du visiteur. */
function visit(store, { link, token }) {
  const admitted = store.visitorLinks.redeem(token);
  const sessionHash = visitorSessionHash({ headersDistinct: { cookie: [`__Host-monapp_visitor=${admitted.token}`] }, headers: { cookie: `__Host-monapp_visitor=${admitted.token}` } });
  return { ...admitted, sessionHash, read: (target = store) => target.visitorLinks.snapshot(sessionHash, null, link.id) };
}
const ended = { status: 401 };

test('an organization with mandatory sign-in keeps visitor links closed until its owner allows them, and closing cuts the visits', async t => {
  const f = await installation(t);
  const [board, neighbour] = f.boards;
  const options = () => f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.owner));
  const refusals = () => f.store.snapshot(board.id, f.member.id, undefined, f.verified(f.member)).visitorRefusals;
  assert.deepEqual(options(), { installed: true, revision: 0, maxHours: 168, ssoEnforced: true, visitorsUnderSso: false });
  assert.deepEqual(refusals(), { links: 'sso', contribution: 'sso' });
  assert.throws(() => f.policy('read'), { code: 'visitor_link_policy_unavailable' });
  assert.throws(() => f.issue(board), closedLink);

  // Lire revient à qui administre ; ouvrir, au seul propriétaire, identité vérifiée.
  assert.equal(f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.admin)).visitorsUnderSso, false);
  const allow = { visitorsUnderSso: true, maxHours: 168, expectedRevision: 0 };
  for (const person of [f.admin, f.member]) {
    assert.throws(() => f.store.organizationVisitorOptions.change(f.organization.id, f.verified(person), allow), { status: 403 });
  }
  assert.throws(() => f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.member)), { status: 403 });
  assert.throws(() => f.store.organizationVisitorOptions.change(f.organization.id, { ...f.verified(f.owner), sessionHash: 'f'.repeat(64) }, allow));
  assert.equal(f.configure({}).visitorsUnderSso, true);
  assert.throws(() => f.configure({ maxHours: 24, expectedRevision: 0 }), { code: 'visitor_options_changed' });
  // Le réglage seul n’ouvre rien : la politique de partage reste fermée.
  assert.deepEqual(refusals(), { links: 'policy', contribution: 'policy' });
  assert.throws(() => f.issue(board), closedLink);
  f.policy('contribute');

  const reader = f.issue(board);
  const guest = visit(f.store, reader);
  assert.equal(guest.read().board.id, board.id);
  assert.throws(() => f.store.snapshot(board.id, f.member.id, undefined, { ...f.verified(f.member), sessionHash: guest.sessionHash }));
  // Le lien d’un tableau ne vaut pas pour un autre.
  const other = f.issue(neighbour, oneHour, 'contribute');
  assert.throws(() => f.store.visitorLinks.snapshot(guest.sessionHash, null, other.link.id), ended);

  const events = f.db.prepare("SELECT type FROM organization_audit WHERE type LIKE 'organization.visitor%' ORDER BY ordinal").all().map(({ type }) => type);
  assert.deepEqual(events, ['organization.visitor_sso.allowed', 'organization.visitor_links.changed']);
  f.configure({ visitorsUnderSso: false });
  assert.throws(() => guest.read(), ended);
  assert.throws(() => f.store.visitorLinks.redeem(reader.token), closedLink);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_links').get().total, 0);
  assert.equal(f.db.prepare("SELECT count(*) AS total FROM organization_audit WHERE type = 'organization.visitor_sso.closed'").get().total, 1);
});

test('mandatory sign-in turned on or set up again during a visit closes it, whatever was allowed before', async t => {
  const f = await installation(t);
  const [board] = f.boards;
  f.enforce(false, 2);
  f.restart();
  assert.throws(() => f.configure({}), { code: 'visitor_options_sso_inactive' });
  f.policy('read');
  const before = visit(f.store, f.issue(board));
  assert.ok(before.read());
  f.enforce(true, 3);
  assert.throws(() => before.read(), ended, 'pendant la visite, sans relance');
  f.restart();
  assert.throws(() => before.read(f.store), ended);

  f.configure({});
  const allowed = visit(f.store, f.issue(board));
  assert.ok(f.restart() && allowed.read(f.store), 'une relance garde un lien autorisé');
  f.enforce(true, 4);
  assert.throws(() => allowed.read(f.store), ended);
  assert.equal(f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.owner)).visitorsUnderSso, false);
});

test('classification, archive and an owner out of order still close an allowed link', async t => {
  const f = await installation(t);
  const [board] = f.boards;
  f.configure({});
  f.policy('read');
  const open = () => visit(f.store, f.issue(board));
  const unlinked = open();
  f.db.prepare('DELETE FROM oidc_identities WHERE user_id = ?').run(f.owner.id);
  assert.throws(() => unlinked.read(), ended, 'l’espace est fermé à ses membres, donc à ses visiteurs');
  f.db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(issuer, `sujet-${f.owner.id}`, f.owner.id, new Date(time).toISOString());
  assert.ok(unlinked.read());

  const label = id => f.db.prepare(`INSERT INTO board_classifications (board_id, organization_id, version, label_id) VALUES (?, ?, 1, ?)
    ON CONFLICT (board_id) DO UPDATE SET version = version + 1, label_id = excluded.label_id`).run(board.id, f.organization.id, id);
  label('prive');
  assert.throws(() => unlinked.read(), ended);
  assert.throws(() => f.issue(board), closedLink);
  label('ouvert');
  const archived = open();
  f.db.prepare('UPDATE boards SET archived = 1 WHERE id = ?').run(board.id);
  assert.throws(() => archived.read(), ended);
});

test('links given under the permission of a suspended owner stay closed when the owner comes back', async t => {
  const f = await installation(t);
  f.configure({});
  f.policy('read');
  const issued = f.issue(f.boards[0], 24 * oneHour);
  const guest = visit(f.store, issued);
  assert.ok(guest.read());
  const directory = { id: 'annuaire', organizationId: f.organization.id, oidcIssuer: issuer };
  const iso = new Date(time).toISOString();
  f.db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?)').run(directory.id, directory.organizationId, issuer);
  f.db.prepare('INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified) VALUES (?, ?, ?, 1, ?, ?)')
    .run(f.owner.id, directory.id, `sujet-${f.owner.id}`, iso, iso);
  f.store.scimDirectory.patch(directory, f.owner.id, { active: false });
  assert.throws(() => guest.read(), ended);
  f.store.scimDirectory.patch(directory, f.owner.id, { active: true });
  assert.throws(() => guest.read(), ended);
  assert.throws(() => f.store.visitorLinks.redeem(issued.token), closedLink);
});

test('the organization limits how long a link lasts; a personal board allows one year', async t => {
  const f = await installation(t);
  const [board] = f.boards;
  f.configure({});
  f.policy('read');
  const end = body => visitorLinkIssue({ role: 'read', ...body }).end;
  const tooLong = { status: 409, code: 'visitor_link_too_long' };
  assert.equal(f.store.visitorLinks.maximumHours(board.id), 168);
  for (const refused of [end({ durationHours: 169 }), end({ expiresAt: new Date(time + 8 * day).toISOString() })]) assert.throws(() => f.issue(board, refused), tooLong);
  const { link } = f.issue(board, end({ durationHours: 168 }));
  assert.throws(() => f.store.visitorLinks.change(board.id, f.member.id, link.id, { end: end({ durationHours: 720 }) }, f.verified(f.member)), tooLong);

  // Prolonger garde l’adresse : le maximum se compte depuis la création.
  f.advance(6 * day);
  assert.equal(f.store.visitorLinks.change(board.id, f.member.id, link.id, { end: end({ durationHours: 168 }) }, f.verified(f.member)).expiresAt, new Date(time + 7 * day).toISOString());
  f.advance(-6 * day);

  assert.throws(() => f.configure({ maxHours: 0 }), { status: 400 });
  f.configure({ maxHours: 8_760 });
  assert.equal(f.db.prepare("SELECT count(*) AS total FROM organization_audit WHERE type = 'organization.visitor_duration.changed'").get().total, 1);
  assert.throws(() => f.store.visitorLinks.redeem('A'.repeat(43)), closedLink);
  const long = f.issue(board, end({ durationHours: 8_760 }));
  assert.equal(long.link.expiresAt, new Date(time + 365 * day).toISOString());
  const guest = visit(f.store, long);
  // Le lien reste un an ; chaque visite, elle, se referme après sept jours et rend sa place.
  assert.equal(guest.expiresAt, new Date(time + 7 * day).toISOString());
  assert.equal(guest.maxAgeSeconds, 7 * day / 1000);
  // Une image antérieure donne à la visite la durée du lien ; le ménage la ramène à sept jours.
  f.db.prepare('UPDATE board_visitor_sessions SET expires_at = ?').run(time + 365 * day);
  f.store.visitorLinks.prune();
  assert.equal(guest.read().expiresAt, new Date(time + 7 * day).toISOString());
  f.advance(7 * day + 1);
  assert.throws(() => guest.read(), ended);
  assert.ok(visit(f.store, long).read());
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_sessions').get().total, 1);

  const personal = f.store.createBoard(f.member.id, 'Personnel');
  assert.equal(f.store.visitorLinks.maximumHours(personal.id), 8_760);
  assert.equal(f.store.visitorLinks.create(personal.id, f.member.id, end({ durationHours: 8_760 })).link.expiresAt, new Date(time + 372 * day + 1).toISOString());
  const past = end({ expiresAt: new Date(time).toISOString() });
  assert.throws(() => f.store.visitorLinks.change(personal.id, f.member.id, f.store.visitorLinks.current(personal.id, f.member.id).id, { end: past }), { status: 400 });
  for (const body of [{}, { durationHours: 0 }, { durationHours: 1.5 }, { durationHours: 8_761 }, { expiresAt: null }, { expiresAt: '2027-01-01' }, { durationHours: 1, expiresAt: null }]) {
    assert.throws(() => end(body), { status: 400 });
  }
});

test('the permission ends with the ownership of the person who gave it', async t => {
  const f = await installation(t);
  f.configure({});
  f.policy('read');
  const guest = visit(f.store, f.issue(f.boards[0]));
  assert.ok(guest.read());
  f.db.exec('BEGIN');
  f.db.prepare('DELETE FROM organization_admins WHERE organization_id = ?').run(f.organization.id);
  f.db.prepare("UPDATE organization_members SET role = 'member' WHERE organization_id = ? AND user_id = ?").run(f.organization.id, f.owner.id);
  f.db.prepare("UPDATE organization_members SET role = 'owner' WHERE organization_id = ? AND user_id = ?").run(f.organization.id, f.admin.id);
  f.db.exec('COMMIT');
  assert.throws(() => guest.read(), ended);
  assert.equal(f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.admin)).visitorsUnderSso, false);
});

test('mandatory sign-in set while a server without identity checks runs cannot be opened to visitors before a restart', async t => {
  const f = await installation(t, { guarded: false });
  f.enforce(true, 2);
  assert.throws(() => f.configure({}), { code: 'visitor_options_restart_required' });
});

test('without the contract nothing opens, and the setting says it has to be installed first', async t => {
  const f = await installation(t, { contract: false });
  assert.equal(inspectVisitorOptionsObjects(f.db), 'absent');
  assert.deepEqual(f.store.organizationVisitorOptions.read(f.organization.id, f.verified(f.owner)),
    { installed: false, revision: 0, maxHours: 168, ssoEnforced: true, visitorsUnderSso: false });
  assert.throws(() => f.configure({}), { code: 'visitor_options_not_installed' });
  assert.deepEqual(f.store.snapshot(f.boards[0].id, f.member.id, undefined, f.verified(f.member)).visitorRefusals, { links: 'sso-not-installed', contribution: 'sso-not-installed' });
  assert.throws(() => f.issue(f.boards[0]), closedLink);
});

test('one command installs both contracts, on a new database or after the administration alone; a serving process follows', async t => {
  for (const administration of [false, true]) await t.test(administration ? 'administration already there' : 'neither', async child => {
    const database = await temporaryDatabase();
    const stores = [];
    child.after(async () => { for (const store of stores) store.close(); await database.close(); });
    const open = options => { const store = createStore(database.path, {}, {}, undefined, options); stores.push(store); return store; };
    const classic = open();
    classic.close();
    stores.pop();
    if (administration) {
      const db = new DatabaseSync(database.path);
      try {
        assert.throws(() => installVisitorOptionsMigration(db), incompatible, 'jamais sans l’administration');
        assert.equal(installWorkspaceAdministrationMigration(db), true);
      } finally { db.close(); }
    }
    const serving = open({ rolling: true });
    assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent), { migrated: true });
    assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.encore`, consent), { migrated: false });
    assert.equal(serving.isDatabaseReady(), true);
    assert.equal(open({ rolling: true }).isDatabaseReady(), true);
    assert.equal(open().isDatabaseReady(), true);
    const db = new DatabaseSync(database.path);
    try {
      assert.equal(inspectVisitorOptionsObjects(db), visitorOptionsContract);
      assert.equal(inspectVisitorOptionsMigration(db).hasVisitorOptions, true);
      db.exec('ALTER TABLE organization_visitor_options ADD COLUMN note TEXT');
      assert.throws(() => open(), incompatible);
      assert.throws(() => open({ rolling: true }), incompatible);
    } finally { db.close(); }
  });
});

test('the right of an organization link changes under the same rules as its creation, and never reopens a closed one', async t => {
  const f = await installation(t);
  const [board] = f.boards;
  f.configure({});
  f.policy('contribute');
  const issued = f.issue(board, 24 * oneHour, 'read');
  const guest = visit(f.store, issued);
  const change = (role, person = f.member) => f.store.visitorLinks.changeRole(board.id, person.id, issued.link.id, { role }, f.verified(person));
  assert.equal(guest.read().role, undefined);
  assert.throws(() => change('contribute', f.owner), { status: 404 }, 'le propriétaire de l’organisation ne possède pas ce tableau');
  assert.equal(change('contribute').role, 'contribute');
  assert.equal(guest.read().role, 'contribute');
  assert.equal(change('read').role, undefined);
  assert.equal(guest.read().role, undefined);
  assert.equal(f.store.visitorLinks.redeem(issued.token).linkId, issued.link.id);

  // La connexion obligatoire est réglée de nouveau : le lien est fermé, et changer son droit ne le rouvre pas.
  f.enforce(true, 2);
  assert.throws(() => guest.read(), ended);
  for (const role of ['read', 'contribute']) assert.throws(() => change(role), { status: 404 });
  f.enforce(false, 3);
  assert.throws(() => change('contribute'), { code: 'visitor_link_replacement_required' });
  assert.throws(() => guest.read(), ended);
  assert.throws(() => f.store.visitorLinks.redeem(issued.token), closedLink);
});

test('an organization that allows reading only refuses to widen a link', async t => {
  const f = await installation(t);
  const [board] = f.boards;
  f.configure({});
  f.policy('read');
  const issued = f.issue(board, 24 * oneHour, 'read');
  const guest = visit(f.store, issued);
  assert.throws(() => f.store.visitorLinks.changeRole(board.id, f.member.id, issued.link.id, { role: 'contribute' }, f.verified(f.member)), { status: 404 });
  assert.equal(guest.read().role, undefined);
});

for (const commit of ['21e63d8', 'e45dd7c']) {
  test(`${commit} closes a link given under mandatory sign-in, and never opens it wider`, { skip: known(commit) ? false : `Historique Git sans ${commit}` }, async t => {
    const previous = await previousStore(commit);
    const f = await installation(t);
    const [board] = f.boards;
    f.configure({ maxHours: 8_760 });
    f.policy('contribute');
    const issued = f.issue(board, 720 * oneHour, 'contribute');
    const guest = visit(f.store, issued);
    assert.ok(guest.read());
    f.close(f.store);
    assert.throws(() => f.open(previous, { rolling: true }), incompatible, 'en mode roulant, elle refuse de démarrer');
    const old = f.open(previous);
    assert.throws(() => guest.read(old), ended);
    assert.throws(() => old.visitorLinks.redeem(issued.token), { status: 404 });
    f.close(old);

    // Même si la connexion cesse d’être obligatoire sous l’image antérieure, un lien donné avec le réglage ne revient pas.
    f.enforce(false, 2);
    const relaxed = f.open(previous);
    assert.throws(() => relaxed.visitorLinks.redeem(issued.token), { status: 404 });
    // Un lien créé par cette image ignore le réglage : l’image à jour le retire au démarrage.
    const issuedBefore = relaxed.visitorLinks.create(board.id, f.member.id, 168 * oneHour, null, 'read', { principal: f.verified(f.member, relaxed) });
    f.close(relaxed);
    const back = f.open();
    assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_links WHERE id = ?').get(issuedBefore.link.id).total, 0);
    assert.throws(() => back.visitorLinks.redeem(issuedBefore.token), closedLink);
    assert.equal(inspectVisitorOptionsObjects(f.db), visitorOptionsContract);
  });
}

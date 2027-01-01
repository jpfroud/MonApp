import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildOrganizationFixture, fixtureDirectory, fixtureId } from '../../scripts/organization-fixture.mjs';
import { createClient, publicOrigin, startOrganizationServer } from '../../scripts/load-organization.mjs';
import { passwordRegistrationOpen } from '../../server/auth.mjs';
import { attachDirectoryAccounts, configuredDirectory, issuePassword } from '../../server/manage-accounts.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const run = promisify(execFile);
const command = fileURLToPath(new URL('../../server/manage-accounts.mjs', import.meta.url));
const userSchema = 'urn:ietf:params:scim:schemas:core:2.0:User';
const patchSchema = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const directoryEnv = { CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: publicOrigin, CANEVIF_OIDC_ISSUER: fixtureDirectory.oidcIssuer,
  CANEVIF_OIDC_CLIENT_ID: 'charge', CANEVIF_OIDC_CLIENT_SECRET: 'secret-de-charge-invente', CANEVIF_SCIM_DIRECTORY_ID: fixtureDirectory.id,
  CANEVIF_SCIM_ORGANIZATION_ID: fixtureId('espace', 0), CANEVIF_SCIM_TOKEN_SHA256: 'a'.repeat(64), CANEVIF_SCIM_TOKEN_EXPIRES_AT: '2030-01-01T00:00:00Z',
  CANEVIF_SCIM_BIND_OIDC_SUBJECT: '1' };

test('l’inscription fermée refuse tout nouveau compte sans rien dire de l’adresse, et laisse entrer le compte de secours', async t => {
  assert.equal(passwordRegistrationOpen({}), true);
  assert.equal(passwordRegistrationOpen({ CANEVIF_PASSWORD_REGISTRATION: '1' }), true);
  assert.equal(passwordRegistrationOpen({ CANEVIF_PASSWORD_REGISTRATION: '0' }), false);
  for (const value of ['', 'non', 'false']) assert.throws(() => passwordRegistrationOpen({ CANEVIF_PASSWORD_REGISTRATION: value }), /CANEVIF_PASSWORD_REGISTRATION/u);

  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const credentials = { email: 'secours@example.test', password: `Qa-${randomUUID()}` };
  const register = body => request(app.url, '/api/auth/register', { method: 'POST', body });
  assert.equal((await register({ ...credentials, name: 'Secours' })).status, 201);
  assert.equal('registration' in (await request(app.url, '/api/auth/oidc/config')).data, false, 'ouverte par défaut, sans rien annoncer');
  await app.close();

  app = await startServer(database.path, { passwordRegistration: false });
  assert.equal((await request(app.url, '/api/auth/oidc/config')).data.registration, false);
  const answers = [await register({ ...credentials, name: 'Autre' }), await register({ email: 'inconnue@example.test', password: 'Mot-de-passe-1', name: 'Autre' }), await register({})];
  for (const { status, data, cookie } of answers) {
    assert.deepEqual([status, data, cookie], [403, answers[0].data, undefined]);
    assert.equal(data.code, 'registration_closed');
  }
  const entered = await request(app.url, '/api/auth/login', { method: 'POST', body: credentials });
  assert.equal(entered.status, 200);
  assert.equal((await request(app.url, '/api/boards', { cookie: entered.cookie, method: 'POST', body: { name: 'Reprise' } })).status, 201);

  // Sur une installation déjà fermée, l’exploitant crée ce compte depuis le serveur.
  const { stdout } = await run(process.execPath, [command, 'password', '--db', database.path, '--email', 'secours-2@example.test', '--create', 'Secours 2']);
  const [, password] = /only once: (\S+)/u.exec(stdout);
  assert.equal((await request(app.url, '/api/auth/login', { method: 'POST', body: { email: 'secours-2@example.test', password } })).status, 200);
});

test('un mot de passe provisoire remplace l’ancien, ferme les sessions et le direct', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const person = await account(app.url, 'Camille');
  const other = await account(app.url, 'Nour');
  const { data: { board } } = await request(app.url, '/api/boards', { cookie: person.cookie, method: 'POST', body: { name: 'Plan' } });
  const { socket, open } = connectBoard(app.url, board.id, person.cookie);
  await open;
  const closed = once(socket, 'close');
  const issued = await issuePassword(database.path, person.email.toUpperCase());
  assert.deepEqual([issued.created, issued.endedSessions], [false, 1]);
  assert.equal((await request(app.url, '/api/boards', { cookie: person.cookie })).status, 401);
  assert.equal((await request(app.url, '/api/boards', { cookie: other.cookie })).status, 200, 'les autres comptes ne bougent pas');
  assert.equal((await closed)[0], 1008, 'le direct se ferme au battement suivant');
  const login = await request(app.url, '/api/auth/login', { method: 'POST', body: { email: person.email, password: issued.password } });
  assert.equal(login.status, 200);
  assert.equal((await request(app.url, `/api/boards/${board.id}`, { cookie: login.cookie })).status, 200);

  await assert.rejects(issuePassword(database.path, 'absente@example.test'), /No account/u);
  await assert.rejects(issuePassword(database.path, person.email, { create: 'Doublon' }), /already uses this address/u);
  const db = new DatabaseSync(database.path);
  db.prepare("UPDATE users SET password_hash = '!' || password_hash WHERE id = ?").run(other.id);
  db.close();
  await assert.rejects(issuePassword(database.path, other.email), /signs in through the organization/u);
  await assert.rejects(run(process.execPath, [command, 'password']), ({ code, stderr }) => code === 2 && stderr.includes('Usage'));
});

test('un compte SSO né avant l’import est rattaché par son identité, puis l’annuaire peut le suspendre', async t => {
  const database = await temporaryDatabase();
  buildOrganizationFixture(database.path, { accounts: 210, boards: 10, groups: 1, objects: 1 });
  const server = await startOrganizationServer(database.path);
  const client = createClient(server.url);
  t.after(async () => { client.close(); await server.close(); await database.close(); });
  const directory = configuredDirectory(directoryEnv);
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());

  async function signIn(subject) {
    const started = await client.call('/api/auth/oidc/start', { method: 'POST', body: {} });
    const flow = started.headers['set-cookie'].map(line => line.split(';')[0]).join('; ');
    const { path } = await server.ask({ kind: 'authorize', url: started.data.authorizationUrl, subject });
    const returned = await client.call(path, { cookie: flow });
    const pending = returned.headers['set-cookie']?.map(line => line.split(';')[0]).filter(value => !value.endsWith('=')).join('; ');
    return client.call('/api/auth/oidc/complete-login', { method: 'POST', body: {}, cookie: pending || flow });
  }
  const early = (await signIn('avant-import')).data.user;
  const rescue = (await signIn('secours')).data.user;
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(`${'0'.repeat(32)}:${'0'.repeat(128)}`, rescue.id);
  const create = externalId => client.call('/scim/v2/Users', { scim: true, method: 'POST', body: { schemas: [userSchema], userName: 'autre@example.test',
    displayName: 'Avant import', externalId, active: true, emails: [{ value: 'autre@example.test', primary: true }] } });
  assert.equal((await create('avant-import')).status, 409, 'l’annuaire seul ne reprend jamais un compte');

  assert.deepEqual(attachDirectoryAccounts(database.path, directory).map(({ id, localPassword }) => [id, localPassword]).sort(),
    [[early.id, false], [rescue.id, true]].sort());
  // Une adresse, un compte sans identité ou déjà géré ne suffisent pas : tout ou rien.
  const stranger = randomUUID();
  db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)').run(stranger, 'Sans SSO', 'avant-import@example.test', '!x:y');
  for (const id of [stranger, fixtureId('compte', 3)]) {
    assert.throws(() => attachDirectoryAccounts(database.path, directory, { apply: true, accountIds: [early.id, id] }), /Nothing was attached/u);
  }
  assert.throws(() => attachDirectoryAccounts(database.path, { ...directory, organizationId: fixtureId('espace', 1) }, { apply: true }), /identifier/u);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scim_directory_users WHERE user_id IN (?, ?)').get(early.id, rescue.id).n, 0);

  // Un propriétaire d’espace ne part pas avec les autres : suspendu, il laisserait l’espace sans personne pour l’administrer.
  db.prepare("INSERT INTO organizations (id, name) VALUES ('espace-tardif', 'Espace tardif')").run();
  db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES ('espace-tardif', ?, 'owner')").run(early.id);
  assert.deepEqual(attachDirectoryAccounts(database.path, directory, { apply: true }), { attached: [], kept: 2 });
  db.prepare("DELETE FROM organization_members WHERE organization_id = 'espace-tardif'").run();
  assert.deepEqual(attachDirectoryAccounts(database.path, directory, { apply: true }), { attached: [early.id], kept: 1 });
  assert.deepEqual(attachDirectoryAccounts(database.path, directory, { apply: true }), { attached: [], kept: 1 });
  assert.equal(db.prepare('SELECT count(*) AS n FROM organization_members WHERE user_id = ?').get(early.id).n, 0, 'aucun droit donné');
  const found = await client.call(`/scim/v2/Users?filter=${encodeURIComponent('externalId eq "avant-import"')}`, { scim: true });
  assert.deepEqual(found.data.Resources.map(({ id, active }) => [id, active]), [[early.id, true]]);

  const session = await signIn('avant-import');
  assert.equal(session.status, 200);
  const cookie = session.headers['set-cookie'].map(line => line.split(';')[0]).find(value => value.startsWith('__Host-canevif_session='));
  assert.equal((await client.call('/api/boards', { cookie })).status, 200);
  const suspended = await client.call(`/scim/v2/Users/${early.id}`, { scim: true, method: 'PATCH',
    body: { schemas: [patchSchema], Operations: [{ op: 'replace', path: 'active', value: false }] } });
  assert.equal(suspended.status, 200);
  assert.equal((await client.call('/api/boards', { cookie })).status, 401);
  assert.equal((await signIn('avant-import')).status, 401);
  assert.equal((await signIn('secours')).status, 200);
});

test('le rattachement exige un annuaire lié à l’identité SSO', () => {
  assert.equal(configuredDirectory(directoryEnv).oidcIssuer, fixtureDirectory.oidcIssuer);
  assert.throws(() => configuredDirectory({ ...directoryEnv, CANEVIF_SCIM_BIND_OIDC_SUBJECT: undefined }), /CANEVIF_SCIM_BIND_OIDC_SUBJECT/u);
});

/** Un droit retiré pendant qu’une réponse se prépare : elle ne part plus. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBoardReads, readFor } from '../../server/board-reads.mjs';
import { manageAdministrators } from '../../server/manage-accounts.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { createStore } from '../../server/store.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { startFakeLlm } from './fake-llm.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function installation(t, options) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  installAdministration(database.path, { application: true });
  const app = await startServer(database.path, options);
  const store = createStore(database.path), db = new DatabaseSync(database.path);
  t.after(async () => { store.close(); db.close(); await app.close(); await database.close(); });
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2]} ${args[1]} : ${status} ${data?.code}`); return data; };
  const principal = person => ({ kind: 'member', accountId: person.id, accountPins: [person.id],
    sessionHash: db.prepare('SELECT token_hash AS hash FROM sessions WHERE user_id = ?').get(person.id).hash });
  /** La lecture d’un poste : `meanwhile` se joue une fois son contenu lu, avant sa réponse. */
  const read = (person, name, input, meanwhile = () => {}) => {
    const identity = principal(person);
    const desks = { parallel: true, async run(_person, _kind, start, done) {
      try {
        const value = readFor(store, undefined, ...start());
        await meanwhile();
        done(undefined, value);
      } catch (error) { done(error); }
    } };
    return createBoardReads({ store, desks })(name, { response: {}, userId: person.id, sessionHash: identity.sessionHash }, { ...input, principal: identity });
  };
  return { database, app, store, db, call, ok, principal, read, owner: await account(app.url, 'Nour'), member: await account(app.url, 'Luc') };
}
const refused = (code, status) => error => { assert.equal(error.code, code); assert.equal(error.status, status); return true; };

test('un parcours retiré pendant sa lecture ne part pas', async t => {
  const f = await installation(t);
  const { board } = await f.ok(f.owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: [{ id: randomUUID(), type: 'frame', text: 'Zone', x: 0, y: 0, w: 400, h: 300 }] });
  const at = `/api/boards/${board.id}`;
  await f.ok(f.owner, `${at}/share`, 'POST', { email: f.db.prepare('SELECT email FROM users WHERE id = ?').get(f.member.id).email, role: 'viewer' });
  const { version } = await f.ok(f.owner, `${at}/versions`, 'POST', { name: 'Avant' });
  const { replay } = await f.ok(f.owner, `${at}/replays`, 'POST', { versionId: version.id });
  const input = { boardId: board.id, replayId: replay.id };
  assert.ok((await f.read(f.member, 'replay', input)).body);
  await assert.rejects(f.read(f.member, 'replay', input, () => f.ok(f.owner, `${at}/replays/${replay.id}`, 'DELETE')), refused('version_replay_unavailable', 404));
});

test('un membre devenu invité pendant l’export ne reçoit pas l’archive', async t => {
  const f = await installation(t);
  const { organization } = await f.ok(f.owner, '/api/organizations', 'POST', { name: 'Espace' });
  const at = `/api/organizations/${organization.id}`;
  await f.ok(f.member, '/api/organization-invites/redeem', 'POST', { token: (await f.ok(f.owner, `${at}/invites`, 'POST', {})).token });
  const { space } = await f.ok(f.owner, `${at}/spaces`, 'POST', { name: 'Salon' });
  await f.ok(f.owner, `/api/spaces/${space.id}/members/${f.member.id}`, 'PUT', { role: 'editor', expectedRole: null });
  const { board } = await f.ok(f.owner, '/api/boards', 'POST', { name: 'Atelier', spaceId: space.id });
  const convert = (role, expectedRole) => f.ok(f.owner, `${at}/administrators/${f.member.id}`, 'PUT', { role, expectedRole });
  const archive = meanwhile => f.read(f.member, 'archive', { boardId: board.id, version: 1, options: {} }, meanwhile);
  assert.ok(await archive());
  await assert.rejects(archive(() => convert('guest', 'member')), refused('guest_forbidden', 403));
  assert.throws(() => f.store.requireNativeArchiveBatch([board.id], f.principal(f.member), () => false), refused('guest_forbidden', 403));
  await convert('member', 'guest');
  f.store.requireNativeArchiveBatch([board.id], f.principal(f.member), () => false);
});

test('la rubrique IA de l’administration relit le rôle et l’identité vérifiée, comme les autres', async t => {
  const llm = await startFakeLlm();
  t.after(() => llm.close());
  const f = await installation(t, { aiOptions: { env: { CANEVIF_AI_BASE_URL: llm.url, CANEVIF_AI_MODEL: 'petit-modele' } } });
  const email = f.db.prepare('SELECT email FROM users WHERE id = ?').get(f.owner.id).email;
  manageAdministrators(f.database.path, { email });
  assert.equal((await f.call(f.owner, '/api/application/ai')).status, 200);

  // Le corps se fait attendre ; le rôle se retire ; le corps arrive.
  const answer = await new Promise((resolve, reject) => {
    const asked = httpRequest(`${f.app.url}/api/application/ai`, { method: 'POST', headers: { Cookie: f.owner.cookie, 'X-Canevif-Account': f.owner.id, 'Content-Type': 'application/json', 'Content-Length': 2 } }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    asked.on('error', reject);
    asked.write('{', () => setTimeout(() => {
      try { manageAdministrators(f.database.path, { email, remove: true }); asked.end('}'); } catch (error) { reject(error); }
    }, 200));
  });
  assert.equal(answer, 404);
  assert.equal(llm.calls.length, 0, 'aucun appel au modèle');

  manageAdministrators(f.database.path, { email });
  const { organization } = await f.ok(f.owner, '/api/organizations', 'POST', { name: 'Espace' });
  f.db.exec(organizationSsoPolicySchema);
  f.db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 1, 1, 'https://identity.example.test/oidc', ?, 1, 3600)`).run(organization.id, 'a'.repeat(64));
  for (const method of ['GET', 'POST']) assert.equal((await f.call(f.owner, '/api/application/ai', method, method === 'POST' ? {} : undefined)).data.code, 'organization_sso_required');
  assert.equal(llm.calls.length, 0);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint } from '../../server/organization-sso-policy.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://127.0.0.1:8443';
const issuer = 'https://127.0.0.1:8444';
const clientId = 'canevif-organisation-recette';
const headers = { Host: new URL(origin).host, Origin: origin };
const visitorBoard = '/api/visitors/board';
const visitorNotes = '/api/visitors/notes';
const visitorComments = '/api/visitors/comments';
const policyName = 'visitor-link-policy';

function visitorEnvironment(start, withSso) {
  const settings = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
    CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined,
    CANEVIF_ORGANIZATION_SSO_RUNTIME: undefined,
    ...(withSso && { NODE_ENV: 'test', CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId,
      CANEVIF_OIDC_CLIENT_SECRET: randomUUID() }) };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try { apply(settings); return start(); }
  finally { apply(previous); }
}

function call(base, path, { method = 'GET', body, session = {} } = {}) {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = request(base + path, { method, agent: false, timeout: 5000,
      headers: { ...headers, ...session,
        ...(data !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) },
    }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const raw = Buffer.concat(chunks).toString();
        resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : undefined, cookies: response.headers['set-cookie'] ?? [] });
      } catch (error) { reject(error); }
    });
    outgoing.once('error', reject);
    outgoing.once('timeout', () => outgoing.destroy(new Error('Organization visitor request timed out')));
    outgoing.end(data);
  });
}

async function expectStatus(pending, expected) {
  const response = await pending;
  assert.ok([expected].flat().includes(response.status), `HTTP ${response.status}${response.data?.code ? ` · ${response.data.code}` : ''}`);
  return response;
}

async function openVisitorLive(base, sockets, session, linkId) {
  const socket = new WebSocket(base.replace(/^http/u, 'ws') + '/api/visitors/live', {
    headers: { ...headers, Cookie: session.Cookie }, handshakeTimeout: 5000,
  });
  sockets.add(socket);
  const messages = [];
  const arrived = new EventEmitter();
  socket.on('message', raw => { messages.push(JSON.parse(raw.toString())); arrived.emit('message'); });
  const closed = once(socket, 'close');
  // Keep the rejection handled even if admission itself fails before the caller can await closure.
  void closed.catch(() => {});
  async function next(type) {
    const signal = AbortSignal.timeout(5000);
    for (;;) {
      const notice = messages.find(message => message.type === type);
      if (notice) return notice;
      await once(arrived, 'message', { signal });
    }
  }
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'join', linkId }));
  const ready = await next('ready');
  assert.equal(ready.writable, true);
  assert.match(ready.scope, /^[a-f0-9]{64}$/u);
  return { scope: ready.scope, revision: ready.revision, next, closed };
}

test('organization visitor policy gates scoped notes and retires links after policy, classification and placement changes', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  t.after(async () => {
    try { for (const socket of sockets) socket.terminate(); await app?.close(); }
    finally { await database.close(); }
  });
  const start = (withSso = false) => visitorEnvironment(() => startServer(database.path, { staticDir: null, secureCookies: true,
    ...(withSso && { oidcTest: { allowOrganizationSsoPolicySlice: true, fetch() { assert.fail('Unexpected identity provider request'); } } }),
  }), withSso);
  app = await start();
  const send = (path, session) => call(app.url, path, { session });
  const post = (path, body, session) => call(app.url, path, { method: 'POST', body, session });
  const put = (path, body, session) => call(app.url, path, { method: 'PUT', body, session });
  async function account(name) {
    const result = await expectStatus(post('/api/auth/register', { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` }), 201);
    return { Cookie: result.cookies[0].split(';', 1)[0], 'X-Canevif-Account': result.data.user.id };
  }
  const owner = await account('Propriétaire de recette');
  const member = await account('Membre de recette');
  const { data: { organization } } = await expectStatus(post('/api/organizations', { name: 'Organisation de recette' }, owner), 201);
  const orgPath = `/api/organizations/${organization.id}`;
  const policyPath = `${orgPath}/${policyName}`;
  const { data: membership } = await expectStatus(post(`${orgPath}/invites`, {}, owner), 201);
  await expectStatus(post('/api/organization-invites/redeem', { token: membership.token }, member), 200);
  await expectStatus(send(policyPath, { Cookie: owner.Cookie }), 403);
  await expectStatus(send(policyPath, member), 403);
  const spaces = [];
  for (const name of ['Espace initial', 'Espace de destination']) {
    const { data: { space } } = await expectStatus(post(`${orgPath}/spaces`, { name }, owner), 201);
    spaces.push(space.id);
  }
  const { data: { board } } = await expectStatus(post('/api/boards', { name: 'Tableau de recette', spaceId: spaces[0] }, owner), 201);
  const boardPath = `/api/boards/${board.id}`;
  const linkPath = `${boardPath}/visitor-link`;
  const classificationPath = `${boardPath}/classification`;
  const issue = (role, session = owner, noteComments = false) => post(linkPath, { role, durationHours: 1, ...(noteComments && { noteComments }) }, session);
  const redeem = token => post('/api/visitors/redeem', { token });
  let { data: { policy } } = await expectStatus(send(policyPath, owner), 200);
  assert.deepEqual(policy, { mode: 'closed', version: 0, available: true, contributionAvailable: true, allowedLabelIds: [], labels: [], unclassified: false, unclassifiedAvailable: true });
  await expectStatus(issue('read'), [403, 404]);
  /** Ce que la fenêtre « Partager » apprend : la raison, et si cette personne peut ouvrir le réglage. */
  const refusals = async () => (await expectStatus(send(boardPath, owner), 200)).data.visitorRefusals;
  assert.deepEqual(await refusals(), { links: 'policy', contribution: 'policy', manages: true });

  const labels = [
    { id: 'ouvert', name: 'Ouvert', description: 'Partage permis', color: 'teal', guidelineUrl: null, restrictReplication: false },
    { id: 'prive', name: 'Privé', description: 'Partage restreint', color: 'red', guidelineUrl: null, restrictReplication: true },
  ];
  const catalogPath = `${orgPath}/classification`;
  const { data: { state: catalog } } = await expectStatus(put(catalogPath, { expectedVersion: 0, catalog: { labels, defaultId: 'ouvert' } }, owner), 200);
  await expectStatus(post(`${catalogPath}/publish`, { expectedVersion: catalog.version }, owner), 200);
  const configure = (mode, expectedVersion = policy.version, session = owner) =>
    put(policyPath, { mode, expectedVersion, allowedLabelIds: mode === 'closed' ? [] : ['ouvert'] }, session);
  async function changePolicy(mode) {
    const { data: { policy: changed } } = await expectStatus(configure(mode), 200);
    assert.equal(changed.mode, mode);
    assert.equal(changed.version, policy.version + 1);
    assert.equal(changed.available, true);
    assert.equal(changed.contributionAvailable, true);
    assert.deepEqual(changed.allowedLabelIds, mode === 'closed' ? [] : ['ouvert']);
    assert.ok(changed.labels.some(label => label.id === 'ouvert' && label.name === 'Ouvert'));
    policy = changed;
    assert.deepEqual((await expectStatus(send(policyPath, owner), 200)).data.policy, policy);
  }
  async function assign(labelId, reason) {
    const { data: { classification } } = await expectStatus(send(classificationPath, owner), 200);
    const { data: { draftScope } } = await expectStatus(send(boardPath, owner), 200);
    await expectStatus(put(classificationPath, { expectedVersion: classification.version, catalogVersion: classification.catalogVersion,
      labelId, draftScope, ...(reason && { reason }) }, owner), 200);
  }
  await expectStatus(configure('read', 0, member), 403);
  const unavailableLabel = await expectStatus(put(policyPath, { mode: 'read', expectedVersion: 0, allowedLabelIds: ['prive'] }, owner), 409);
  assert.equal(unavailableLabel.data.code, 'visitor_link_policy_classification_unavailable');
  await changePolicy('read');
  const inherited = (await expectStatus(post('/api/boards', { name: 'Tableau au niveau publié par défaut', spaceId: spaces[0] }, owner), 201)).data.board;
  const inheritedPath = `/api/boards/${inherited.id}`;
  const inheritedClassification = (await expectStatus(send(`${inheritedPath}/classification`, owner), 200)).data.classification;
  assert.equal(inheritedClassification.version, 0);
  assert.equal(inheritedClassification.labelId, 'ouvert');
  const inheritedSnapshot = (await expectStatus(send(inheritedPath, owner), 200)).data;
  assert.equal(inheritedSnapshot.visitorLinks, true);
  assert.equal(inheritedSnapshot.visitorContribution, undefined);
  assert.equal((await expectStatus(configure('contribute', 0), 409)).data.code, 'visitor_link_policy_changed');
  await expectStatus(issue('read'), [403, 404]);
  assert.deepEqual(await refusals(), { links: 'unclassified', contribution: 'policy', manages: true });
  await assign('ouvert');
  assert.deepEqual(await refusals(), { contribution: 'policy', manages: true });
  await expectStatus(issue('read', { Cookie: owner.Cookie }), 403);
  await expectStatus(issue('read', { ...owner, 'X-Canevif-Account': member['X-Canevif-Account'] }), 403);
  await expectStatus(issue('contribute'), [403, 404]);

  async function admit(role, cookiePrefix, noteComments = false) {
    const { data: { link, token } } = await expectStatus(issue(role, owner, noteComments), 201);
    const response = await expectStatus(redeem(token), 200);
    assert.equal(response.data.linkId, link.id);
    // Le témoin de la dernière visite, puis celui de ce lien : le même jeton, avec les mêmes protections.
    const [[cookie, ...attributes], [ofLink, ...linkAttributes], ...others] = response.cookies.map(value => value.split(/;\s*/u));
    assert.deepEqual(others, []);
    assert.ok(cookie.startsWith(`__Host-canevif_visitor=${cookiePrefix}.`));
    assert.equal(ofLink, cookie.replace('=', `_${link.id}=`));
    for (const attribute of ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure']) {
      assert.ok(attributes.includes(attribute));
      assert.ok(linkAttributes.includes(attribute));
    }
    const session = { Cookie: cookie, 'X-Canevif-Visit': link.id };
    const live = role === 'contribute' ? await openVisitorLive(app.url, sockets, session, link.id) : null;
    if (live) session['X-Canevif-Visit-Scope'] = live.scope;
    return { link, token, session, live };
  }
  const guestRead = guest => send(visitorBoard, guest.session);
  const visitorWrite = (guest, command) => post(visitorNotes, command, guest.session);
  const newNote = text => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text, x: 0, y: 0, w: 188, h: 160 } });
  async function assertNoMembership(guest) {
    assert.deepEqual((await expectStatus(send('/api/auth/me', guest.session), 200)).data, { user: null });
    for (const path of [boardPath, `${boardPath}/native-archive`, linkPath, policyPath]) {
      await expectStatus(send(path, guest.session), 401);
    }
  }
  async function assertRetired(guest, commands = [newNote('Écriture hors autorisation')]) {
    if (guest.live) {
      assert.deepEqual(await guest.live.next('ended'), { type: 'ended' });
      await guest.live.closed;
    }
    await expectStatus(guestRead(guest), 401);
    await expectStatus(redeem(guest.token), 404);
    for (const command of commands) await expectStatus(visitorWrite(guest, command), 401);
  }

  const reader = await admit('read', 'o1');
  const readSnapshot = (await expectStatus(guestRead(reader), 200)).data;
  assert.equal(readSnapshot.board.id, board.id);
  assert.equal(readSnapshot.contribution, undefined);
  assert.deepEqual(readSnapshot.objects, []);
  await assertNoMembership(reader);
  await expectStatus(visitorWrite(reader, newNote('Tentative de lecture seule')), 403);
  assert.deepEqual((await expectStatus(configure('read'), 200)).data.policy, policy);
  await expectStatus(guestRead(reader), 200);
  await changePolicy('contribute');
  await assertRetired(reader);

  const contributor = await admit('contribute', 'oc1', true);
  assert.equal(contributor.link.noteComments, true);
  await assertNoMembership(contributor);
  const note = newNote('Post-it confirmé sans compte');
  const before = (await expectStatus(guestRead(contributor), 200)).data;
  assert.equal(before.contribution.writable, true);
  assert.equal(contributor.live.revision, before.revision);
  await expectStatus(post(visitorNotes, note, { ...contributor.session, 'X-Canevif-Visit-Scope': 'f'.repeat(64) }), 401);
  await expectStatus(post(visitorNotes, note, { ...contributor.session, Origin: 'https://exterieur-recette.example.test' }), 403);
  const { data: receipt } = await expectStatus(visitorWrite(contributor, note), 200);
  assert.deepEqual(receipt, { operationId: note.id, objectId: note.object.id, createdRevision: before.revision + 1,
    revision: before.revision + 1, duplicate: false });
  assert.deepEqual((await expectStatus(send(boardPath, owner), 200)).data.objects, [note.object]);
  const anchor = new URLSearchParams({ objectId: note.object.id, createdRevision: String(receipt.createdRevision) });
  const published = { id: randomUUID(), objectId: note.object.id, expectedCreatedRevision: receipt.createdRevision, text: 'Commentaire avant fermeture' };
  const newComment = { ...published, id: randomUUID(), text: 'Commentaire après fermeture' };
  const { data: { comment } } = await expectStatus(post(visitorComments, published, contributor.session), 201);
  assert.deepEqual((await expectStatus(send(`${visitorComments}?${anchor}`, contributor.session), 200)).data.comments, [comment]);
  assert.equal((await expectStatus(post(visitorComments, published, contributor.session), 200)).data.duplicate, true);
  async function assertCommentsRetired() {
    await expectStatus(send(`${visitorComments}?${anchor}`, contributor.session), 401);
    await expectStatus(post(visitorComments, published, contributor.session), 401);
    await expectStatus(post(visitorComments, newComment, contributor.session), 401);
    assert.deepEqual((await expectStatus(send(`${boardPath}/visitor-comments?${anchor}`, owner), 200)).data.comments, [comment]);
  }

  const pending = newNote('Écriture après fermeture');
  await changePolicy('closed');
  await assertRetired(contributor, [note, pending]);
  await assertCommentsRetired();
  await expectStatus(issue('contribute'), [403, 404]);
  await changePolicy('contribute');
  await assertRetired(contributor, [note, pending]);
  await assertCommentsRetired();

  const classified = await admit('contribute', 'oc1');
  assert.deepEqual((await expectStatus(guestRead(classified), 200)).data.objects, [note.object]);
  assert.equal(await refusals(), undefined);
  await assign('prive');
  await assertRetired(classified);
  assert.deepEqual(await refusals(), { links: 'restricted', contribution: 'restricted', manages: true });
  await expectStatus(issue('contribute'), [403, 404]);
  await assign('ouvert', 'Retour à la classification de recette');
  await assertRetired(classified);

  const moving = await admit('contribute', 'oc1');
  async function move(destinationSpaceId) {
    const { data: { draftScope } } = await expectStatus(send(boardPath, owner), 200);
    const input = { destinationSpaceId, draftScope };
    const { data: { preview } } = await expectStatus(post(`${boardPath}/space-move/preview`, input, owner), 200);
    const { data: moved } = await expectStatus(post(`${boardPath}/space-move`, { ...input, previewToken: preview.token }, owner), 200);
    assert.equal(moved.changed, true);
    assert.equal(moved.board.spaceId, destinationSpaceId);
  }
  await move(spaces[1]);
  await assertRetired(moving);
  await move(spaces[0]);
  await assertRetired(moving);
  const ownerScene = (await expectStatus(send(boardPath, owner), 200)).data;
  assert.equal(ownerScene.revision, receipt.revision);
  assert.deepEqual(ownerScene.objects, [note.object]);

  const beforeSso = await admit('contribute', 'oc1');
  assert.notEqual(beforeSso.link.id, moving.link.id);
  assert.equal((await expectStatus(guestRead(beforeSso), 200)).data.revision, receipt.revision);
  async function changeSsoWhileStopped(mutate, withSso) {
    await app.close();
    app = undefined;
    const db = new DatabaseSync(database.path);
    try { mutate(db); }
    finally { db.close(); }
    app = await start(withSso);
  }
  // Use the real registry on the stopped synthetic database. The policy slice exercises enforcement without an identity provider.
  await changeSsoWhileStopped(db => {
    db.exec(organizationSsoPolicySchema);
    const fingerprint = organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId });
    assert.equal(db.prepare(`INSERT INTO organization_sso_policies
      (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, 1, ?, ?, 100, 3600)`).run(organization.id, issuer, fingerprint).changes, 1);
  }, true);
  await expectStatus(guestRead(beforeSso), 401);
  await expectStatus(redeem(beforeSso.token), 404);
  await expectStatus(visitorWrite(beforeSso, pending), 401);
  await expectStatus(issue('contribute'), [403, 404]);

  await changeSsoWhileStopped(db => {
    assert.equal(db.prepare(`UPDATE organization_sso_policies SET enforced = 0, version = 2,
      issuer = NULL, profile_fingerprint = NULL, minimum_auth_time = NULL, max_auth_age_seconds = NULL
      WHERE organization_id = ? AND enforced = 1 AND version = 1`).run(organization.id).changes, 1);
  });
  await expectStatus(guestRead(beforeSso), 401);
  await expectStatus(redeem(beforeSso.token), 404);
  await expectStatus(visitorWrite(beforeSso, pending), 401);
  const afterSso = await admit('contribute', 'oc1');
  assert.notEqual(afterSso.link.id, beforeSso.link.id);
  const restored = (await expectStatus(guestRead(afterSso), 200)).data;
  assert.equal(restored.revision, receipt.revision);
  assert.deepEqual(restored.objects, [note.object]);
});

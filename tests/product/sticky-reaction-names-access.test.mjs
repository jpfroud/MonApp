import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-policy.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function boardOf(t, environment = {}) {
  const db = await temporaryDatabase();
  const previous = Object.fromEntries(Object.keys(environment).map(name => [name, process.env[name]]));
  Object.assign(process.env, environment);
  const app = await startServer(db.path, { staticDir: null }).finally(() => {
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  });
  t.after(async () => { try { await app.close(); } finally { await db.close(); } });
  const [owner, member] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const note = { id: randomUUID(), type: 'sticky', text: 'Réaction de recette', x: 0, y: 0, w: 200, h: 140 };
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Réactions', objects: [note] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const board = `/api/boards/${id}`;
  assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role: 'commenter' })).status, 200);
  const names = async (objectId, value) => {
    const { data: { revision } } = await call(owner, board);
    return call(owner, `${board}/sticky-reactions/${objectId}?revision=${revision}${value ? `&names=${value}` : ''}`);
  };
  const react = async (actor, objectId) => {
    const { createdRevision } = (await names(objectId)).data;
    assert.equal((await call(actor, `${board}/sticky-reactions/${objectId}`, 'PUT', { kind: 'approve', createdRevision, present: true })).status, 200);
  };
  return { url: app.url, id, owner, member, call, board, note, names, react };
}

test('un post-it révélé sans auteur garde ses nombres, jamais les noms', async t => {
  const f = await boardOf(t);
  const workshop = (actor, body) => f.call(actor, `${f.board}/private-workshop`, 'POST', body);
  const { data: { round } } = await workshop(f.owner, { action: 'start', anonymous: true, allowOthersToClose: false });
  const saved = await workshop(f.owner, { action: 'save-note', roundId: round.id, noteId: randomUUID(), text: 'Sans auteur', x: 380, y: 210 });
  assert.equal(saved.status, 200, saved.data.message);
  assert.equal((await workshop(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const { data: { objects } } = await f.call(f.owner, f.board);
  const revealed = objects.find(object => object.text === 'Sans auteur');
  assert.ok(revealed);
  for (const actor of [f.owner, f.member]) for (const id of [revealed.id, f.note.id]) await f.react(actor, id);

  for (const value of ['1', 'approve']) {
    const { data } = await f.names(revealed.id, value);
    assert.equal(data.namesHidden, true);
    assert.deepEqual(data.reactions, [{ kind: 'approve', count: 2, mine: true, names: [] }], 'qui n’a pas réagi désignerait qui a écrit');
  }
  const { data: signed } = await f.names(f.note.id, '1');
  assert.equal(signed.namesHidden, undefined);
  assert.deepEqual(signed.reactions[0].names, ['Jo']);
});

test('un seul réglage retire l’annonce et la lecture des noms', async t => {
  const f = await boardOf(t, { CANEVIF_STICKY_REACTION_NAMES: '0' });
  await f.react(f.member, f.note.id);
  for (const value of ['1', 'approve']) {
    const refused = await f.names(f.note.id, value);
    assert.equal(refused.status, 400);
    assert.equal(refused.data.reactions, undefined);
  }
  assert.deepEqual((await f.names(f.note.id)).data.reactions, [{ kind: 'approve', count: 1, mine: false }]);
  const connection = connectBoard(f.url, f.id, f.owner.cookie, [['account', f.owner.id], ['stickyReactions', '1'], ['stickyReactionNames', '1']]);
  try {
    await connection.open;
    const snapshot = await connection.next(item => item.type === 'snapshot');
    assert.equal(snapshot.stickyReactions, true);
    assert.equal(snapshot.stickyReactionNames, undefined);
  } finally { await connection.close(); }
});

test('survoler sans relâche n’empêche pas d’ouvrir le volet des réactions', async t => {
  const f = await boardOf(t);
  await f.react(f.member, f.note.id);
  const path = `${f.board}/sticky-reactions/${f.note.id}?revision=0&names=`;
  const statuses = new Set();
  for (let batch = 0; batch < 9; batch++) {
    for (const { status } of await Promise.all(Array.from({ length: 50 }, () => f.call(f.owner, `${path}approve`)))) statuses.add(status);
  }
  assert.deepEqual([...statuses].sort(), [200, 429]);
  assert.equal((await f.call(f.owner, `${path}1`)).status, 200);
});

test('une preuve d’identité expirée ne lit ni les réactions ni les noms', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const created = Math.floor(Date.now() / 1000) * 1000, expires = created + 600_000;
  const originalHash = '1'.repeat(64), sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc', subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const note = { id: randomUUID(), type: 'sticky', text: 'Réaction protégée', x: 0, y: 0, w: 200, h: 140 };
  let owner, board, organization, now = created;
  const bootstrap = createStore(database.path);
  try {
    owner = bootstrap.createUser('Propriétaire de recette', 'reactions-protegees@example.test', 'fixture-unused');
    organization = bootstrap.organizations.create(owner.id, 'Organisation de recette');
    const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = bootstrap.importBoard(owner.id, 'Réactions protégées', [note], {
      placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created',
    });
    bootstrap.replaceSession(null, originalHash, owner.id, created, expires, 'password');
  } finally { bootstrap.close(); }
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(organizationSsoPolicySchema);
    sql.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    sql.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
  } finally { sql.close(); }
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => now,
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(originalHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const { revision } = store.liveAdmission(board.id, principal).snapshot;
    const read = named => store.stickyReactions.read(board.id, owner.id, principal, note.id, revision, named);
    assert.deepEqual(read(true).reactions, []);
    now += 121_000;
    for (const named of [false, true, 'approve']) assert.throws(() => read(named), { code: 'organization_sso_required' });
  } finally { store.close(); }
});

import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { scimGroupSchema } from '../../server/scim-groups-protocol.mjs';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://127.0.0.1:4497';
const host = new URL(origin).host;
const base = '/scim/v2';
const usersPath = `${base}/Users`;
const groupsPath = `${base}/Groups`;
const bearer = () => randomBytes(32).toString('base64url');

const directoryConfig = (organizationId, token) => ({
  CANEVIF_SCIM_DIRECTORY_ID: randomUUID(), CANEVIF_SCIM_ORGANIZATION_ID: organizationId,
  CANEVIF_SCIM_TOKEN_SHA256: createHash('sha256').update(token).digest('hex'),
  CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(),
});

async function fixture(t) {
  const database = await temporaryDatabase();
  const env = {
    CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: 'https://127.0.0.1:4498/fixture',
    CANEVIF_OIDC_CLIENT_ID: 'canevif-scim-group-fixture', CANEVIF_OIDC_CLIENT_SECRET: randomUUID(),
  };
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  function start(directory) {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      return startServer(database.path, { secureCookies: true, oidcTest: {
        env: { ...env, ...directory }, fetch() { throw new Error('Appel OIDC inattendu en recette SCIM.'); },
      } });
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  }
  app = await start();

  function call(path, { method = 'GET', body, cookie, token, headers = {} } = {}) {
    const json = body === undefined ? undefined : JSON.stringify(body);
    const requestHeaders = {
      Host: host, ...(method !== 'GET' && { Origin: origin }), ...(cookie && { Cookie: cookie }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(json !== undefined && { 'Content-Type': path.startsWith(`${base}/`) ? 'application/scim+json' : 'application/json',
        'Content-Length': Buffer.byteLength(json) }), ...headers,
    };
    return new Promise((resolve, reject) => {
      const request = httpRequest(`${app.url}${path}`, { method, headers: requestHeaders, timeout: 5000 }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            resolve({ status: response.statusCode, headers: response.headers, data: raw ? JSON.parse(raw) : null });
          } catch { reject(new Error('La réponse de recette ne contient pas de JSON valide.')); }
        });
      });
      request.on('error', reject);
      request.on('timeout', () => request.destroy(new Error('La requête de recette a expiré.')));
      request.end(json);
    });
  }

  return {
    call, database: database.path,
    async restart(config) { await app.close(); app = null; app = await start(config); },
    async organization(name) {
      const registration = await call('/api/auth/register', { method: 'POST', body: {
        name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}`,
      } });
      assert.equal(registration.status, 201);
      const cookie = registration.headers['set-cookie'][0].split(';')[0];
      const response = await call('/api/organizations', { method: 'POST', cookie, body: { name } });
      assert.equal(response.status, 201);
      return { user: registration.data.user, cookie, organization: response.data.organization };
    },
  };
}

const patch = (...operations) => ({ schemas: [scimSchemas.patch], Operations: operations });
const selection = id => `members[value eq ${JSON.stringify(id)}]`;

function scim(response, status, schema) {
  assert.equal(response.status, status);
  assert.equal(response.headers['content-type'], 'application/scim+json');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.data.schemas, [schema]);
  return response.data;
}

test('SCIM Groups provision direct members through HTTP and preserve isolation, atomicity and audit after restart', { timeout: 20_000 }, async t => {
  const app = await fixture(t);
  const primaryToken = bearer();
  const secondaryToken = bearer();
  for (const path of [groupsPath, `${base}/ResourceTypes/Group`, `${base}/Schemas/${encodeURIComponent(scimGroupSchema)}`]) {
    scim(await app.call(path, { token: primaryToken }), 404, scimSchemas.error);
  }
  const primary = await app.organization('Organisation de recette A');
  const secondary = await app.organization('Organisation de recette B');
  const primaryConfig = directoryConfig(primary.organization.id, primaryToken);
  const secondaryConfig = directoryConfig(secondary.organization.id, secondaryToken);
  await app.restart(primaryConfig);
  const readPrimary = (path, options = {}) => app.call(path, { token: primaryToken, ...options });

  const noBearer = await app.call(groupsPath, { cookie: primary.cookie });
  scim(noBearer, 401, scimSchemas.error);
  assert.match(noBearer.headers['www-authenticate'], /^Bearer\b/u);
  scim(await readPrimary(groupsPath, { headers: { Host: 'unrelated.example.test' } }), 403, scimSchemas.error);
  scim(await readPrimary(groupsPath, { headers: { Origin: 'https://unrelated.example.test' } }), 403, scimSchemas.error);
  const kinds = scim(await readPrimary(`${base}/ResourceTypes`), 200, scimSchemas.list);
  assert.deepEqual(kinds.Resources.map(entry => entry.id).sort(), ['Group', 'User']);
  const resourceType = scim(await readPrimary(`${base}/ResourceTypes/Group`), 200, scimSchemas.resourceType);
  assert.equal(resourceType.endpoint, '/Groups');
  assert.equal(resourceType.schema, scimGroupSchema);
  const schemas = scim(await readPrimary(`${base}/Schemas`), 200, scimSchemas.list);
  assert.deepEqual(schemas.Resources.map(entry => entry.id).sort(), [scimGroupSchema, scimSchemas.user].sort());
  const groupSchema = scim(await readPrimary(`${base}/Schemas/${encodeURIComponent(scimGroupSchema)}`), 200, scimSchemas.schema);
  assert.ok(groupSchema.attributes.some(attribute => attribute.name === 'members' && attribute.multiValued === true));

  const emptyUsers = scim(await readPrimary(usersPath), 200, scimSchemas.list);
  assert.equal(emptyUsers.totalResults, 0);
  const createGroup = body => readPrimary(groupsPath, { method: 'POST', body: { schemas: [scimGroupSchema], ...body } });
  const firstResponse = await createGroup({ displayName: '  Équipe de recette  ', externalId: 'group-fixture-1' });
  const first = scim(firstResponse, 201, scimGroupSchema);
  const entry = `${groupsPath}/${first.id}`;
  assert.equal(first.displayName, 'Équipe de recette');
  assert.deepEqual(first.members, []);
  assert.equal(firstResponse.headers.location, origin + entry);
  assert.equal(first.meta.location, firstResponse.headers.location);
  assert.equal(scim(await createGroup({ displayName: 'E\u0301QUIPE DE RECETTE' }), 409, scimSchemas.error).scimType, 'uniqueness');

  const createUser = token => app.call(usersPath, { token, method: 'POST', body: {
    schemas: [scimSchemas.user], userName: `${randomUUID()}@example.test`, displayName: 'Compte de recette', active: false,
  } });
  const local = scim(await createUser(primaryToken), 201, scimSchemas.user);
  assert.equal(local.active, false);
  await app.restart(secondaryConfig);
  scim(await app.call(entry, { token: secondaryToken }), 404, scimSchemas.error);
  scim(await app.call(entry, { token: primaryToken }), 401, scimSchemas.error);
  const foreign = scim(await createUser(secondaryToken), 201, scimSchemas.user);
  await app.restart(primaryConfig);

  const change = (...ops) => readPrimary(entry, { method: 'PATCH', body: patch(...ops) });
  const add = { op: 'add', path: 'members', value: [{ value: local.id, display: 'Client sans autorité', $ref: 'https://fixture.invalid/ignored' }] };
  const withMember = scim(await change(add), 200, scimGroupSchema);
  const canonicalMember = { value: local.id, $ref: `${origin}${usersPath}/${local.id}`, type: 'User' };
  assert.deepEqual(withMember.members, [canonicalMember]);
  assert.deepEqual(scim(await change(add), 200, scimGroupSchema), withMember);

  const organizationPath = `/api/organizations/${primary.organization.id}`;
  const catalogPath = `${organizationPath}/directory-groups`;
  const catalog = account => app.call(catalogPath, { cookie: account.cookie, headers: { 'X-Canevif-Account': account.user.id } });
  async function expectCatalog(groups) {
    const response = await catalog(primary);
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(response.data, { groups });
  }
  const catalogRow = resource => ({ id: resource.id, displayName: resource.displayName,
    memberCount: resource.members.length, lastModified: resource.meta.lastModified });
  await expectCatalog([catalogRow(withMember)]);
  for (const headers of [{}, { 'X-Canevif-Account': secondary.user.id }, { 'X-Canevif-Account': [primary.user.id, primary.user.id] }]) {
    const response = await app.call(catalogPath, { cookie: primary.cookie, headers });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'directory_group_account_changed');
  }
  const external = await catalog(secondary);
  assert.equal(external.status, 404);
  assert.equal(external.data.code, 'organization_not_found');
  const invite = await app.call(`${organizationPath}/invites`, { method: 'POST', cookie: primary.cookie });
  assert.equal(invite.status, 201);
  const joined = await app.call('/api/organization-invites/redeem', { method: 'POST', cookie: secondary.cookie, body: { token: invite.data.token } });
  assert.equal(joined.status, 200);
  assert.equal(joined.data.organization.role, 'member');
  assert.equal((await catalog(secondary)).status, 403);

  const verify = new URLSearchParams({ filter: 'displayName eq "équipe de recette"', excludedAttributes: 'members' });
  const page = scim(await readPrimary(`${groupsPath}?${verify}`), 200, scimSchemas.list);
  const { members, ...withoutMembers } = withMember;
  assert.equal(page.totalResults, 1);
  assert.deepEqual(page.Resources, [withoutMembers]);
  assert.deepEqual(scim(await readPrimary(`${entry}?excludedAttributes=members`), 200, scimGroupSchema), withoutMembers);
  const notModified = await readPrimary(entry, { headers: { 'If-None-Match': '*' } });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers['cache-control'], 'no-store');
  scim(await readPrimary(entry, { method: 'PATCH', headers: { 'If-Match': '"old"' }, body: patch({ op: 'remove', path: 'members' }) }), 412, scimSchemas.error);
  scim(await readPrimary(entry, { method: 'DELETE', headers: { 'If-None-Match': '*' } }), 412, scimSchemas.error);
  assert.deepEqual(scim(await readPrimary(entry), 200, scimGroupSchema), withMember);

  for (const invalid of [foreign.id, primary.user.id]) {
    const error = scim(await change({ op: 'replace', path: 'displayName', value: 'Nom à annuler' },
      { op: 'remove', path: selection(local.id) }, { op: 'add', path: 'members', value: [{ value: invalid }] }), 400, scimSchemas.error);
    assert.equal(error.scimType, 'invalidValue');
    assert.deepEqual(scim(await readPrimary(entry), 200, scimGroupSchema), withMember);
  }
  const removed = scim(await change({ op: 'Remove', path: 'members', value: [{ value: local.id, $ref: null }] }), 200, scimGroupSchema);
  assert.deepEqual(removed.members, []);
  assert.deepEqual(scim(await change({ op: 'remove', path: selection(local.id) }), 200, scimGroupSchema), removed);
  const final = scim(await change({ op: 'replace', path: 'members', value: [{ value: local.id }] }), 200, scimGroupSchema);
  assert.deepEqual(final.members, [canonicalMember]);

  await app.restart(primaryConfig);
  assert.deepEqual(scim(await readPrimary(entry), 200, scimGroupSchema), final);
  await expectCatalog([catalogRow(final)]);
  const deleted = await readPrimary(entry, { method: 'DELETE' });
  assert.equal(deleted.status, 204);
  assert.equal(deleted.headers['cache-control'], 'no-store');
  assert.equal(deleted.data, null);
  scim(await readPrimary(entry), 404, scimSchemas.error);
  assert.deepEqual(scim(await readPrimary(`${usersPath}/${local.id}`), 200, scimSchemas.user), local);
  await expectCatalog([]);

  const db = new DatabaseSync(app.database, { readOnly: true });
  try {
    const audit = db.prepare(`SELECT group_id, type, created_at FROM scim_group_audit WHERE directory_id = ? ORDER BY ordinal`)
      .all(primaryConfig.CANEVIF_SCIM_DIRECTORY_ID);
    assert.deepEqual(audit.map(event => event.type), ['scim.group.created', 'scim.group.updated', 'scim.group.updated', 'scim.group.updated', 'scim.group.deleted']);
    assert.ok(audit.every(event => event.group_id === first.id && Number.isFinite(Date.parse(event.created_at))));
    assert.ok(!JSON.stringify(audit).includes(local.id));
    assert.equal(db.prepare('SELECT count(*) AS count FROM scim_group_members WHERE group_id = ?').get(first.id).count, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

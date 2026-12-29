import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createScimHandler, scimOptions } from '../../server/scim-http.mjs';
import { ScimError, scimSchemas } from '../../server/scim-protocol.mjs';

const directoryId = 'cd5f1c90-1f3a-4ce3-8138-4639f4f7e677';
const organizationId = '6cddeea1-9955-4c0a-bca4-31ed0dda16b5';
const id = 'd7ccb973-fee1-4141-8afa-4743bee7bee6';
const origin = 'https://directory.example.test:8443';
const token = Buffer.alloc(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const environment = () => ({
  CANEVIF_PUBLIC_ORIGIN: origin,
  CANEVIF_SCIM_DIRECTORY_ID: directoryId,
  CANEVIF_SCIM_ORGANIZATION_ID: organizationId,
  CANEVIF_SCIM_TOKEN_SHA256: digest(token),
  CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 600_000).toISOString(),
});
const user = { schemas: [scimSchemas.user], userName: 'managed@example.test', displayName: 'Membre de recette', externalId: 'fixture', active: true };
const patch = { schemas: [scimSchemas.patch], Operations: [{ op: 'replace', path: 'active', value: false }] };
const validAuthorization = [`Bearer ${token}`];
const jsonMedia = 'application/scim+json';
const fixedTime = Date.parse('2026-11-29T12:00:00.000Z');

function fixture(options = scimOptions(environment(), true)) {
  const calls = [];
  const notifications = [];
  const row = { id, userName: user.userName, displayName: user.displayName, externalId: user.externalId, active: true,
    createdAt: '2026-11-29T12:00:00.000Z', lastModified: '2026-11-29T12:00:00.000Z' };
  const directory = {
    list(scope, query) { calls.push(['list', scope, query]); return { totalResults: 1, rows: query.count ? [row] : [] }; },
    create(scope, value) { calls.push(['create', scope, value]); return row; },
    read(scope, userId) {
      calls.push(['read', scope, userId]);
      if (userId !== id) throw new ScimError(404, undefined, 'Utilisateur absent.');
      return row;
    },
    patch(scope, userId, value) { calls.push(['patch', scope, userId, value]); return { row: { ...row, ...value }, endedSessionHashes: ['fixture-hash'] }; },
  };
  const handler = createScimHandler(options, {
    directory, allowsOrigin: request => request.headersDistinct.host?.length === 1 && request.headersDistinct.host[0] === 'directory.example.test:8443'
      && (!request.headersDistinct.origin || request.headersDistinct.origin[0] === origin),
    endSessions: hashes => { assert.equal(calls.at(-1)[0], 'patch'); notifications.push(hashes); },
  });
  async function call(method, path = '/Users', { authorization = validAuthorization, headers = {}, body, chunks } = {}) {
    const request = Readable.from(chunks ?? (body === undefined ? [] : [Buffer.from(JSON.stringify(body))]));
    request.method = method;
    request.headersDistinct = { host: ['directory.example.test:8443'],
      ...(authorization !== null && { authorization }), 'content-type': [jsonMedia], ...headers };
    const response = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true; },
      end(text) { this.data = JSON.parse(text); },
    };
    await handler(request, response, new URL(`/scim/v2${path}`, origin));
    assert.equal(response.headers['Content-Type'], jsonMedia);
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(response.headers['Set-Cookie'], undefined);
    return response;
  }
  return { call, calls, directory, notifications };
}

test('SCIM configuration stays disabled by default and validates origin, scope, digest, expiry and OIDC', () => {
  assert.equal(scimOptions({ CANEVIF_PUBLIC_ORIGIN: origin }, true), null);
  const env = environment();
  const { origin: configured, id, organizationId: configuredOrganization, expiresAt, tokenHash, oidcIssuer } = scimOptions(env, true);
  assert.equal(configured, origin);
  assert.equal(id, directoryId);
  assert.equal(configuredOrganization, organizationId);
  assert.equal(expiresAt, Date.parse(env.CANEVIF_SCIM_TOKEN_EXPIRES_AT));
  assert.equal(tokenHash.length, 32);
  assert.equal(oidcIssuer, null);
  assert.throws(() => scimOptions({ CANEVIF_SCIM_DIRECTORY_ID: directoryId }, true), /UUID/u);
  assert.throws(() => scimOptions(env, false), /CANEVIF_SECURE_COOKIES/u);
  for (const invalid of ['http://directory.example.test', 'https://directory.example.test/path', 'https://directory.example.test:443']) {
    assert.throws(() => scimOptions({ ...env, CANEVIF_PUBLIC_ORIGIN: invalid }, true), /en https:/u);
  }
  for (const invalid of ['2026-02-31T12:00:00Z', '2026-11-29T12:00:00+01:00', '2026-11-29']) {
    assert.throws(() => scimOptions({ ...env, CANEVIF_SCIM_TOKEN_EXPIRES_AT: invalid }, true), /date UTC/u);
  }
  assert.throws(() => scimOptions({ ...env, CANEVIF_SCIM_TOKEN_SHA256: 'not-a-digest' }, true), /empreinte SHA-256/u);
  const binding = { ...env, CANEVIF_SCIM_BIND_OIDC_SUBJECT: '1' };
  assert.throws(() => scimOptions(binding, true), /CANEVIF_SCIM_BIND_OIDC_SUBJECT/u);
  assert.equal(scimOptions(binding, true, { issuer: 'https://identity.example.test' }).oidcIssuer, 'https://identity.example.test');
});

test('SCIM admits only a single canonical bearer credential and canonical ingress', async () => {
  const neverRead = fixture(null);
  assert.equal((await neverRead.call('GET')).status, 404);
  const f = fixture();
  for (const authorization of [null, ['Basic bm9uZQ=='], ['Bearer short'], [`Bearer ${'A'.repeat(42)}=`],
    [`Bearer ${Buffer.alloc(32, 1).toString('base64url')}`], [validAuthorization[0], validAuthorization[0]]]) {
    const denied = await f.call('GET', '/Users', { authorization, headers: { cookie: ['canevif_session=fixture'] } });
    assert.equal(denied.status, 401);
    assert.equal(denied.data.schemas[0], scimSchemas.error);
    assert.equal(denied.data.status, '401');
    assert.match(denied.headers['WWW-Authenticate'], /^Bearer realm=/u);
  }
  assert.equal((await f.call('GET', '/Users', { headers: { host: ['other.example.test'] } })).status, 403);
  assert.equal((await f.call('GET', '/Users', { headers: { origin: ['https://other.example.test'] } })).status, 403);
  assert.deepEqual(f.calls, []);

  const alternate = `${token.slice(0, -1)}B`;
  assert.deepEqual(Buffer.from(alternate, 'base64url'), Buffer.from(token, 'base64url'));
  const noncanonical = fixture(scimOptions({ ...environment(), CANEVIF_SCIM_TOKEN_SHA256: digest(alternate) }, true));
  assert.equal((await noncanonical.call('GET', '/Users', { authorization: [`Bearer ${alternate}`] })).status, 401);
  const expired = fixture(scimOptions({ ...environment(), CANEVIF_SCIM_TOKEN_EXPIRES_AT: '2020-01-01T00:00:00Z' }, true));
  assert.equal((await expired.call('GET', '/ResourceTypes')).status, 401);
});

test('SCIM routes scope identity lookups, format response metadata and invalidate sessions after PATCH', async () => {
  const f = fixture();
  const scope = { id: directoryId, organizationId, oidcIssuer: null, enrollMembers: true };
  const created = await f.call('POST', '/Users', { body: user });
  assert.equal(created.status, 201);
  const location = `${origin}/scim/v2/Users/${id}`;
  assert.equal(created.headers.Location, location);
  assert.equal(created.data.meta.location, location);
  assert.deepEqual(created.data.emails, [{ value: user.userName, primary: true }]);
  const { schemas, ...fields } = user;
  assert.deepEqual(created.data.schemas, schemas);
  assert.deepEqual(f.calls[0], ['create', scope, fields]);

  const filter = encodeURIComponent('userName eq "managed@example.test"');
  const listed = await f.call('GET', `/Users?startIndex=1&count=0&filter=${filter}`);
  assert.deepEqual(f.calls.at(-1), ['list', scope, { startIndex: 1, count: 0, filter: { attribute: 'userName', value: user.userName } }]);
  assert.deepEqual(listed.data, { schemas: [scimSchemas.list], totalResults: 1, startIndex: 1, itemsPerPage: 0, Resources: [] });
  assert.deepEqual((await f.call('GET', `/Users/${id}`)).data, created.data);
  const updated = await f.call('PATCH', `/Users/${id}`, { body: patch, headers: { 'content-type': ['application/json; charset=utf-8'] } });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.active, false);
  assert.deepEqual(f.calls.at(-1), ['patch', scope, id, { active: false }]);
  assert.deepEqual(f.notifications, [['fixture-hash']]);
  assert.equal((await f.call('GET', '/Users/e1753202-c30d-4672-a851-c6d7173a41b4')).status, 404);
  const deletion = await f.call('DELETE', `/Users/${id}`);
  assert.equal(deletion.status, 405);
  assert.equal(deletion.headers.Allow, 'GET, PATCH');
  assert.equal((await f.call('GET', '/Groups')).status, 404);
  assert.equal((await f.call('POST', '/Bulk')).status, 404);
});

test('SCIM rejects invalid bodies before touching storage and keeps unexpected errors private', async t => {
  t.mock.method(Date, 'now', () => fixedTime);
  const f = fixture();
  assert.equal((await f.call('POST', '/Users', { body: user, headers: { 'content-type': ['text/plain'] } })).status, 415);
  assert.equal((await f.call('POST', '/Users', { body: user, headers: { 'content-encoding': ['gzip'] } })).status, 415);
  assert.equal((await f.call('POST', '/Users', { body: user, headers: { 'content-length': ['40000'] } })).status, 413);
  assert.equal((await f.call('POST', '/Users', { chunks: [Buffer.alloc(20_000), Buffer.alloc(20_000)] })).status, 413);
  const invalidUtf8 = await f.call('POST', '/Users', { chunks: [Buffer.from([0x22, 0xff, 0x22])] });
  assert.equal(invalidUtf8.status, 400);
  assert.equal(invalidUtf8.data.scimType, 'invalidSyntax');
  assert.deepEqual(f.calls, []);

  f.directory.read = () => { throw new Error('Sensitive fixture error from storage'); };
  const internal = await f.call('GET', `/Users/${id}`);
  assert.equal(internal.status, 500);
  assert.doesNotMatch(JSON.stringify(internal.data), /Sensitive fixture/u);
});

test('SCIM checks bearer expiry again after reading a request body', async t => {
  let now = fixedTime;
  t.mock.method(Date, 'now', () => now);
  const options = scimOptions(environment(), true);
  const f = fixture(options);
  const chunks = (async function* () { now = options.expiresAt; yield Buffer.from(JSON.stringify(user)); })();
  assert.equal((await f.call('POST', '/Users', { chunks })).status, 401);
  assert.deepEqual(f.calls, []);
});

test('discovery advertises the supported User subset and uses canonical protected locations', async () => {
  const f = fixture();
  const config = await f.call('GET', '/ServiceProviderConfig');
  assert.equal(config.status, 200);
  assert.equal(config.data.patch.supported, true);
  assert.deepEqual(config.data.filter, { supported: true, maxResults: 100 });
  for (const unsupported of ['bulk', 'changePassword', 'sort', 'etag']) assert.equal(config.data[unsupported].supported, false);
  assert.equal(config.data.meta.location, `${origin}/scim/v2/ServiceProviderConfig`);
  const types = (await f.call('GET', '/ResourceTypes?count=0')).data;
  assert.deepEqual(types.Resources.map(type => type.endpoint), ['/Users']);
  assert.deepEqual((await f.call('GET', '/ResourceTypes/User')).data, types.Resources[0]);
  const schemas = (await f.call('GET', '/Schemas')).data;
  assert.deepEqual(schemas.Resources.map(schema => schema.id), [scimSchemas.user]);
  const single = (await f.call('GET', `/Schemas/${encodeURIComponent(scimSchemas.user)}`)).data;
  assert.deepEqual(single, schemas.Resources[0]);
  assert.ok(single.attributes.some(attribute => attribute.name === 'emails' && attribute.multiValued));
  assert.equal((await f.call('GET', '/ResourceTypes?filter=opaque')).status, 403);
  assert.equal((await f.call('GET', '/Schemas', { authorization: null })).status, 401);
  assert.deepEqual(f.calls, []);
});

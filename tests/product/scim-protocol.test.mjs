import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ScimError, scimCreateUser, scimPatchUser, scimSchemas, scimUserQuery, scimUserResource } from '../../server/scim-protocol.mjs';

const user = (fields = {}) => ({ schemas: [scimSchemas.user], userName: 'Alex@Directory.Example.test', ...fields });
const patch = (...operations) => ({ schemas: [scimSchemas.patch], Operations: operations });
const query = (params = {}) => scimUserQuery(new URLSearchParams(params));
const reject = (run, kind) => assert.throws(run, error => error instanceof ScimError && error.status === 400 && error.scimType === kind);

test('SCIM uses the core User and SCIM message schemas and normalizes directory creation', () => {
  assert.equal(scimSchemas.user, 'urn:ietf:params:scim:schemas:core:2.0:User');
  assert.equal(scimSchemas.patch, 'urn:ietf:params:scim:api:messages:2.0:PatchOp');
  assert.equal(scimSchemas.list, 'urn:ietf:params:scim:api:messages:2.0:ListResponse');
  assert.equal(scimSchemas.error, 'urn:ietf:params:scim:api:messages:2.0:Error');
  assert.deepEqual(scimCreateUser(user()), {
    userName: 'alex@directory.example.test', displayName: 'alex@directory.example.test', externalId: null, active: true,
  });
  const input = user({ userName: '  Alex@Directory.Example.test  ', displayName: '  Alex Ménard  ', externalId: 'employee-ALX-12', active: false,
    emails: [{ value: 'ALEX@directory.example.test', primary: true, type: 'work' }], id: 'ignored-id', meta: { location: 'ignored-location' } });
  const copy = structuredClone(input);
  assert.deepEqual(scimCreateUser(input), {
    userName: 'alex@directory.example.test', displayName: 'Alex Ménard', externalId: 'employee-ALX-12', active: false,
  });
  assert.deepEqual(input, copy);
  assert.deepEqual(scimCreateUser({ Schemas: [scimSchemas.user], USERNAME: 'Nils@Example.Test', NAME: { GIVENNAME: ' Nils ', familyName: ' Amari ' } }),
    { userName: 'nils@example.test', displayName: 'Nils Amari', externalId: null, active: true });
});

test('SCIM creation rejects unsupported authority and invalid directory input', () => {
  for (const fields of [
    { userName: 'Nils' }, { userName: 'ni\u0000ls@example.test' }, { userName: 5 }, { externalId: '' },
    { externalId: 'nearly visible' }, { externalId: 'répertoire' }, { externalId: 'x'.repeat(256) }, { active: 'false' },
    { displayName: 'x'.repeat(101) }, { displayName: 'Hi\u202e' }, { displayName: '\ud800' },
    { name: { givenName: 'x'.repeat(51), familyName: 'x'.repeat(51) } },
    { emails: [{ value: 'autre@example.test', primary: true }] }, { emails: [{ value: 'alex@directory.example.test', type: ['work'] }] },
    { groups: [{ value: 'group' }] }, { password: 'Utilisateur de recette' }, { role: 'owner' },
  ]) reject(() => scimCreateUser(user(fields)), 'invalidValue');
  reject(() => scimCreateUser(user({ schemas: [] })), 'invalidSyntax');
  reject(() => scimCreateUser(user({ schemas: [scimSchemas.user, scimSchemas.patch] })), 'invalidSyntax');
  reject(() => scimCreateUser(user({ USERNAME: 'nils@example.test' })), 'invalidSyntax');
  assert.equal(scimCreateUser(user({ externalId: 'z'.repeat(255), displayName: 'x'.repeat(100) })).externalId.length, 255);
  const fallback = scimCreateUser(user({ userName: `${'a'.repeat(99)}💡@example.test`, displayName: ' ' }));
  assert.ok(fallback.displayName.isWellFormed());
  assert.equal(fallback.displayName, 'a'.repeat(99));
});

test('SCIM PATCH accepts exact paths and pathless object operations in sequence', () => {
  const input = patch(
    { op: 'Replace', path: 'ACTIVE', value: false },
    { op: 'add', value: { displayName: ' Révision ' } },
    { op: 'replace', path: `${scimSchemas.user}:displayName`, value: ' Nom final ' },
    { op: 'add', value: { Active: true } },
  );
  assert.deepEqual(scimPatchUser(input), { active: true, displayName: 'Nom final' });
  assert.deepEqual(scimPatchUser(patch({ op: 'add', path: 'displayName', value: 'Nora' })), { displayName: 'Nora' });
  assert.deepEqual(scimPatchUser(patch({ op: 'replace', path: 'active', value: false })), { active: false });
  assert.deepEqual(scimPatchUser(patch(...Array.from({ length: 16 }, () => ({ op: 'replace', path: 'active', value: true })))), { active: true });
});

test('SCIM PATCH accepte les formes que Microsoft documente pour suspendre et renommer', () => {
  // Compatibilité SCIM de Microsoft Entra, sans puis avec l’option aadOptscim062020, et guide « use-scim-to-provision-users-and-groups ».
  assert.deepEqual(scimPatchUser(patch({ op: 'Replace', path: 'active', value: 'False' })), { active: false });
  assert.deepEqual(scimPatchUser(patch({ op: 'Replace', path: 'active', value: 'True' })), { active: true });
  assert.deepEqual(scimPatchUser(patch({ op: 'replace', path: 'active', value: false })), { active: false });
  assert.deepEqual(scimPatchUser(patch({ op: 'replace', value: { active: 'False' } })), { active: false });
  const employee = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:employeeNumber';
  assert.deepEqual(scimPatchUser(patch({ op: 'replace', value: { displayName: 'Bjfe', 'name.givenName': 'Kkom', 'name.familyName': 'Unua', [employee]: 'Aklq' } })), { displayName: 'Bjfe' });
  assert.deepEqual(scimPatchUser(patch({ op: 'Replace', path: 'active', value: 'False' }, { op: 'Replace', path: 'name.givenName', value: 'Gtfd' }, { op: 'Replace', path: employee, value: 'Eqpj' })), { active: false });
  for (const value of ['', 'faux', '0', ' False', 0, null]) reject(() => scimPatchUser(patch({ op: 'replace', path: 'active', value })), 'invalidValue');
});

test('SCIM PATCH rejects identifiers, unknown paths, invalid operations and ambiguous values atomically', () => {
  const first = { op: 'replace', path: 'active', value: false };
  for (const path of ['userName', 'externalId', 'id', 'emails', 'meta', 'schemas']) {
    reject(() => scimPatchUser(patch(first, { op: 'replace', path, value: 'synthetic' })), 'mutability');
  }
  for (const path of ['groups', 'emails.value', 'active[disabled eq false]', 'urn:example:active', null]) {
    reject(() => scimPatchUser(patch(first, { op: 'replace', path, value: true })), 'invalidPath');
  }
  reject(() => scimPatchUser(patch(first, { op: 'replace', value: { DisplayName: 'A', displayName: 'B' } })), 'invalidSyntax');
  reject(() => scimPatchUser(patch(first, { op: 'replace', value: { externalId: 'new' } })), 'mutability');
  reject(() => scimPatchUser(patch(first, { op: 'replace', value: { active: 'non' } })), 'invalidValue');
  reject(() => scimPatchUser(patch(first, { op: 'replace', value: { displayName: '' } })), 'invalidValue');
  reject(() => scimPatchUser(patch(first, { op: 'remove', path: 'active' })), 'invalidSyntax');
  reject(() => scimPatchUser(patch(first, { op: 'replace', value: {} })), 'invalidSyntax');
  reject(() => scimPatchUser(patch(...Array(17).fill(first))), 'invalidSyntax');
  reject(() => scimPatchUser(patch()), 'invalidSyntax');
  assert.deepEqual(first, { op: 'replace', path: 'active', value: false });
});

test('SCIM pagination is one-based, bounded and can return counts alone', () => {
  assert.deepEqual(query(), { startIndex: 1, count: 100, filter: null });
  assert.deepEqual(query({ startIndex: '3', count: '0' }), { startIndex: 3, count: 0, filter: null });
  assert.deepEqual(query({ startIndex: '-5', count: '-1' }), { startIndex: 1, count: 0, filter: null });
  assert.deepEqual(query({ startIndex: '0', count: '5000' }), { startIndex: 1, count: 100, filter: null });
  for (const input of [{ startIndex: 'NaN' }, { count: '' }, { count: '1e6' }, { count: '2.5' }, { count: '9007199254740992' }, { sortBy: 'userName' }]) {
    reject(() => query(input), 'invalidValue');
  }
  reject(() => query([['count', '5'], ['count', '10']]), 'invalidValue');
});

test('SCIM equality filters parse JSON quoting without treating data as filter syntax', () => {
  assert.deepEqual(query({ filter: ' USERNAME EQ "Alex@Directory.Example.test" ' }).filter,
    { attribute: 'userName', value: 'alex@directory.example.test' });
  const exact = 'Case-Sensitive"Back\\Slash';
  assert.deepEqual(query({ filter: `externalId eq ${JSON.stringify(exact)}` }).filter, { attribute: 'externalId', value: exact });
  assert.deepEqual(query({ filter: `externalId eq "${'\\u0041'.repeat(255)}"` }).filter, { attribute: 'externalId', value: 'A'.repeat(255) });
  for (const filter of ['', 'active eq true', 'userName co "@example.test"', 'externalId eq null', 'externalId eq "a" or id eq "b"',
    'externalId eq "bad\\q"', 'externalId eq "x" extra', 'externalId eq "abc def"', `externalId eq "${'a'.repeat(2048)}"`]) {
    reject(() => query({ filter }), 'invalidFilter');
  }
  reject(() => query([['filter', 'externalId eq "a"'], ['filter', 'externalId eq "b"']]), 'invalidFilter');
});

test('SCIM resource projections use the configured base URL and expose only allowed fields', () => {
  const row = {
    id: 'resource-42', userName: 'alex@directory.example.test', displayName: 'Alex Ménard', externalId: null, active: false,
    createdAt: '2026-01-01T01:02:03.000Z', lastModified: '2026-01-02T03:04:05.000Z', localUserId: 'local-only',
  };
  const resource = scimUserResource(row, 'https://example.test/scim/v2');
  assert.deepEqual(resource, {
    schemas: [scimSchemas.user], id: row.id, userName: row.userName, displayName: row.displayName,
    emails: [{ value: row.userName, primary: true }], active: row.active,
    meta: { resourceType: 'User', created: row.createdAt, lastModified: row.lastModified, location: 'https://example.test/scim/v2/Users/resource-42' },
  });
  assert.deepEqual(scimUserResource({ ...row, externalId: 'Directory-12' }, 'https://example.test/scim/v2/'), { ...resource, externalId: 'Directory-12' });
});

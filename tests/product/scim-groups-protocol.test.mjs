import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scimCreateGroup, scimGroupMemberLimit, scimGroupQuery, scimGroupResource, scimGroupSchema, scimPatchGroup,
} from '../../server/scim-groups-protocol.mjs';
import { ScimError, scimSchemas } from '../../server/scim-protocol.mjs';

const uuid = index => `ab123456-7ab9-4c34-8def-${index.toString(16).padStart(12, '0')}`;
const [one, two, three] = [10, 11, 12].map(uuid);
const group = (fields = {}) => ({ schemas: [scimGroupSchema], displayName: 'Équipe de recettes', ...fields });
const patch = (...operations) => ({ schemas: [scimSchemas.patch], Operations: operations });
const query = (params = {}) => scimGroupQuery(new URLSearchParams(params));
const rejects = (action, type) => assert.throws(action, error => error instanceof ScimError && error.status === 400 && error.scimType === type);

test('Group creation canonicalizes core fields and derives membership only from UUIDs', () => {
  assert.equal(scimGroupSchema, 'urn:ietf:params:scim:schemas:core:2.0:Group');
  assert.deepEqual(scimCreateGroup(group()), { displayName: 'Équipe de recettes', externalId: null, members: [] });
  const input = {
    Schemas: [scimGroupSchema], DISPLAYNAME: '  E\u0301quipe de documents  ', ExternalID: 'Groups/CaseSensitive-9',
    ID: uuid(8), Meta: { resourceType: 'Ignored' }, Members: [
      { VALUE: one.toUpperCase(), tYpE: 'uSeR', Display: 'Valeur non conservée', $REF: 'https://directory.example.test/Users/elsewhere' },
      { value: two }, { value: one },
    ],
  };
  const before = structuredClone(input);
  assert.deepEqual(scimCreateGroup(input), { displayName: 'Équipe de documents', externalId: 'Groups/CaseSensitive-9', members: [one, two] });
  assert.deepEqual(input, before);
  assert.deepEqual(scimCreateGroup(group({ externalId: null, members: null })).members, []);
});

test('Group creation caps names and member records and refuses nested or malformed references', () => {
  const largest = Array.from({ length: scimGroupMemberLimit }, (_, index) => ({ value: uuid(index) }));
  assert.equal(scimCreateGroup(group({ members: largest })).members.length, scimGroupMemberLimit);
  for (const fields of [
    { displayName: '' }, { displayName: '  ' }, { displayName: 7 }, { displayName: 'x'.repeat(101) },
    { displayName: 'Nom\u202e' }, { displayName: '\ud800' }, { externalId: 'contains spaces' }, { externalId: 'x'.repeat(256) },
    { members: [...largest, { value: one }] }, { members: { value: one } }, { members: [{ value: one, type: 'Group' }] },
    { members: [{ value: 'someone@example.test' }] }, { members: [{ value: '00000000-0000-0000-0000-000000000000' }] },
    { members: [{ value: one, $ref: 1 }] }, { members: [{ value: one, $ref: 'a'.repeat(2049) }] },
    { members: [{ value: one, display: '\u0000' }] }, { members: [{ value: one, role: 'owner' }] }, { roles: ['owner'] },
  ]) rejects(() => scimCreateGroup(group(fields)), 'invalidValue');
  rejects(() => scimCreateGroup(group({ schemas: [scimSchemas.user] })), 'invalidSyntax');
  rejects(() => scimCreateGroup(group({ DISPLAYNAME: 'Deux' })), 'invalidSyntax');
  rejects(() => scimCreateGroup(group({ members: [{ value: one, VALUE: two }] })), 'invalidSyntax');
  assert.equal(scimCreateGroup(group({ displayName: 'É'.repeat(100), externalId: 'x'.repeat(255) })).displayName.length, 100);
});

test('ordered PATCH commands distinguish additive, filtered removal and replacement semantics', () => {
  const input = patch(
    { OP: 'aDD', PATH: `${scimGroupSchema.toUpperCase()}:MEMBERS`, VALUE: [{ value: one }, { value: two.toUpperCase() }, { value: one }] },
    { op: 'remove', path: ` MeMbErS[ VALue eQ "${one.toUpperCase()}" ] ` },
    { op: 'Remove', path: 'members', value: [{ value: two, $ref: null }] },
    { op: 'replace', value: { DisplayName: ' Équipe finale ', ExternalID: 'End-10', Members: [{ value: three }] } },
    { op: 'remove', path: 'externalId' },
    { op: 'remove', path: 'members' },
    { op: 'add', value: { members: [{ value: two }] } },
  );
  const before = structuredClone(input);
  assert.deepEqual(scimPatchGroup(input), [
    { kind: 'add-members', members: [one, two] }, { kind: 'remove-members', members: [one] },
    { kind: 'remove-members', members: [two] },
    { kind: 'set-name', value: 'Équipe finale' }, { kind: 'set-external-id', value: 'End-10' },
    { kind: 'replace-members', members: [three] }, { kind: 'set-external-id', value: null },
    { kind: 'replace-members', members: [] }, { kind: 'add-members', members: [two] },
  ]);
  assert.deepEqual(input, before);
  assert.deepEqual(scimPatchGroup(patch({ op: 'replace', path: 'members', value: [] })), [{ kind: 'replace-members', members: [] }]);
});

test('PATCH rejects ambiguous removals and all unsupported changes atomically at the parser boundary', () => {
  const valid = { op: 'replace', path: 'displayName', value: 'Répartition' };
  for (const path of ['id', 'schemas', 'meta', 'displayName']) rejects(() => scimPatchGroup(patch(valid, { op: 'remove', path })), 'mutability');
  for (const path of ['MEMBERS.value', 'members[type eq "User"]', `members[value ne "${one}"]`, `members[value eq "${one}"].display`,
    `members[value eq "${one}" or value eq "${two}"]`, 'members[value eq "external"]', 'urn:example:Group:members', '', null]) {
    rejects(() => scimPatchGroup(patch(valid, { op: 'remove', path })), 'invalidPath');
  }
  rejects(() => scimPatchGroup(patch(valid, { op: 'remove', value: { members: [] } })), 'noTarget');
  rejects(() => scimPatchGroup(patch(valid, { op: 'remove', path: 'members', value: [] })), 'invalidValue');
  rejects(() => scimPatchGroup(patch(valid, { op: 'remove', path: `members[value eq "${one}"]`, value: [{ value: two }] })), 'invalidSyntax');
  rejects(() => scimPatchGroup(patch(valid, { op: 'replace', path: `members[value eq "${one}"]`, value: [{ value: two }] })), 'invalidPath');
  rejects(() => scimPatchGroup(patch(valid, { op: 'read', path: 'members' })), 'invalidSyntax');
  rejects(() => scimPatchGroup(patch(valid, { op: 'add', path: 'members' })), 'invalidSyntax');
  rejects(() => scimPatchGroup(patch(valid, { op: 'replace', value: {} })), 'invalidSyntax');
  rejects(() => scimPatchGroup(patch(valid, { op: 'replace', value: { displayName: 'A', [`${scimGroupSchema}:displayName`]: 'B' } })), 'invalidSyntax');
  rejects(() => scimPatchGroup(patch(valid, { op: 'add', path: 'members', value: [{ value: one, type: 'Group' }] })), 'invalidValue');
  rejects(() => scimPatchGroup(patch(...Array(17).fill(valid))), 'invalidSyntax');
});

test('Group pagination and projection normalize case, use exact values and allow omitted member arrays', () => {
  assert.deepEqual(query(), { startIndex: 1, count: 100, filter: null, includeMembers: true });
  assert.deepEqual(query({ STARTINDEX: '4', Count: '0', FILTER: ' diSPlayNaMe EQ " E\\u0301quipe 2 " ', excludedATTRIBUTES: ' Members ' }), {
    startIndex: 4, count: 0, filter: { attribute: 'displayName', value: 'Équipe 2' }, includeMembers: false,
  });
  assert.equal(query({ excludedAttributes: `${scimGroupSchema}:members`, count: '350' }).count, 100);
  assert.equal(query({ startIndex: '-9', count: '-1' }).startIndex, 1);
  assert.equal(query({ count: '-1' }).count, 0);
  const external = 'Case-Sensitive"Back\\Slash';
  assert.deepEqual(query({ filter: `EXTERNALID eq ${JSON.stringify(external)}` }).filter, { attribute: 'externalId', value: external });
});

test('Group queries refuse non-equality expressions, ambiguous parameters and unimplemented exclusions', () => {
  for (const filter of ['', 'displayName sw "É"', 'userName eq "a"', 'externalId eq null', 'displayName eq ""',
    'externalId eq "abc def"', 'displayName eq "un" or displayName eq "deux"', 'displayName eq "bad\\q"',
    'displayName eq "objet" ; suite', `externalId eq "${'c'.repeat(2048)}"`]) rejects(() => query({ filter }), 'invalidFilter');
  for (const input of [{ startIndex: 'NaN' }, { startIndex: '9007199254740992' }, { count: '1e5' }, { count: '2.3' },
    { attributes: 'members' }, { excludedAttributes: 'displayName,members' }, { excludedAttributes: '' }, { sortBy: 'displayName' }]) {
    rejects(() => query(input), 'invalidValue');
  }
  rejects(() => query([['filter', 'displayName eq "A"'], ['FILTER', 'displayName eq "B"']]), 'invalidFilter');
  rejects(() => query([['count', '4'], ['COUNT', '30']]), 'invalidValue');
});

test('Group projection builds same-service User references and does not echo external member strings', () => {
  const row = { id: uuid(120), displayName: 'Équipe de documentation', externalId: 'Provider/group', members: [one, two],
    createdAt: '2026-02-01T12:00:00.000Z', lastModified: '2026-02-02T13:00:00.000Z', organizationId: uuid(50),
    memberNames: ['Donnée locale'], memberReferences: ['https://elsewhere.example.test/Users/example'] };
  const base = 'https://canevif.example.test/scim/v2';
  const resource = scimGroupResource(row, `${base}/`);
  assert.deepEqual(resource, {
    schemas: [scimGroupSchema], id: row.id, displayName: row.displayName, externalId: row.externalId,
    members: [one, two].map(value => ({ value, $ref: `${base}/Users/${value}`, type: 'User' })),
    meta: { resourceType: 'Group', created: row.createdAt, lastModified: row.lastModified, location: `${base}/Groups/${row.id}` },
  });
  const { members, externalId, ...privateProjection } = resource;
  assert.deepEqual(scimGroupResource({ ...row, externalId: null, members: undefined }, base, false), privateProjection);
  assert.deepEqual(scimGroupResource({ ...row, members: [] }, base).members, []);
});

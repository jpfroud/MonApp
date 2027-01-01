import { ScimError, scimSchemas } from './scim-protocol.mjs';
import { isRecord } from './validation.mjs';

export const scimGroupSchema = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const scimGroupMemberLimit = 2000;

const groupUri = `${scimGroupSchema.toLowerCase()}:`;
const displayNameLimit = 100;
const pageLimit = 100;
const patchLimit = 16;
const unsafeName = /[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const createFields = new Set(['schemas', 'id', 'meta', 'displayname', 'externalid', 'members']);
const memberFields = new Set(['value', 'type', 'display', '$ref']);
const patchFields = new Set(['schemas', 'operations']);
const operationFields = new Set(['op', 'path', 'value']);
const queryFields = new Set(['startindex', 'count', 'filter', 'excludedattributes']);
const serverFields = new Set(['id', 'schemas', 'meta']);

const invalidSyntax = detail => new ScimError(400, 'invalidSyntax', detail);
const invalidValue = detail => new ScimError(400, 'invalidValue', detail);
const invalidPath = () => new ScimError(400, 'invalidPath', 'This SCIM group path is not supported.');
const mutability = () => new ScimError(400, 'mutability', 'This group attribute cannot be removed or changed.');
const invalidFilter = () => new ScimError(400, 'invalidFilter', 'Use an equality filter on displayName or externalId with a JSON string.');

function fieldsOf(input) {
  if (!isRecord(input)) throw invalidSyntax('A JSON object is expected.');
  const fields = new Map();
  for (const [key, value] of Object.entries(input)) {
    const attribute = key.toLowerCase();
    if (fields.has(attribute)) throw invalidSyntax('A SCIM attribute appears more than once.');
    fields.set(attribute, value);
  }
  return fields;
}

function allowOnly(fields, allowed) {
  for (const key of fields.keys()) {
    if (!allowed.has(key)) throw invalidValue('A SCIM attribute is not supported.');
  }
}

function requireSchema(value, schema) {
  if (!Array.isArray(value) || value.length !== 1 || value[0] !== schema) throw invalidSyntax('The SCIM schema of the request is invalid.');
}

function displayNameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeName.test(value)) {
    throw invalidValue('Give a valid group name.');
  }
  const name = value.trim().normalize('NFC');
  if (!name || name.length > displayNameLimit) throw invalidValue(`The group name must have from 1 to ${displayNameLimit} characters.`);
  return name;
}

function externalIdValue(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(value)) {
    throw invalidValue('externalId must have from 1 to 255 visible ASCII characters.');
  }
  return value;
}

function memberId(value) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw invalidValue('A member must name a valid SCIM user identifier.');
  return value.toLowerCase();
}

function memberList(input) {
  if (!Array.isArray(input) || input.length > scimGroupMemberLimit) {
    throw invalidValue(`Give at most ${scimGroupMemberLimit} user members per operation.`);
  }
  const members = new Set();
  for (const item of input) {
    const fields = fieldsOf(item);
    allowOnly(fields, memberFields);
    const type = fields.get('type');
    if (fields.has('type') && (typeof type !== 'string' || type.toLowerCase() !== 'user')) {
      throw invalidValue('The group only accepts users as members.');
    }
    for (const [key, limit] of [['display', 255], ['$ref', 2048]]) {
      const hint = fields.get(key);
      if (hint != null && (typeof hint !== 'string' || hint.length > limit || !hint.isWellFormed() || unsafeName.test(hint))) {
        throw invalidValue('A piece of SCIM member information is invalid.');
      }
    }
    // Member names and references from the client have no identity authority.
    members.add(memberId(fields.get('value')));
  }
  return [...members];
}

export function scimCreateGroup(input) {
  const fields = fieldsOf(input);
  allowOnly(fields, createFields);
  requireSchema(fields.get('schemas'), scimGroupSchema);
  return {
    displayName: displayNameValue(fields.get('displayname')),
    externalId: externalIdValue(fields.get('externalid') ?? null),
    members: memberList(fields.get('members') ?? []),
  };
}

function groupPath(path) {
  if (typeof path !== 'string' || !path || path.length > 320 || /[\r\n]/u.test(path)) throw invalidPath();
  const value = path.trim();
  const bare = value.toLowerCase().startsWith(groupUri) ? value.slice(groupUri.length) : value;
  const attribute = bare.toLowerCase();
  if (createFields.has(attribute)) return { attribute, selected: null };
  const match = /^members[ \t]*\[[ \t]*value[ \t]+eq[ \t]+("[^\r\n]*")[ \t]*\]$/iu.exec(bare);
  if (!match) throw invalidPath();
  try { return { attribute: 'members', selected: memberId(JSON.parse(match[1])) }; }
  catch { throw invalidPath(); }
}

function groupChange(op, { attribute, selected }, value) {
  if (serverFields.has(attribute)) throw mutability();
  if (selected !== null) {
    if (op !== 'remove') throw invalidPath();
    return { kind: 'remove-members', members: [selected] };
  }
  if (attribute === 'displayname') {
    if (op === 'remove') throw mutability();
    return { kind: 'set-name', value: displayNameValue(value) };
  }
  if (attribute === 'externalid') return { kind: 'set-external-id', value: op === 'remove' ? null : externalIdValue(value) };
  if (op === 'remove') return { kind: 'replace-members', members: [] };
  return { kind: op === 'add' ? 'add-members' : 'replace-members', members: memberList(value) };
}

export function scimPatchGroup(input) {
  const fields = fieldsOf(input);
  allowOnly(fields, patchFields);
  requireSchema(fields.get('schemas'), scimSchemas.patch);
  const operations = fields.get('operations');
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > patchLimit) {
    throw invalidSyntax(`The PATCH must have from 1 to ${patchLimit} operations.`);
  }
  const changes = [];
  for (const operation of operations) {
    const fields = fieldsOf(operation);
    allowOnly(fields, operationFields);
    const raw = fields.get('op');
    const op = typeof raw === 'string' ? raw.toLowerCase() : '';
    if (!['add', 'replace', 'remove'].includes(op)) throw invalidSyntax('Use an add, replace or remove operation.');
    if (op === 'remove') {
      if (!fields.has('path')) throw new ScimError(400, 'noTarget', 'Give the path of the SCIM removal.');
      const path = groupPath(fields.get('path'));
      if (fields.has('value')) {
        // Entra can send members plus a value array instead of a filtered path.
        if (path.attribute !== 'members' || path.selected !== null) throw invalidSyntax('Give a single removal target.');
        const members = memberList(fields.get('value'));
        if (!members.length) throw invalidValue('Give the members to remove.');
        changes.push({ kind: 'remove-members', members });
      } else {
        changes.push(groupChange(op, path));
      }
      continue;
    } else if (!fields.has('value')) throw invalidSyntax('Give the value of the change.');
    const value = fields.get('value');
    if (fields.has('path')) {
      changes.push(groupChange(op, groupPath(fields.get('path')), value));
    } else {
      const nested = fieldsOf(value);
      if (!nested.size) throw invalidSyntax('A change without a path must have at least one attribute.');
      const names = new Set();
      for (const [key, next] of nested) {
        const path = groupPath(key);
        if (names.has(path.attribute)) throw invalidSyntax('A SCIM attribute appears more than once.');
        names.add(path.attribute);
        changes.push(groupChange(op, path, next));
      }
    }
  }
  return changes;
}

function pageInteger(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^[+-]?\d{1,16}$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalidValue('The SCIM pagination is invalid.');
  return Number(value);
}

function readFilter(raw) {
  if (raw === undefined) return null;
  if (raw.length > 2048) throw invalidFilter();
  const match = /^[ \t]*(displayName|externalId)[ \t]+eq[ \t]+("[^\r\n]*")[ \t]*$/iu.exec(raw);
  if (!match) throw invalidFilter();
  try {
    const value = JSON.parse(match[2]);
    return match[1].toLowerCase() === 'displayname'
      ? { attribute: 'displayName', value: displayNameValue(value) }
      : { attribute: 'externalId', value: externalIdValue(value) };
  } catch { throw invalidFilter(); }
}

export function scimGroupQuery(searchParams) {
  const query = new Map();
  for (const [name, value] of searchParams) {
    const key = name.toLowerCase();
    if (!queryFields.has(key) || query.has(key)) {
      if (key === 'filter') throw invalidFilter();
      throw invalidValue('A SCIM search parameter is repeated or not supported.');
    }
    query.set(key, value);
  }
  const exclusion = query.get('excludedattributes')?.trim().toLowerCase();
  if (exclusion !== undefined && exclusion !== 'members' && exclusion !== `${groupUri}members`) {
    throw invalidValue('Only the members attribute can be excluded.');
  }
  return {
    startIndex: Math.max(1, pageInteger(query.get('startindex'), 1)),
    count: Math.max(0, Math.min(pageLimit, pageInteger(query.get('count'), pageLimit))),
    filter: readFilter(query.get('filter')),
    includeMembers: exclusion === undefined,
  };
}

export function scimGroupResource(row, baseUrl, includeMembers = true) {
  const { id, displayName, externalId, createdAt, lastModified } = row;
  const base = `${String(baseUrl).replace(/\/$/u, '')}/`;
  return {
    schemas: [scimGroupSchema], id, displayName,
    ...(externalId != null && { externalId }),
    ...(includeMembers && { members: row.members.map(value => ({ value, $ref: new URL(`Users/${encodeURIComponent(value)}`, base).href, type: 'User' })) }),
    meta: { resourceType: 'Group', created: createdAt, lastModified, location: new URL(`Groups/${encodeURIComponent(id)}`, base).href },
  };
}

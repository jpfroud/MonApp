import { emailAddress, isRecord } from './validation.mjs';

const core = 'urn:ietf:params:scim:schemas:core:2.0:';
const message = 'urn:ietf:params:scim:api:messages:2.0:';

export const scimSchemas = Object.freeze({
  user: `${core}User`,
  list: `${message}ListResponse`,
  error: `${message}Error`,
  patch: `${message}PatchOp`,
  serviceProviderConfig: `${core}ServiceProviderConfig`,
  resourceType: `${core}ResourceType`,
  schema: `${core}Schema`,
});

export class ScimError extends Error {
  constructor(status, scimType, detail) {
    super(detail);
    this.name = 'ScimError';
    this.status = status;
    this.scimType = scimType;
  }
}

const displayNameLimit = 100;
const pageLimit = 100;
const filterLimit = 2048;
const userUri = `${scimSchemas.user.toLowerCase()}:`;
const userFields = new Set(['schemas', 'username', 'displayname', 'name', 'externalid', 'active', 'emails', 'id', 'meta']);
const nameFields = new Set(['givenname', 'familyname', 'formatted']);
const emailFields = new Set(['value', 'primary', 'type']);
const enterpriseUri = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:user:';
const namePart = /^name\.(?:givenname|familyname|formatted)$/u;
const patchFields = new Set(['schemas', 'operations']);
const operationFields = new Set(['op', 'path', 'value']);
const immutableFields = new Set(['id', 'username', 'externalid', 'emails', 'schemas', 'meta']);
const queryFields = new Set(['startIndex', 'count', 'filter']);
const unsafeName = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const unsafeUserName = /[\p{Cc}\p{Cf}]/u;
const invalidSyntax = detail => new ScimError(400, 'invalidSyntax', detail);
const invalidValue = detail => new ScimError(400, 'invalidValue', detail);
const invalidFilter = () => new ScimError(400, 'invalidFilter', 'Use an equality filter on userName or externalId with a JSON string.');

function attributes(input) {
  if (!isRecord(input)) throw invalidSyntax('A JSON object is expected.');
  const result = new Map();
  for (const [key, value] of Object.entries(input)) {
    const attribute = key.toLowerCase();
    if (result.has(attribute)) throw invalidSyntax('A SCIM attribute appears more than once.');
    result.set(attribute, value);
  }
  return result;
}

function allowOnly(values, allowed) {
  for (const key of values.keys()) {
    if (!allowed.has(key)) throw invalidValue('A SCIM attribute is not supported.');
  }
}

function requireSchema(value, schema) {
  if (!Array.isArray(value) || value.length !== 1 || value[0] !== schema) throw invalidSyntax('The SCIM schema of the request is invalid.');
}

function userNameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeUserName.test(value)) throw invalidValue('userName must be a valid email address.');
  try {
    const normalized = emailAddress(value);
    if (normalized.length <= 254) return normalized;
  } catch {
    // The application validator uses its own error envelope.
  }
  throw invalidValue('userName must be a valid email address.');
}

function externalIdValue(value) {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(value)) {
    throw invalidValue('externalId must have from 1 to 255 visible ASCII characters.');
  }
  return value;
}

function activeValue(value) {
  if (typeof value !== 'boolean') throw invalidValue('active must be a boolean.');
  return value;
}

function nameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeName.test(value) || value.trim().length > displayNameLimit) {
    throw invalidValue(`The name must have at most ${displayNameLimit} valid characters.`);
  }
  return value.trim();
}

function nameParts(input) {
  if (input == null) return '';
  const fields = attributes(input);
  allowOnly(fields, nameFields);
  const given = nameValue(fields.get('givenname') ?? '');
  const family = nameValue(fields.get('familyname') ?? '');
  const formatted = nameValue(fields.get('formatted') ?? '');
  return nameValue([given, family].filter(Boolean).join(' ') || formatted);
}

function validateEmails(value, userName) {
  if (value == null) return;
  if (!Array.isArray(value) || value.length > 1) throw invalidValue('Only one email address is supported.');
  if (!value.length) return;
  const fields = attributes(value[0]);
  allowOnly(fields, emailFields);
  if (userNameValue(fields.get('value')) !== userName || (fields.has('primary') && fields.get('primary') !== true)) {
    throw invalidValue('The primary email address must match userName.');
  }
  const type = fields.get('type');
  if (fields.has('type') && (typeof type !== 'string' || !/^[a-z]{1,32}$/iu.test(type))) {
    throw invalidValue('The type of the email address is invalid.');
  }
}

export function scimCreateUser(input) {
  const fields = attributes(input);
  allowOnly(fields, userFields);
  requireSchema(fields.get('schemas'), scimSchemas.user);
  const userName = userNameValue(fields.get('username'));
  validateEmails(fields.get('emails'), userName);
  const composed = nameParts(fields.get('name'));
  const displayName = nameValue(fields.get('displayname') ?? '') || composed || userName.slice(0, displayNameLimit).replace(/[\ud800-\udbff]$/u, '');
  const externalId = fields.get('externalid');
  return {
    userName, displayName,
    externalId: externalId == null ? null : externalIdValue(externalId),
    active: fields.has('active') ? activeValue(fields.get('active')) : true,
  };
}

function patchAttribute(result, path, value) {
  const lower = path.toLowerCase();
  const attribute = lower.startsWith(userUri) ? lower.slice(userUri.length) : lower;
  // Microsoft Entra envoie aussi « True » et « False » en texte : refuser laisserait ouvert un compte que l’annuaire suspend.
  if (attribute === 'active') result.active = activeValue(typeof value === 'string' && /^(?:true|false)$/iu.test(value) ? value.toLowerCase() === 'true' : value);
  else if (attribute === 'displayname') {
    const name = nameValue(value);
    if (!name) throw invalidValue('Give the display name.');
    result.displayName = name;
  } else if (immutableFields.has(attribute)) throw new ScimError(400, 'mutability', 'This identity attribute cannot be changed.');
  // Entra joint ces attributs au nom affiché. Canevif ne les garde pas, et les ignore plutôt que de refuser toute la modification.
  else if (namePart.test(attribute) || lower.startsWith(enterpriseUri)) return;
  else throw new ScimError(400, 'invalidPath', 'This attribute cannot be selected.');
}

export function scimPatchUser(input) {
  const fields = attributes(input);
  allowOnly(fields, patchFields);
  requireSchema(fields.get('schemas'), scimSchemas.patch);
  const operations = fields.get('operations');
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 16) {
    throw invalidSyntax('The PATCH must have from 1 to 16 operations.');
  }
  const result = {};
  for (const operation of operations) {
    const fields = attributes(operation);
    allowOnly(fields, operationFields);
    const op = fields.get('op');
    if (typeof op !== 'string' || !['add', 'replace'].includes(op.toLowerCase()) || !fields.has('value')) {
      throw invalidSyntax('Use an add or replace operation with a value.');
    }
    const value = fields.get('value');
    if (fields.has('path')) {
      const path = fields.get('path');
      if (typeof path !== 'string' || !path || path.length > 128) throw new ScimError(400, 'invalidPath', 'The SCIM path is invalid.');
      patchAttribute(result, path, value);
    } else {
      const values = attributes(value);
      if (!values.size) throw invalidSyntax('A change without a path must have at least one attribute.');
      for (const [name, next] of values) patchAttribute(result, name, next);
    }
  }
  return result;
}

function pageInteger(value, fallback) {
  if (value === null) return fallback;
  if (!/^[+-]?\d{1,16}$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalidValue('The SCIM pagination is invalid.');
  return Number(value);
}

function filterValue(raw) {
  if (raw === null) return null;
  if (raw.length > filterLimit) throw invalidFilter();
  const match = /^[ \t]*(userName|externalId)[ \t]+eq[ \t]+("[^\r\n]*")[ \t]*$/iu.exec(raw);
  if (!match) throw invalidFilter();
  const attribute = match[1].toLowerCase() === 'username' ? 'userName' : 'externalId';
  try {
    const value = JSON.parse(match[2]);
    return { attribute, value: attribute === 'userName' ? userNameValue(value) : externalIdValue(value) };
  } catch {
    throw invalidFilter();
  }
}

export function scimUserQuery(params) {
  const found = new Set();
  for (const key of params.keys()) {
    if (!queryFields.has(key) || found.has(key)) {
      if (key === 'filter') throw invalidFilter();
      throw invalidValue('A SCIM search parameter is repeated or not supported.');
    }
    found.add(key);
  }
  const startIndex = Math.max(1, pageInteger(params.get('startIndex'), 1));
  const count = Math.max(0, Math.min(pageLimit, pageInteger(params.get('count'), pageLimit)));
  return { startIndex, count, filter: filterValue(params.get('filter')) };
}

export function scimUserResource(row, baseUrl) {
  const { id, userName, displayName, externalId, active, createdAt, lastModified } = row;
  const base = `${String(baseUrl).replace(/\/$/u, '')}/`;
  return {
    schemas: [scimSchemas.user], id,
    ...(externalId != null && { externalId }),
    userName, displayName, emails: [{ value: userName, primary: true }], active,
    meta: { resourceType: 'User', created: createdAt, lastModified, location: new URL(`Users/${encodeURIComponent(id)}`, base).href },
  };
}

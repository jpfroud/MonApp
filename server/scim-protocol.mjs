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
const invalidFilter = () => new ScimError(400, 'invalidFilter', 'Utilisez un filtre d’égalité sur userName ou externalId avec une chaîne JSON.');

function attributes(input) {
  if (!isRecord(input)) throw invalidSyntax('Un objet JSON est attendu.');
  const result = new Map();
  for (const [key, value] of Object.entries(input)) {
    const attribute = key.toLowerCase();
    if (result.has(attribute)) throw invalidSyntax('Un attribut SCIM est présent plusieurs fois.');
    result.set(attribute, value);
  }
  return result;
}

function allowOnly(values, allowed) {
  for (const key of values.keys()) {
    if (!allowed.has(key)) throw invalidValue('Un attribut SCIM n’est pas pris en charge.');
  }
}

function requireSchema(value, schema) {
  if (!Array.isArray(value) || value.length !== 1 || value[0] !== schema) throw invalidSyntax('Le schéma SCIM de la requête est invalide.');
}

function userNameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeUserName.test(value)) throw invalidValue('userName doit être une adresse e-mail valide.');
  try {
    const normalized = emailAddress(value);
    if (normalized.length <= 254) return normalized;
  } catch {
    // The application validator uses its own error envelope.
  }
  throw invalidValue('userName doit être une adresse e-mail valide.');
}

function externalIdValue(value) {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(value)) {
    throw invalidValue('externalId doit contenir de 1 à 255 caractères ASCII visibles.');
  }
  return value;
}

function activeValue(value) {
  if (typeof value !== 'boolean') throw invalidValue('active doit être un booléen.');
  return value;
}

function nameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeName.test(value) || value.trim().length > displayNameLimit) {
    throw invalidValue(`Le nom doit contenir au plus ${displayNameLimit} caractères valides.`);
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
  if (!Array.isArray(value) || value.length > 1) throw invalidValue('Une seule adresse e-mail est prise en charge.');
  if (!value.length) return;
  const fields = attributes(value[0]);
  allowOnly(fields, emailFields);
  if (userNameValue(fields.get('value')) !== userName || (fields.has('primary') && fields.get('primary') !== true)) {
    throw invalidValue('L’adresse e-mail principale doit correspondre à userName.');
  }
  const type = fields.get('type');
  if (fields.has('type') && (typeof type !== 'string' || !/^[a-z]{1,32}$/iu.test(type))) {
    throw invalidValue('Le type de l’adresse e-mail est invalide.');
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
    if (!name) throw invalidValue('Renseignez le nom affiché.');
    result.displayName = name;
  } else if (immutableFields.has(attribute)) throw new ScimError(400, 'mutability', 'Cet attribut d’identité ne peut pas être modifié.');
  // Entra joint ces attributs au nom affiché. Canevif ne les garde pas, et les ignore plutôt que de refuser toute la modification.
  else if (namePart.test(attribute) || lower.startsWith(enterpriseUri)) return;
  else throw new ScimError(400, 'invalidPath', 'Cet attribut ne peut pas être sélectionné.');
}

export function scimPatchUser(input) {
  const fields = attributes(input);
  allowOnly(fields, patchFields);
  requireSchema(fields.get('schemas'), scimSchemas.patch);
  const operations = fields.get('operations');
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 16) {
    throw invalidSyntax('Le PATCH doit contenir de 1 à 16 opérations.');
  }
  const result = {};
  for (const operation of operations) {
    const fields = attributes(operation);
    allowOnly(fields, operationFields);
    const op = fields.get('op');
    if (typeof op !== 'string' || !['add', 'replace'].includes(op.toLowerCase()) || !fields.has('value')) {
      throw invalidSyntax('Utilisez une opération add ou replace avec une valeur.');
    }
    const value = fields.get('value');
    if (fields.has('path')) {
      const path = fields.get('path');
      if (typeof path !== 'string' || !path || path.length > 128) throw new ScimError(400, 'invalidPath', 'Le chemin SCIM est invalide.');
      patchAttribute(result, path, value);
    } else {
      const values = attributes(value);
      if (!values.size) throw invalidSyntax('Une modification sans chemin doit contenir au moins un attribut.');
      for (const [name, next] of values) patchAttribute(result, name, next);
    }
  }
  return result;
}

function pageInteger(value, fallback) {
  if (value === null) return fallback;
  if (!/^[+-]?\d{1,16}$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalidValue('La pagination SCIM est invalide.');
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
      throw invalidValue('Un paramètre de recherche SCIM est répété ou non pris en charge.');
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

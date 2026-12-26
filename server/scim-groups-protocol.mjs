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
const invalidPath = () => new ScimError(400, 'invalidPath', 'Ce chemin de groupe SCIM n’est pas pris en charge.');
const mutability = () => new ScimError(400, 'mutability', 'Cet attribut de groupe ne peut pas être retiré ou modifié.');
const invalidFilter = () => new ScimError(400, 'invalidFilter', 'Utilisez un filtre d’égalité sur displayName ou externalId avec une chaîne JSON.');

function fieldsOf(input) {
  if (!isRecord(input)) throw invalidSyntax('Un objet JSON est attendu.');
  const fields = new Map();
  for (const [key, value] of Object.entries(input)) {
    const attribute = key.toLowerCase();
    if (fields.has(attribute)) throw invalidSyntax('Un attribut SCIM est présent plusieurs fois.');
    fields.set(attribute, value);
  }
  return fields;
}

function allowOnly(fields, allowed) {
  for (const key of fields.keys()) {
    if (!allowed.has(key)) throw invalidValue('Un attribut SCIM n’est pas pris en charge.');
  }
}

function requireSchema(value, schema) {
  if (!Array.isArray(value) || value.length !== 1 || value[0] !== schema) throw invalidSyntax('Le schéma SCIM de la requête est invalide.');
}

function displayNameValue(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeName.test(value)) {
    throw invalidValue('Renseignez un nom de groupe valide.');
  }
  const name = value.trim().normalize('NFC');
  if (!name || name.length > displayNameLimit) throw invalidValue(`Le nom du groupe doit contenir de 1 à ${displayNameLimit} caractères.`);
  return name;
}

function externalIdValue(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(value)) {
    throw invalidValue('externalId doit contenir de 1 à 255 caractères ASCII visibles.');
  }
  return value;
}

function memberId(value) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw invalidValue('Un membre doit désigner un identifiant utilisateur SCIM valide.');
  return value.toLowerCase();
}

function memberList(input) {
  if (!Array.isArray(input) || input.length > scimGroupMemberLimit) {
    throw invalidValue(`Indiquez au plus ${scimGroupMemberLimit} membres utilisateur par opération.`);
  }
  const members = new Set();
  for (const item of input) {
    const fields = fieldsOf(item);
    allowOnly(fields, memberFields);
    const type = fields.get('type');
    if (fields.has('type') && (typeof type !== 'string' || type.toLowerCase() !== 'user')) {
      throw invalidValue('Le groupe accepte uniquement des utilisateurs comme membres.');
    }
    for (const [key, limit] of [['display', 255], ['$ref', 2048]]) {
      const hint = fields.get(key);
      if (hint != null && (typeof hint !== 'string' || hint.length > limit || !hint.isWellFormed() || unsafeName.test(hint))) {
        throw invalidValue('Une information de membre SCIM est invalide.');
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
    throw invalidSyntax(`Le PATCH doit contenir de 1 à ${patchLimit} opérations.`);
  }
  const changes = [];
  for (const operation of operations) {
    const fields = fieldsOf(operation);
    allowOnly(fields, operationFields);
    const raw = fields.get('op');
    const op = typeof raw === 'string' ? raw.toLowerCase() : '';
    if (!['add', 'replace', 'remove'].includes(op)) throw invalidSyntax('Utilisez une opération add, replace ou remove.');
    if (op === 'remove') {
      if (!fields.has('path')) throw new ScimError(400, 'noTarget', 'Indiquez le chemin du retrait SCIM.');
      const path = groupPath(fields.get('path'));
      if (fields.has('value')) {
        // Entra can send members plus a value array instead of a filtered path.
        if (path.attribute !== 'members' || path.selected !== null) throw invalidSyntax('Indiquez une seule cible de retrait.');
        const members = memberList(fields.get('value'));
        if (!members.length) throw invalidValue('Indiquez les membres à retirer.');
        changes.push({ kind: 'remove-members', members });
      } else {
        changes.push(groupChange(op, path));
      }
      continue;
    } else if (!fields.has('value')) throw invalidSyntax('Indiquez la valeur de la modification.');
    const value = fields.get('value');
    if (fields.has('path')) {
      changes.push(groupChange(op, groupPath(fields.get('path')), value));
    } else {
      const nested = fieldsOf(value);
      if (!nested.size) throw invalidSyntax('Une modification sans chemin doit contenir au moins un attribut.');
      const names = new Set();
      for (const [key, next] of nested) {
        const path = groupPath(key);
        if (names.has(path.attribute)) throw invalidSyntax('Un attribut SCIM est présent plusieurs fois.');
        names.add(path.attribute);
        changes.push(groupChange(op, path, next));
      }
    }
  }
  return changes;
}

function pageInteger(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^[+-]?\d{1,16}$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalidValue('La pagination SCIM est invalide.');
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
      throw invalidValue('Un paramètre de recherche SCIM est répété ou non pris en charge.');
    }
    query.set(key, value);
  }
  const exclusion = query.get('excludedattributes')?.trim().toLowerCase();
  if (exclusion !== undefined && exclusion !== 'members' && exclusion !== `${groupUri}members`) {
    throw invalidValue('Seul l’attribut members peut être exclu.');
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

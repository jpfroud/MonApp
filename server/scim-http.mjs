import { createHash, timingSafeEqual } from 'node:crypto';
import { errorName } from './error-name.mjs';
import { scimCreateGroup, scimGroupQuery, scimGroupResource, scimGroupSchema, scimPatchGroup } from './scim-groups-protocol.mjs';
import { ScimError, scimCreateUser, scimPatchUser, scimSchemas, scimUserQuery, scimUserResource } from './scim-protocol.mjs';

const basePath = '/scim/v2';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const tokenHashPattern = /^[0-9a-f]{64}$/iu;
const expiresPattern = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/u;
const bearer = /^Bearer +([A-Za-z0-9_-]{43})$/iu;
const inputMedia = /^application\/(?:scim\+)?json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/iu;
const responseMedia = 'application/scim+json';
const bodyLimit = 32 * 1024;
// A full member list, with the references some directories add to each entry.
const groupBodyLimit = 512 * 1024;
const groupsWithMembersPerPage = 10;
const decoder = new TextDecoder('utf-8', { fatal: true });
const challenge = { 'WWW-Authenticate': 'Bearer realm="Canevif SCIM"' };

function uuid(value) {
  return typeof value === 'string' && uuidPattern.test(value) ? value.toLowerCase() : null;
}

function utcExpiry(value) {
  const matched = typeof value === 'string' && expiresPattern.exec(value);
  if (!matched) return null;
  const canonical = `${matched[1]}.${(matched[2] ?? '').padEnd(3, '0')}Z`;
  const expiry = Date.parse(canonical);
  return Number.isFinite(expiry) && new Date(expiry).toISOString() === canonical ? expiry : null;
}

function publicOrigin(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  return url.protocol === 'https:' && (value === url.origin || value === `${url.origin}/`) ? url.origin : null;
}

export function scimOptions(env, secureCookies, oidcConfig) {
  const { CANEVIF_SCIM_DIRECTORY_ID: directoryId, CANEVIF_SCIM_ORGANIZATION_ID: organization, CANEVIF_SCIM_TOKEN_SHA256: hash,
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: expiration, CANEVIF_SCIM_BIND_OIDC_SUBJECT: binding, CANEVIF_SCIM_ENROLL_MEMBERS: enroll, CANEVIF_PUBLIC_ORIGIN: originValue } = env;
  if ([directoryId, organization, hash, expiration, binding, enroll].every(value => value === undefined)) return null;
  const id = uuid(directoryId);
  const organizationId = uuid(organization);
  if (!id || !organizationId) throw new Error('CANEVIF_SCIM_DIRECTORY_ID and CANEVIF_SCIM_ORGANIZATION_ID must be two UUIDs.');
  const origin = publicOrigin(originValue);
  if (!secureCookies || !origin) throw new Error('The SCIM directory needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  if (typeof hash !== 'string' || !tokenHashPattern.test(hash)) throw new Error('CANEVIF_SCIM_TOKEN_SHA256 must be the SHA-256 hash of the token: 64 characters from 0 to 9 and a to f.');
  const expiresAt = utcExpiry(expiration);
  if (expiresAt === null) throw new Error('CANEVIF_SCIM_TOKEN_EXPIRES_AT must be a UTC date like 2027-06-30T00:00:00Z.');
  if (binding !== undefined && (binding !== '1' || typeof oidcConfig?.issuer !== 'string' || !oidcConfig.issuer)) {
    throw new Error('CANEVIF_SCIM_BIND_OIDC_SUBJECT only accepts 1, and needs single sign-on.');
  }
  if (enroll !== undefined && enroll !== '0' && enroll !== '1') throw new Error('CANEVIF_SCIM_ENROLL_MEMBERS must be 0 or 1.');
  return { id, organizationId, origin, tokenHash: Buffer.from(hash, 'hex'), expiresAt, oidcIssuer: binding === '1' ? oidcConfig.issuer : null,
    enrollMembers: enroll !== '0' };
}

function authorized(request, options) {
  const headers = request.headersDistinct.authorization;
  if (headers?.length !== 1 || Date.now() >= options.expiresAt) return false;
  const token = bearer.exec(headers[0])?.[1];
  if (!token) return false;
  const decoded = Buffer.from(token, 'base64url');
  if (decoded.length !== 32 || decoded.toString('base64url') !== token) return false;
  return timingSafeEqual(createHash('sha256').update(token).digest(), options.tokenHash);
}

function send(response, status, payload, headers = {}) {
  const data = JSON.stringify(payload);
  response.writeHead(status, { 'Content-Type': responseMedia, 'Cache-Control': 'no-store', ...headers });
  response.end(data);
}

function sendError(response, status, detail, scimType, headers) {
  return send(response, status, { schemas: [scimSchemas.error], status: String(status), ...(scimType && { scimType }), detail }, headers);
}

function unauthorized(response) {
  return sendError(response, 401, 'The SCIM token is missing or invalid.', undefined, challenge);
}

function missing(response) {
  return sendError(response, 404, 'SCIM resource not found.');
}

function methodNotAllowed(response, allow) {
  return sendError(response, 405, 'SCIM method not available for this resource.', undefined, { Allow: allow });
}

function listResponse(resources, totalResults = resources.length, startIndex = 1) {
  return { schemas: [scimSchemas.list], totalResults, startIndex, itemsPerPage: resources.length, Resources: resources };
}

async function readBody(request, limit = bodyLimit) {
  const media = request.headersDistinct['content-type'];
  const encoding = request.headersDistinct['content-encoding'];
  if (media?.length !== 1 || !inputMedia.test(media[0].trim()) || (encoding && (encoding.length !== 1 || encoding[0].toLowerCase() !== 'identity'))) {
    throw new ScimError(415, undefined, 'Send the SCIM body as UTF-8 JSON.');
  }
  const declared = request.headersDistinct['content-length'];
  if (declared && (declared.length !== 1 || !/^\d+$/u.test(declared[0]))) {
    throw new ScimError(400, 'invalidSyntax', 'The size of the SCIM body is invalid.');
  }
  const oversized = () => new ScimError(413, undefined, 'The SCIM body is larger than allowed.');
  if (declared && Number(declared[0]) > limit) throw oversized();
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) throw oversized();
    chunks.push(chunk);
  }
  try { return JSON.parse(decoder.decode(Buffer.concat(chunks, length))); }
  catch { throw new ScimError(400, 'invalidSyntax', 'The SCIM body must be valid UTF-8 JSON.'); }
}

function attribute(name, type, options = {}) {
  return { name, type, multiValued: false, required: false, ...(type === 'string' && { caseExact: false }),
    mutability: 'readWrite', returned: 'default', uniqueness: 'none', ...options };
}

function discovery(baseUrl, withGroups) {
  const schemaPath = `/Schemas/${scimSchemas.user}`;
  const serviceProvider = {
    schemas: [scimSchemas.serviceProviderConfig],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 100 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer', description: 'Token dedicated to SCIM provisioning.',
      specUri: 'https://www.rfc-editor.org/rfc/rfc6750', primary: true }],
    meta: { resourceType: 'ServiceProviderConfig', location: `${baseUrl}/ServiceProviderConfig` },
  };
  const userType = {
    schemas: [scimSchemas.resourceType], id: 'User', name: 'User', endpoint: '/Users', schema: scimSchemas.user,
    description: 'Accounts provisioned in the configured organization.', schemaExtensions: [],
    meta: { resourceType: 'ResourceType', location: `${baseUrl}/ResourceTypes/User` },
  };
  const userSchema = {
    schemas: [scimSchemas.schema], id: scimSchemas.user, name: 'User', description: 'Attributes supported for managed accounts.',
    attributes: [
      attribute('userName', 'string', { required: true, mutability: 'immutable', uniqueness: 'server' }),
      attribute('externalId', 'string', { caseExact: true, mutability: 'immutable', uniqueness: 'server' }),
      attribute('displayName', 'string'),
      attribute('active', 'boolean'),
      attribute('name', 'complex', { mutability: 'immutable', returned: 'never', subAttributes: ['givenName', 'familyName', 'formatted']
        .map(name => attribute(name, 'string', { mutability: 'immutable', returned: 'never' })) }),
      attribute('emails', 'complex', { multiValued: true, mutability: 'immutable', subAttributes: [
        attribute('value', 'string', { required: true, mutability: 'immutable' }),
        attribute('primary', 'boolean', { mutability: 'immutable' }),
        attribute('type', 'string', { mutability: 'immutable', returned: 'never' }),
      ] }),
    ],
    meta: { resourceType: 'Schema', location: `${baseUrl}${schemaPath}` },
  };
  const resources = new Map([
    ['/ServiceProviderConfig', serviceProvider], ['/ResourceTypes', listResponse([userType])], ['/ResourceTypes/User', userType],
    ['/Schemas', listResponse([userSchema])], [schemaPath, userSchema],
  ]);
  if (withGroups) {
    const groupSchemaPath = `/Schemas/${scimGroupSchema}`;
    const groupType = {
      schemas: [scimSchemas.resourceType], id: 'Group', name: 'Group', endpoint: '/Groups', schema: scimGroupSchema,
      description: 'Groups of users managed in the organization directory.', schemaExtensions: [],
      meta: { resourceType: 'ResourceType', location: `${baseUrl}/ResourceTypes/Group` },
    };
    const groupSchema = {
      schemas: [scimSchemas.schema], id: scimGroupSchema, name: 'Group', description: 'Groups of directly provisioned accounts.',
      attributes: [
        attribute('displayName', 'string', { required: true, uniqueness: 'server' }),
        attribute('externalId', 'string', { caseExact: true, uniqueness: 'server' }),
        attribute('members', 'complex', { multiValued: true, subAttributes: [
          attribute('value', 'string', { required: true, mutability: 'immutable' }),
          attribute('$ref', 'reference', { mutability: 'immutable', referenceTypes: ['User'] }),
          attribute('type', 'string', { mutability: 'immutable', canonicalValues: ['User'] }),
        ] }),
      ],
      meta: { resourceType: 'Schema', location: `${baseUrl}${groupSchemaPath}` },
    };
    resources.set('/ResourceTypes', listResponse([userType, groupType]));
    resources.set('/ResourceTypes/Group', groupType);
    resources.set('/Schemas', listResponse([userSchema, groupSchema]));
    resources.set(groupSchemaPath, groupSchema);
  }
  return resources;
}

function discoveryPath(path) {
  if (!path.startsWith('/Schemas/')) return path;
  try { return decodeURIComponent(path); } catch { return null; }
}

function requireUnprojected(url) {
  if (url.searchParams.size) throw new ScimError(400, 'invalidValue', 'This SCIM resource does not accept query parameters.');
}

function groupPrecondition(request, response) {
  const match = request.headersDistinct['if-match'];
  const none = request.headersDistinct['if-none-match'];
  const matchFailed = match && (match.length !== 1 || match[0].trim() !== '*');
  const noneFailed = none?.some(value => value.trim() === '*');
  if (!matchFailed && !noneFailed) return false;
  if (!matchFailed && request.method === 'GET') response.writeHead(304, { 'Cache-Control': 'no-store' }).end();
  else sendError(response, 412, 'The HTTP condition on this SCIM resource failed.');
  return true;
}

export function createScimHandler(options, { directory, groups, allowsOrigin, endSessions, publishGroupAccess }) {
  const scope = options && { id: options.id, organizationId: options.organizationId, oidcIssuer: options.oidcIssuer, enrollMembers: options.enrollMembers };
  const baseUrl = options ? `${options.origin}${basePath}` : null;
  const resources = options ? discovery(baseUrl, Boolean(groups)) : null;
  // Le fournisseur, lui, ne lit qu’un refus : sans cette ligne, les départs ne passeraient plus et rien ne le dirait. Une fois, puis une par jour.
  let told = -Infinity;
  function tellExpiry() {
    if (!options || Date.now() < options.expiresAt || Date.now() - told < 86_400_000) return;
    told = Date.now();
    console.error(`Canevif SCIM: the directory token expired on ${new Date(options.expiresAt).toISOString()}. Arrivals, departures and groups are no longer received. Give a new token: CANEVIF_SCIM_TOKEN_SHA256 and CANEVIF_SCIM_TOKEN_EXPIRES_AT, then restart.`); // hors traduction : journal, lu par l’exploitation
  }
  tellExpiry();

  return async (request, response, url) => {
    if (!options || !url.pathname.startsWith(`${basePath}/`)) return missing(response);
    try {
      if (!allowsOrigin(request)) return sendError(response, 403, 'Request origin refused.');
      tellExpiry();
      if (!authorized(request, options)) return unauthorized(response);
      const path = url.pathname.slice(basePath.length);
      const method = request.method;
      if (path === '/Users') {
        if (method === 'GET') {
          const query = scimUserQuery(url.searchParams);
          const { rows, totalResults } = directory.list(scope, query);
          return send(response, 200, listResponse(rows.map(row => scimUserResource(row, baseUrl)), totalResults, query.startIndex));
        }
        if (method !== 'POST') return methodNotAllowed(response, 'GET, POST');
        requireUnprojected(url);
        const body = await readBody(request);
        if (!authorized(request, options)) return unauthorized(response);
        const resource = scimUserResource(directory.create(scope, scimCreateUser(body)), baseUrl);
        return send(response, 201, resource, { Location: resource.meta.location });
      }

      const userId = path.startsWith('/Users/') && uuid(path.slice('/Users/'.length));
      if (userId) {
        if (method !== 'GET' && method !== 'PATCH') return methodNotAllowed(response, 'GET, PATCH');
        requireUnprojected(url);
        if (method === 'GET') return send(response, 200, scimUserResource(directory.read(scope, userId), baseUrl));
        const body = await readBody(request);
        if (!authorized(request, options)) return unauthorized(response);
        const { row, endedSessionHashes } = directory.patch(scope, userId, scimPatchUser(body));
        if (endedSessionHashes.length) await endSessions(endedSessionHashes);
        return send(response, 200, scimUserResource(row, baseUrl));
      }

      if (groups && path === '/Groups') {
        if (method === 'GET') {
          const query = scimGroupQuery(url.searchParams);
          if (groupPrecondition(request, response)) return;
          // The protocol lets a server return a shorter page; member lists make the longest ones.
          if (query.includeMembers) query.count = Math.min(query.count, groupsWithMembersPerPage);
          const { rows, totalResults } = groups.list(scope, query);
          return send(response, 200, listResponse(rows.map(row => scimGroupResource(row, baseUrl, query.includeMembers)), totalResults, query.startIndex));
        }
        if (method !== 'POST') return methodNotAllowed(response, 'GET, POST');
        requireUnprojected(url);
        const body = await readBody(request, groupBodyLimit);
        if (!authorized(request, options)) return unauthorized(response);
        if (groupPrecondition(request, response)) return;
        const resource = scimGroupResource(groups.create(scope, scimCreateGroup(body)), baseUrl);
        return send(response, 201, resource, { Location: resource.meta.location });
      }

      const groupId = groups && path.startsWith('/Groups/') && uuid(path.slice('/Groups/'.length));
      if (groupId) {
        if (method === 'GET') {
          if ([...url.searchParams.keys()].some(key => key.toLowerCase() !== 'excludedattributes')) requireUnprojected(url);
          const { includeMembers } = scimGroupQuery(url.searchParams);
          const row = groups.read(scope, groupId, includeMembers);
          if (groupPrecondition(request, response)) return;
          return send(response, 200, scimGroupResource(row, baseUrl, includeMembers));
        }
        if (method !== 'PATCH' && method !== 'DELETE') return methodNotAllowed(response, 'GET, PATCH, DELETE');
        requireUnprojected(url);
        if (method === 'DELETE') {
          if (request.headersDistinct['if-match'] || request.headersDistinct['if-none-match']) {
            groups.read(scope, groupId, false);
            if (groupPrecondition(request, response)) return;
          }
          groups.remove(scope, groupId, publishGroupAccess);
          return response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
        }
        const body = await readBody(request, groupBodyLimit);
        if (!authorized(request, options)) return unauthorized(response);
        if (request.headersDistinct['if-match'] || request.headersDistinct['if-none-match']) {
          groups.read(scope, groupId, false);
          if (groupPrecondition(request, response)) return;
        }
        return send(response, 200, scimGroupResource(groups.patch(scope, groupId, scimPatchGroup(body), publishGroupAccess), baseUrl));
      }

      const resource = resources.get(discoveryPath(path));
      if (!resource) return missing(response);
      if (method !== 'GET') return methodNotAllowed(response, 'GET');
      if (url.searchParams.has('filter')) return sendError(response, 403, 'Filtering is not available on this discovery resource.');
      return send(response, 200, resource);
    } catch (error) {
      if (response.destroyed || response.headersSent) return;
      if (error instanceof ScimError) return sendError(response, error.status, error.message, error.scimType);
      console.error('Canevif SCIM:', errorName(error)); // Sans cette ligne, rien ne dirait à l’exploitation qu’un départ n’est pas passé.
      return sendError(response, 500, 'The SCIM service could not process the request.');
    }
  };
}

import { sealedName } from './former-name.mjs';
import { phrase } from './phrase.mjs';
import { longestMaximumHours } from './organization-visitor-options.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { detachVideoAttachment, invalid, requireRecord, RequestError } from './validation.mjs';
import { networkBudget } from './networks.mjs';
import { visitorPassword } from './visitor-passwords.mjs';
import { createVisitorNoteHistory, visitorHistoryAuthorIndexes, visitorNoteHistorySchema } from './visitor-note-history.mjs';
import { hasRichTextLinks, projectEditableLabelFormat, richTextHighlights } from './board-rich-text.mjs';
import { joinHighlights } from './board-text-highlights.mjs';
import { carriedTagColors } from './board-tag-rules.mjs';
import { isVisitorBasicShape, isVisitorConnectorAnchor, isVisitorRemovableNote, isVisitorStickyTagTarget, isVisitorStickyShapeValue, visitorStickyShape, isVisitorStyledConnector,
  visitorFreeTextStyleHistoryType } from './visitor-note-operations.mjs';
import { visitorCommentInput, visitorCommentSchema } from './visitor-comments.mjs';
import { concealCovered } from './outline-covered-view.mjs';
import { isVisitorEditable, visitorEditHistoryType, visitorEditLimit, visitorEditOperationId } from './visitor-board-edits.mjs';
import { createVisitorLinkUsage } from './visitor-link-usage.mjs';

const cookieName = '__Host-canevif_visitor';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const protectedSessionPrefix = 'p1.';
const contributionSessionPrefix = 'c1.';
const organizationReadPrefix = 'o1.';
const organizationContributionPrefix = 'oc1.';
const versionPattern = /^[a-f0-9]{64}$/u;
const linkIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const embeddedImage = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/iu;
/** Une session dure au plus sept jours, même par un lien d’un an : une place abandonnée se libère. */
const longestSession = 7 * 24 * 60 * 60 * 1000;
const tooLong = maxHours => new RequestError(409, 'visitor_link_too_long',
  phrase('Ce lien visiteur peut durer {duration} au plus, à partir de sa création.', { duration: maxHours % 24 ? phrase('{maxHours} heures', { maxHours })
    : maxHours === 24 ? phrase('1 jour') : phrase('{days} jours', { days: maxHours / 24 }) }));
const oneHour = 60 * 60 * 1000;
const standardSessionLimit = 50;
const largeWorkshopSessionLimit = 120;
const sessionLimits = new Set([standardSessionLimit, largeWorkshopSessionLimit]);
const snapshotByteLimit = 16 * 1024 * 1024;
const maximumProjectionRevisions = 128;
const maximumProjectionJournalBytes = 256 * 1024;
const maximumProjectionPayloadBytes = 16 * 1024;
/** Une page récente suit aussi les créations, les suppressions et les styles : elle relit chaque objet touché au lieu de tout le tableau. */
const wideProjectionRevisions = 512;
const wideProjectionPayloadBytes = 48 * 1024;
const simpleProjectionTypes = new Set(['sticky', 'text', 'rect', 'ellipse']);
const snapshotProjectionVersion = 3;
const textFormatsFieldBytes = Buffer.byteLength(',"textFormats":[]');
const snapshotTooLarge = () => new RequestError(413, 'visitor_board_too_large', 'Ce tableau est trop volumineux pour la consultation par lien.');
const notAvailable = () => new RequestError(404, 'visitor_link_unavailable', 'Ce lien visiteur est indisponible.');
const accessUnavailable = () => new RequestError(401, 'visitor_access_unavailable', 'L’accès visiteur a expiré ou a été fermé.');
export const visitorPassphraseRequired = () => new RequestError(401, 'visitor_passphrase_required', 'Saisissez la phrase secrète de ce lien.');
const hash = (domain, data) => createHash('sha256').update(`${sealedName}:visitor:${domain}:`).update(data).digest('hex');
const contributionSessionHash = token => `${contributionSessionPrefix}${hash('contribution-session', token)}`;
const organizationSessionHash = (prefix, token) => `${prefix}${hash('organization-session-' + prefix, token)}`;
const freshToken = () => randomBytes(32).toString('base64url');
const isoDate = time => new Date(time).toISOString();

export const visitorSchema = `
  CREATE TABLE IF NOT EXISTS board_visitor_links (
    id TEXT PRIMARY KEY, board_id TEXT NOT NULL UNIQUE REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK (expires_at > created_at)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_visitor_links_expiry ON board_visitor_links(expires_at, id);
  CREATE INDEX IF NOT EXISTS board_visitor_links_owner ON board_visitor_links(owner_id);
  CREATE TABLE IF NOT EXISTS board_visitor_link_secrets (
    link_id TEXT PRIMARY KEY REFERENCES board_visitor_links(id) ON DELETE CASCADE,
    salt TEXT NOT NULL CHECK (length(salt) = 32 AND salt NOT GLOB '*[^0-9a-f]*'),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_contribution_links (
    link_id TEXT PRIMARY KEY REFERENCES board_visitor_links(id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_link_capacities (
    link_id TEXT PRIMARY KEY REFERENCES board_visitor_links(id) ON DELETE CASCADE,
    max_sessions INTEGER NOT NULL CHECK (max_sessions = ${largeWorkshopSessionLimit})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_sessions (
    token_hash TEXT PRIMARY KEY, link_id TEXT NOT NULL REFERENCES board_visitor_links(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_visitor_sessions_link ON board_visitor_sessions(link_id);
  CREATE TABLE IF NOT EXISTS board_visitor_contribution_authors (
    session_hash TEXT PRIMARY KEY REFERENCES board_visitor_sessions(token_hash) ON DELETE CASCADE,
    author_id TEXT NOT NULL UNIQUE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_operations (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
    author_id TEXT NOT NULL, operation_id TEXT NOT NULL, request_digest TEXT NOT NULL,
    object_id TEXT NOT NULL, created_revision INTEGER NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (board_id, revision), UNIQUE (board_id, author_id, operation_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS close_visitor_links_when_board_enters_organization
    AFTER INSERT ON organization_boards
    BEGIN
      DELETE FROM board_visitor_links WHERE board_id = NEW.board_id;
    END;
` + visitorNoteHistorySchema + visitorHistoryAuthorIndexes + visitorCommentSchema;

export function visitorLinkOrigin(env, secureCookies) {
  if (env.CANEVIF_VISITOR_LINKS !== '1') return null;
  const value = env.CANEVIF_PUBLIC_ORIGIN;
  let url;
  try { url = new URL(value); } catch {}
  if (!secureCookies || url?.protocol !== 'https:' || (value !== url.origin && value !== `${url.origin}/`)) {
    throw new Error('Visitor links require secure cookies and a canonical HTTPS public origin');
  }
  return url.origin;
}

/** Une durée en heures, ou une date. L’heure du serveur et le maximum s’appliquent à l’écriture. */
function linkEnd(durationHours, expiresAt) {
  const refused = () => invalid('Durée du lien visiteur invalide.');
  if ((durationHours === undefined) === (expiresAt === undefined)) throw refused();
  if (expiresAt === undefined) {
    if (!Number.isSafeInteger(durationHours) || durationHours < 1 || durationHours > longestMaximumHours) throw refused();
    return durationHours * oneHour;
  }
  const until = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
  if (!Number.isSafeInteger(until) || new Date(until).toISOString() !== expiresAt) throw refused();
  return { until };
}

export function visitorLinkIssue(input) {
  const { durationHours, expiresAt, passphrase, role = 'read', noteComments = false, maxSessions = standardSessionLimit } = requireRecord(input);
  if (Object.keys(input).some(key => !['durationHours', 'expiresAt', 'passphrase', 'role', 'noteComments', 'maxSessions'].includes(key))
    || (role !== 'read' && role !== 'contribute') || typeof noteComments !== 'boolean' || (noteComments && role !== 'contribute')) {
    throw invalid('Durée ou rôle du lien visiteur invalide.');
  }
  if (!sessionLimits.has(maxSessions)) throw invalid('Capacité du lien visiteur invalide.');
  return { end: linkEnd(durationHours, expiresAt), passphrase: passphrase === undefined ? null : visitorPassword(passphrase, { creating: true }),
    role, noteComments, maxSessions };
}

/** Durée comptée à partir de maintenant ; phrase remplacée, posée, ou retirée par `null` ; ou droit du lien, seul. */
export function visitorLinkChange(input) {
  const { durationHours, expiresAt, passphrase, ...rest } = requireRecord(input);
  const dated = durationHours !== undefined || expiresAt !== undefined;
  if (rest.role !== undefined) {
    const { role, noteComments = false, ...others } = rest;
    if (dated || passphrase !== undefined || Object.keys(others).length || (role !== 'read' && role !== 'contribute')
      || typeof noteComments !== 'boolean' || (noteComments && role !== 'contribute')) throw invalid('Réglage du lien visiteur invalide.');
    return { role, noteComments };
  }
  if (Object.keys(rest).length || dated === (passphrase !== undefined)) throw invalid('Réglage du lien visiteur invalide.');
  return { end: dated ? linkEnd(durationHours, expiresAt) : undefined,
    passphrase: typeof passphrase === 'string' ? visitorPassword(passphrase, { creating: true }) : passphrase };
}

export function visitorLinkRedemption(input) {
  const { token, passphrase } = requireRecord(input);
  if (Object.keys(input).some(key => !['token', 'passphrase'].includes(key)) || typeof token !== 'string' || !tokenPattern.test(token)) {
    throw notAvailable();
  }
  return { token, passphrase: passphrase === undefined ? null : visitorPassword(passphrase) };
}

/**
 * Demande seulement ce que ce lien exige aujourd’hui, sans ouvrir de visite : une visite fermée sait ainsi quoi proposer. En en-tête, pour qu’un
 * serveur antérieur y voie une entrée ordinaire plutôt qu’un lien inconnu.
 */
export const visitorLinkCheck = request => visitorCapability(request, 'x-canevif-visit-check');

export function visitorBoardVersion(url) {
  if ([...url.searchParams.keys()].some(name => name !== 'version')) throw invalid('Paramètre de consultation invalide.');
  const versions = url.searchParams.getAll('version');
  if (!versions.length) return null;
  if (versions.length !== 1 || !versionPattern.test(versions[0])) throw invalid('Version de consultation invalide.');
  return versions[0];
}

export function visitorLinkPin(request) {
  const pins = request.headersDistinct['x-canevif-visit'];
  if (!pins) return null;
  if (pins.length !== 1 || !linkIdPattern.test(pins[0])) throw accessUnavailable();
  return pins[0];
}

export function visitorScopePin(request) {
  const pins = request.headersDistinct['x-canevif-visit-scope'];
  return pins?.length === 1 && versionPattern.test(pins[0]) ? pins[0] : null;
}

function visitorCapability(request, name) {
  const values = request.headersDistinct[name];
  return values?.length === 1 && values[0] === '1';
}

export function visitorLinkCapacityCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-link-capacity');
}

export function visitorEditsCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-edits');
}

export function visitorWideProjectionCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-wide-projection');
}

export function visitorFreeTextCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-free-text');
}

export function visitorStickyTagsCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-tags');
}

export function visitorStickyShapeCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-shape');
}

export function visitorStickyShapeHistoryCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-shape-history');
}

export function visitorStickyStrokeWidthCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-stroke-width');
}

export function visitorStickyStrokeWidthHistoryCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-stroke-width-history');
}

export function visitorStickyStrokeCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-stroke');
}

export function visitorStickyStrokeHistoryCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-stroke-history');
}

export function visitorStickyTagsHistoryCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-sticky-tags-history');
}

export function visitorFreeTextStyleCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-free-text-style');
}

export function visitorBasicShapesCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-basic-shapes');
}

export function visitorShapeColorsCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-shape-colors');
}

export function visitorConnectorsCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-connectors');
}

export function visitorConnectorStylesCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-connector-styles');
}

export function visitorNoteRemovalCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-note-removal');
}

export function visitorPenCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-pen');
}

export function visitorRoundNotesCapability(request) {
  return visitorCapability(request, 'x-canevif-visitor-round-notes');
}

const contributionScope = sessionHash => hash('contribution-continuity', sessionHash);
/** Continuité d’une lecture en direct : aucune commande ne l’accepte, toutes exigent celle d’une contribution. */
const readingScope = sessionHash => hash('reading-continuity', sessionHash);
const liveScope = (session, sessionHash) => session.contribution ? contributionScope(sessionHash) : readingScope(sessionHash);

/** Une réponse déjà demandée vaut encore : même droit (`scope`), commentaires toujours ouverts (`comments`) ; sans eux, lire le tableau suffit. */
export const visitHolds = (state, { scope, comments }) => Boolean(state && (scope === undefined || state.scope === scope) && (!comments || state.comments));

/**
 * Chaque lien ouvert garde son témoin, `<nom>_<lien>` : un second lien ne ferme pas le premier. Le témoin sans lien répète celui de la
 * dernière visite ouverte ; une page qui ne dit pas son lien, ou un serveur antérieur, le lit.
 */
const keptVisits = 8;
const linkCookiePattern = new RegExp(`^${cookieName}_([a-f0-9-]{36})=(.*)$`, 'u');
const linkCookieName = linkId => `${cookieName}_${linkId}`;
const cookiesOf = request => request.headers.cookie?.split(';').map(part => part.trim()) ?? [];
function onlyCookie(cookies, name) {
  const scoped = cookies.filter(part => part.startsWith(`${name}=`));
  return scoped.length === 1 ? scoped[0].slice(name.length + 1) : null;
}

/** Le lien que nomme une demande : un en-tête, ou le sous-protocole d’une liaison en direct, où le navigateur n’ajoute pas d’en-tête. */
const visitProtocol = 'canevif-visit.';
function namedLink(request) {
  const { 'x-canevif-visit': pin, 'sec-websocket-protocol': protocol } = request.headers;
  const id = pin ?? (protocol?.startsWith(visitProtocol) ? protocol.slice(visitProtocol.length) : undefined);
  return id !== undefined && linkIdPattern.test(id) ? id : null;
}

export function visitorSessionHash(request, linkId = namedLink(request)) {
  const cookies = cookiesOf(request);
  return visitorTokenHash((linkId && onlyCookie(cookies, linkCookieName(linkId))) ?? onlyCookie(cookies, cookieName));
}

function visitorTokenHash(token) {
  if (!token) return null;
  const organizationPrefix = token.startsWith(organizationReadPrefix) ? organizationReadPrefix
    : token.startsWith(organizationContributionPrefix) ? organizationContributionPrefix : null;
  if (organizationPrefix) {
    const raw = token.slice(organizationPrefix.length);
    return tokenPattern.test(raw) ? organizationSessionHash(organizationPrefix, raw) : null;
  }
  if (token.startsWith(contributionSessionPrefix)) {
    const contributionToken = token.slice(contributionSessionPrefix.length);
    return tokenPattern.test(contributionToken) ? contributionSessionHash(contributionToken) : null;
  }
  if (token.startsWith(protectedSessionPrefix)) {
    const protectedToken = token.slice(protectedSessionPrefix.length);
    return tokenPattern.test(protectedToken) ? hash('protected-session', protectedToken) : null;
  }
  return tokenPattern.test(token) ? hash('session', token) : null;
}

export function visitorCookie(token, maxAgeSeconds, linkId) {
  return `${linkId ? linkCookieName(linkId) : cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAgeSeconds}`;
}

/**
 * Les témoins à écrire quand une visite du lien `linkId` s’ouvre avec `token`. `linkOf(session)` : le lien d’une visite enregistrée, même
 * suspendue : elle peut reprendre, et garde sa place.
 * La visite d’avant, connue du seul témoin sans lien, reçoit le sien. Les visites finies s’effacent, et au-delà de `keptVisits` les plus
 * anciennes : l’en-tête d’une demande a une taille limite. `left` : les visites encore ouvertes que le navigateur ne connaît plus.
 */
export function visitorEntryCookies(request, linkId, token, maxAgeSeconds, linkOf) {
  const cookies = cookiesOf(request);
  const kept = new Map();
  const answers = [visitorCookie(token, maxAgeSeconds), visitorCookie(token, maxAgeSeconds, linkId)];
  // Une demande forgée en porterait des centaines : on n’en examine jamais plus que deux fois ce qu’un navigateur garde.
  const found = new Map(cookies.map(part => linkCookiePattern.exec(part)).filter(Boolean).map(([, id, value]) => [id, value]));
  for (const [id, value] of [...found].slice(0, keptVisits * 2)) {
    if (id === linkId) continue;
    const session = visitorTokenHash(value);
    if (session && linkOf(session) === id) kept.set(id, session);
    else if (linkIdPattern.test(id)) answers.push(visitorCookie('', 0, id));
  }
  const last = onlyCookie(cookies, cookieName);
  const lastSession = visitorTokenHash(last);
  const lastLink = lastSession && linkOf(lastSession);
  if (lastLink && lastLink !== linkId && !kept.has(lastLink)) {
    kept.set(lastLink, lastSession);
    answers.push(visitorCookie(last, maxAgeSeconds, lastLink));
  }
  // Un serveur antérieur a pu ouvrir une autre visite de ce lien sans l’écrire dans son témoin : elle rend sa place.
  const left = lastLink === linkId && lastSession !== visitorTokenHash(token) ? [lastSession] : [];
  // Un navigateur envoie d’abord ses plus anciens témoins.
  for (const [id, session] of [...kept].slice(0, Math.max(0, kept.size - (keptVisits - 1)))) {
    left.push(session);
    answers.push(visitorCookie('', 0, id));
  }
  return { answers, left };
}

const entersToContribute = sessionHash => sessionHash.startsWith(contributionSessionPrefix) || sessionHash.startsWith(organizationContributionPrefix);

const rateLimited = seconds => Object.assign(new RequestError(429, 'rate_limited', 'Trop de requêtes. Réessayez dans une minute.'), { retryAfter: seconds });

/**
 * `limits` : celles de tous les pods (shared-limits.mjs), sous ce nom. `reads` : lectures par minute et par adresse. Une salle entière de visiteurs
 * partage la sienne et demande plus. `open` : la clé est l’adresse d’un inconnu ; elle se compte par réseau (networks.mjs), sans plafond commun
 * qu’un seul réseau remplirait pour tous. Seule la création de liens, faite par un compte, garde le sien.
 */
export function createVisitorRateLimits(limits, name, { reads = 400, open = false } = {}) {
  // Le plafond d’un lien dépasse celui d’un réseau large : aucun réseau ne ferme seul un lien à toute la salle.
  // `write` compte les gestes, `object` et `image` ce qu’ils contiennent.
  const most = { issue: 12, redeem: 120, check: 600, 'redeem-link': 6000, leave: 600, read: reads, names: 400, write: 1800, object: 12_000, image: 200, live: 120, voting: 6000 };
  const budgets = Object.fromEntries(Object.entries(most).map(([action, own]) => [action, [
    ...open && action !== 'issue' ? [networkBudget(limits, `${name}:${action}`, { most: own, wide: own * 12, window: 60_000, refuse: rateLimited })] : [
      limits.budget(`${name}:${action}`, { most: own, window: 60_000, refuse: rateLimited }),
      limits.budget(`${name}:${action}:all`, { most: own * 12, window: 60_000, refuse: rateLimited })],
  ]]));
  async function limit(action, key, count = 1) {
    const [own, all] = budgets[action];
    if (!all) return own.take(key, count);
    all.check(''); // Plafond commun atteint : une adresse de plus n’écrit plus rien.
    const waited = await own.take(key, count);
    return await all.take('', count) || waited; // Vrai s’il a fallu attendre la base.
  }
  /** Compte ce qui vient d’être fait, sans rien refuser : la suite attendra. */
  limit.charge = (action, key, count) => { const [own, all] = budgets[action]; own.charge(key, count); all?.charge('', count); };
  /** Refuse, sans attendre ni compter, si ce qui précède a dépassé le plafond. */
  limit.check = (action, key) => { const [own, all] = budgets[action]; own.check(key, { beyond: true }); all?.check('', { beyond: true }); };
  return limit;
}

function linkSummary(row) {
  return { id: row.id, createdAt: isoDate(row.created_at), expiresAt: isoDate(row.expires_at),
    ...(row.protected && { protected: true }), ...contributionRole(row), ...(row.noteComments && { noteComments: true }),
    ...(row.max_sessions === largeWorkshopSessionLimit && { maxSessions: largeWorkshopSessionLimit }) };
}

const contributionRole = row => row.contribution ? { role: 'contribute' } : {};

function linkDomain(contribution, protectedLink, organization = false) {
  const type = contribution ? 'contribution-link' : 'link';
  return `${organization ? 'organization-' : ''}${protectedLink ? 'protected-' : ''}${type}`;
}
/** Marque d’un lien dont le droit a changé depuis sa création. Une image antérieure ne la connaît pas et refuse le lien. */
const changedMark = contribution => contribution ? 'changed-contribute.' : 'changed-read.';
const linkHash = (token, contribution, protectedLink, organization, changed) =>
  `${changed ? changedMark(contribution) : ''}${hash(linkDomain(contribution, protectedLink, organization), token)}`;
/** Toutes les empreintes qu’une adresse peut avoir en base. */
const linkHashes = token => [false, true].flatMap(changed => [false, true].flatMap(organization => [false, true].flatMap(contribution =>
  [false, true].map(protectedLink => linkHash(token, contribution, protectedLink, organization, changed)))));

function portableObject(canonical) {
  const { cardAssigneeId, linkUrl, ...object } = detachVideoAttachment(canonical);
  if (object.type !== 'image' || typeof object.url !== 'string' || !embeddedImage.test(object.url)) delete object.url;
  return object;
}

function projectionCapabilities(options) {
  return [options?.freeText === true, options?.basicShapes === true, options?.shapeColors === true,
    options?.connectors === true, options?.connectorStyles === true, options?.noteRemoval === true, options?.pen === true,
    options?.roundNotes === true, options?.freeTextStyle === true, options?.stickyTagsHistory === true, options?.stickyTags === true, options?.stickyStrokeHistory === true, options?.stickyStroke === true, options?.stickyStrokeWidthHistory === true, options?.stickyStrokeWidth === true, options?.stickyShapeHistory === true, options?.stickyShape === true, options?.edits === true];
}

const passingRefusals = new Set(['visitor_board_full', 'presentation_outline_step_hidden', 'rate_limited']);

function touchedProjectionObjects(rows, after, through) {
  let count = 0;
  let bytes = 0;
  const touched = new Map();
  for (const row of rows) {
    if (row.revision !== after + ++count || row.revision > through || typeof row.payload !== 'string') return null;
    bytes += Buffer.byteLength(row.payload);
    if (bytes > maximumProjectionJournalBytes) return null;

    let operation;
    try { operation = JSON.parse(row.payload); }
    catch (error) { if (error instanceof SyntaxError) return null; throw error; }
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return null;
    const { id, kind, objectId, patch, visitorObjectType: writtenType, visitorHistoryVersion, visitorGesture, visitorHistoryAction, ...extra } = operation;
    const edited = writtenType === visitorEditHistoryType;
    // Le type réel de l’objet est contrôlé à la lecture ; ce repère ne dit que la commande employée.
    const visitorObjectType = edited ? undefined : writtenType;
    if (!edited && (visitorGesture !== undefined || visitorHistoryAction !== undefined)) return null;
    if (kind !== 'update' || typeof id !== 'string' || typeof objectId !== 'string'
      || (row.object_id !== null && row.object_id !== objectId) || Object.keys(extra).length || (visitorObjectType !== undefined && !simpleProjectionTypes.has(visitorObjectType))
      || (visitorHistoryVersion !== undefined && visitorHistoryVersion !== 13)
      || !patch || typeof patch !== 'object' || Array.isArray(patch)) return null;
    const keys = Object.keys(patch).sort().join(',');
    const editsText = keys === 'text' && typeof patch.text === 'string';
    const editsGeometry = (keys === 'x,y' || keys === 'h,w,x,y') && Object.values(patch).every(Number.isFinite);
    if (!editsText && !editsGeometry) return null;

    const previous = touched.get(objectId);
    if (previous?.type && visitorObjectType && previous.type !== visitorObjectType) return null;
    touched.set(objectId, { type: visitorObjectType ?? previous?.type, editsText: editsText || previous?.editsText });
  }
  return after + count === through ? touched : null;
}

/**
 * Objets à relire. Une opération n’écrit que l’objet qu’elle nomme : son contenu n’est pas repris, seule la ligne enregistrée fait foi.
 * Une étiquette peut faire paraître une couleur que le tableau ne montrait pas encore : la lecture complète s’en charge.
 */
function widelyTouchedObjects(rows, after, through) {
  let count = 0;
  let bytes = 0;
  const touched = new Set();
  for (const row of rows) {
    if (row.revision !== after + ++count || row.revision > through || typeof row.payload !== 'string') return null;
    bytes += Buffer.byteLength(row.payload);
    if (bytes > maximumProjectionJournalBytes) return null;
    let operation;
    try { operation = JSON.parse(row.payload); }
    catch (error) { if (error instanceof SyntaxError) return null; throw error; }
    const { kind, patch, object } = operation ?? {};
    const objectId = kind === 'create' ? object?.id : kind === 'update' || kind === 'delete' ? operation.objectId : undefined;
    if (typeof objectId !== 'string' || row.object_id !== null && row.object_id !== objectId
      || object?.tags?.length || patch && Object.hasOwn(patch, 'tags')) return null;
    touched.add(objectId);
  }
  return after + count === through ? touched : null;
}

/** Texte enregistré d’un objet, surlignage compris. */
function storedTextFormat({ text_format: rawFormat, text_highlight: rawHighlight }, text) {
  const savedFormat = rawFormat == null ? null : JSON.parse(rawFormat);
  return rawHighlight == null ? savedFormat : joinHighlights(savedFormat, JSON.parse(rawHighlight), text);
}

/** Ce qu’un invité peut faire du texte d’un post-it ou d’un texte ouvert à la contribution, ou `null`. */
function textAccess(object, row, storedFormat) {
  if (object.groupId || object.locked || row.facilitator_locked || row.linked) return null;
  return { id: object.id, createdRevision: row.created_revision, textEditable: storedFormat === null, richTextWritable: !hasRichTextLinks(storedFormat) };
}

function isSimpleProjectionObject(object, change) {
  if (!change || !simpleProjectionTypes.has(object.type) || (change.type && change.type !== object.type)
    || object.groupId || object.locked || object.linkUrl || object.url || object.attachmentId
    || object.cardAssigneeId || object.prototypeControl || object.prototypeTargetId || object.prototypeBranch
    || Object.hasOwn(object, 'mindMapParentId')) return false;
  return object.type === 'sticky' || object.type === 'text' || (!change.editsText && isVisitorBasicShape(object));
}

function readStickyGeometryReceipt(patch) {
  if (!isVisitorStickyShapeValue(patch)) throw new RequestError(409, 'visitor_history_unavailable', 'La géométrie confirmée du post-it est indisponible.');
  return patch;
}

const auditRole = contribution => contribution ? 'editor' : 'viewer';

/** Chaque lien emporte l’historique de ses visiteurs : par petites parts, le service passe entre deux. */
export const expiredLinkBatch = 10;

export function createVisitorLinks(db, { transaction, linkKey, requireOwner, accountActive, privateRound, breakoutActive = () => false, readBackground, readStartView, readTags = () => [],
  iterateObjects, objectBytes, projectionRevisions, projectionObjects, projectTextFormat, mutateNote, mutateNoteHistory, edits, requireReceiptTarget, organizationPolicy, allowsVisitors = () => true, requireCurrentSession,
  visitorComments, requireCommentTarget, recordEvent = () => {}, hidesObject = () => false, allowPen = () => false, hiddenTools = () => [], contributionEnabled = false, historyV13Available = () => false, historyV13StylesEnabled = false, readOutlineCovers = () => [], readCanvasBounds = () => null, readAvatars = () => 'animals', now = Date.now }) {
  // Pour une lecture de plusieurs visites dans un même instantané : la même question sur le tableau ou son propriétaire ne se pose qu’une fois.
  // Rien n’en reste après elle, et rien de ce qui est propre à une visite n’y entre.
  let known = null;
  const once = read => { const own = Symbol(); return (...args) => {
    if (!known) return read(...args);
    let answers = known.get(own);
    if (!answers) known.set(own, answers = new Map());
    const key = JSON.stringify(args);
    if (!answers.has(key)) answers.set(key, read(...args));
    return answers.get(key);
  }; };
  const readTogether = work => transaction(() => {
    known = new Map();
    try { return work(); } finally { known = null; }
  }, 'DEFERRED');
  [accountActive, privateRound, breakoutActive, readBackground, readStartView, readAvatars, readOutlineCovers, readCanvasBounds, allowPen, hiddenTools]
    = [accountActive, privateRound, breakoutActive, readBackground, readStartView, readAvatars, readOutlineCovers, readCanvasBounds, allowPen, hiddenTools].map(once);
  const activeBoard = `FROM board_visitor_links l JOIN boards b ON b.id = l.board_id AND b.owner_id = l.owner_id AND b.archived = 0
    LEFT JOIN organization_boards o ON o.board_id = b.id
    LEFT JOIN board_visitor_link_organizations g ON g.link_id = l.id`;
  const contributionJoin = 'LEFT JOIN board_visitor_contribution_links c ON c.link_id = l.id';
  const capacityJoin = 'LEFT JOIN board_visitor_link_capacities cap ON cap.link_id = l.id';
  const boardEligible = db.prepare('SELECT owner_id FROM boards WHERE id = ? AND archived = 0');
  const boardLink = db.prepare(`SELECT l.id, l.token_hash, l.created_at, l.expires_at, s.link_id IS NOT NULL AS protected,
    c.link_id IS NOT NULL AS contribution, cap.max_sessions
    FROM board_visitor_links l LEFT JOIN board_visitor_link_secrets s ON s.link_id = l.id ${contributionJoin} ${capacityJoin}
    WHERE l.board_id = ? AND l.expires_at > ?`);
  const byToken = db.prepare(`SELECT l.id, l.expires_at, l.token_hash, l.board_id, l.owner_id, s.salt, s.digest,
    o.organization_id, g.organization_id AS guard_organization_id, c.link_id IS NOT NULL AS contribution, cap.max_sessions ${activeBoard}
    LEFT JOIN board_visitor_link_secrets s ON s.link_id = l.id ${contributionJoin} ${capacityJoin}
    WHERE l.token_hash IN (${linkHashes('').map(() => '?').join(', ')}) AND l.expires_at > ?`);
  // Une visite n’ouvre que le tableau de son lien, le même tant que le lien existe.
  const guestSession = db.prepare(`SELECT /* board */ l.id AS link_id, l.token_hash, MIN(s.expires_at, l.expires_at) AS expires_at, b.id, b.name, b.revision, b.owner_id,
    o.organization_id, g.organization_id AS guard_organization_id, c.link_id IS NOT NULL AS contribution,
    cm.link_id IS NOT NULL AS note_comments ${activeBoard}
    JOIN board_visitor_sessions s ON s.link_id = l.id ${contributionJoin}
    LEFT JOIN board_visitor_comment_links cm ON cm.link_id = c.link_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND l.expires_at > ?`);
  const insertLink = db.prepare('INSERT INTO board_visitor_links (id, board_id, owner_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
  const insertSecret = db.prepare('INSERT INTO board_visitor_link_secrets (link_id, salt, digest) VALUES (?, ?, ?)');
  const insertContribution = db.prepare('INSERT INTO board_visitor_contribution_links (link_id) VALUES (?)');
  const insertCapacity = db.prepare('INSERT INTO board_visitor_link_capacities (link_id, max_sessions) VALUES (?, ?)');
  const insertSession = db.prepare('INSERT INTO board_visitor_sessions (token_hash, link_id, expires_at) VALUES (?, ?, ?)');
  const deleteContribution = db.prepare('DELETE FROM board_visitor_contribution_links WHERE link_id = ?');
  const setTokenHash = db.prepare('UPDATE board_visitor_links SET token_hash = ? WHERE id = ?');
  const setExpiry = db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?');
  const setSecret = db.prepare(`INSERT INTO board_visitor_link_secrets (link_id, salt, digest) VALUES (?, ?, ?)
    ON CONFLICT (link_id) DO UPDATE SET salt = excluded.salt, digest = excluded.digest`);
  const deleteLinkSessions = db.prepare('DELETE FROM board_visitor_sessions WHERE link_id = ?');
  const deleteExpiredSessions = db.prepare('DELETE FROM board_visitor_sessions WHERE link_id = ? AND expires_at <= ?');
  const deleteLink = db.prepare('DELETE FROM board_visitor_links WHERE board_id = ? AND id = ?');
  const deleteBoard = db.prepare('DELETE FROM board_visitor_links WHERE board_id = ?');
  const deleteOwner = db.prepare('DELETE FROM board_visitor_links WHERE owner_id = ?');
  const deleteSession = db.prepare('DELETE FROM board_visitor_sessions WHERE token_hash = ?');
  // Un lien prolongé survit aux visites de sa première durée : elles ne prennent plus de place.
  const sessionCount = db.prepare('SELECT count(*) AS total FROM board_visitor_sessions WHERE link_id = ? AND expires_at > ?');
  const deleteExpiredBoardLink = db.prepare('DELETE FROM board_visitor_links WHERE board_id = ? AND expires_at <= ?');
  const longSession = db.prepare('SELECT 1 FROM board_visitor_sessions WHERE expires_at > ? LIMIT 1');
  const sessionSeat = db.prepare('SELECT l.board_id FROM board_visitor_sessions s JOIN board_visitor_links l ON l.id = s.link_id WHERE s.token_hash = ?');
  const sessionLink = db.prepare('SELECT link_id, expires_at FROM board_visitor_sessions WHERE token_hash = ?');
  const extendSessions = db.prepare('UPDATE board_visitor_sessions SET expires_at = :end WHERE link_id = :link AND expires_at >= :former AND expires_at < :end');
  const shortenSessions = db.prepare('UPDATE board_visitor_sessions SET expires_at = :end WHERE expires_at > :end');
  const deleteExpiredLinks = db.prepare(`DELETE FROM board_visitor_links WHERE id IN (
    SELECT id FROM board_visitor_links WHERE expires_at <= ? ORDER BY expires_at, id LIMIT ${expiredLinkBatch})`);
  const readAuthor = db.prepare('SELECT author_id FROM board_visitor_contribution_authors WHERE session_hash = ?');
  const insertAuthor = db.prepare('INSERT /* board */ INTO board_visitor_contribution_authors (session_hash, author_id) VALUES (?, ?)');
  const readReceipt = db.prepare(`SELECT request_digest, object_id, created_revision, revision,
    json_extract(payload, '$.kind') AS kind, json_extract(payload, '$.visitorObjectType') AS object_type,
    json_extract(payload, '$.visitorShapeColor') AS shape_color, json_extract(payload, '$.visitorConnectorAnchors') AS connector_anchors,
    json_extract(payload, '$.visitorConnectorField') AS connector_field, json_extract(payload, '$.visitorNoteRemoval') AS note_removal,
    json_extract(payload, '$.visitorStickyAppearanceField') AS sticky_appearance_field,
    CASE WHEN json_extract(payload, '$.visitorStickyAppearanceField') = 'shape' THEN json_extract(payload, '$.patch') END AS patch
    FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? AND operation_id = ?`);
  const readEditReceipts = db.prepare(`SELECT operation_id, object_id, created_revision, revision FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? AND operation_id IN (SELECT value FROM json_each(?))`);
  const savepoint = db.prepare('SAVEPOINT visitor_edit_history');
  const rollbackSavepoint = db.prepare('ROLLBACK TO visitor_edit_history');
  const releaseSavepoint = db.prepare('RELEASE visitor_edit_history');
  const insertReceipt = db.prepare(`INSERT INTO board_visitor_operations
    (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const noteHistory = createVisitorNoteHistory(db, historyV13Available);
  const linkUsage = createVisitorLinkUsage(db);

  /** Têtes de pile après l’écriture : l’annulation est proposée sans attendre une nouvelle lecture. */
  function editHeads(boardId, author) {
    return { undo: noteHistory.head(boardId, author, 'undo')?.id ?? null, redo: noteHistory.head(boardId, author, 'redo')?.id ?? null };
  }

  function editReceipt(boardId, author, { id }, count = visitorEditLimit) {
    const ids = Array.from({ length: count }, (_, index) => visitorEditOperationId(id, index));
    const receipts = new Map(readEditReceipts.all(boardId, author, JSON.stringify(ids)).map(row => [row.operation_id, row]));
    const objects = [];
    let revision;
    for (let index = 0; ; index++) {
      const written = receipts.get(visitorEditOperationId(id, index));
      if (!written) return { operationId: id, revision, objects, history: editHeads(boardId, author), duplicate: true };
      objects.push([written.object_id, written.created_revision]);
      revision = written.revision;
    }
  }

  /** Ce qu’une ancienne commande ajoute au tableau, dans les termes de la commande générale. */
  const addedBy = request => request.kind === 'connect' ? { kind: 'create', object: request }
    : request.kind === 'rich-text' ? { kind: 'text', next: request, expected: null } : request;

  /** Demande d’annulation d’une contribution faite avec une ancienne commande, telle que son propre chemin l’attend. */
  function earlierHistoryRequest({ id, kind, targetOperationId }, head) {
    const common = { id, kind, targetOperationId };
    if (head.removeNote) return { ...common, removeNote: true };
    if (head.stickyAppearanceField) return { ...common, stickyAppearanceField: head.stickyAppearanceField };
    if (head.connectorField) return { ...common, objectType: 'connector', connectorField: head.connectorField };
    if (head.type === visitorFreeTextStyleHistoryType) return { ...common, objectType: 'text', freeTextStyle: true };
    return { ...common, ...(head.type !== 'sticky' && { objectType: head.type }), ...(head.color && { shapeColor: head.color }) };
  }

  function writeEdits(session, sessionHash, request) {
    const savedAuthor = readAuthor.get(sessionHash);
    const author = savedAuthor?.author_id ?? randomUUID();
    const digest = hash('note-operation', JSON.stringify(request));
    const previous = readReceipt.get(session.id, author, request.id);
    if (previous) {
      if (previous.request_digest !== digest) throw new RequestError(409, 'visitor_operation_conflict', 'Cet identifiant désigne déjà une autre opération.');
      return { receipt: editReceipt(session.id, author, request) };
    }
    const historyAction = request.kind === 'edit' ? null : request.kind;
    let written;
    let steps;
    if (historyAction) {
      const head = noteHistory.head(session.id, author, historyAction);
      if (!head || head.id !== request.targetOperationId) return { historyConflict: true };
      if (!head.gesture) return { earlier: earlierHistoryRequest(request, head), author, digest };
      steps = noteHistory.editSteps(session.id, author, historyAction, head.gesture);
      savepoint.run();
      try { written = edits.revert(session, request, steps); }
      catch (error) {
        // Un tableau plein peut se vider, une étape masquée se montrer et une limite de fréquence passer : le geste reste dans la pile.
        if (!(error instanceof RequestError) || passingRefusals.has(error.code)) throw error;
        // Le geste ne peut plus être repris en entier : rien n’est écrit et la pile avance.
        rollbackSavepoint.run();
        for (const step of steps) noteHistory.discard(session.id, author, step.originalRevision);
        return { historyConflict: true };
      } finally { releaseSavepoint.run(); }
    } else written = edits.apply(session, request, { appearance: historyV13StylesEnabled }).map(result => ({ written: result }));
    if (!savedAuthor) insertAuthor.run(sessionHash, author);
    const version = noteHistory.usesV13(session.id, author) ? { visitorHistoryVersion: 13 } : {};
    linkUsage.spend(session.link_id, written.reduce((bytes, { written: { operation } }) => bytes + Buffer.byteLength(JSON.stringify(operation)), 0));
    const commits = written.map(({ step, written: result }) => {
      const { operation, broadcast, objectId, createdRevision, revision, time, textFormat, objectType, returnedBackground, returnedStep } = result;
      const payload = { ...operation, visitorObjectType: visitorEditHistoryType, visitorGesture: request.id, ...version,
        ...(historyAction && { visitorHistoryAction: historyAction }) };
      insertReceipt.run(session.id, revision, author, operation.id, digest, objectId, createdRevision, JSON.stringify(payload), time);
      return { op: broadcast, revision, userId: author, objectType, ...(textFormat !== undefined && { textFormat }), ...(returnedBackground && { returnedBackground }), ...(returnedStep && { returnedStep }) };
    });
    noteHistory.recordEdits(session.id, author, historyAction, written.map(({ step, written: result }) => ({ step, result })));
    if (!historyAction) noteHistory.trimEdits(session.id, author);
    return { receipt: { ...editReceipt(session.id, author, request, written.length), duplicate: false }, commits, boardId: session.id };
  }

  function eligible(boardId, actorId, role = 'read') {
    if (role === 'contribute' && !contributionEnabled || !allowsVisitors(role) || boardEligible.get(boardId)?.owner_id !== actorId) return false;
    return !organizationPolicy.organizationOf(boardId) || Boolean(organizationPolicy.basis(boardId, actorId, role));
  }

  /** Ce qui ferme le lien d’un tableau d’organisation, pour la seule personne qui le possède. */
  function refusals(boardId, actorId) {
    if (boardEligible.get(boardId)?.owner_id !== actorId) return null;
    if (!organizationPolicy.organizationOf(boardId)) {
      const closed = role => !allowsVisitors(role) && { [role === 'read' ? 'links' : 'contribution']: 'application' };
      return allowsVisitors('contribute') ? null : { ...closed('read'), ...closed('contribute') };
    }
    const links = organizationPolicy.refusal(boardId, actorId, 'read');
    const contribution = organizationPolicy.refusal(boardId, actorId, 'contribute');
    return links || contribution ? { ...(links && { links }), ...(contribution && { contribution }) } : null;
  }

  function authorizeOwner(boardId, actorId, role, principal) {
    const board = requireOwner(boardId, actorId);
    if (board.owner_id !== actorId || (role === 'contribute' && !contributionEnabled) || !allowsVisitors(role)) throw notAvailable();
    if (!board.organization_id) return null;
    const guard = organizationPolicy.basis(boardId, actorId, role);
    if (!guard) throw notAvailable();
    const pins = principal?.accountPins;
    if (principal?.accountId !== actorId || pins?.length !== 1 || pins[0] !== actorId) {
      throw new RequestError(403, 'visitor_link_account_changed', 'Rouvrez le tableau avec le compte actif.');
    }
    requireCurrentSession(actorId, principal.sessionHash, now());
    return guard;
  }

  /** Prolongé, un lien garde son adresse : le maximum se compte alors depuis sa création, `since`. */
  function expiryOf(boardId, end, time, since = time) {
    const maxHours = organizationPolicy.maximumHours(boardId);
    const expiresAt = end.until ?? time + end;
    if (expiresAt <= time) throw invalid('Choisissez une date de fin à venir.');
    if (expiresAt > time + maxHours * oneHour) throw tooLong(maxHours);
    return Math.min(expiresAt, since + maxHours * oneHour);
  }

  function requireVacantLink(boardId, actorId, time, role, principal) {
    const guard = authorizeOwner(boardId, actorId, role, principal);
    if (boardLink.get(boardId, time)) throw new RequestError(409, 'visitor_link_exists', 'Ce tableau a déjà un lien visiteur actif.');
    return guard;
  }

  function authorizedLocation(row, linkId, boardId) {
    // Le plafond de l’installation vaut aussi pour un tableau personnel, et se relit à chaque usage.
    if (!allowsVisitors(row.contribution ? 'contribute' : 'read')) return false;
    if (!row.organization_id) return !row.guard_organization_id;
    return row.organization_id === row.guard_organization_id
      && organizationPolicy.authorized(linkId, boardId, row.owner_id, row.contribution ? 'contribute' : 'read');
  }

  /**
   * Le droit vient du lien, relu ici à chaque appel. Le témoin garde celui de l’entrée : il ne peut en différer
   * que si le propriétaire a changé le droit de ce lien.
   */
  function activeSession(sessionHash, linkPin, time) {
    const session = sessionHash ? guestSession.get(sessionHash, time, time) : null;
    const organization = sessionHash?.startsWith(organizationReadPrefix) || sessionHash?.startsWith(organizationContributionPrefix);
    const contribution = Boolean(session?.contribution);
    if (!session || (contribution !== entersToContribute(sessionHash) && !session.token_hash.startsWith(changedMark(contribution)))
      || (contribution && !contributionEnabled)
      || (linkPin !== null && session.link_id !== linkPin) || (contribution && !accountActive(session.owner_id))
      || Boolean(session.organization_id) !== organization || !authorizedLocation(session, session.link_id, session.id)) return null;
    return session;
  }

  function authorizedSession(sessionHash, linkPin, time) {
    const session = activeSession(sessionHash, linkPin, time);
    if (!session) throw accessUnavailable();
    return session;
  }

  function writableSession(sessionHash, linkPin, scopePin) {
    if (linkPin === null) throw accessUnavailable();
    const session = authorizedSession(sessionHash, linkPin, now());
    if (!session.contribution && !accountActive(session.owner_id)) throw accessUnavailable();
    if (!session.contribution) throw new RequestError(403, 'visitor_read_only', 'Ce lien ouvre le tableau en lecture seule.');
    if (scopePin !== contributionScope(sessionHash)) throw accessUnavailable();
    if (privateRound(session.id)) {
      throw new RequestError(409, 'visitor_private_workshop', 'La contribution par lien reprend à la fin de l’atelier privé.');
    }
    return session;
  }

  /** Cette visite peut commenter, quel que soit l’objet. */
  function requireCommenting(session) {
    if (!session.contribution || !session.note_comments) throw new RequestError(403, 'visitor_comments_unavailable', 'Ce lien ne donne pas accès aux commentaires visiteurs.');
  }
  function authorizeComments(sessionHash, linkId, scope, { objectId, createdRevision }, time) {
    if (!linkId || !scope || scope !== contributionScope(sessionHash ?? '')) throw accessUnavailable();
    const session = authorizedSession(sessionHash, linkId, time);
    requireCommenting(session);
    if (privateRound(session.id)) {
      throw new RequestError(409, 'visitor_private_workshop', 'La contribution par lien reprend à la fin de l’atelier privé.');
    }
    if (!Number.isSafeInteger(createdRevision)) throw invalid('Incarnation de commentaire invalide.');
    requireCommentTarget(session.id, objectId, createdRevision);
    return { boardId: session.id, linkId, objectId, createdRevision };
  }

  // Un lien créé sans phrase peut en recevoir une ensuite. L’inverse reste fermé : un lien protégé sans sa phrase n’ouvre rien.
  const matchingLink = (row, token, isProtected, organization) => (isProtected ? [true, false] : [false])
    .flatMap(bornProtected => [false, true].map(changed => ({ bornProtected, changed })))
    .find(({ bornProtected, changed }) => row.token_hash === linkHash(token, row.contribution, bornProtected, organization, changed));
  const matchesLink = (...link) => matchingLink(...link) !== undefined;

  function linkForToken(token, time) {
    const row = byToken.get(...linkHashes(token), time);
    if (!row || (row.contribution && !contributionEnabled) || !matchesLink(row, token, row.salt, row.organization_id)
      || !authorizedLocation(row, row.id, row.board_id)) throw notAvailable();
    return row;
  }

  /** Tout ce que montre un tableau en dehors de ses gestes et de la pile de chacun (snapshotContext) : lu une fois pour tous ses visiteurs. */
  function boardSettingsOf({ id, name }) {
    return JSON.stringify([name, readBackground(id), readStartView(id), readAvatars(id), readOutlineCovers(id), hiddenTools(id), allowPen(id),
      breakoutActive(id), historyV13Available(), readCanvasBounds(id)]);
  }
  function snapshotContext(session, sessionHash, supportsFreeText, supportsBasicShapes, supportsShapeColors, supportsConnectors,
    supportsConnectorStyles, supportsNoteRemoval, supportsPen, supportsRoundNotes, supportsFreeTextStyle, supportsStickyTagsHistory, supportsStickyTagsWrite, supportsStickyStrokeHistory, supportsStickyStrokeWrite, supportsStickyStrokeWidthHistory, supportsStickyStrokeWidthWrite, supportsStickyShapeHistory, supportsStickyShapeWrite, supportsEdits = false) {
    const { id, name, revision, link_id: linkId, expires_at: expiry } = session;
    const background = readBackground(id);
    const startView = readStartView(id);
    // Le thème d’origine ne s’écrit pas : l’état d’un tableau qui n’en a pas choisi reste celui des versions précédentes.
    const avatars = session.contribution ? readAvatars(id) : 'animals';
    const themed = avatars !== 'animals' && { avatars };
    const outlineCovers = readOutlineCovers(id);
    const history = session.contribution
      ? noteHistory.state(id, readAuthor.get(sessionHash)?.author_id ?? null, supportsFreeText, supportsBasicShapes,
        supportsShapeColors, supportsConnectors, supportsConnectors && supportsConnectorStyles, supportsNoteRemoval, supportsPen,
        supportsFreeTextStyle && !breakoutActive(id), supportsStickyTagsHistory && !breakoutActive(id) && historyV13Available(),
        supportsStickyStrokeHistory && !breakoutActive(id) && historyV13Available(),
        supportsStickyStrokeWidthHistory && !breakoutActive(id) && historyV13Available(),
        supportsStickyShapeHistory && !breakoutActive(id) && historyV13Available(), supportsEdits) : null;
    const writable = history ? !privateRound(id) : false;
    const stickyTags = Boolean(historyV13StylesEnabled && history?.stickyTags && supportsStickyTagsWrite);
    const stickyStroke = Boolean(historyV13StylesEnabled && history?.stickyStroke && supportsStickyStrokeWrite);
    const stickyStrokeWidth = Boolean(historyV13StylesEnabled && history?.stickyStrokeWidth && supportsStickyStrokeWidthWrite);
    const stickyShape = Boolean(historyV13StylesEnabled && history?.stickyShape && supportsStickyShapeWrite);
    const hidden = history ? hiddenTools(id) : [];
    const contribution = history ? { writable, noteColor: true, noteResize: true, noteTextStyle: true, noteRichText: true,
      ...(hidden.length && { hiddenTools: hidden }),
      ...(stickyTags && { stickyTags: true }), ...(stickyStroke && { stickyStroke: true }), ...(stickyStrokeWidth && { stickyStrokeWidth: true }), ...(stickyShape && { stickyShape: true }),
      ...(supportsRoundNotes && { roundNotes: true }), ...(supportsEdits && { drawingChoices: true, handRoutes: true, areaGrids: true, scaleBatches: true }),
      ...(writable && session.note_comments && { noteComments: true }),
      history: history.heads } : null;
    const freeText = history?.text ? { objects: [], history: history.text } : null;
    const freeTextStyle = history?.textStyle ? { history: history.textStyle } : null;
    const basicShapes = history?.shapes ? { objects: [], history: history.shapes } : null;
    const shapeColors = history?.colors ? { history: history.colors } : null;
    const connectors = history?.connectors ? { history: history.connectors } : null;
    const connectorStyles = history?.connectorStyles ? { objects: [], history: history.connectorStyles } : null;
    const noteRemoval = history?.noteRemoval ? { history: history.noteRemoval } : null;
    const pen = history?.pen ? { writable: writable && allowPen(id), history: history.pen } : null;
    const stickyTagsHistory = history?.stickyTags ? { history: history.stickyTags } : null;
    const stickyStrokeHistory = history?.stickyStroke ? { history: history.stickyStroke } : null;
    const stickyStrokeWidthHistory = history?.stickyStrokeWidth ? { history: history.stickyStrokeWidth } : null;
    const stickyShapeHistory = history?.stickyShape ? { history: history.stickyShape } : null;
    const canvasBounds = history?.edits ? readCanvasBounds(id) : null;
    const boardEdits = history?.edits ? { writable, appearance: historyV13StylesEnabled, ...(canvasBounds && { canvasBounds }), objects: [], history: history.edits } : null;
    const scope = liveScope(session, sessionHash);
    const version = hash('snapshot', JSON.stringify([snapshotProjectionVersion, linkId, id, name, revision, background, startView,
      ...(themed ? [['avatars', avatars]] : []),
      ...(outlineCovers.length ? [['outlineCovers', outlineCovers]] : []),
      ...(contribution ? [scope, contribution] : []), ...(freeText ? [freeText.history] : []),
      ...(freeTextStyle ? [['freeTextStyle', freeTextStyle.history]] : []),
      ...(basicShapes ? [['basicShapes', basicShapes.history]] : []), ...(shapeColors ? [['shapeColors', shapeColors.history]] : []),
      ...(connectors ? [['connectors', connectors.history]] : []),
      ...(connectorStyles ? [['connectorStyles', connectorStyles.history]] : []), ...(noteRemoval ? [['noteRemoval', noteRemoval.history]] : []),
      ...(pen ? [['pen', pen]] : []), ...(stickyTagsHistory ? [['stickyTagsHistory', stickyTagsHistory.history]] : []),
      ...(stickyStrokeHistory ? [['stickyStrokeHistory', stickyStrokeHistory.history]] : []),
      ...(stickyStrokeWidthHistory ? [['stickyStrokeWidthHistory', stickyStrokeWidthHistory.history]] : []),
      ...(stickyShapeHistory ? [['stickyShapeHistory', stickyShapeHistory.history]] : []),
      ...(boardEdits ? [['edits', boardEdits]] : [])]));
    const visit = { linkId, version, expiresAt: isoDate(expiry), ...contributionRole(session) };
    return { visit, board: { id, name, background, ...themed }, startView, outlineCovers, revision, scope, contribution, freeText, freeTextStyle, basicShapes, shapeColors,
      connectors, connectorStyles, noteRemoval, pen, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, boardEdits };
  }

  function projectionBasis(context, budget) {
    const { board, visit, startView, outlineCovers, revision, scope, contribution, freeText, freeTextStyle, basicShapes, shapeColors, connectors, connectorStyles, noteRemoval, pen, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, boardEdits } = context;
    const { history, ...permissions } = contribution ?? {};
    const metadataVersion = hash('projection-metadata', JSON.stringify([snapshotProjectionVersion, board, startView, visit.linkId,
      ...(outlineCovers.length ? [['outlineCovers', outlineCovers]] : []),
      visit.expiresAt, permissions, Boolean(freeText), Boolean(basicShapes), Boolean(shapeColors), ...(freeTextStyle ? ['freeTextStyle'] : []), ...(connectors ? [true] : []),
      ...(connectorStyles ? ['connectorStyles'] : []), ...(noteRemoval ? ['noteRemoval'] : []), ...(pen ? [['pen', pen.writable]] : []), ...(stickyTagsHistory ? ['stickyTagsHistory'] : []),
      ...(stickyStrokeHistory ? ['stickyStrokeHistory'] : []),
      ...(stickyStrokeWidthHistory ? ['stickyStrokeWidthHistory'] : []),
      ...(stickyShapeHistory ? ['stickyShapeHistory'] : []),
      ...(boardEdits ? [['edits', boardEdits.writable, boardEdits.appearance, ...(boardEdits.canvasBounds ? [boardEdits.canvasBounds] : [])]] : [])]));
    return { boardId: board.id, scope, revision, version: visit.version, metadataVersion, budget, writable: Boolean(contribution?.writable) };
  }

  /** Une page de visite ouverte avant le surlignage refuserait un format qui en porte : il voyage à côté. */
  function shownTextFormat(object, storedFormat) {
    const shown = storedFormat === null ? null : projectTextFormat(object, storedFormat);
    const marks = richTextHighlights(shown);
    return { marks, format: marks.length ? projectEditableLabelFormat(shown) : shown };
  }

  /** Les objets touchés depuis la dernière révision reçue, tels que la lecture complète les donnerait. `null` : il faut cette lecture. */
  const wideProjection = (boardId, basis, revision, boardEdits, budgetLeft) => {
    // Ce que lisent les visites de mêmes droits, au même instant, depuis la même révision. La pile et les droits de chacun n’y sont pas.
    const wide = sharedProjection(boardId, basis.revision, revision, Boolean(boardEdits), Boolean(boardEdits?.writable));
    return !wide || wide.bytes > budgetLeft ? null : wide;
  };
  const sharedProjection = once((boardId, from, revision, edits, writable) => {
    const touched = widelyTouchedObjects(projectionRevisions(boardId, from, revision, wideProjectionRevisions + 1), from, revision);
    if (!touched) return null;
    const missing = new Set(touched);
    const projection = { objects: [], created: [], textFormats: [], textHighlights: [], ...(edits && { notes: [], editable: [], linkedTexts: [] }) };
    const rows = [];
    let bytes = 0;
    for (const row of projectionObjects(boardId, [...touched], wideProjectionPayloadBytes)) {
      if (row.payload === null) return null;
      bytes += Buffer.byteLength(row.payload) + Buffer.byteLength(row.text_format ?? '') + Buffer.byteLength(row.text_highlight ?? '');
      if (bytes > wideProjectionPayloadBytes) return null;
      missing.delete(row.id);
      rows.push(row);
    }
    // Le même ordre que la lecture complète : ce qui vient d’être créé se range à la fin.
    rows.sort((left, right) => left.created_revision - right.created_revision || (left.id < right.id ? -1 : 1));
    for (const row of rows) {
      const canonical = JSON.parse(row.payload);
      const object = portableObject(canonical);
      const storedFormat = storedTextFormat(row, canonical.text);
      projection.objects.push(object);
      if (row.created_revision > from) projection.created.push(row.id);
      if (writable && !row.facilitator_locked && !row.linked && isVisitorEditable(canonical)) {
        projection.editable.push([row.id, row.created_revision]);
        if (hasRichTextLinks(storedFormat)) projection.linkedTexts.push(row.id);
      }
      const access = edits && object.type === 'sticky' ? textAccess(object, row, storedFormat) : null;
      if (access) projection.notes.push(access);
      const { marks, format } = shownTextFormat(object, storedFormat);
      if (marks.length) projection.textHighlights.push({ objectId: row.id, marks });
      if (format) projection.textFormats.push({ objectId: row.id, format });
    }
    projection.removed = [...missing];
    bytes = Buffer.byteLength(JSON.stringify(projection));
    return bytes > wideProjectionPayloadBytes ? null : { bytes, projection };
  });

  function readSnapshot(sessionHash, cachedVersion, linkPin, capabilities, withProjectionBasis = false) {
    return transaction(() => {
      const session = authorizedSession(sessionHash, linkPin, now());
      const context = snapshotContext(session, sessionHash, ...capabilities);
      const { visit, board, startView, outlineCovers, revision, contribution, freeText, freeTextStyle, basicShapes, shapeColors, connectors, connectorStyles, noteRemoval, pen, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, boardEdits } = context;
      if (visit.version === cachedVersion) return { unchanged: true, ...visit };

      let bytes = 0;
      function countBytes(value) {
        bytes += value;
        if (bytes > snapshotByteLimit) throw snapshotTooLarge();
      }
      // Un tableau trop lourd se refuse sans le lire : chaque visiteur redemande tant qu’il reste ouvert.
      if (objectBytes(board.id) > snapshotByteLimit) throw snapshotTooLarge();
      const objects = [];
      const notes = [];
      const textFormats = [];
      const textHighlights = [];
      const styleAnchors = connectorStyles && new Set();
      const styleCandidates = connectorStyles && [];
      const removalReferences = noteRemoval && new Set();
      if (freeText) countBytes(Buffer.byteLength(JSON.stringify({ freeText })));
      if (freeTextStyle) countBytes(Buffer.byteLength(JSON.stringify({ freeTextStyle })));
      if (basicShapes) countBytes(Buffer.byteLength(JSON.stringify({ basicShapes })));
      if (shapeColors) countBytes(Buffer.byteLength(JSON.stringify({ shapeColors })));
      if (connectors) countBytes(Buffer.byteLength(JSON.stringify({ connectors })));
      if (connectorStyles) countBytes(Buffer.byteLength(JSON.stringify({ connectorStyles })));
      if (noteRemoval) countBytes(Buffer.byteLength(JSON.stringify({ noteRemoval })));
      if (pen) countBytes(Buffer.byteLength(JSON.stringify({ pen })));
      if (stickyTagsHistory) countBytes(Buffer.byteLength(JSON.stringify({ stickyTagsHistory })));
      if (stickyStrokeHistory) countBytes(Buffer.byteLength(JSON.stringify({ stickyStrokeHistory })));
      if (stickyStrokeWidthHistory) countBytes(Buffer.byteLength(JSON.stringify({ stickyStrokeWidthHistory })));
      if (stickyShapeHistory) countBytes(Buffer.byteLength(JSON.stringify({ stickyShapeHistory })));
      if (boardEdits) countBytes(Buffer.byteLength(JSON.stringify({ boardEdits })));
      for (const row of iterateObjects(board.id, Boolean(contribution))) {
        const { payload } = row;
        countBytes(Buffer.byteLength(payload));
        const canonical = JSON.parse(payload);
        const object = portableObject(canonical);
        const storedFormat = storedTextFormat(row, canonical.text);
        objects.push(object);
        if (removalReferences) {
          if (object.fromId) removalReferences.add(object.fromId);
          if (object.toId) removalReferences.add(object.toId);
          if (object.prototypeTargetId) removalReferences.add(object.prototypeTargetId);
          for (const id of canonical.gridArea?.noteIds ?? []) removalReferences.add(id);
          const branch = object.prototypeBranch;
          if (branch) {
            for (const id of [branch.checkboxId, branch.andCheckboxId, branch.checkedTargetId, branch.uncheckedTargetId]) {
              if (id) removalReferences.add(id);
            }
          }
        }
        const available = !row.facilitator_locked && !row.linked;
        if (boardEdits?.writable && available && isVisitorEditable(canonical)) {
          countBytes(Buffer.byteLength(object.id) + 24);
          boardEdits.objects.push([object.id, row.created_revision]);
          // L’adresse reste cachée ; la page sait seulement que ce texte ne peut pas être réécrit.
          if (hasRichTextLinks(storedFormat)) {
            countBytes(Buffer.byteLength(object.id) + 18);
            (boardEdits.linkedTexts ??= []).push(object.id);
          }
        }
        const connectorAnchor = Boolean(connectors && contribution.writable && available && isVisitorConnectorAnchor(canonical));
        if (styleAnchors && connectorAnchor && (object.type === 'sticky' || basicShapes)) styleAnchors.add(object.id);
        if (styleCandidates && contribution.writable && available && isVisitorStyledConnector(canonical)) {
          styleCandidates.push({ id: object.id, createdRevision: row.created_revision, from: canonical.fromId, to: canonical.toId });
        }
        const permissions = object.type === 'sticky' ? notes : object.type === 'text' ? freeText?.objects : null;
        const noteAccess = contribution && permissions ? textAccess(object, row, storedFormat) : null;
        if (noteAccess) {
          const removable = noteRemoval && contribution.writable && noteAccess.richTextWritable && isVisitorRemovableNote(canonical);
          const tagsWritable = contribution.stickyTags && contribution.writable && isVisitorStickyTagTarget(canonical);
          const strokeWritable = contribution.stickyStroke && contribution.writable && isVisitorStickyTagTarget(canonical);
          const strokeWidthWritable = contribution.stickyStrokeWidth && contribution.writable && isVisitorStickyTagTarget(canonical);
          const shapeWritable = contribution.stickyShape && contribution.writable && isVisitorStickyTagTarget(canonical)
            && isVisitorStickyShapeValue(visitorStickyShape(canonical));
          const access = { ...noteAccess, ...(connectorAnchor && { connectorAnchor: true }), ...(removable && { removable: true }),
            ...(tagsWritable && { tagsWritable: true }), ...(strokeWritable && { strokeWritable: true }), ...(strokeWidthWritable && { strokeWidthWritable: true }), ...(shapeWritable && { shapeWritable: true }) };
          countBytes(Buffer.byteLength(JSON.stringify(access)) + 1);
          permissions.push(access);
        }
        if (basicShapes && !row.facilitator_locked && !row.linked && isVisitorBasicShape(canonical)) {
          const access = { id: object.id, type: object.type, createdRevision: row.created_revision,
            ...(connectorAnchor && { connectorAnchor: true }) };
          countBytes(Buffer.byteLength(JSON.stringify(access)) + 1);
          basicShapes.objects.push(access);
        }
        const { marks, format } = shownTextFormat(object, storedFormat);
        if (marks.length) {
          const entry = { objectId: object.id, marks };
          countBytes(Buffer.byteLength(JSON.stringify(entry)) + (textHighlights.length ? 1 : 20));
          textHighlights.push(entry);
        }
        if (format) {
          const entry = { objectId: object.id, format };
          countBytes(Buffer.byteLength(JSON.stringify(entry)) + (textFormats.length ? 1 : textFormatsFieldBytes));
          textFormats.push(entry);
        }
      }
      if (connectorStyles) {
        for (const { id, createdRevision, from, to } of styleCandidates) {
          if (!styleAnchors.has(from) || !styleAnchors.has(to)) continue;
          const permission = { id, createdRevision };
          countBytes(Buffer.byteLength(JSON.stringify(permission)) + 1);
          connectorStyles.objects.push(permission);
        }
      }
      if (removalReferences?.size) {
        for (const permission of notes) if (removalReferences.has(permission.id)) delete permission.removable;
      }
      // Un contributeur garde le tableau complet et son rideau, comme un membre ; un simple lecteur ne reçoit pas ce qui est masqué.
      const shown = contribution ? { objects, hidden: new Set() } : concealCovered(objects, outlineCovers);
      const formats = textFormats.filter(({ objectId }) => !shown.hidden.has(objectId));
      const highlights = textHighlights.filter(({ objectId }) => !shown.hidden.has(objectId));
      const tagColors = carriedTagColors(readTags(board.id), shown.objects);
      if (tagColors.length) countBytes(Buffer.byteLength(JSON.stringify({ tagColors })));
      const snapshot = { ...visit, board, startView, revision, objects: shown.objects,
        ...(contribution && outlineCovers.length > 0 && { outlineCovers }),
        ...(formats.length > 0 && { textFormats: formats }), ...(highlights.length > 0 && { textHighlights: highlights }), ...(tagColors.length > 0 && { tagColors }),
        ...(contribution && { contribution: { ...contribution, notes, ...(freeText && { freeText }), ...(freeTextStyle && { freeTextStyle }), ...(basicShapes && { basicShapes }),
          ...(shapeColors && { shapeColors }), ...(connectors && { connectors }), ...(connectorStyles && { connectorStyles }),
          ...(noteRemoval && { noteRemoval }), ...(pen && { pen }), ...(stickyTagsHistory && { stickyTagsHistory }), ...(stickyStrokeHistory && { stickyStrokeHistory }), ...(stickyStrokeWidthHistory && { stickyStrokeWidthHistory }), ...(stickyShapeHistory && { stickyShapeHistory }),
          ...(boardEdits && { edits: boardEdits }) } }) };
      return withProjectionBasis ? { snapshot, basis: projectionBasis(context, bytes) } : snapshot;
    }, 'DEFERRED');
  }

  function ownedLink(boardId, actorId, linkId, principal) {
    authorizeOwner(boardId, actorId, 'read', principal);
    const row = boardLink.get(boardId, now());
    if (row?.id !== linkId) throw new RequestError(409, 'visitor_link_changed', 'Ce lien a changé entre-temps. Actualisez le lien visiteur.');
    if (row.contribution) authorizeOwner(boardId, actorId, 'contribute', principal);
    return row;
  }

  return {
    eligible,
    refusals,
    current(boardId, actorId, principal) {
      return transaction(() => {
        authorizeOwner(boardId, actorId, 'read', principal);
        const row = boardLink.get(boardId, now());
        return row ? linkSummary({ ...row, noteComments: row.contribution && visitorComments.permitted(row.id) }) : null;
      }, 'DEFERRED');
    },
    /** L’adresse du lien en service, pour son propriétaire seul. Rien si elle ne se recalcule plus, ou si le lien ne sert plus. */
    recall(boardId, actorId, linkId, principal) {
      return transaction(() => {
        const guard = authorizeOwner(boardId, actorId, 'read', principal);
        const row = boardLink.get(boardId, now());
        if (row?.id !== linkId || row.contribution && !eligible(boardId, actorId, 'contribute')) return null;
        return linkKey.recall(row.id, token => matchesLink(row, token, row.protected, guard));
      }, 'DEFERRED');
    },
    prepareIssue(boardId, actorId, role = 'read', principal) {
      return transaction(() => requireVacantLink(boardId, actorId, now(), role, principal)?.stamp ?? null, 'DEFERRED');
    },
    /** Durée la plus longue offerte à ce tableau, en heures. */
    maximumHours: boardId => organizationPolicy.maximumHours(boardId),
    create(boardId, actorId, end, secret = null, role = 'read',
      { principal, expectedBasis, noteComments = false, maxSessions = standardSessionLimit } = {}) {
      if (typeof noteComments !== 'boolean' || (noteComments && role !== 'contribute')) throw invalid('Option de commentaire invalide.');
      if (!sessionLimits.has(maxSessions)) throw invalid('Capacité du lien visiteur invalide.');
      return transaction(() => {
        const time = now();
        const guard = requireVacantLink(boardId, actorId, time, role, principal);
        if (expectedBasis !== undefined && expectedBasis !== (guard?.stamp ?? null)) throw notAvailable();
        deleteExpiredBoardLink.run(boardId, time);
        const id = randomUUID();
        const token = linkKey.issue(id);
        const contribution = role === 'contribute';
        const link = { id, created_at: time, expires_at: expiryOf(boardId, end, time),
          protected: Boolean(secret), contribution, noteComments, max_sessions: maxSessions };
        insertLink.run(link.id, boardId, actorId, hash(linkDomain(contribution, secret, Boolean(guard)), token), time, link.expires_at);
        if (secret) insertSecret.run(link.id, secret.salt, secret.digest);
        if (contribution) insertContribution.run(link.id);
        if (maxSessions === largeWorkshopSessionLimit) insertCapacity.run(link.id, maxSessions);
        if (noteComments) visitorComments.permit(link.id);
        if (guard) organizationPolicy.bind(link.id, guard);
        // L’identifiant suit le lien dans le journal ; il ne permet pas de retrouver son adresse.
        recordEvent(boardId, 'board.visitor_link.created', actorId, { subjectId: link.id, role: auditRole(contribution) });
        return { link: linkSummary(link), token };
      });
    },
    requireLink(boardId, actorId, linkId, principal) { transaction(() => ownedLink(boardId, actorId, linkId, principal), 'DEFERRED'); },
    /** Même adresse, nouveau réglage. Une nouvelle phrase ferme les visites en cours : chacun la saisit. */
    change(boardId, actorId, linkId, { end, secret }, principal) {
      return transaction(() => {
        const row = ownedLink(boardId, actorId, linkId, principal);
        const expiresAt = end === undefined ? row.expires_at : expiryOf(boardId, end, now(), row.created_at);
        if (end !== undefined) setExpiry.run(expiresAt, linkId);
        // Les visites qui s’arrêtaient avec le lien durent avec lui. Leur entrée n’est pas datée : comptée depuis la création du lien, la limite
        // d’une session tient toujours, même prolongée plusieurs fois.
        if (expiresAt > row.expires_at) extendSessions.run({ end: Math.min(expiresAt, row.created_at + longestSession), link: linkId, former: row.expires_at });
        // L’empreinte de l’adresse dit si le lien est né protégé, et l’adresse n’est pas connue ici.
        if (secret === null) throw new RequestError(409, 'visitor_link_replacement_required', 'Pour retirer la phrase secrète, créez un nouveau lien.');
        if (secret) {
          setSecret.run(linkId, secret.salt, secret.digest);
          deleteLinkSessions.run(linkId);
        }
        return linkSummary({ ...row, expires_at: expiresAt, protected: row.protected || Boolean(secret),
          noteComments: row.contribution && visitorComments.permitted(linkId) });
      });
    },
    /**
     * Même adresse, autre droit : les visites en cours continuent avec celui-ci. Un lien fermé pour une autre raison ne rouvre pas,
     * et un lien dont l’adresse ne se recalcule plus se remplace.
     */
    changeRole(boardId, actorId, linkId, { role, noteComments = false }, principal) {
      return transaction(() => {
        authorizeOwner(boardId, actorId, 'read', principal);
        const row = boardLink.get(boardId, now());
        if (row?.id !== linkId) throw new RequestError(409, 'visitor_link_changed', 'Ce lien a changé entre-temps. Actualisez le lien visiteur.');
        const guard = authorizeOwner(boardId, actorId, role, principal);
        const contribution = role === 'contribute';
        if (Boolean(row.contribution) !== contribution) {
          const token = linkKey.recall(linkId, found => matchesLink(row, found, row.protected, guard));
          const known = token && matchingLink(row, token, row.protected, guard);
          // Un lien de contribution fermé avec l’option ne rouvre pas en lecture.
          if (!known || row.contribution && !contributionEnabled || guard && !organizationPolicy.authorized(linkId, boardId, actorId, row.contribution ? 'contribute' : 'read')) {
            throw new RequestError(409, 'visitor_link_replacement_required', 'Le droit de ce lien ne peut plus changer. Créez un nouveau lien.');
          }
          setTokenHash.run(linkHash(token, contribution, known.bornProtected, Boolean(guard), true), linkId);
          if (contribution) insertContribution.run(linkId);
          else deleteContribution.run(linkId);
          if (noteComments) visitorComments.permit(linkId);
          if (guard) organizationPolicy.rebind(linkId, guard);
          recordEvent(boardId, 'board.visitor_link.role_changed', actorId, { subjectId: linkId, previousRole: auditRole(row.contribution), role: auditRole(contribution) });
        }
        return linkSummary({ ...row, contribution, noteComments: contribution && visitorComments.permitted(linkId) });
      });
    },
    revoke(boardId, actorId, linkId, principal) {
      return transaction(() => {
        authorizeOwner(boardId, actorId, 'read', principal);
        const row = boardLink.get(boardId, now());
        const revoked = deleteLink.run(boardId, linkId).changes > 0;
        // Un lien déjà expiré était coupé avant ce geste.
        if (revoked && row?.id === linkId) recordEvent(boardId, 'board.visitor_link.revoked', actorId, { subjectId: linkId, previousRole: auditRole(row.contribution) });
        return revoked;
      });
    },
    revokeBoard(boardId) { return deleteBoard.run(boardId).changes > 0; },
    revokeOwner(ownerId) { return deleteOwner.run(ownerId).changes; },
    /** Le lien de ce jeton ; un lien inconnu lève son erreur. */
    linkOf(token) { return linkForToken(token, now()).id; },
    /** Le lien d’une visite enregistrée, même suspendue ; undefined si elle n’existe plus ou si elle est arrivée à son terme. Ne donne aucun droit. */
    visitedLink(sessionHash) { return transaction(() => { const seat = sessionLink.get(sessionHash); return seat && seat.expires_at > now() ? seat.link_id : undefined; }, 'DEFERRED'); },
    /** Le lien de ce jeton, à compter ; null pour une visite déjà ouverte par ce lien. Un lien inconnu lève son erreur et ne compte pour personne. */
    recognized(token, previousHash) {
      const { id } = linkForToken(token, now());
      return activeSession(previousHash, null, now())?.link_id === id ? null : id;
    },
    passwordChallenge(token, previousHash) {
      const time = now();
      const link = linkForToken(token, time);
      if (!link.salt) return null;
      const previous = activeSession(previousHash, null, time);
      if (previous?.link_id === link.id) return null;
      return { linkId: link.id, salt: link.salt, digest: link.digest };
    },
    redeem(token, previousHash, verified = null) {
      return transaction(() => {
        const time = now();
        const link = linkForToken(token, time);
        const sessionEnd = Math.min(link.expires_at, time + longestSession);
        if (sessionEnd - time < 1000) throw notAvailable();
        const previous = activeSession(previousHash, null, time);
        const admission = { linkId: link.id, expiresAt: isoDate(sessionEnd), ...contributionRole(link) };
        if (previous?.link_id === link.id) return { ...admission, expiresAt: isoDate(previous.expires_at), token: null, maxAgeSeconds: 0 };
        if (link.salt && (verified?.linkId !== link.id || verified.salt !== link.salt || verified.digest !== link.digest)) {
          throw visitorPassphraseRequired();
        }
        deleteExpiredSessions.run(link.id, time);
        if (sessionCount.get(link.id, time).total >= (link.max_sessions ?? standardSessionLimit)) {
          throw new RequestError(429, 'visitor_session_limit', 'Ce lien a atteint le nombre maximal de sessions actives.');
        }
        const session = freshToken();
        // Celle d’avant par ce même lien rend sa place ; une visite par un autre lien continue.
        if (previousHash && sessionLink.get(previousHash)?.link_id === link.id) deleteSession.run(previousHash);
        const prefix = link.organization_id ? (link.contribution ? organizationContributionPrefix : organizationReadPrefix)
          : link.contribution ? contributionSessionPrefix : link.salt ? protectedSessionPrefix : '';
        const sessionHash = link.organization_id ? organizationSessionHash(prefix, session)
          : link.contribution ? contributionSessionHash(session) : hash(link.salt ? 'protected-session' : 'session', session);
        insertSession.run(sessionHash, link.id, sessionEnd);
        // La base décide de la fin : le cookie lui survit, pour qu’un lien prolongé garde ses visites ouvertes.
        return { ...admission, token: `${prefix}${session}`, maxAgeSeconds: longestSession / 1000 };
      });
    },
    snapshot(sessionHash, cachedVersion, linkPin = null, supportsFreeText = false, supportsBasicShapes = false, supportsShapeColors = false,
      supportsConnectors = false, supportsConnectorStyles = false, supportsNoteRemoval = false, supportsPen = false, supportsRoundNotes = false,
      supportsFreeTextStyle = false, supportsStickyTagsHistory = false, supportsStickyTagsWrite = false, supportsStickyStrokeHistory = false, supportsStickyStrokeWrite = false, supportsStickyStrokeWidthHistory = false, supportsStickyStrokeWidthWrite = false, supportsStickyShapeHistory = false, supportsStickyShapeWrite = false, supportsEdits = false) {
      return readSnapshot(sessionHash, cachedVersion, linkPin, [supportsFreeText, supportsBasicShapes, supportsShapeColors,
        supportsConnectors, supportsConnectorStyles, supportsNoteRemoval, supportsPen, supportsRoundNotes, supportsFreeTextStyle, supportsStickyTagsHistory, supportsStickyTagsWrite, supportsStickyStrokeHistory, supportsStickyStrokeWrite, supportsStickyStrokeWidthHistory, supportsStickyStrokeWidthWrite, supportsStickyShapeHistory, supportsStickyShapeWrite, supportsEdits]);
    },
    projectionSnapshot(sessionHash, linkId, capabilities) {
      if (!linkId) throw accessUnavailable();
      return readSnapshot(sessionHash, null, linkId, projectionCapabilities(capabilities), true);
    },
    /** La suite de plusieurs visites, lue dans un même instantané : chacune y relit son accès. `error` : ce que cette visite seule aurait levé. */
    projectionDeltas(visits) {
      return readTogether(() => visits.map(({ sessionHash, linkId, capabilities, basis }) => {
        try { return this.projectionDelta(sessionHash, linkId, capabilities, basis); }
        catch (error) {
          if (!(error instanceof RequestError)) throw error;
          return { error };
        }
      }));
    },
    projectionDelta(sessionHash, linkId, capabilities, basis) {
      const read = () => {
        const session = linkId ? activeSession(sessionHash, linkId, now()) : null;
        if (!session) return { kind: 'ended' };
        const refresh = { kind: 'refresh' };
        if (basis?.boardId !== session.id || basis.scope !== liveScope(session, sessionHash)
          || !Number.isSafeInteger(basis.revision) || basis.revision < 0 || basis.revision > session.revision
          || session.revision - basis.revision > (capabilities.wide ? wideProjectionRevisions : maximumProjectionRevisions)
          || !Number.isSafeInteger(basis.budget) || basis.budget < 0 || basis.budget > snapshotByteLimit) return refresh;

        const context = snapshotContext(session, sessionHash, ...projectionCapabilities(capabilities));
        const { revision, contribution, freeText, freeTextStyle, basicShapes, shapeColors, connectors, connectorStyles, noteRemoval, pen, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, boardEdits } = context;
        const nextBasis = projectionBasis(context, basis.budget);
        if (nextBasis.metadataVersion !== basis.metadataVersion) return refresh;
        if (revision === basis.revision) return nextBasis.version === basis.version ? { kind: 'unchanged' } : refresh;
        if (capabilities.wide && capabilities.edits && (contribution || !context.outlineCovers.length)) {
          const wide = wideProjection(session.id, basis, revision, boardEdits, snapshotByteLimit - basis.budget);
          if (!wide) return refresh;
          nextBasis.budget += wide.bytes;
          return { kind: 'delta', basis: nextBasis, projection: { ...wide.projection, wide: true, history: contribution?.history ?? { undo: null, redo: null },
            ...(boardEdits && { editsHistory: boardEdits.history }) } };
        }
        // Un lecteur ne reçoit pas ce qu’une étape masquée couvre : seule la lecture complète sait l’en écarter.
        if (privateRound(session.id) || !contribution && context.outlineCovers.length) return refresh;

        const rows = projectionRevisions(session.id, basis.revision, revision, maximumProjectionRevisions + 1);
        const touched = touchedProjectionObjects(rows, basis.revision, revision);
        if (!touched) return refresh;
        const projection = { history: contribution?.history ?? { undo: null, redo: null },
          ...(freeText && { freeTextHistory: freeText.history }),
          ...(freeTextStyle && { freeTextStyleHistory: freeTextStyle.history }),
          ...(basicShapes && { basicShapesHistory: basicShapes.history }),
          ...(shapeColors && { shapeColorsHistory: shapeColors.history }), ...(connectors && { connectorsHistory: connectors.history }),
          ...(connectorStyles && { connectorStylesHistory: connectorStyles.history }),
          ...(noteRemoval && { noteRemovalHistory: noteRemoval.history }),
          ...(pen && { penHistory: pen.history }),
          ...(stickyTagsHistory && { stickyTagsHistory: stickyTagsHistory.history }),
          ...(stickyStrokeHistory && { stickyStrokeHistory: stickyStrokeHistory.history }),
          ...(stickyStrokeWidthHistory && { stickyStrokeWidthHistory: stickyStrokeWidthHistory.history }),
          ...(stickyShapeHistory && { stickyShapeHistory: stickyShapeHistory.history }),
          ...(boardEdits && { editsHistory: boardEdits.history }),
          objects: [] };
        // The socket checks its actual envelope and buffered amount. Bound the materialized projection here too.
        let bytes = Buffer.byteLength(JSON.stringify(projection));
        for (const row of projectionObjects(session.id, [...touched.keys()], maximumProjectionPayloadBytes)) {
          if (row.payload === null) return refresh;
          bytes += Buffer.byteLength(row.payload) + 1;
          if (bytes > maximumProjectionPayloadBytes || basis.budget + bytes > snapshotByteLimit
            || row.created_revision > basis.revision || row.text_format !== null || row.text_highlight !== null || row.facilitator_locked || row.linked) return refresh;
          let canonical;
          try { canonical = JSON.parse(row.payload); }
          catch (error) { if (error instanceof SyntaxError) return refresh; throw error; }
          if (canonical?.id !== row.id || !isSimpleProjectionObject(canonical, touched.get(row.id))) return refresh;
          projection.objects.push(portableObject(canonical));
        }
        if (projection.objects.length !== touched.size) return refresh;
        // The baseline already covers unchanged objects. Conservatively charge all replacement and history bytes.
        nextBasis.budget += bytes;
        return { kind: 'delta', basis: nextBasis, projection };
      };
      return known ? read() : transaction(read, 'DEFERRED');
    },
    liveStates(connections) {
      return readTogether(() => {
        const time = now();
        const boards = new Map();
        return connections.map(({ sessionHash, linkId }) => {
          const session = activeSession(sessionHash, linkId, time);
          if (!session) return null;
          let state = boards.get(session.id);
          if (!state) {
            state = { boardId: session.id, revision: session.revision, writable: !privateRound(session.id), settings: boardSettingsOf(session) };
            boards.set(session.id, state);
          }
          return { ...state, contribution: Boolean(session.contribution), comments: Boolean(session.note_comments), writable: Boolean(session.contribution) && state.writable, expiresAt: session.expires_at, scope: liveScope(session, sessionHash) };
        });
      });
    },
    /** Avant de lire ce qu’une visite envoie : peut-elle voter, ou commenter ? L’écriture revérifie tout. */
    requireSending(sessionHash, linkId, scope, comments) {
      return transaction(() => {
        const board = this.votingBoard(sessionHash, linkId, scope);
        if (comments) requireCommenting(authorizedSession(sessionHash, linkId, now()));
        return board;
      }, 'DEFERRED');
    },
    readComments(sessionHash, linkId, scope, { objectId, createdRevision, cursor }) {
      return transaction(() => {
        const topic = authorizeComments(sessionHash, linkId, scope, { objectId, createdRevision }, now());
        return visitorComments.page(topic, ['visit', scope], cursor);
      }, 'DEFERRED');
    },
    writeComment(sessionHash, linkId, scope, input) {
      const request = visitorCommentInput(input);
      const { objectId, expectedCreatedRevision: createdRevision } = request;
      return transaction(() => {
        const time = now();
        const topic = authorizeComments(sessionHash, linkId, scope, { objectId, createdRevision }, time);
        if (hidesObject(topic.boardId, objectId)) throw new RequestError(409, 'presentation_outline_step_hidden', 'Ce post-it est sous une étape masquée.');
        let author = readAuthor.get(sessionHash)?.author_id;
        if (!author) {
          author = randomUUID();
          insertAuthor.run(sessionHash, author);
        }
        return visitorComments.write(topic, author, request, time);
      });
    },
    /** Tableau où ce visiteur peut voter : le vote suit le droit de contribuer, jamais la lecture seule. */
    votingBoard(sessionHash, linkId, scope) {
      if (!linkId || !scope || scope !== contributionScope(sessionHash ?? '')) throw accessUnavailable();
      const session = authorizedSession(sessionHash, linkId, now());
      if (!session.contribution) throw new RequestError(403, 'visitor_read_only', 'Ce lien ouvre le tableau en lecture seule.');
      return session.id;
    },
    /** Tableau dont ce visiteur peut lire les votes terminés : ils suivent le droit de lire le tableau, comme pour un membre. */
    votesBoard(sessionHash, linkId, scope) {
      if (!linkId || !scope) throw accessUnavailable();
      const session = authorizedSession(sessionHash, linkId, now());
      if (scope !== liveScope(session, sessionHash)) throw accessUnavailable();
      return session.id;
    },
    canWatchComments(sessionHash, linkId, scope, anchor) {
      try {
        return transaction(() => authorizeComments(sessionHash, linkId, scope, anchor, now()), 'DEFERRED');
      } catch (error) {
        if (error instanceof RequestError) return null;
        throw error;
      }
    },
    /** Même contrôle que l’écriture, avant de lire un envoi volumineux. Rend le tableau de la visite. */
    requireWritable(sessionHash, linkPin, scopePin) {
      return transaction(() => writableSession(sessionHash, linkPin, scopePin).id, 'DEFERRED');
    },
    /** Le tableau d’une visite en cours, sans rien exiger de plus que sa session, ou undefined : dit seulement quel pod doit répondre, et vérifier le reste. */
    placeOf(sessionHash) { return transaction(() => activeSession(sessionHash, null, now())?.id, 'DEFERRED'); },
    /** Le tableau de cette visite : dit derrière quels gestes passe ce qu’elle demande. L’écriture revérifie tout, dans sa transaction. */
    boardOf(sessionHash, linkPin) {
      if (!linkPin) throw accessUnavailable();
      return transaction(() => authorizedSession(sessionHash, linkPin, now()).id, 'DEFERRED');
    },
    /** `breakout` : des sous-groupes sont en cours ; à donner quand l’appelant n’est pas le fil des salles. */
    writeNote(sessionHash, linkPin, asked, scopePin = null, breakout = undefined) {
      const result = transaction(() => {
        let request = asked;
        const session = writableSession(sessionHash, linkPin, scopePin);
        const editing = request.kind === 'edit' || request.edit === true ? writeEdits(session, sessionHash, request) : null;
        if (editing && !editing.earlier) return editing;
        if (editing) request = editing.earlier;
        if (request.freeTextStyle && (breakout ?? breakoutActive(session.id))) {
          throw new RequestError(409, 'visitor_free_text_style_unavailable', 'Le réglage du texte reprend à la fin des sous-groupes.');
        }
        const savedAuthor = readAuthor.get(sessionHash);
        const author = savedAuthor?.author_id ?? randomUUID();
        const objectType = request.kind === 'connect' ? 'connector'
          : request.kind === 'create' ? request.object.type : request.objectType ?? 'sticky';
        const historyType = request.freeTextStyle === true ? visitorFreeTextStyleHistoryType : objectType;
        if (objectType === 'pen' && request.kind === 'create' && !allowPen(session.id)) {
          throw new RequestError(409, 'visitor_pen_unavailable', 'L’animateur a désactivé le stylo sur ce tableau.');
        }
        const shapeColor = request.shapeColor ?? null;
        const connectorField = request.connectorField ?? null;
        const removeNote = request.removeNote === true;
        const stickyAppearanceField = request.stickyAppearanceField ?? null;
        if (stickyAppearanceField !== null && (!['tags', 'stroke', 'strokeWidth', 'shape'].includes(stickyAppearanceField) || !historyV13Available()
          || (breakout ?? breakoutActive(session.id)) || !['update', 'undo', 'redo'].includes(request.kind))) {
          throw stickyAppearanceField === 'shape'
            ? new RequestError(409, 'visitor_note_shape_unavailable', 'La reprise de ce format est indisponible.')
            : stickyAppearanceField === 'stroke' || stickyAppearanceField === 'strokeWidth'
            ? new RequestError(409, 'visitor_note_stroke_unavailable', 'La reprise de ce contour est indisponible.')
            : new RequestError(409, 'visitor_note_tags_unavailable', 'La reprise de ces étiquettes est indisponible.');
        }
        const digest = editing?.digest ?? hash('note-operation', JSON.stringify(request));
        const previous = editing ? undefined : readReceipt.get(session.id, author, request.id);
        if (previous) {
          if (previous.request_digest !== digest || (previous.object_type ?? 'sticky') !== historyType || previous.shape_color !== shapeColor
            || previous.connector_field !== connectorField || Boolean(previous.note_removal) !== removeNote
            || previous.sticky_appearance_field !== stickyAppearanceField) {
            throw new RequestError(409, 'visitor_operation_conflict', 'Cet identifiant désigne déjà une autre opération.');
          }
          const anchors = previous.connector_anchors === null ? null : JSON.parse(previous.connector_anchors);
          requireReceiptTarget(session.id, previous.object_id, previous.created_revision, previous.kind, objectType, anchors, connectorField, stickyAppearanceField);
          return { receipt: { operationId: request.id, objectId: previous.object_id, createdRevision: previous.created_revision,
            revision: previous.revision, duplicate: true, ...(stickyAppearanceField === 'shape' && { stickyGeometry: readStickyGeometryReceipt(JSON.parse(previous.patch)) }) } };
        }
        if (!editing) {
          edits.requireRoom(session.id, [addedBy(request)]);
          // Un trait garde son propre contrôle, avec son épaisseur et son message.
          if (objectType !== 'pen') edits.requireInside(session.id, request);
        }
        if (stickyAppearanceField !== null && request.kind === 'update' && !historyV13StylesEnabled) {
          const code = stickyAppearanceField === 'shape' ? 'visitor_note_shape_unavailable'
            : stickyAppearanceField === 'tags' ? 'visitor_note_tags_unavailable' : 'visitor_note_stroke_unavailable';
          throw new RequestError(409, code, 'La modification de l’apparence de ce post-it est indisponible.');
        }
        if (request.kind === 'rich-text') {
          requireReceiptTarget(session.id, request.objectId, request.expectedCreatedRevision, 'update', objectType);
          if (request.observedRevision > session.revision || request.observedRevision < request.expectedCreatedRevision
            || noteHistory.textChangedSince(session.id, request.objectId, request.observedRevision)) {
            throw new RequestError(409, 'rich_text_changed', 'Le texte ou sa mise en forme a changé. Relisez la version actuelle.');
          }
        }
        if (request.kind === 'delete' && (request.observedRevision > session.revision
          || request.observedRevision < request.expectedCreatedRevision
          || noteHistory.objectChangedSince(session.id, request.objectId, request.observedRevision))) {
          throw new RequestError(409, 'visitor_note_changed', 'Ce post-it a changé. Relisez sa version actuelle.');
        }
        const historyAction = request.kind === 'undo' || request.kind === 'redo' ? request.kind : null;
        const step = historyAction ? noteHistory.prepare(session.id, author, historyAction, request.targetOperationId,
          historyType, shapeColor, connectorField, removeNote, stickyAppearanceField) : null;
        if (historyAction && !step) return { historyConflict: true };
        const written = step ? edits.keepReadable(session.id, () => mutateNoteHistory(session, request, step)) : mutateNote(session, request);
        if (written === null && removeNote && historyAction === 'undo') {
          noteHistory.discard(session.id, author, step.originalRevision);
          return { noteRecoveryExpired: true };
        }
        const { operation, broadcast, objectId, createdRevision, revision, time, textFormat, connectorAnchors } = written;
        if (!savedAuthor) insertAuthor.run(sessionHash, author);
        const payload = { ...operation, ...(historyType !== 'sticky' && { visitorObjectType: historyType }),
          ...((stickyAppearanceField || noteHistory.usesV13(session.id, author)) && { visitorHistoryVersion: 13 }),
          ...(stickyAppearanceField && { visitorStickyAppearanceField: stickyAppearanceField }),
          ...(shapeColor && { visitorShapeColor: shapeColor }),
          ...(connectorField && { visitorConnectorField: connectorField }),
          ...(removeNote && { visitorNoteRemoval: true }),
          ...(historyAction && { visitorHistoryAction: historyAction }), ...(connectorAnchors && { visitorConnectorAnchors: connectorAnchors }),
          ...(textFormat !== undefined && { visitorRichText: true }) };
        const receipt = JSON.stringify(payload);
        linkUsage.spend(session.link_id, Buffer.byteLength(receipt));
        insertReceipt.run(session.id, revision, author, request.id, digest, objectId, createdRevision, receipt, time);
        if (step) noteHistory.record(session.id, author, historyAction, step, written, historyType, shapeColor, connectorField, removeNote, stickyAppearanceField);
        else noteHistory.remember(session.id, author, request, written, historyType);
        return { receipt: { operationId: request.id, objectId, createdRevision, revision, duplicate: false,
          ...(editing && { objects: [[objectId, createdRevision]], history: editHeads(session.id, author) }), ...(stickyAppearanceField === 'shape' && { stickyGeometry: readStickyGeometryReceipt(operation.patch) }) },
          commit: { boardId: session.id, op: broadcast, revision, userId: author }, textFormat };
      });
      if (result.historyConflict) {
        throw new RequestError(409, 'visitor_history_conflict', 'Le post-it a changé depuis cette contribution.');
      }
      if (result.noteRecoveryExpired) {
        throw new RequestError(409, 'visitor_note_removal_unavailable', 'Ce post-it ne peut plus être récupéré.');
      }
      return result;
    },
    /** Le tableau d’une visite enregistrée, même finie ou suspendue ; undefined si elle n’existe plus. Ne donne aucun droit. */
    seatOf(sessionHash) { return transaction(() => sessionSeat.get(sessionHash)?.board_id, 'DEFERRED'); },
    leave(sessionHash, linkPin = null) {
      return transaction(() => {
        if (linkPin !== null) authorizedSession(sessionHash, linkPin, now());
        return sessionHash ? deleteSession.run(sessionHash).changes > 0 : false;
      });
    },
    prune() {
      const time = now();
      // Une image antérieure donne à la visite la durée entière du lien.
      if (longSession.get(time + longestSession)) shortenSessions.run({ end: time + longestSession });
      return deleteExpiredLinks.run(time).changes;
    },
  };
}

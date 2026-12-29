import { sharedLimit } from './adjustable-share.mjs';
import { csvCell } from './csv-text.mjs';
import { randomUUID } from 'node:crypto';
import { auditRetention, createAuditReserves } from './audit-reserves.mjs';
import { invalid, RequestError } from './validation.mjs';

export const organizationAuditSchema = `
  CREATE TABLE IF NOT EXISTS organization_audit (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    type TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    subject_id TEXT,
    board_id TEXT,
    space_id TEXT,
    previous_role TEXT,
    role TEXT,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS organization_audit_by_org ON organization_audit(organization_id, ordinal DESC);
  CREATE TABLE IF NOT EXISTS organization_classification_audit (
    event_id TEXT PRIMARY KEY REFERENCES organization_audit(id) ON DELETE CASCADE,
    details TEXT NOT NULL CHECK (json_valid(details))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS organization_board_move_audit (
    event_id TEXT PRIMARY KEY REFERENCES organization_audit(id) ON DELETE CASCADE,
    previous_space_id TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
`;

export const eventTypes = new Set([
  'organization.created', 'organization.renamed', 'organization.invite.created', 'organization.invite.redeemed', 'organization.invite.revoked', 'organization.member.removed',
  'organization.administrator.added', 'organization.administrator.removed',
  'organization.member.suspended', 'organization.member.reactivated', 'organization.member.converted', 'organization.reactivation.declined',
  'organization.member.joined', 'organization.join.accepted', 'organization.join.declined', 'organization.opening.listed', 'organization.opening.hidden', 'organization.entry.opened', 'organization.entry.closed',
  'organization.ownership.offered', 'organization.ownership.declined', 'organization.ownership.transferred', 'organization.ownership.assigned',
  'organization.classification.published', 'organization.discovery.changed', 'board.classification.changed', 'board.restriction.lifted',
  'organization.activity_audience.enabled', 'organization.activity_audience.disabled',
  'organization.visitor_links.changed', 'organization.visitor_sso.allowed', 'organization.visitor_sso.closed',
  'organization.visitor_duration.changed', 'organization.file_policy.changed', 'organization.member_rules.changed', 'organization.editor_invites.opened', 'organization.editor_invites.closed', 'organization.member_rooms.opened', 'organization.member_rooms.closed', 'organization.identity_link.allowed', 'organization.color_palette.changed', 'organization.ai_policy.changed',
  'board.activity_audience.issued', 'board.activity_audience.advanced', 'board.activity_audience.revoked',
  'organization.discovery.schedule_enabled', 'organization.discovery.schedule_disabled',
  'organization.classification.automation_enabled', 'organization.classification.automation_disabled', 'board.classification.automatic_changed',
  'space.created', 'space.renamed', 'space.described', 'space.deleted', 'space.member.role_changed', 'space.group.role_changed', 'space.classification.default_changed',
  'board.created', 'board.renamed', 'board.duplicated', 'board.version_restored', 'board.version.renamed', 'board.version.deleted', 'board.archived', 'board.restored', 'board.synced_copy.created', 'board.content_saved', 'board.exported', 'board.template_published', 'board.template_updated', 'board.template_removed', 'board.moved',
  'board.moved_out', 'board.moved_in', 'board.details_changed', 'board.start_view_changed', 'board.outline_step.hidden', 'board.outline_step.revealed', 'board.retention_hold.placed', 'board.retention_hold.released',
  'board.replay.published', 'board.replay.revoked',
  'board.read_grant.created', 'board.read_grant.revoked',
  'board.visitor_link.created', 'board.visitor_link.role_changed', 'board.visitor_link.revoked',
  'board.ownership.transferred', 'board.invite.created', 'board.invite.redeemed', 'board.invite.cancelled', 'board.general_access.changed', 'board.general_access.joined', 'board.member.role_changed', 'board.group.role_changed',
  'board.facilitator.added', 'board.facilitator.removed', 'board.voting.deleted',
]);
const roles = new Set(['owner', 'administrator', 'member', 'guest', 'editor', 'commenter', 'viewer', null]);
const eventsWithClassification = new Set(['board.classification.changed', 'board.classification.automatic_changed', 'board.restriction.lifted', 'space.classification.default_changed']);
/** Un départ rappelle la dernière restriction levée sur ce tableau, s’il y en a une. */
const eventsThatMayRecallOne = new Set(['board.moved_out']);
/**
 * Des réserves : un membre qui modifie ou partage en boucle ses propres tableaux ne chasse ni un retrait, ni un réglage de l’espace, ni le motif d’une classification.
 * Tout nouveau type `organization.*` ou `space.*` rejoint l’administration ; un type inconnu va avec les contenus.
 */
/** Gestes qu’un administrateur peut défaire et refaire en boucle. À part, pour qu’ils ne chassent ni un retrait ni une cession. */
const reversibleEvents = ['organization.administrator.added', 'organization.administrator.removed', 'organization.member.suspended', 'organization.member.reactivated', 'organization.member.converted'];
/** Un second compte peut entrer et ressortir en boucle : les retraits ne chassent pas les cessions, et sont comptés eux aussi. */
const removalEvents = ['organization.member.removed'];
/** Une entrée libre se répète sans personne pour la refuser : elle ne chasse que d’autres entrées. */
const arrivalEvents = ['organization.member.joined'];
/** Ouvrir et refermer l’espace en boucle ne chasse ni une demande acceptée, ni un autre réglage. */
const openingEvents = ['organization.opening.listed', 'organization.opening.hidden', 'organization.entry.opened', 'organization.entry.closed'];
/** De même pour les règles des membres, qui n’écrivent que l’une l’autre. */
const memberRuleEvents = [...eventTypes].filter(type => /^organization\.(?:member_rules|editor_invites|member_rooms)\./u.test(type));
/** Seuls le propriétaire, la personne qu’il choisit et l’exploitant écrivent ici. */
const ownershipEvents = [...eventTypes].filter(type => type.startsWith('organization.ownership.'));
const responsibilityEvents = [...ownershipEvents, ...removalEvents, ...reversibleEvents, ...arrivalEvents, ...openingEvents, ...memberRuleEvents];
/** Refermer l’espace ne se refuse jamais : le compter prendrait sur le droit d’écarter quelqu’un. Chaque fermeture suppose une ouverture, comptée. */
const countedEvents = [...removalEvents, ...reversibleEvents, 'organization.opening.listed', 'organization.entry.opened'];
/** Par personne, puis pour tous sauf le propriétaire : un espace compte 200 membres au plus. */
const countedPerDay = 500;
const countedPerDayTogether = 2_000;
/** Ce que chacun garde quand d’autres ont épuisé le plafond commun : de quoi écarter celui qui l’a rempli. */
const ownReserve = 50;
/** Partir ne se refuse jamais ; revenir après autant de départs dans la journée, si. */
const departuresPerDay = 5;
const roomsPerDay = 5;
/** Renommer un espace, renommer et décrire un salon se refait en boucle : à part, ces gestes ne chassent ni une suppression ni un changement d’accès. */
const roomTextEvents = ['organization.renamed', 'space.renamed', 'space.described'];
/** Qui a donné quel accès : à part, aucun réglage répété ne chasse ces lignes, et leur propre répétition est comptée. */
const accessEvents = ['space.member.role_changed', 'space.group.role_changed', 'organization.invite.created', 'organization.invite.redeemed', 'organization.invite.revoked', 'organization.join.accepted'];
/** Par personne et par jour : de quoi ranger un espace plein dans cinq salons, dix fois moins que la réserve. */
const standardAccessGrants = 1_000;
/** Du moindre au plus large. */
const accessRanks = ['viewer', 'commenter', 'editor'];
/** Pour tous sauf le propriétaire, au-delà de ce que chacun garde. */
const accessGrantsShare = 3;
/** Une transmission dit qui possède un tableau : partager le sien en boucle ne l’efface pas. */
const transferEvents = ['board.ownership.transferred'];
/** Un tableau sorti de l’espace ne laisse que cette ligne : aucun partage répété ne la chasse. */
const departureEvents = ['board.moved_out', 'board.moved_in'];
const administrationEvents = [...eventTypes].filter(type => /^(?:organization|space|board\.retention_hold)\./u.test(type) && ![...responsibilityEvents, ...accessEvents].includes(type) && !roomTextEvents.includes(type));
const sharingEvents = [...eventTypes].filter(type => /^board\.(?:ownership|invite|general_access|member|group|facilitator|read_grant|replay|activity_audience)\.|^board\.moved/u.test(type) && ![...transferEvents, ...departureEvents].includes(type));
/** Un lien se crée et se coupe en boucle : à part, il ne chasse pas les autres partages. */
const visitorLinkEvents = [...eventTypes].filter(type => type.startsWith('board.visitor_link.'));
const classificationEvents = ['board.classification.changed', 'board.classification.automatic_changed'];
/** Une restriction levée est ce qu’on cherche après une fuite : changer de niveau en boucle ne la chasse pas, et lever en boucle est compté. */
const liftedEvents = ['board.restriction.lifted'];
const liftsPerDay = 100;
/** Modifier un modèle en boucle ne chasse pas la trace d’un modèle retiré. */
const templateEvents = [['board.template_updated'], ['board.template_removed']];
/** Télécharger se répète : une ligne par personne, tableau et jour, et une réserve qui ne chasse aucune modification. */
const exportEvents = ['board.exported'];
const auditReserveTypes = [ownershipEvents, removalEvents, reversibleEvents, arrivalEvents, openingEvents, memberRuleEvents, accessEvents, transferEvents, departureEvents, administrationEvents, roomTextEvents, sharingEvents, visitorLinkEvents, classificationEvents, liftedEvents, ...templateEvents, exportEvents];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
const queryKeys = new Set(['limit', 'cursor', 'from', 'to', 'actor', 'type', 'affected']);
const changesQueryKeys = new Set(['start', 'after', 'through', 'limit']);
const filterLimit = 10;
const auditColumns = ['id', 'type', 'actor_id', 'subject_id', 'board_id', 'space_id', 'previous_role', 'role', 'created_at'];
const classificationColumns = [
  'previous_classification_id', 'previous_classification_name', 'classification_id', 'classification_name', 'classification_reason',
];
/** Restrictions levées ; puis, sur un départ, quand et par qui. */
const liftColumns = ['restrictions_lifted', 'restriction_lifted_at_utc', 'restriction_lifted_by'];

function single(params, key) {
  const values = params.getAll(key);
  if (values.length > 1) throw invalid('Un filtre simple du journal est répété.');
  return values[0] ?? null;
}

function dateFilter(params, key) {
  const value = single(params, key);
  if (value === null) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!datePattern.test(value) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw invalid('Les dates du journal doivent être des jours UTC au format AAAA-MM-JJ.');
  }
  return value;
}

function repeated(params, key, validate, normalize = value => value) {
  const values = params.getAll(key);
  if (values.length > filterLimit || !values.every(validate)) throw invalid('Un filtre du journal est invalide.');
  return [...new Set(values.map(normalize))];
}

export function auditQuery(params, { exportFile = false } = {}) {
  for (const key of params.keys()) {
    if (!queryKeys.has(key) && !(exportFile && key === 'details')) throw invalid('Un paramètre du journal est inconnu.');
  }
  const limit = single(params, 'limit');
  const cursor = single(params, 'cursor');
  const details = single(params, 'details');
  if (details !== null && details !== 'classification') throw invalid('Le détail de l’export du journal est invalide.');
  if (exportFile && (limit !== null || cursor !== null)) throw invalid('L’export du journal s’effectue sans pagination.');
  if ((limit !== null && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
    || (cursor !== null && !uuidPattern.test(cursor))) {
    throw invalid('Pagination du journal d’audit invalide.');
  }
  const from = dateFilter(params, 'from');
  const to = dateFilter(params, 'to');
  if (from !== null && to !== null && from > to) throw invalid('La date de début du journal doit précéder la date de fin.');
  const isUuid = value => uuidPattern.test(value);
  const normalizedId = value => value.toLowerCase();
  const filters = {
    from, to, actor: repeated(params, 'actor', isUuid, normalizedId),
    type: repeated(params, 'type', value => eventTypes.has(value)),
    affected: repeated(params, 'affected', isUuid, normalizedId),
  };
  if (exportFile) return { ...filters, ...(details && { details }) };
  return { ...filters, limit: limit === null ? 50 : Number(limit), cursor: cursor?.toLowerCase() ?? null };
}

export function auditChangesQuery(params) {
  for (const key of params.keys()) {
    if (!changesQueryKeys.has(key)) throw invalid('Un paramètre du journal est inconnu.');
  }
  const start = single(params, 'start');
  const after = single(params, 'after');
  const through = single(params, 'through');
  const limit = single(params, 'limit');
  if ([start, after, through].some(value => value !== null && !uuidPattern.test(value))
    || (limit !== null && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
    || (through === null ? start !== null || limit !== null : (start === null) === (after === null))) {
    throw invalid('Fenêtre de lecture du journal d’audit invalide.');
  }
  return {
    start: start?.toLowerCase() ?? null, after: after?.toLowerCase() ?? null,
    through: through?.toLowerCase() ?? null, limit: limit === null ? 50 : Number(limit),
  };
}

/**
 * Qui administre l’espace doit savoir qu’une protection est tombée, même sur un tableau qu’il n’ouvre pas. Le niveau d’avant se nomme s’il venait
 * d’une personne ; posé par l’analyse, il dirait ce que le contenu contient : la ligne dit alors seulement d’où il venait.
 */
function foreignLift({ previous, label, lifted }) {
  return lifted.automatic ? { label, lifted: { automatic: true } } : { previous, label, lifted: { restrictions: lifted.restrictions } };
}

/**
 * Un tableau que cette personne n’ouvre pas : le journal dit ce qui s’y est passé, jamais lequel. De son classement, il ne garde que le niveau
 * choisi par une personne : l’ancien et le motif diraient ce qu’une analyse du contenu avait conclu.
 */
function withheld(row) {
  if (!row.closed) return row;
  const details = JSON.parse(row.classification ?? 'null');
  return { ...row, board_id: null, classification: details && JSON.stringify(row.type === 'board.restriction.lifted' ? foreignLift(details) : { label: details.label }) };
}

const summary = ({ id, type, actor_id, subject_id, board_id, space_id, previous_role, role, created_at, classification, previous_space_id, previous_owner_id, closed }) => ({
  id, type, actorId: actor_id, subjectId: subject_id, boardId: board_id, spaceId: space_id,
  ...(closed && { boardWithheld: true }),
  previousRole: previous_role, role, createdAt: created_at,
  ...(classification !== null && classification !== undefined && { classification: JSON.parse(classification) }),
  // Un transfert ordinaire vient de l’ancien propriétaire : le nommer n’est utile que si quelqu’un d’autre a décidé.
  ...(previous_owner_id && previous_owner_id !== actor_id && { previousOwnerId: previous_owner_id }),
  ...(previous_space_id && { placement: { previousSpaceId: previous_space_id, spaceId: space_id } }),
});

function auditCsv(rows, withClassification) {
  const header = [...auditColumns.slice(0, -1), 'created_at_utc'];
  if (withClassification) header.push(...classificationColumns, ...liftColumns);
  // Comme à l’écran : une ligne dont le tableau est tu se distingue d’une ligne sans tableau.
  header.push('board_withheld');
  const lines = rows.map(row => {
    const cells = auditColumns.map(column => row[column]);
    if (withClassification) {
      const details = JSON.parse(row.classification);
      cells.push(details?.previous?.id, details?.previous?.name, details?.label?.id, details?.label?.name, details?.reason,
        details?.lifted && (details.lifted.automatic && !details.lifted.restrictions ? 'automatic' : details.lifted.restrictions.join(' ')), details?.lifted?.at, details?.lifted?.actorId);
    }
    cells.push(row.closed ? 'true' : '');
    return cells.map(value => csvCell(value ?? '')).join(',');
  });
  return [`\uFEFF${header.join(',')}`, ...lines, ''].join('\r\n');
}

const closedBoard = `(organization_audit.board_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM board_members opened WHERE opened.board_id = organization_audit.board_id AND opened.user_id = @reader))`;
/** Une analyse automatique ne se produit que selon le contenu : pour un tableau fermé, son existence même se tait. */
const readable = `(type <> 'board.classification.automatic_changed' OR NOT ${closedBoard})`;
/** Parti de l’espace, un tableau reste nommé par son identifiant sur la ligne de son départ : c’est tout ce qui permet de le retrouver. */
const departed = `(type = 'board.moved_out' AND NOT EXISTS (SELECT 1 FROM organization_boards here
  WHERE here.board_id = organization_audit.board_id AND here.organization_id = organization_audit.organization_id))`;
const events = `SELECT ${auditColumns.join(', ')}, (${closedBoard} AND NOT ${departed}) AS closed,
  (SELECT details FROM organization_classification_audit WHERE event_id = organization_audit.id) AS classification,
  (SELECT previous_space_id FROM organization_board_move_audit WHERE event_id = organization_audit.id) AS previous_space_id,
  CASE WHEN type = 'board.ownership.transferred' THEN (SELECT t.actor_id FROM board_ownership_transfers t WHERE t.board_id = organization_audit.board_id
    AND t.target_id = organization_audit.subject_id AND t.created_at = organization_audit.created_at ORDER BY t.id DESC LIMIT 1) END AS previous_owner_id
  FROM organization_audit
  WHERE organization_id = @organizationId AND ${readable}`;
const retainedEvents = `${events}
  AND ordinal >= @firstRetained`;

const selectedEvents = floorSql => `${events}
  AND ordinal >= ${floorSql}
  AND (@from IS NULL OR created_at >= @from)
  AND (@to IS NULL OR created_at <= @to)
  AND (@actor IS NULL OR actor_id IN (SELECT value FROM json_each(@actor)))
  AND (@type IS NULL OR type IN (SELECT value FROM json_each(@type)))
  AND (@affected IS NULL OR
    subject_id IN (SELECT value FROM json_each(@affected)) OR
    board_id IN (SELECT value FROM json_each(@affected)) AND NOT ${closedBoard} OR
    space_id IN (SELECT value FROM json_each(@affected)) OR EXISTS (
      SELECT 1 FROM organization_board_move_audit move WHERE move.event_id = organization_audit.id
        AND move.previous_space_id IN (SELECT value FROM json_each(@affected))))`;

export function createOrganizationAudit(db, { transaction, administrators, requireOrganizationSso = () => {} }) {
  // Trois parts données, puis autant de retraits, tiennent dans la réserve : une journée ne doit pas la vider.
  const accessGrantsPerDay = sharedLimit('CANEVIF_ACCESS_GRANTS_PER_DAY', standardAccessGrants, 1_600);
  const reserves = createAuditReserves(db, { table: 'organization_audit', scope: 'organization_id', reserves: auditReserveTypes });
  const statement = Object.fromEntries(Object.entries({
    member: 'SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?',
    insert: `INSERT INTO organization_audit
      (id, organization_id, type, actor_id, subject_id, board_id, space_id, previous_role, role, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    recentCounted: `SELECT coalesce(sum(a.actor_id = @actorId), 0) AS own, coalesce(sum(m.role IS NOT 'owner'), 0) AS together,
        EXISTS (SELECT 1 FROM organization_members WHERE organization_id = @organizationId AND user_id = @actorId AND role = 'owner') AS owner
      FROM organization_audit a LEFT JOIN organization_members m ON m.organization_id = a.organization_id AND m.user_id = a.actor_id
      WHERE a.organization_id = @organizationId AND a.created_at > @since AND a.type IN (${countedEvents.map(type => `'${type}'`).join(', ')}) AND a.subject_id IS NOT a.actor_id`,
    recentAccess: `SELECT coalesce(sum(a.actor_id = @actorId), 0) AS own, coalesce(sum(m.role IS NOT 'owner'), 0) AS together,
        EXISTS (SELECT 1 FROM organization_members WHERE organization_id = @organizationId AND user_id = @actorId AND role = 'owner') AS owner
      FROM organization_audit a LEFT JOIN organization_members m ON m.organization_id = a.organization_id AND m.user_id = a.actor_id
      WHERE a.organization_id = @organizationId AND a.created_at > @since AND a.role IS NOT NULL
        AND (a.previous_role IS NULL OR a.role = 'editor' AND a.previous_role <> 'editor' OR a.role = 'commenter' AND a.previous_role = 'viewer')
        AND a.type IN ('space.member.role_changed', 'space.group.role_changed', 'organization.invite.created', 'organization.join.accepted')`,
    recentArrivals: "SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND type = 'organization.member.joined' AND created_at > ?",
    recentRooms: "SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND actor_id = ? AND type = 'space.created' AND created_at > ?",
    recentDepartures: `SELECT count(*) AS count FROM organization_audit
      WHERE organization_id = ? AND actor_id = ? AND subject_id = actor_id AND type = 'organization.member.removed' AND created_at > ?`,
    recentLifts: "SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND type = 'board.restriction.lifted' AND actor_id = ? AND created_at > ?",
    lastLift: `SELECT actor_id, created_at, (SELECT details FROM organization_classification_audit WHERE event_id = organization_audit.id) AS details
      FROM organization_audit WHERE organization_id = ? AND type = 'board.restriction.lifted' AND board_id = ?
        AND ordinal > coalesce((SELECT max(back.ordinal) FROM organization_audit back WHERE back.organization_id = organization_audit.organization_id
          AND back.type = 'board.moved_in' AND back.board_id = organization_audit.board_id), 0) ORDER BY ordinal DESC LIMIT 1`,
    exportedToday: `SELECT board_id FROM organization_audit
      WHERE organization_id = ? AND type = 'board.exported' AND actor_id = ? AND created_at >= ?`,
    insertClassification: 'INSERT INTO organization_classification_audit (event_id, details) VALUES (?, ?)',
    insertBoardMove: 'INSERT INTO organization_board_move_audit (event_id, previous_space_id) VALUES (?, ?)',
    before: 'SELECT ordinal, type FROM organization_audit WHERE organization_id = ? AND id = ?',
    oldest: `SELECT id FROM organization_audit WHERE organization_id = @organizationId AND ordinal >= @firstRetained AND ${readable} ORDER BY ordinal ASC LIMIT 1`,
    newest: `SELECT id FROM organization_audit WHERE organization_id = @organizationId AND ordinal >= @firstRetained AND ${readable} ORDER BY ordinal DESC LIMIT 1`,
    changesFrom: `${retainedEvents} AND ordinal >= @lower AND ordinal <= @upper ORDER BY ordinal ASC LIMIT @limit`,
    changesAfter: `${retainedEvents} AND ordinal > @lower AND ordinal <= @upper ORDER BY ordinal ASC LIMIT @limit`,
    latest: `${selectedEvents(reserves.floorSql)} ORDER BY ordinal DESC LIMIT @limit`,
    page: `${selectedEvents(reserves.floorSql)} AND ordinal < @ordinal ORDER BY ordinal DESC LIMIT @limit`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  function requireAuditReader(organizationId, userId, principal) {
    const membership = statement.member.get(organizationId, userId);
    if (!membership) throw new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
    if (!administrators.administers(administrators.roleOf(organizationId, userId, membership.role))) {
      throw new RequestError(403, 'forbidden', 'Ce journal est réservé aux personnes qui administrent l’organisation.');
    }
    requireOrganizationSso(organizationId, userId, principal);
  }

  /** Lecture par programme : une suite sans trou. Elle commence donc là où plus aucune réserve n’a perdu d’action. */
  function firstRetainedOrdinal(organizationId) {
    return Math.max(...reserves.floors(organizationId));
  }

  function checkpoint(organizationId, id, firstRetained) {
    const position = statement.before.get(organizationId, id);
    if (!position || position.ordinal < firstRetained) {
      throw new RequestError(409, 'audit_checkpoint_changed', 'Choisissez une nouvelle fenêtre de lecture du journal d’audit.');
    }
    return position.ordinal;
  }

  function read(organizationId, userId, { cursor = null, limit, from = null, to = null, actor = [], type = [], affected = [] }, principal) {
    requireAuditReader(organizationId, userId, principal);
    const floors = reserves.floors(organizationId);
    const params = {
      organizationId, reader: userId, limit, ...Object.fromEntries(floors.map((floor, index) => [`floor${index}`, floor])),
      from: from === null ? null : `${from}T00:00:00.000Z`, to: to === null ? null : `${to}T23:59:59.999Z`,
      actor: actor.length ? JSON.stringify(actor) : null, type: type.length ? JSON.stringify(type) : null,
      affected: affected.length ? JSON.stringify(affected) : null,
    };
    if (cursor === null) return statement.latest.all(params).map(withheld);
    const position = statement.before.get(organizationId, cursor);
    if (!position || position.ordinal < floors[reserves.reserveOf(position.type)]) throw new RequestError(409, 'audit_cursor_changed', 'Actualisez le journal d’audit.');
    return statement.page.all({ ...params, ordinal: position.ordinal }).map(withheld);
  }

  const audit = {
    record(organizationId, {
      type, actorId, subjectId = null, boardId = null, spaceId = null, previousRole = null, role = null,
      classification = null, previousSpaceId = null, createdAt = new Date().toISOString(),
    }) {
      if (!db.isTransaction) throw new Error('Audit mutation requires a transaction');
      if (!eventTypes.has(type) || !roles.has(previousRole) || !roles.has(role)) throw new Error('Unknown audit event or role');
      if (eventsWithClassification.has(type) !== (classification !== null) && !eventsThatMayRecallOne.has(type)) throw new Error('Invalid classification audit details');
      // Pas de salon précédent pour un tableau rangé pour la première fois ; pas de salon après la suppression du sien.
      if (type === 'board.moved' ? !boardId || !(spaceId || previousSpaceId) : previousSpaceId !== null) {
        throw new Error('Invalid board move audit details');
      }
      const id = randomUUID();
      statement.insert.run(id, organizationId, type, actorId, subjectId, boardId, spaceId, previousRole, role, createdAt);
      if (classification !== null) statement.insertClassification.run(id, JSON.stringify(classification));
      if (previousSpaceId !== null) statement.insertBoardMove.run(id, previousSpaceId);
      reserves.trim(organizationId, type);
    },
    /** Les tableaux dont le téléchargement d’aujourd’hui n’est pas encore inscrit, avec la date de l’inscription. */
    unrecorded(organizationId, actorId, boards) {
      const createdAt = new Date().toISOString();
      // Une seule lecture pour tout le lot : sur un journal plein, elle prend une vingtaine de millisecondes.
      const known = new Set(statement.exportedToday.all(organizationId, actorId, createdAt.slice(0, 10)).map(row => row.board_id));
      return boards.filter(({ boardId }) => !known.has(boardId)).map(board => ({ ...board, createdAt }));
    },
    exportsToRecord: (organizationId, actorId, boards) => audit.unrecorded(organizationId, actorId, boards).length > 0,
    /** À appeler avant l’envoi : une ligne par personne, tableau et jour UTC. Vrai si une ligne est écrite. */
    recordExports(organizationId, actorId, boards) {
      const missing = audit.unrecorded(organizationId, actorId, boards);
      for (const board of missing) audit.record(organizationId, { type: 'board.exported', actorId, ...board });
      return missing.length > 0;
    },
    list(organizationId, userId, query, principal) {
      return transaction(() => {
        const { limit } = query;
        const rows = read(organizationId, userId, { ...query, limit: limit + 1 }, principal);
        const events = rows.slice(0, limit).map(summary);
        return { events, nextCursor: rows.length > limit ? events.at(-1).id : null };
      }, 'DEFERRED');
    },
    changes(organizationId, userId, { start, after, through, limit }, principal) {
      return transaction(() => {
        requireAuditReader(organizationId, userId, principal);
        const firstRetained = firstRetainedOrdinal(organizationId);
        const window = { organizationId, firstRetained, reader: userId };
        if (through === null) {
          if (after !== null) checkpoint(organizationId, after, firstRetained);
          const latest = statement.newest.get(window)?.id ?? null;
          if (after !== null) return { after, through: latest };
          return { start: statement.oldest.get(window)?.id ?? null, through: latest };
        }
        const lower = checkpoint(organizationId, start ?? after, firstRetained);
        const upper = checkpoint(organizationId, through, firstRetained);
        if (lower > upper) throw invalid('Les repères de la fenêtre du journal d’audit sont inversés.');
        const range = start === null ? statement.changesAfter : statement.changesFrom;
        const rows = range.all({ ...window, lower, upper, limit: limit + 1 }).map(withheld);
        const events = rows.slice(0, limit).map(summary);
        return { events, through, nextAfter: rows.length > limit ? events.at(-1).id : null };
      }, 'DEFERRED');
    },
    /** À appeler dans la transaction du geste, avant de l’écrire. */
    admitReversible(organizationId, actorId, count = 1) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { own, together, owner } = statement.recentCounted.get({ organizationId, actorId, since });
      // Le propriétaire n’est jamais arrêté par ce que font ses administrateurs.
      if (own + count > countedPerDay || !owner && own + count > ownReserve && together + count > countedPerDayTogether) {
        throw new RequestError(429, 'administration_rate_limited', 'Trop de rôles ou d’accès ont changé aujourd’hui dans cet espace. Réessayez demain.');
      }
    },
    /** Comme `admitReversible`, pour un accès donné. Retirer ou réduire un accès ne se refuse jamais : chaque retrait suppose un accès donné, compté. */
    admitAccess(organizationId, actorId, { role = null, previousRole = null } = {}) {
      if (previousRole && accessRanks.indexOf(role) <= accessRanks.indexOf(previousRole)) return;
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { own, together, owner } = statement.recentAccess.get({ organizationId, actorId, since });
      if (own >= accessGrantsPerDay || !owner && own >= ownReserve && together >= accessGrantsPerDay * accessGrantsShare) {
        throw new RequestError(429, 'administration_rate_limited', 'Vous avez donné trop d’accès aujourd’hui dans cet espace. Passez par un groupe, qui compte pour un seul accès, ou réessayez demain.');
      }
    },
    /** Entrer et repartir en boucle viderait la réserve des retraits. */
    admitReturn(organizationId, userId) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      if (statement.recentDepartures.get(organizationId, userId, since).count >= departuresPerDay) {
        throw new RequestError(429, 'organization_return_limited', 'Vous avez quitté cet espace plusieurs fois aujourd’hui. Réessayez demain avec le même lien.');
      }
    },
    /** À appeler dans la transaction du geste. Refuser laisse le tableau protégé. */
    admitLift(organizationId, actorId) {
      if (statement.recentLifts.get(organizationId, actorId, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).count >= liftsPerDay) {
        throw new RequestError(429, 'restriction_lift_limited', 'Vous avez levé beaucoup de restrictions aujourd’hui dans cet espace. Réessayez demain.');
      }
    },
    /** Pour la ligne d’un départ, que l’espace quitté lit sans plus ouvrir le tableau : ce qu’il aurait lu de la levée, avec sa date et son auteur. */
    lastLift(organizationId, boardId) {
      const row = statement.lastLift.get(organizationId, boardId);
      if (!row) return null;
      const { previous = null, label, lifted } = foreignLift(JSON.parse(row.details));
      return { previous, label, reason: null, lifted: { ...lifted, at: row.created_at, actorId: row.actor_id } };
    },
    /** Un membre sans responsabilité ne remplit pas à lui seul les salons de l’espace. */
    admitRoom(organizationId, userId) {
      if (statement.recentRooms.get(organizationId, userId, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).count >= roomsPerDay) {
        throw new RequestError(429, 'room_creation_limited', 'Vous avez créé plusieurs salons aujourd’hui. Réessayez demain, ou demandez à une personne qui administre l’espace.');
      }
    },
    /** Entrées libres du dernier jour, tous comptes confondus. */
    arrivals: organizationId => statement.recentArrivals.get(organizationId, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).count,
    exportCsv(organizationId, userId, filters, principal) {
      const rows = transaction(() => read(organizationId, userId, {
        ...filters, cursor: null, limit: (auditReserveTypes.length + 1) * auditRetention,
      }, principal), 'DEFERRED');
      return auditCsv(rows, filters.details === 'classification');
    },
  };
  return audit;
}

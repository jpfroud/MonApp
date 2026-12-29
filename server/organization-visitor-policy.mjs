import { longestMaximumHours } from './organization-visitor-options.mjs';
import { invalid, RequestError, requireRecord } from './validation.mjs';

const modes = new Set(['closed', 'read', 'contribute']);
const maximumLabels = 30;
const labelIdPattern = /^[a-z0-9_-]{1,64}$/u;
/**
 * « Tableaux sans classification », seule valeur de la liste. Aucun identifiant de niveau ne peut la prendre, et une image qui l’ignore garde le lien fermé.
 * Elle ne vaut que dans un espace qui n’a publié aucun niveau.
 */
const unclassified = '*sans-classification*';
const invalidPolicy = () => invalid('Le réglage de partage par lien est invalide.');

const retireOrganization = organization => `
  DELETE FROM board_visitor_links WHERE id IN (
    SELECT link_id FROM board_visitor_link_organizations WHERE organization_id = ${organization});
`;
const retireBoard = board => `
  DELETE FROM board_visitor_links WHERE board_id = ${board}
    AND id IN (SELECT link_id FROM board_visitor_link_organizations);
`;
const retireMember = `
  DELETE FROM board_visitor_links WHERE owner_id = OLD.user_id
    AND id IN (SELECT link_id FROM board_visitor_link_organizations WHERE organization_id = OLD.organization_id);
`;

export const organizationVisitorPolicySchema = `
  CREATE TABLE IF NOT EXISTS organization_visitor_link_policies (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('closed', 'read', 'contribute')),
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER}),
    allowed_label_ids TEXT NOT NULL CHECK (json_type(allowed_label_ids) = 'array'
      AND json_array_length(allowed_label_ids) <= ${maximumLabels}
      AND (mode = 'closed' OR json_array_length(allowed_label_ids) > 0))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_link_organizations (
    link_id TEXT PRIMARY KEY REFERENCES board_visitor_links(id) ON DELETE CASCADE,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    stamp TEXT NOT NULL CHECK (json_type(stamp) = 'object')
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_visitor_link_organizations_by_org
    ON board_visitor_link_organizations(organization_id, link_id);

  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_policy_change
  AFTER UPDATE OF mode, version, allowed_label_ids ON organization_visitor_link_policies
  WHEN OLD.version IS NOT NEW.version OR OLD.mode IS NOT NEW.mode OR OLD.allowed_label_ids IS NOT NEW.allowed_label_ids
  BEGIN
    ${retireOrganization('OLD.organization_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_policy_delete
  BEFORE DELETE ON organization_visitor_link_policies
  BEGIN
    ${retireOrganization('OLD.organization_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_organization_delete
  BEFORE DELETE ON organizations
  BEGIN
    ${retireOrganization('OLD.id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_catalog_publish
  AFTER UPDATE OF published_version, published ON organization_classifications
  WHEN OLD.published_version IS NOT NEW.published_version OR OLD.published IS NOT NEW.published
  BEGIN
    ${retireOrganization('OLD.organization_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_catalog_delete
  BEFORE DELETE ON organization_classifications
  BEGIN
    ${retireOrganization('OLD.organization_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_classification_insert
  AFTER INSERT ON board_classifications
  BEGIN
    ${retireBoard('NEW.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_classification_update
  AFTER UPDATE OF version, label_id ON board_classifications
  WHEN OLD.version IS NOT NEW.version OR OLD.label_id IS NOT NEW.label_id
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_classification_delete
  BEFORE DELETE ON board_classifications
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_automatic_floor_insert
  AFTER INSERT ON board_automatic_classifications
  BEGIN
    ${retireBoard('NEW.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_automatic_floor_update
  AFTER UPDATE OF base_label_id ON board_automatic_classifications
  WHEN OLD.base_label_id IS NOT NEW.base_label_id
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_automatic_floor_delete
  BEFORE DELETE ON board_automatic_classifications
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_board_move
  AFTER UPDATE OF organization_id, space_id ON organization_boards
  WHEN OLD.organization_id IS NOT NEW.organization_id OR OLD.space_id IS NOT NEW.space_id
  BEGIN
    DELETE FROM board_visitor_links WHERE board_id = OLD.board_id;
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_board_detach
  BEFORE DELETE ON organization_boards
  BEGIN
    DELETE FROM board_visitor_links WHERE board_id = OLD.board_id;
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_organization_member_delete
  BEFORE DELETE ON organization_members
  BEGIN
    ${retireMember}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_organization_member_move
  AFTER UPDATE OF user_id, organization_id ON organization_members
  WHEN OLD.user_id IS NOT NEW.user_id OR OLD.organization_id IS NOT NEW.organization_id
  BEGIN
    ${retireMember}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_board_owner_delete
  BEFORE DELETE ON board_members WHEN OLD.role = 'owner'
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_board_owner_change
  AFTER UPDATE OF role, user_id, board_id ON board_members
  WHEN OLD.role = 'owner' AND (OLD.role IS NOT NEW.role OR OLD.user_id IS NOT NEW.user_id OR OLD.board_id IS NOT NEW.board_id)
  BEGIN
    ${retireBoard('OLD.board_id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_board_archive_or_transfer
  AFTER UPDATE OF archived, owner_id ON boards WHEN NEW.archived = 1 OR OLD.owner_id IS NOT NEW.owner_id
  BEGIN
    ${retireBoard('OLD.id')}
  END;
  CREATE TRIGGER IF NOT EXISTS retire_organization_visitor_links_on_account_suspension
  AFTER UPDATE OF active ON scim_directory_users WHEN OLD.active = 1 AND NEW.active = 0
  BEGIN
    DELETE FROM board_visitor_links WHERE owner_id = NEW.user_id
      AND id IN (SELECT link_id FROM board_visitor_link_organizations);
  END;
`;

export function organizationVisitorPolicyInput(value) {
  const { mode, expectedVersion, allowedLabelIds, unclassified: withoutLabels = false } = requireRecord(value);
  if (Object.keys(value).length !== 3 + Number(Object.hasOwn(value, 'unclassified')) || typeof withoutLabels !== 'boolean' || (withoutLabels && allowedLabelIds?.length !== 0) || !['mode', 'expectedVersion', 'allowedLabelIds'].every(key => Object.hasOwn(value, key))
    || !modes.has(mode) || !Number.isSafeInteger(expectedVersion)
    || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER || !Array.isArray(allowedLabelIds)
    || allowedLabelIds.length > maximumLabels || (mode !== 'closed' && allowedLabelIds.length === 0 && !withoutLabels)) throw invalidPolicy();
  const unique = new Set();
  for (const id of allowedLabelIds) {
    if (typeof id !== 'string' || !labelIdPattern.test(id) || unique.has(id)) throw invalidPolicy();
    unique.add(id);
  }
  // Relue une seconde fois par le magasin : la réponse garde la forme de la demande.
  return { mode, expectedVersion, allowedLabelIds: [...unique].sort(), ...(withoutLabels && { unclassified: true }) };
}

export function createOrganizationVisitorPolicy(db, {
  enabled, contributionEnabled, transaction, requireOrganizationOwner, requireOrganizationAdministrator, requireCurrentSession, readSsoPolicy, classification,
  publishedLabels, recordEvent, options, rules, ownedByGuest = () => false,
}) {
  const policy = db.prepare('SELECT mode, version, allowed_label_ids FROM organization_visitor_link_policies WHERE organization_id = ?');
  const writePolicy = db.prepare(`INSERT INTO organization_visitor_link_policies (organization_id, mode, version, allowed_label_ids)
    VALUES (?, ?, ?, ?) ON CONFLICT(organization_id) DO UPDATE SET mode = excluded.mode, version = excluded.version,
      allowed_label_ids = excluded.allowed_label_ids`);
  const placement = db.prepare('SELECT organization_id FROM organization_boards WHERE board_id = ?');
  const eligibleBoard = db.prepare(`SELECT scope.organization_id, scope.space_id
    FROM organization_boards scope
    JOIN boards b ON b.id = scope.board_id AND b.archived = 0 AND b.owner_id = :ownerId
    JOIN board_members owner ON owner.board_id = b.id AND owner.user_id = b.owner_id AND owner.role = 'owner'
    JOIN organization_members member ON member.organization_id = scope.organization_id AND member.user_id = b.owner_id
    WHERE scope.board_id = :boardId
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users account WHERE account.user_id = b.owner_id AND account.active = 0)`);
  const binding = db.prepare('SELECT organization_id, stamp FROM board_visitor_link_organizations WHERE link_id = ?');
  const insertBinding = db.prepare('INSERT INTO board_visitor_link_organizations (link_id, organization_id, stamp) VALUES (?, ?, ?)');
  const updateBinding = db.prepare('UPDATE board_visitor_link_organizations SET stamp = ? WHERE link_id = ? AND organization_id = ?');
  const registryExists = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE lower(name) = 'organization_sso_policies'");

  function ssoVersion(organizationId) {
    // The operator's registry must pass startup validation before it can permit visitor links.
    if (!readSsoPolicy && registryExists.get()) return null;
    const current = readSsoPolicy?.(organizationId);
    if (!current) return 0;
    if (current.enforced !== 0 && !rules.settings().visitorsUnderSso) return null;
    return (current.enforced === 0 || options.permits(organizationId, current)) && Number.isSafeInteger(current.version) && current.version > 0 ? current.version : null;
  }

  function adminState(organizationId) {
    const current = policy.get(organizationId);
    const saved = current ? JSON.parse(current.allowed_label_ids) : [];
    const available = Boolean(enabled) && rules.allowsVisitors('read') && ssoVersion(organizationId) !== null;
    const published = publishedLabels(organizationId);
    const labels = published.filter(label => label.restrictReplication !== true).map(({ id, name }) => ({ id, name }));
    return {
      mode: current?.mode ?? 'closed', version: current?.version ?? 0, available,
      contributionAvailable: available && Boolean(contributionEnabled) && rules.allowsVisitors('contribute'),
      allowedLabelIds: saved.filter(id => id !== unclassified), labels,
      unclassified: saved.includes(unclassified), unclassifiedAvailable: published.length === 0,
      ...(!rules.allowsVisitors('read') && { closedByApplication: true }),
    };
  }

  /** Lire l’état revient à qui administre ; ouvrir l’espace vers l’extérieur, à son seul propriétaire. */
  function authorize(principal, organizationId, requireRole = requireOrganizationOwner) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireRole(organizationId, principal.accountId, principal);
  }

  /** L’empreinte qui autorise un lien, ou ce qui le ferme : la personne qui partage doit savoir à qui s’adresser. */
  const closedBySso = () => ({ refusal: !rules.settings().visitorsUnderSso ? 'application-sso' : options.installed() ? 'sso' : 'sso-not-installed' });
  function judge(boardId, ownerId, role) {
    if (!enabled || (role !== 'read' && (role !== 'contribute' || !contributionEnabled))) return { refusal: 'installation' };
    if (!rules.allowsVisitors(role)) return { refusal: 'application' };
    const location = eligibleBoard.get({ boardId, ownerId });
    // Une image antérieure a pu laisser un invité posséder et partager un tableau de l’espace.
    if (!location) return { refusal: 'unavailable' };
    if (ownedByGuest(boardId, ownerId)) return { refusal: 'guest' };
    const { organization_id: organizationId, space_id: spaceId } = location;
    const current = policy.get(organizationId);
    const sso = ssoVersion(organizationId);
    if (!current || (current.mode !== 'contribute' && (current.mode !== 'read' || role !== 'read'))) return sso === null ? closedBySso() : { refusal: 'policy' };
    if (sso === null) return closedBySso();
    const scope = classification(boardId, organizationId);
    if (scope?.restricted === true) return { refusal: 'restricted' };
    const allowed = JSON.parse(current.allowed_label_ids);
    // L’espace n’a publié aucun niveau : jamais un tableau non classé d’un espace qui en a.
    const withoutLabels = scope?.catalogVersion === 0 && scope.labelId === null && allowed.includes(unclassified);
    if (!scope?.labelId && !withoutLabels) return { refusal: 'unclassified' };
    if (!Number.isSafeInteger(scope.catalogVersion) || (!withoutLabels && scope.catalogVersion < 1)
      || !Number.isSafeInteger(scope.version) || scope.version < 0 || scope.restricted !== false
      || (!withoutLabels && ![scope.labelId, scope.floorId ?? scope.labelId].every(id => allowed.includes(id)))) return { refusal: 'classification' };
    // Sans réglage touché, l’empreinte reste celle des images antérieures. Avec lui, elles ne la reconnaissent pas : le lien s’y ferme.
    const { revision } = options.current(organizationId);
    const stamp = JSON.stringify({ boardId, ownerId, spaceId, role, policyVersion: current.version, ssoVersion: sso,
      labelId: scope.labelId, catalogVersion: scope.catalogVersion, classificationVersion: scope.version, ...(revision > 0 && { optionsRevision: revision }) });
    return { organizationId, stamp };
  }
  const basis = (boardId, ownerId, role) => {
    const { refusal, ...guard } = judge(boardId, ownerId, role);
    return refusal ? null : guard;
  };

  if (readSsoPolicy && registryExists.get()) {
    // The supported SSO operator can change policy on a stopped copy of the database.
    transaction(() => {
      const issued = db.prepare('SELECT DISTINCT organization_id AS id FROM board_visitor_link_organizations').all();
      const permitted = Object.fromEntries(issued.filter(({ id }) => ssoVersion(id) !== null).map(({ id }) => [id, options.current(id).revision]));
      db.prepare(`DELETE FROM board_visitor_links WHERE id IN (
        SELECT guard.link_id FROM board_visitor_link_organizations guard
        LEFT JOIN main.organization_sso_policies sso ON sso.organization_id = guard.organization_id
        LEFT JOIN json_each(?) permitted ON permitted.key = guard.organization_id
        WHERE permitted.key IS NULL OR coalesce(json_extract(guard.stamp, '$.optionsRevision'), 0) IS NOT permitted.value
          OR json_extract(guard.stamp, '$.ssoVersion') IS NOT coalesce(sso.version, 0)
      )`).run(JSON.stringify(permitted));
    });
  }

  const retire = db.prepare('DELETE FROM board_visitor_links WHERE id IN (SELECT link_id FROM board_visitor_link_organizations WHERE organization_id = ?)');

  return {
    /** Les niveaux ouverts aux visiteurs, tels que le propriétaire les a réglés ; `null` : sans classification. */
    admits(organizationId) {
      const current = policy.get(organizationId);
      const allowed = current && current.mode !== 'closed' ? JSON.parse(current.allowed_label_ids) : [];
      return labelId => allowed.includes(labelId ?? unclassified);
    },
    retireLinks: organizationId => retire.run(organizationId),
    /** Durée la plus longue d’un lien de ce tableau, en heures. */
    maximumHours(boardId) {
      const organizationId = placement.get(boardId)?.organization_id;
      return Math.min(rules.settings().visitorMaxHours, organizationId ? options.current(organizationId).maxHours : longestMaximumHours);
    },
    organizationOf(boardId) { return placement.get(boardId)?.organization_id ?? null; },
    basis,
    refusal: (boardId, ownerId, role) => judge(boardId, ownerId, role).refusal,
    bind(linkId, guard) { insertBinding.run(linkId, guard.organizationId, guard.stamp); },
    /** Le droit d’un lien encore autorisé change : son empreinte le suit. */
    rebind(linkId, guard) { updateBinding.run(guard.stamp, linkId, guard.organizationId); },
    authorized(linkId, boardId, ownerId, role) {
      const saved = binding.get(linkId);
      if (!saved) return false;
      const current = basis(boardId, ownerId, role);
      return saved.organization_id === current?.organizationId && saved.stamp === current.stamp;
    },
    read(organizationId, principal) {
      return transaction(() => {
        authorize(principal, organizationId, requireOrganizationAdministrator);
        return adminState(organizationId);
      }, 'DEFERRED');
    },
    change(organizationId, principal, input) {
      const { mode, expectedVersion, unclassified: withoutLabels, allowedLabelIds: labelIds } = organizationVisitorPolicyInput(input);
      const allowedLabelIds = withoutLabels ? [unclassified] : labelIds;
      return transaction(() => {
        authorize(principal, organizationId);
        const current = adminState(organizationId);
        if (current.version !== expectedVersion) throw new RequestError(409, 'visitor_link_policy_changed',
          'Le réglage de partage par lien a changé. Actualisez-le avant de continuer.');
        if (mode !== 'closed') {
          if (!current.available || (mode === 'contribute' && !current.contributionAvailable)) {
            throw new RequestError(409, 'visitor_link_policy_unavailable',
              'Ce mode de partage par lien est indisponible avec les réglages HTTPS ou SSO actuels.');
          }
          const eligible = new Set(current.labels.map(label => label.id));
          if (allowedLabelIds.some(id => id === unclassified ? !current.unclassifiedAvailable : !eligible.has(id))) {
            throw new RequestError(409, 'visitor_link_policy_classification_unavailable',
              'Choisissez des niveaux de classification publiés qui autorisent le partage par lien.');
          }
        }
        const labels = JSON.stringify(allowedLabelIds);
        if (mode === current.mode && labels === (policy.get(organizationId)?.allowed_label_ids ?? '[]')) return current;
        const version = current.version + 1;
        writePolicy.run(organizationId, mode, version, labels);
        recordEvent(organizationId, { type: 'organization.visitor_links.changed', actorId: principal.accountId });
        return adminState(organizationId);
      });
    },
  };
}

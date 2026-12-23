import { invalid, RequestError, requireRecord } from './validation.mjs';

export const organizationActivityAudienceSchema = `
  CREATE TABLE IF NOT EXISTS organization_activity_audience_policies (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_activity_audience_organization (
    audience_id TEXT PRIMARY KEY REFERENCES board_activity_audiences(id) ON DELETE CASCADE,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    sponsor_session_hash TEXT NOT NULL CHECK (length(sponsor_session_hash) = 64 AND sponsor_session_hash NOT GLOB '*[^0-9a-f]*'),
    basis TEXT NOT NULL CHECK (json_valid(basis))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_activity_audience_organization_by_org
    ON board_activity_audience_organization(organization_id);
  CREATE INDEX IF NOT EXISTS board_activity_audience_organization_by_sponsor
    ON board_activity_audience_organization(sponsor_session_hash);
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_sponsor_ended AFTER DELETE ON sessions
  BEGIN
    DELETE FROM board_activity_audiences WHERE id IN (
      SELECT audience_id FROM board_activity_audience_organization WHERE sponsor_session_hash = OLD.token_hash);
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_catalog_changed
  AFTER UPDATE OF published_version ON organization_classifications
  WHEN OLD.published_version IS NOT NEW.published_version
  BEGIN
    DELETE FROM board_activity_audiences WHERE id IN (
      SELECT audience_id FROM board_activity_audience_organization WHERE organization_id = NEW.organization_id);
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_classification_added AFTER INSERT ON board_classifications
  BEGIN
    DELETE FROM board_activity_audiences WHERE board_id = NEW.board_id
      AND EXISTS (SELECT 1 FROM board_activity_audience_organization
        WHERE audience_id = board_activity_audiences.id AND organization_id = NEW.organization_id);
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_classification_changed
  AFTER UPDATE OF version ON board_classifications WHEN OLD.version IS NOT NEW.version
  BEGIN
    DELETE FROM board_activity_audiences WHERE board_id = NEW.board_id
      AND EXISTS (SELECT 1 FROM board_activity_audience_organization
        WHERE audience_id = board_activity_audiences.id AND organization_id = NEW.organization_id);
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_attached AFTER INSERT ON organization_boards
  BEGIN
    DELETE FROM board_activity_audiences WHERE board_id = NEW.board_id;
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_moved
  AFTER UPDATE OF organization_id, space_id ON organization_boards
  WHEN OLD.organization_id IS NOT NEW.organization_id OR OLD.space_id IS NOT NEW.space_id
  BEGIN
    DELETE FROM board_activity_audiences WHERE board_id = NEW.board_id;
  END;
  CREATE TRIGGER IF NOT EXISTS board_activity_audience_organization_detached AFTER DELETE ON organization_boards
  BEGIN
    DELETE FROM board_activity_audiences WHERE board_id = OLD.board_id;
  END;
`;

export function organizationActivityAudienceInput(value) {
  const { enabled, expectedVersion } = requireRecord(value);
  if (Object.keys(value).length !== 2 || typeof enabled !== 'boolean'
    || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER) {
    throw invalid('Réglage de participation sur invitation invalide.');
  }
  return { enabled, expectedVersion };
}

export function createOrganizationActivityAudience(db, {
  enabled: instanceEnabled, transaction, requireOrganizationOwner, requireOrganizationAdministrator, requireCurrentSession, readSsoPolicy, classification, recordEvent, ownedByGuest = () => false,
}) {
  const policy = db.prepare('SELECT enabled, version FROM organization_activity_audience_policies WHERE organization_id = ?');
  const writePolicy = db.prepare(`INSERT INTO organization_activity_audience_policies (organization_id, enabled, version) VALUES (?, ?, ?)
    ON CONFLICT(organization_id) DO UPDATE SET enabled = excluded.enabled, version = excluded.version`);
  const revokeOrganization = db.prepare(`DELETE FROM board_activity_audiences WHERE id IN (
    SELECT audience_id FROM board_activity_audience_organization WHERE organization_id = ?)`);
  const session = db.prepare(`SELECT s.expires_at FROM sessions s
    JOIN organization_members o ON o.organization_id = ? AND o.user_id = s.user_id
    JOIN board_members b ON b.board_id = ? AND b.user_id = s.user_id AND b.role = 'owner'
    WHERE s.token_hash = ? AND s.user_id = ? AND s.expires_at > ?`);
  const registryExists = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE lower(name) = 'organization_sso_policies'");
  const bind = db.prepare(`INSERT INTO board_activity_audience_organization (audience_id, organization_id, sponsor_session_hash, basis)
    VALUES (?, ?, ?, ?)`);

  function ssoVersion(organizationId) {
    // The operator owns the SSO registry. A registry appearing after startup has not passed startup validation.
    if (!readSsoPolicy && registryExists.get()) return null;
    const current = readSsoPolicy?.(organizationId);
    if (!current) return 0;
    return current.enforced === 0 ? current.version : null;
  }

  function adminState(organizationId) {
    const current = policy.get(organizationId);
    return { enabled: current?.enabled === 1, version: current?.version ?? 0,
      available: instanceEnabled && ssoVersion(organizationId) !== null };
  }

  /** Lire l’état revient à qui administre ; ouvrir l’espace vers l’extérieur, à son seul propriétaire. */
  function authorize(principal, organizationId, requireRole = requireOrganizationOwner) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireRole(organizationId, principal.accountId, principal);
  }

  function basis(board, sessionHash, time) {
    if (!instanceEnabled || !sessionHash) return null;
    const organizationId = board.organization_id;
    const current = policy.get(organizationId);
    if (current?.enabled !== 1) return null;
    const sso = ssoVersion(organizationId);
    if (sso === null) return null;
    const sponsor = session.get(organizationId, board.board_id, sessionHash, board.owner_id, time);
    if (!sponsor || ownedByGuest(board.board_id, board.owner_id)) return null;
    const scope = classification(board.board_id, organizationId);
    if (scope.restricted) return null;
    return { tag: JSON.stringify([organizationId, board.space_id, current.version, sso, scope.catalogVersion, scope.version]),
      sessionExpiresAt: sponsor.expires_at };
  }

  if (readSsoPolicy) {
    // The operator changes SSO on a stopped copy. Reclaim stale capacity once,
    // only after the registry has passed startup validation. Slot 3 is the SSO version in basis().
    transaction(() => db.prepare(`DELETE FROM board_activity_audiences WHERE id IN (
      SELECT guard.audience_id FROM board_activity_audience_organization guard
      LEFT JOIN main.organization_sso_policies sso ON sso.organization_id = guard.organization_id
      WHERE sso.enforced IS 1 OR json_extract(guard.basis, '$[3]') IS NOT COALESCE(sso.version, 0)
    )`).run());
  }

  return {
    basis,
    bind(audienceId, organizationId, sessionHash, guard) {
      bind.run(audienceId, organizationId, sessionHash, guard);
    },
    eligible(audience, time) {
      if (!audience.organization_id) return audience.guard_organization_id === null;
      if (audience.guard_organization_id !== audience.organization_id || !audience.guard_basis) return false;
      return basis(audience, audience.sponsor_session_hash, time)?.tag === audience.guard_basis;
    },
    read(organizationId, principal) {
      return transaction(() => {
        authorize(principal, organizationId, requireOrganizationAdministrator);
        return adminState(organizationId);
      }, 'DEFERRED');
    },
    change(organizationId, principal, { enabled, expectedVersion }) {
      return transaction(() => {
        authorize(principal, organizationId);
        const current = adminState(organizationId);
        if (current.version !== expectedVersion) throw new RequestError(409, 'activity_audience_policy_changed',
          'La politique de participation a changé. Actualisez-la avant de continuer.');
        if (enabled === current.enabled) return current;
        if (enabled && !current.available) throw new RequestError(409, 'activity_audience_policy_unavailable',
          'Les invitations externes sont indisponibles avec les réglages HTTPS ou SSO actuels.');
        writePolicy.run(organizationId, Number(enabled), current.version + 1);
        if (!enabled) revokeOrganization.run(organizationId);
        recordEvent(organizationId, { type: `organization.activity_audience.${enabled ? 'enabled' : 'disabled'}`,
          actorId: principal.accountId });
        return adminState(organizationId);
      });
    },
  };
}

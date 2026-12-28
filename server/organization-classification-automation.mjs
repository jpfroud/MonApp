import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

export const organizationClassificationAutomationSchema = `
  CREATE TABLE IF NOT EXISTS organization_classification_automation (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version >= 1),
    published_version INTEGER NOT NULL CHECK (published_version BETWEEN 0 AND version),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    draft_enabled INTEGER CHECK (draft_enabled IS NULL OR (draft_enabled IN (0, 1) AND draft_enabled <> enabled))
  ) STRICT, WITHOUT ROWID;
`;

function changed() {
  return new RequestError(409, 'automation_changed', 'La politique ou les réglages d’analyse ont changé. Actualisez-les puis réessayez.');
}

function scheduleRequired() {
  return new RequestError(409, 'automation_schedule_required', 'Activez les analyses planifiées avant de publier le classement automatique.');
}

function fields(value, expected) {
  const record = requireRecord(value);
  if (Object.keys(record).length !== expected.length || expected.some(key => !Object.hasOwn(record, key))) {
    throw invalid('Les champs du classement automatique sont invalides.');
  }
  return record;
}

function version(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalid('La version du classement automatique est invalide.');
  return value;
}

function projection(row) {
  return {
    version: row.version ?? 0, publishedVersion: row.published_version ?? 0, enabled: row.enabled === 1,
    draftEnabled: row.draft_enabled == null ? null : row.draft_enabled === 1,
  };
}

export function createOrganizationClassificationAutomation(db) {
  const policyColumns = 'p.version, p.published_version, p.enabled, p.draft_enabled';
  const byOrganization = `FROM organizations o LEFT JOIN organization_classification_automation p ON p.organization_id = o.id`;
  const policy = db.prepare(`SELECT ${policyColumns} ${byOrganization} WHERE o.id = ?`);
  const review = db.prepare(`SELECT ${policyColumns}, c.published,
    COALESCE(c.published_version, 0) AS catalog_version, COALESCE(d.version, 0) AS discovery_version,
    COALESCE(s.version, 0) AS schedule_version, COALESCE(s.enabled, 0) AS schedule_enabled
    ${byOrganization}
    LEFT JOIN organization_classifications c ON c.organization_id = o.id
    LEFT JOIN organization_discovery d ON d.organization_id = o.id
    LEFT JOIN organization_discovery_schedule s ON s.organization_id = o.id
    WHERE o.id = ?`);
  const addDraft = db.prepare(`INSERT INTO organization_classification_automation (organization_id, version, published_version, enabled, draft_enabled)
    VALUES (?, 1, 0, 0, ?) RETURNING version, published_version, enabled, draft_enabled`);
  const updateDraft = db.prepare(`UPDATE organization_classification_automation SET version = version + 1, draft_enabled = ?
    WHERE organization_id = ? AND version = ? RETURNING version, published_version, enabled, draft_enabled`);
  const publishDraft = db.prepare(`UPDATE organization_classification_automation SET version = version + 1,
    published_version = published_version + 1, enabled = draft_enabled, draft_enabled = NULL
    WHERE organization_id = ? AND version = ? RETURNING version, published_version, enabled, draft_enabled`);
  const boardInputs = db.prepare(`SELECT opened.board_id IS NULL AS closed, a.label_id AS currentLabel, j.board_id IS NOT NULL AS hasResult,
    CASE WHEN automatic.board_id IS NULL THEN a.label_id ELSE automatic.base_label_id END AS manualFloor,
    json_extract(j.result, '$.suggestion.id') AS suggestion
    FROM organization_boards placement JOIN boards b ON b.id = placement.board_id AND b.archived = 0
    LEFT JOIN board_members opened ON opened.board_id = b.id AND opened.user_id = @reader
    LEFT JOIN board_classifications a ON a.board_id = b.id AND a.organization_id = placement.organization_id
    LEFT JOIN board_automatic_classifications automatic ON automatic.board_id = b.id AND automatic.organization_id = placement.organization_id
    LEFT JOIN board_discovery_jobs j ON j.board_id = b.id AND j.organization_id = placement.organization_id
      AND @scheduleEnabled = 1 AND j.result IS NOT NULL AND j.board_revision = b.revision
      AND j.catalog_version = @catalogVersion AND j.discovery_version = @discoveryVersion
      AND j.classification_version = COALESCE(a.version, 0)
    WHERE placement.organization_id = @organizationId`);

  function requireTransaction() {
    if (!db.isTransaction) throw new Error('Le classement automatique exige une transaction SQLite.');
  }

  function readRow(statement, organizationId) {
    const row = statement.get(identifier(organizationId));
    if (!row) throw new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
    return row;
  }

  function atVersion(row, expected) {
    const automation = projection(row);
    if (automation.version !== version(expected)) throw changed();
    return automation;
  }

  function reviewScope(organizationId, expected) {
    requireTransaction();
    const row = readRow(review, organizationId);
    return {
      automation: atVersion(row, expected), publishedCatalog: row.published, catalogVersion: row.catalog_version,
      discoveryVersion: row.discovery_version, scheduleVersion: row.schedule_version, scheduleEnabled: row.schedule_enabled === 1,
    };
  }

  function updated(row) {
    if (!row) throw changed();
    return projection(row);
  }

  return {
    read(organizationId) {
      return projection(readRow(policy, organizationId));
    },
    save(organizationId, input) {
      const { expectedVersion, enabled } = fields(input, ['expectedVersion', 'enabled']);
      if (typeof enabled !== 'boolean') throw invalid('Choisissez une activation ou une désactivation.');
      const { automation, scheduleEnabled } = reviewScope(organizationId, expectedVersion);
      const next = enabled === automation.enabled ? null : enabled;
      if (next === true && !scheduleEnabled) throw scheduleRequired();
      if (next === automation.draftEnabled) return automation;
      const storedDraft = next === null ? null : Number(next);
      return updated(automation.version === 0 ? addDraft.get(organizationId, storedDraft) : updateDraft.get(storedDraft, organizationId, automation.version));
    },
    discard(organizationId, input) {
      requireTransaction();
      const { expectedVersion } = fields(input, ['expectedVersion']);
      const automation = atVersion(readRow(policy, organizationId), expectedVersion);
      return automation.draftEnabled === null ? automation : updated(updateDraft.get(null, organizationId, automation.version));
    },
    /** `reader` : les tableaux qu’il n’ouvre pas ne comptent qu’en bloc, sans rien dire de ce que leur analyse a trouvé. */
    impact(organizationId, input, reader) {
      const { expectedVersion } = fields(input, ['expectedVersion']);
      const scope = reviewScope(organizationId, expectedVersion);
      const { catalogVersion, discoveryVersion, scheduleVersion, scheduleEnabled } = scope;
      const { version, draftEnabled } = scope.automation;
      const catalog = JSON.parse(scope.publishedCatalog);
      const ranks = new Map((catalog?.labels ?? []).map(({ id }, index) => [id, index + 1]));
      const impact = { version, catalogVersion, discoveryVersion, scheduleVersion, scheduleEnabled, draftEnabled,
        total: 0, current: 0, promotions: 0, demotions: 0, unchanged: 0, pending: 0 };
      for (const board of boardInputs.iterate({ organizationId, reader, catalogVersion, discoveryVersion, scheduleEnabled: Number(scheduleEnabled) })) {
        if (board.closed) { impact.closed = (impact.closed ?? 0) + 1; continue; }
        impact.total++;
        const currentRank = board.currentLabel === null ? 0 : ranks.get(board.currentLabel);
        const floorRank = board.manualFloor === null ? 0 : ranks.get(board.manualFloor);
        const suggestedRank = board.suggestion === null ? 0 : ranks.get(board.suggestion);
        if (!board.hasResult || [currentRank, floorRank, suggestedRank].some(rank => rank === undefined)) {
          impact.pending++;
          continue;
        }
        impact.current++;
        const proposedRank = draftEnabled === true ? Math.max(floorRank, suggestedRank) : currentRank;
        if (proposedRank > currentRank) impact.promotions++;
        else if (proposedRank < currentRank) impact.demotions++;
        else impact.unchanged++;
      }
      return impact;
    },
    publish(organizationId, input) {
      const expected = fields(input, ['expectedVersion', 'catalogVersion', 'discoveryVersion', 'scheduleVersion']);
      const dependencies = ['catalogVersion', 'discoveryVersion', 'scheduleVersion'];
      const expectedVersions = dependencies.map(key => version(expected[key]));
      const scope = reviewScope(organizationId, expected.expectedVersion);
      if (dependencies.some((key, index) => expectedVersions[index] !== scope[key])) {
        throw changed();
      }
      if (scope.automation.draftEnabled === null) return { automation: scope.automation, changed: false };
      if (scope.automation.draftEnabled && !scope.scheduleEnabled) throw scheduleRequired();
      return { automation: updated(publishDraft.get(organizationId, scope.automation.version)), changed: true };
    },
  };
}

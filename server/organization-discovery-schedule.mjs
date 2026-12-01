import { randomUUID } from 'node:crypto';
import { invalid, RequestError, requireRecord } from './validation.mjs';

const intervalMinutes = 45;
const intervalMs = intervalMinutes * 60_000;
const leaseMs = 15_000;
const initialRetryMs = 5_000;
const maximumRetryMs = 5 * 60_000;
const maximumFailures = 6;
const storedResultBytes = 1024;

export const organizationDiscoveryScheduleSchema = `
  CREATE TABLE IF NOT EXISTS organization_discovery_schedule (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS board_discovery_jobs (
    board_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organization_discovery_schedule(organization_id) ON DELETE CASCADE,
    available_at INTEGER NOT NULL CHECK (available_at >= 0),
    lease_token TEXT,
    lease_until INTEGER,
    failures INTEGER NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND ${maximumFailures}),
    checked_at INTEGER,
    board_revision INTEGER,
    catalog_version INTEGER,
    discovery_version INTEGER,
    classification_version INTEGER,
    result TEXT CHECK (result IS NULL OR (length(CAST(result AS BLOB)) <= ${storedResultBytes} AND json_valid(result) AND json_type(result) = 'object')),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id) ON DELETE CASCADE,
    CHECK ((lease_token IS NULL AND lease_until IS NULL) OR
      (lease_token IS NOT NULL AND lease_until IS NOT NULL AND lease_until = available_at)),
    CHECK ((result IS NULL AND checked_at IS NULL AND board_revision IS NULL AND catalog_version IS NULL
      AND discovery_version IS NULL AND classification_version IS NULL) OR
      (result IS NOT NULL AND checked_at IS NOT NULL AND board_revision IS NOT NULL AND catalog_version IS NOT NULL
      AND discovery_version IS NOT NULL AND classification_version IS NOT NULL))
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS board_discovery_jobs_due ON board_discovery_jobs(available_at, board_id);
  CREATE INDEX IF NOT EXISTS board_discovery_jobs_by_org ON board_discovery_jobs(organization_id, board_id);

  CREATE TRIGGER IF NOT EXISTS board_discovery_archive AFTER UPDATE OF archived ON boards
    WHEN NEW.archived <> 0 AND OLD.archived = 0
    BEGIN
      DELETE FROM board_discovery_jobs WHERE board_id = NEW.id;
    END;
`;

const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const labelIdPattern = /^[a-z0-9_-]{1,64}$/u;
const labelColors = new Set(['neutral', 'teal', 'blue', 'amber', 'violet', 'red']);

function policy(row) {
  return { version: row?.version ?? 0, enabled: row?.enabled === 1, intervalMinutes };
}

function scanResult(result, snapshot) {
  if (!result || !snapshot || ![result.version, result.matchedRules, result.matchedObjects,
    snapshot.boardRevision, snapshot.catalogVersion, snapshot.classificationVersion].every(nonnegative) || result.matchedRules > 100) return null;
  const { version, matchedRules, matchedObjects, suggestion } = result;
  if (suggestion === undefined) return { version, matchedRules, matchedObjects };
  if (!suggestion || typeof suggestion !== 'object') return null;
  const { id, name, color, rank, currentRank, catalogVersion, boardRevision } = suggestion;
  if (typeof id !== 'string' || !labelIdPattern.test(id) || typeof name !== 'string' || !name.isWellFormed() || !name.length
    || name.length > 48 || !labelColors.has(color) || !nonnegative(rank) || !nonnegative(currentRank) || rank < 1 || rank > 30
    || currentRank > 30 || catalogVersion !== snapshot.catalogVersion || boardRevision !== snapshot.boardRevision) return null;
  return { version, matchedRules, matchedObjects, suggestion: { id, name, color, rank, currentRank, catalogVersion, boardRevision } };
}

export function createOrganizationDiscoverySchedule(db, { transaction, now = Date.now }) {
  const getPolicy = db.prepare('SELECT version, enabled FROM organization_discovery_schedule WHERE organization_id = ?');
  const setPolicy = db.prepare(`INSERT INTO organization_discovery_schedule (organization_id, version, enabled) VALUES (?, ?, ?)
    ON CONFLICT (organization_id) DO UPDATE SET version = excluded.version, enabled = excluded.enabled`);
  const eligibleBoards = `SELECT placement.board_id, placement.organization_id, @time
    FROM organization_boards placement JOIN boards b ON b.id = placement.board_id AND b.archived = 0
    JOIN organization_discovery_schedule p ON p.organization_id = placement.organization_id AND p.enabled = 1
    WHERE placement.organization_id = @organizationId`;
  const seed = db.prepare(`INSERT INTO board_discovery_jobs (board_id, organization_id, available_at) ${eligibleBoards}
    ON CONFLICT (board_id) DO NOTHING`);
  const add = db.prepare(`INSERT INTO board_discovery_jobs (board_id, organization_id, available_at) ${eligibleBoards} AND placement.board_id = @boardId
    ON CONFLICT (board_id) DO NOTHING`);
  const removeOrganization = db.prepare('DELETE FROM board_discovery_jobs WHERE organization_id = ?');
  const refreshJobs = db.prepare(`UPDATE board_discovery_jobs SET available_at = MIN(available_at, @time), failures = 0,
    lease_token = NULL, lease_until = NULL
    WHERE organization_id = @organizationId AND (lease_until IS NULL OR lease_until <= @time)`);

  const activeJobs = `SELECT j.*, b.revision AS active_revision, p.version AS policy_version,
      COALESCE(d.version, 0) AS active_discovery_version, COALESCE(c.published_version, 0) AS active_catalog_version,
      COALESCE(a.version, 0) AS active_classification_version
    FROM board_discovery_jobs j JOIN boards b ON b.id = j.board_id AND b.archived = 0
    JOIN organization_discovery_schedule p ON p.organization_id = j.organization_id AND p.enabled = 1
    LEFT JOIN organization_discovery d ON d.organization_id = j.organization_id
    LEFT JOIN organization_classifications c ON c.organization_id = j.organization_id
    LEFT JOIN board_classifications a ON a.board_id = j.board_id AND a.organization_id = j.organization_id`;
  const hasDueJob = db.prepare('SELECT 1 FROM board_discovery_jobs WHERE available_at <= ? LIMIT 1');
  const nextJob = db.prepare(`${activeJobs} WHERE j.available_at <= ? ORDER BY j.available_at, j.board_id LIMIT 1`);
  const lock = db.prepare('UPDATE board_discovery_jobs SET lease_token = ?, lease_until = ?, available_at = ? WHERE board_id = ?');
  const getLeased = db.prepare(`${activeJobs} WHERE j.board_id = ? AND j.organization_id = ? AND j.lease_token = ? AND j.lease_until > ?`);
  const reschedule = db.prepare(`UPDATE board_discovery_jobs SET available_at = ?, failures = ?, lease_token = NULL, lease_until = NULL
    WHERE board_id = ? AND lease_token = ?`);
  const complete = db.prepare(`UPDATE board_discovery_jobs SET available_at = ?, failures = 0, lease_token = NULL, lease_until = NULL,
    checked_at = ?, board_revision = ?, catalog_version = ?, discovery_version = ?, classification_version = ?, result = ?
    WHERE board_id = ? AND lease_token = ?`);
  const expedite = db.prepare(`UPDATE board_discovery_jobs SET available_at = MIN(available_at, ?)
    WHERE board_id = ? AND organization_id = ? AND lease_token IS NULL`);
  const latestResult = db.prepare(`${activeJobs} WHERE j.board_id = ? AND j.organization_id = ? AND j.result IS NOT NULL`);

  function requireTransaction() {
    if (!db.isTransaction) throw new Error('Une modification du planning de détection exige une transaction SQLite.');
  }

  function isCurrentJob(job, row) {
    return job.policyVersion === row.policy_version && job.discoveryVersion === row.active_discovery_version
      && job.catalogVersion === row.active_catalog_version;
  }

  function retry(row, time) {
    const delay = Math.min(maximumRetryMs, initialRetryMs * 2 ** row.failures);
    reschedule.run(time + delay, Math.min(maximumFailures, row.failures + 1), row.board_id, row.lease_token);
  }

  return {
    read(organizationId) { return policy(getPolicy.get(organizationId)); },
    save(organizationId, input) {
      requireTransaction();
      const { expectedVersion, enabled } = requireRecord(input);
      if (Object.keys(input).length !== 2 || !nonnegative(expectedVersion) || typeof enabled !== 'boolean') {
        throw invalid('La version et l’activation du planning sont requises.');
      }
      const previous = policy(getPolicy.get(organizationId));
      if (expectedVersion !== previous.version) {
        throw new RequestError(409, 'discovery_schedule_changed', 'Le planning de détection a changé. Actualisez-le puis réessayez.');
      }
      if (previous.enabled === enabled) return { schedule: previous, changed: false };
      const version = previous.version + 1;
      setPolicy.run(organizationId, version, Number(enabled));
      if (enabled) seed.run({ organizationId, time: now() });
      else removeOrganization.run(organizationId);
      return { schedule: { version, enabled, intervalMinutes }, changed: true };
    },
    refresh(organizationId) {
      requireTransaction();
      refreshJobs.run({ organizationId, time: now() });
    },
    enqueue(boardId, organizationId) {
      requireTransaction();
      add.run({ boardId, organizationId, time: now() });
    },
    claim() {
      // Polling an idle queue stays read-only. Reservation repeats the check under the write lock.
      if (!hasDueJob.get(now())) return null;
      return transaction(() => {
        const time = now();
        const row = nextJob.get(time);
        if (!row) return null;
        const token = randomUUID();
        const expiresAt = time + leaseMs;
        lock.run(token, expiresAt, expiresAt, row.board_id);
        return { token, boardId: row.board_id, organizationId: row.organization_id, policyVersion: row.policy_version,
          discoveryVersion: row.active_discovery_version, catalogVersion: row.active_catalog_version };
      }, 'IMMEDIATE');
    },
    finish(job, { result, snapshot }, onFinished) {
      return transaction(() => {
        const time = now();
        const row = getLeased.get(job.boardId, job.organizationId, job.token, time);
        if (!row) return false;
        if (!isCurrentJob(job, row) || (nonnegative(result?.version) && result.version !== job.discoveryVersion)
          || (nonnegative(snapshot?.catalogVersion) && snapshot.catalogVersion !== job.catalogVersion)) {
          reschedule.run(time, 0, row.board_id, row.lease_token);
          return false;
        }
        const sanitized = scanResult(result, snapshot);
        const encoded = sanitized && JSON.stringify(sanitized);
        if (!encoded || Buffer.byteLength(encoded) > storedResultBytes || snapshot.boardRevision > row.active_revision) {
          retry(row, time);
          return false;
        }
        complete.run(time + intervalMs, time, snapshot.boardRevision, snapshot.catalogVersion, sanitized.version,
          snapshot.classificationVersion, encoded, row.board_id, row.lease_token);
        onFinished?.(sanitized, snapshot);
        return true;
      }, 'IMMEDIATE');
    },
    fail(job) {
      return transaction(() => {
        const time = now();
        const row = getLeased.get(job.boardId, job.organizationId, job.token, time);
        if (!row) return false;
        if (isCurrentJob(job, row)) retry(row, time);
        else reschedule.run(time, 0, row.board_id, row.lease_token);
        return true;
      }, 'IMMEDIATE');
    },
    revisit(boardId, organizationId) {
      requireTransaction();
      expedite.run(now() + initialRetryMs, boardId, organizationId);
    },
    latest(boardId, organizationId) {
      const row = latestResult.get(boardId, organizationId);
      if (!row) return null;
      return { checkedAt: new Date(row.checked_at).toISOString(), boardRevision: row.board_revision, catalogVersion: row.catalog_version,
        current: row.board_revision === row.active_revision && row.catalog_version === row.active_catalog_version
          && row.discovery_version === row.active_discovery_version && row.classification_version === row.active_classification_version,
        result: JSON.parse(row.result) };
    },
  };
}

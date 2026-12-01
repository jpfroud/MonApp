import { invalid } from './validation.mjs';

const keys = new Set(['q', 'status', 'matches', 'level']);
const statuses = new Set(['all', 'current', 'stale', 'pending']);
const matchFilters = new Set(['all', 'present', 'none']);
const unclassified = '~unclassified';
const levelId = /^[a-z0-9_-]{1,64}$/u;
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

export function discoveryReportQuery(params) {
  for (const [key] of params) {
    if (!keys.has(key) || params.getAll(key).length !== 1) throw invalid('Filtre du rapport de détection invalide.');
  }
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? 'all';
  const matches = params.get('matches') ?? 'all';
  const level = params.get('level');
  if (q.length > 80 || !q.isWellFormed() || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(q) ||
    !statuses.has(status) || !matchFilters.has(matches) || (level !== null && level !== unclassified && !levelId.test(level))) {
    throw invalid('Filtre du rapport de détection invalide.');
  }
  return { q: fold(q.trim()), status, matches, level };
}

export function createOrganizationDiscoveryReport(db, { publishedLabels, readSchedule }) {
  const visibleReports = db.prepare(`SELECT b.id, b.name, assignment.label_id, job.checked_at,
    COALESCE(job.board_revision = b.revision AND job.catalog_version = COALESCE(catalog.published_version, 0)
      AND job.discovery_version = COALESCE(discovery.version, 0), 0) AS current_result,
    json_extract(job.result, '$.matchedRules') AS matched_rules, json_extract(job.result, '$.matchedObjects') AS matched_objects
    FROM organization_boards placement JOIN boards b ON b.id = placement.board_id AND b.archived = 0
    JOIN board_members member ON member.board_id = b.id AND member.user_id = @userId AND member.role IN ('owner', 'editor')
    JOIN board_draft_scopes scope ON scope.board_id = b.id AND scope.user_id = member.user_id
    LEFT JOIN board_classifications assignment ON assignment.board_id = b.id AND assignment.organization_id = placement.organization_id
    LEFT JOIN organization_classifications catalog ON catalog.organization_id = placement.organization_id
    LEFT JOIN organization_discovery discovery ON discovery.organization_id = placement.organization_id
    LEFT JOIN board_discovery_jobs job ON job.board_id = b.id AND job.organization_id = placement.organization_id AND @enabled = 1
    WHERE placement.organization_id = @organizationId
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users directory WHERE directory.user_id = member.user_id AND directory.active = 0)`);

  function descriptor(label) {
    return { id: label.id, name: label.name, color: label.color };
  }

  return function read(organizationId, userId, filters) {
    const { enabled: scheduleEnabled } = readSchedule(organizationId);
    const levels = new Map();
    const catalog = publishedLabels(new Set([organizationId])).get(organizationId);
    for (const label of catalog?.values() ?? []) levels.set(label.id, descriptor(label));
    const rows = [];
    for (const row of visibleReports.iterate({ organizationId, userId, enabled: Number(scheduleEnabled) })) {
      if (filters.q && !fold(row.name).includes(filters.q)) continue;
      const classification = levels.get(row.label_id) ?? null;
      if (filters.level !== null && (filters.level === unclassified ? classification !== null : classification?.id !== filters.level)) continue;
      const status = row.checked_at === null ? 'pending' : row.current_result === 1 ? 'current' : 'stale';
      if (filters.status !== 'all' && filters.status !== status) continue;
      if (filters.matches !== 'all' && (status !== 'current' || (row.matched_objects > 0) !== (filters.matches === 'present'))) continue;
      rows.push({ id: row.id, name: row.name, classification,
        analyzedAt: row.checked_at === null ? null : new Date(row.checked_at).toISOString(), status,
        matchedRules: status === 'current' ? row.matched_rules : null, matchedObjects: status === 'current' ? row.matched_objects : null,
      });
    }
    rows.sort((first, second) => first.name.localeCompare(second.name, 'fr', { sensitivity: 'base' }) || first.id.localeCompare(second.id));
    return { scheduleEnabled, levels: [...levels.values()], rows };
  };
}

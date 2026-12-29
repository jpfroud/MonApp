import { createAuditReserves } from './audit-reserves.mjs';
import { longestMaximumHours } from './organization-visitor-options.mjs';

export const administratorLimit = 10;
/** Sans contrat, ou tant que personne n’a rien réglé : exactement les règles d’avant. */
export const untouchedSettings = Object.freeze({ revision: 0, visitorMode: 'contribute', visitorMaxHours: longestMaximumHours, visitorsUnderSso: true, spaceCreation: 'everyone' });

const events = {
  roles: ['application.administrator.added', 'application.administrator.removed'],
  suspensions: ['application.account.suspended', 'application.account.reactivated'],
  spaces: ['application.space.assigned', 'application.space.created'],
  settings: ['application.settings.changed', 'application.settings.reset', 'application.contract.repaired'],
};
/** Le reste, « application.sessions.ended », ne chasse que lui-même. */
export const applicationEvents = [...Object.values(events).flat(), 'application.sessions.ended'];

/** Ce que l’installation impose à tous ses espaces. `installed` se relit : un processus roulant peut voir arriver le contrat. */
export function createApplicationRules(db, installed) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  let reserves;
  function settings() {
    const row = installed() && run(`SELECT revision, visitor_mode AS visitorMode, visitor_max_hours AS visitorMaxHours,
      visitors_under_sso AS visitorsUnderSso, space_creation AS spaceCreation FROM application_settings`).get();
    return row ? { ...row, visitorsUnderSso: row.visitorsUnderSso === 1 } : untouchedSettings;
  }
  const isAdministrator = userId => installed() && run('SELECT 1 FROM application_administrators WHERE user_id = ?').get(userId) !== undefined;

  return {
    installed,
    settings,
    isAdministrator,
    suspendedAccounts: () => new Set(installed() ? run('SELECT user_id FROM application_account_suspensions WHERE suspended_at IS NOT NULL').all().map(row => row.user_id) : []),
    suspendedAt: userId => (installed() && run('SELECT suspended_at AS at FROM application_account_suspensions WHERE user_id = ?').get(userId)?.at) || null,
    allowsVisitors(role) {
      const { visitorMode } = settings();
      return visitorMode === 'contribute' || visitorMode === 'read' && role === 'read';
    },
    allowsSpaceCreation: userId => settings().spaceCreation === 'everyone' || isAdministrator(userId),
    /** Retire les liens que le plafond ne permet pas. Rend leur nombre. */
    retireVisitorLinks() {
      const { revision, visitorMode, visitorMaxHours, visitorsUnderSso } = settings();
      if (!revision) return 0;
      const conditions = ['expires_at - created_at > :longest'];
      if (visitorMode === 'closed') conditions.push('1');
      if (visitorMode === 'read') conditions.push('id IN (SELECT link_id FROM board_visitor_contribution_links)');
      if (!visitorsUnderSso && db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_sso_policies'").get()) {
        conditions.push(`id IN (SELECT guard.link_id FROM board_visitor_link_organizations guard
          JOIN main.organization_sso_policies sso ON sso.organization_id = guard.organization_id WHERE sso.enforced IS NOT 0)`);
      }
      // Sans RETURNING : les visites et le reste partent en cascade, seul le nombre de liens compte.
      const wide = `FROM board_visitor_links WHERE ${conditions.join(' OR ')}`;
      const { total } = db.prepare(`SELECT count(*) AS total ${wide}`).get({ longest: visitorMaxHours * 3_600_000 });
      if (total) db.prepare(`DELETE ${wide}`).run({ longest: visitorMaxHours * 3_600_000 });
      return total;
    },
    record({ type, actorId, subjectId = null, organizationId = null, details = null, at = Date.now() }) {
      if (!applicationEvents.includes(type)) throw new Error(`Unknown application event: ${type}`);
      run('INSERT INTO application_audit (scope, type, actor_id, subject_id, organization_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('installation', type, actorId, subjectId, organizationId, details && JSON.stringify(details), at);
      reserves ??= createAuditReserves(db, { table: 'application_audit', scope: 'scope', reserves: Object.values(events) });
      reserves.trim('installation', type);
    },
  };
}

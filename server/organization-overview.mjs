import { archiveRecoveryWindow } from './board-archive.mjs';

/** Une archive qui ne pourra bientôt plus être restaurée se signale une semaine avant, même sous gel : il ne prolonge pas le délai. */
const archiveNotice = 7 * 24 * 60 * 60 * 1000;

/**
 * Lectures de la page Administration, pour qui administre l’espace : des nombres, des états de réglages et les accès
 * des membres. Aucun titre de tableau n’en sort : le propriétaire de l’espace n’a pas d’accès d’office aux tableaux des autres.
 */
export function createOrganizationOverview(db, { transaction, requireOwner, requireCurrentSession, awaitsLink = () => new Set(), spaceRoster, roleOf, guestInvites, limits, visitorLinksEnabled, now = Date.now }) {
  const boards = `FROM organization_boards placement JOIN boards board ON board.id = placement.board_id
    LEFT JOIN board_archive_dates archive ON archive.board_id = board.id AND archive.owner_id = board.owner_id AND board.archived = 1`;
  const counts = db.prepare(`SELECT
    (SELECT count(*) FROM organization_members WHERE organization_id = $organizationId) AS members,
    (SELECT count(*) FROM private_spaces WHERE organization_id = $organizationId) AS rooms,
    (SELECT count(*) FROM organization_invites WHERE organization_id = $organizationId AND expires_at > $today) AS invites,
    (SELECT min(expires_at) FROM organization_invites WHERE organization_id = $organizationId AND expires_at > $today) AS nextExpiry`);
  // « Sans niveau » ne compte que les tableaux que cette personne ouvre : une analyse automatique suffirait à changer le nombre des autres.
  const boardCounts = db.prepare(`SELECT
      count(*) FILTER (WHERE board.archived = 0) AS active,
      count(*) FILTER (WHERE archive.archived_at > $cutoff) AS archived,
      count(*) FILTER (WHERE archive.archived_at > $cutoff AND archive.archived_at <= $notice) AS expiring,
      count(*) FILTER (WHERE board.archived = 0 AND classification.label_id IS NULL AND EXISTS (SELECT 1 FROM board_members opened
        WHERE opened.board_id = board.id AND opened.user_id = $reader)) AS unclassified
    ${boards}
    LEFT JOIN board_classifications classification ON classification.board_id = board.id AND classification.organization_id = placement.organization_id
    WHERE placement.organization_id = $organizationId`);
  const settings = db.prepare(`SELECT
    (SELECT published IS NOT NULL FROM organization_classifications WHERE organization_id = $organizationId) AS classified,
    (SELECT draft IS NOT NULL FROM organization_classifications WHERE organization_id = $organizationId) AS classificationDraft,
    (SELECT mode FROM organization_visitor_link_policies WHERE organization_id = $organizationId) AS visitorLinks,
    (SELECT json_array_length(rules) FROM organization_discovery WHERE organization_id = $organizationId) AS rules,
    (SELECT enabled FROM organization_discovery_schedule WHERE organization_id = $organizationId) AS scheduled,
    (SELECT draft_enabled IS NOT NULL FROM organization_classification_automation WHERE organization_id = $organizationId) AS automationDraft`);
  // Une suspension décidée par l’annuaire d’une autre organisation ne se dit pas ici.
  const roster = db.prepare(`SELECT user.id AS userId, user.name, user.email, member.role,
      directory.id IS NOT NULL AS directory, directory.id IS NOT NULL AND managed.active = 0 AS suspended,
      coalesce(owned.active, 0) AS activeBoards, coalesce(owned.archived, 0) AS archivedBoards
    FROM organization_members member JOIN users user ON user.id = member.user_id
    LEFT JOIN scim_directory_users managed ON managed.user_id = member.user_id
    LEFT JOIN scim_directories directory ON directory.id = managed.directory_id AND directory.organization_id = member.organization_id
    LEFT JOIN (
      SELECT board.owner_id, count(*) FILTER (WHERE board.archived = 0) AS active, count(*) FILTER (WHERE archive.archived_at > $cutoff) AS archived
      ${boards} WHERE placement.organization_id = $organizationId GROUP BY board.owner_id
    ) owned ON owned.owner_id = member.user_id
    WHERE member.organization_id = $organizationId ORDER BY member.role <> 'owner', user.name COLLATE NOCASE, user.id`);
  const rooms = db.prepare('SELECT id FROM private_spaces WHERE organization_id = ? ORDER BY name COLLATE NOCASE, id');
  const directRoles = db.prepare('SELECT space_id AS spaceId, user_id AS userId, role FROM private_space_members WHERE organization_id = ?');

  function ownerRead(work) {
    return (organizationId, principal) => transaction(() => {
      requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
      requireOwner(organizationId, principal.accountId, principal);
      return work(organizationId, now() - archiveRecoveryWindow, principal.accountId);
    }, 'DEFERRED');
  }

  return {
    read: ownerRead((organizationId, cutoff, reader) => {
      const invited = guestInvites(organizationId);
      const people = roster.all({ organizationId, cutoff });
      const total = counts.get({ organizationId, today: Date.now() });
      const firstExpiry = [total.nextExpiry, ...invited.map(row => row.expires_at)].filter(Boolean).sort((a, b) => a - b)[0] ?? null;
      const board = boardCounts.get({ organizationId, reader, cutoff, notice: cutoff + archiveNotice });
      const state = settings.get({ organizationId });
      const suspended = people.filter(person => person.suspended);
      const suspendedOwners = suspended.filter(person => person.activeBoards).length;
      const emptyRooms = rooms.all(organizationId).filter(({ id }) => !spaceRoster(id).length).length;
      const checks = [
        !state.classified && { code: 'classification_missing' },
        state.classificationDraft && { code: 'classification_draft' },
        state.classified && board.unclassified && { code: 'boards_unclassified', count: board.unclassified },
        visitorLinksEnabled && ['read', 'contribute'].includes(state.visitorLinks) && { code: 'visitor_links_open', mode: state.visitorLinks },
        state.rules && !state.scheduled && { code: 'discovery_unscheduled' },
        state.automationDraft && { code: 'automation_draft' },
        board.expiring && { code: 'archives_expiring', count: board.expiring },
        suspendedOwners && { code: 'suspended_owners', count: suspendedOwners },
        emptyRooms && { code: 'rooms_empty', count: emptyRooms },
      ].filter(Boolean);
      return {
        members: { total: total.members, limit: limits.members, suspended: suspended.length },
        rooms: { total: total.rooms, limit: limits.rooms },
        boards: { active: board.active, archived: board.archived, limit: limits.boards },
        invites: { pending: total.invites + invited.length, limit: limits.invites, nextExpiry: firstExpiry && new Date(firstExpiry).toISOString() },
        checks,
      };
    }),
    /** Membres et accès aux salons : `role` est l’accès réel, `direct` celui donné à la personne, hors groupes d’annuaire. */
    members: ownerRead((organizationId, cutoff) => {
      const access = new Map();
      const direct = new Map(directRoles.all(organizationId).map(({ spaceId, userId, role }) => [`${spaceId} ${userId}`, role]));
      for (const { id } of rooms.all(organizationId)) {
        for (const { userId, role } of spaceRoster(id)) {
          if (!access.has(userId)) access.set(userId, []);
          access.get(userId).push({ id, role, direct: direct.get(`${id} ${userId}`) ?? null });
        }
      }
      const unlinked = awaitsLink(organizationId);
      return roster.all({ organizationId, cutoff }).map(({ directory, suspended, activeBoards, archivedBoards, ...person }) => ({
        ...person, ...(unlinked.has(person.userId) && { awaitsLink: true }), role: roleOf(organizationId, person.userId), directory: Boolean(directory), suspended: Boolean(suspended),
        boards: { active: activeBoards, archived: archivedBoards }, rooms: access.get(person.userId) ?? [],
      }));
    }),
  };
}

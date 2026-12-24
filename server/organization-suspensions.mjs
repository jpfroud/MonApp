import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

const suspensionBatch = 50;
/** Après un refus, la même personne attend avant de redemander : une demande repoussée ne revient pas aussitôt. */
const requestPause = 7 * 24 * 60 * 60 * 1000;
const unavailable = () => new RequestError(404, 'not_found', 'Ressource introuvable.');
const missingOrganization = () => new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
const changed = () => new RequestError(409, 'organization_suspension_changed', 'La situation a changé. Actualisez la liste avant de recommencer.');
export const accessSuspended = () => new RequestError(403, 'organization_access_suspended',
  'Votre accès à cet espace est désactivé. Demandez sa réactivation depuis « Voir mes espaces ».');

/** Qui est désactivé dans un espace. Sans le contrat facultatif, personne. */
export function createSuspensionRegister(db, installed) {
  let find, all, write;
  return {
    has(organizationId, userId) {
      if (!installed()) return false;
      find ??= db.prepare('SELECT 1 FROM organization_member_suspensions WHERE organization_id = ? AND user_id = ?');
      return Boolean(find.get(organizationId, userId));
    },
    /**
     * Restaurer un tableau efface les accès donnés en propre : une réactivation ne doit pas en rendre un. Avec `onlyUserId`,
     * son propriétaire retire une seule personne, désactivée entre-temps.
     */
    forgetBoard(organizationId, boardId, onlyUserId) {
      if (!installed()) return;
      all ??= db.prepare('SELECT user_id AS userId, access FROM organization_member_suspensions WHERE organization_id = ?');
      write ??= db.prepare('UPDATE organization_member_suspensions SET access = ? WHERE organization_id = ? AND user_id = ?');
      for (const { userId, access } of all.all(organizationId)) {
        if (onlyUserId !== undefined && userId !== onlyUserId) continue;
        const kept = JSON.parse(access);
        const boards = kept.boards.filter(([id]) => id !== boardId);
        if (boards.length < kept.boards.length) write.run(JSON.stringify({ ...kept, boards }), organizationId, userId);
      }
    },
  };
}

/**
 * Désactiver retire la personne des tables d’accès et garde de quoi les lui rendre : tout contrôle existant la voit partie,
 * sans qu’aucun ait à connaître la désactivation. Ses tableaux restent à elle (`boards.owner_id`), sans la ligne qui les ouvre.
 */
export function createOrganizationSuspensions(db, {
  transaction, installed, suspended, organizations, audit, requireCurrentSession, organizationVisible, receipts, projectMember, closeOwnedBoard, now = Date.now,
}) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const suspensionOf = (organizationId, userId) => run(`SELECT suspended_at AS suspendedAt, access FROM organization_member_suspensions
    WHERE organization_id = ? AND user_id = ?`).get(organizationId, userId);
  const ownedBoards = (organizationId, userId) => run(`SELECT b.id, b.archived FROM organization_boards l JOIN boards b ON b.id = l.board_id
    WHERE l.organization_id = ? AND b.owner_id = ? ORDER BY b.id`).all(organizationId, userId);
  const iso = time => new Date(time).toISOString();

  function requireSession(principal) {
    if (!installed()) throw unavailable();
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
  }

  function requireAdministrator(organizationId, principal) {
    requireSession(principal);
    organizations.requireMembership(organizationId, principal.accountId, principal, 'administrator');
  }

  /** Toutes les raisons de refuser, avant la première écriture. */
  function requireSuspendable(organizationId, actorId, userId) {
    if (userId === actorId) throw new RequestError(403, 'forbidden', 'Vous ne pouvez pas vous désactiver vous-même.');
    const role = organizations.roleOf(organizationId, userId);
    if (!role) throw suspended.has(organizationId, userId) ? changed()
      : new RequestError(404, 'organization_member_not_found', 'Cette personne n’est plus membre de l’espace.');
    if (role === 'owner') throw new RequestError(403, 'forbidden', 'Le propriétaire de l’espace ne peut pas être désactivé. Il le cède d’abord.');
    if (run(`SELECT 1 FROM scim_directory_users u JOIN scim_directories d ON d.id = u.directory_id
      WHERE d.organization_id = ? AND u.user_id = ?`).get(organizationId, userId)) {
      throw new RequestError(409, 'organization_member_managed', 'Ce compte est géré par l’annuaire de l’organisation. Suspendez-le dans l’annuaire.');
    }
    return role;
  }

  function suspendOne(organizationId, actorId, userId, role, time) {
    const access = {
      guest: run('SELECT invited_by AS invitedBy, joined_at AS joinedAt FROM organization_guests WHERE organization_id = ? AND user_id = ?').get(organizationId, userId) ?? null,
      rooms: run('SELECT space_id, role FROM private_space_members WHERE organization_id = ? AND user_id = ? ORDER BY space_id').all(organizationId, userId)
        .map(row => [row.space_id, row.role]),
      boards: run('SELECT board_id, role FROM organization_board_grants WHERE organization_id = ? AND user_id = ? ORDER BY board_id').all(organizationId, userId)
        .map(row => [row.board_id, row.role]),
    };
    const owned = ownedBoards(organizationId, userId);
    for (const { id } of owned) closeOwnedBoard(id, userId);
    const change = organizations.dropMember(organizationId, userId);
    organizations.revokeInvites(organizationId, userId, actorId);
    run('INSERT INTO organization_member_suspensions (organization_id, user_id, suspended_by, suspended_at, access) VALUES (?, ?, ?, ?, ?)')
      .run(organizationId, userId, actorId, time, JSON.stringify(access));
    audit.record(organizationId, { type: 'organization.member.suspended', actorId, subjectId: userId, previousRole: role });
    const active = owned.filter(board => !board.archived).map(({ id }) => id);
    return { userId, changed: true, notificationsChanged: change.notificationsChanged,
      boardIds: [...new Set([...change.boardIds, ...active])], revokedBoardIds: [...new Set([...change.revokedBoardIds, ...active])] };
  }

  /** Ce qui existe encore parmi les accès gardés. Un salon supprimé ou un tableau archivé depuis ne revient pas. */
  function restorable(organizationId, userId, suspension) {
    const { guest, rooms, boards } = JSON.parse(suspension.access);
    const room = run('SELECT id, name FROM private_spaces WHERE organization_id = ? AND id = ?');
    const board = run(`SELECT b.id FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.organization_id = ? AND b.id = ? AND b.archived = 0 AND b.owner_id <> ?`);
    const keptRooms = rooms.flatMap(([id, role]) => { const found = room.get(organizationId, id); return found ? [{ ...found, role }] : []; });
    const keptBoards = boards.filter(([id]) => board.get(organizationId, id, userId));
    return { guest, rooms: keptRooms, boards: keptBoards, owned: ownedBoards(organizationId, userId),
      missing: rooms.length - keptRooms.length + boards.length - keptBoards.length };
  }

  function inspectReactivation(organizationId, principal, userId) {
    requireAdministrator(organizationId, principal);
    const suspension = suspensionOf(organizationId, userId);
    if (!suspension) throw new RequestError(404, 'organization_suspension_not_found', 'Cette personne n’est pas désactivée dans cet espace.');
    const plan = restorable(organizationId, userId, suspension);
    return { plan, basis: ['organization-reactivation', principal.accountId, principal.sessionHash, organizationId, userId, suspension.suspendedAt, plan] };
  }

  return {
    list(organizationId, principal) {
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        return run(`SELECT s.user_id AS userId, u.name, u.email, s.suspended_at AS suspendedAt, author.name AS suspendedBy,
            r.requested_at AS requestedAt, r.declined_at AS declinedAt,
            (SELECT count(*) FROM organization_boards l JOIN boards b ON b.id = l.board_id
              WHERE l.organization_id = s.organization_id AND b.owner_id = s.user_id AND b.archived = 0) AS boards
          FROM organization_member_suspensions s JOIN users u ON u.id = s.user_id JOIN users author ON author.id = s.suspended_by
          LEFT JOIN organization_reactivation_requests r ON r.organization_id = s.organization_id AND r.user_id = s.user_id
          WHERE s.organization_id = ? ORDER BY u.name COLLATE NOCASE, u.id`).all(organizationId)
          .map(({ suspendedAt, requestedAt, declinedAt, ...person }) => ({ ...person, suspendedAt: iso(suspendedAt),
            requestedAt: requestedAt !== null && declinedAt === null ? iso(requestedAt) : null }));
      }, 'DEFERRED');
    },
    /** Tout ou rien : un seul refus laisse chacun à sa place. */
    suspend(organizationId, principal, userIds) {
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        const time = now();
        const people = userIds.map(userId => [userId, requireSuspendable(organizationId, principal.accountId, userId)]);
        audit.admitReversible(organizationId, principal.accountId, people.length);
        return people.map(([userId, role]) => suspendOne(organizationId, principal.accountId, userId, role, time));
      });
    },
    preview(organizationId, principal, userId) {
      return transaction(() => {
        const { plan, basis } = inspectReactivation(organizationId, principal, userId);
        return { rooms: plan.rooms.map(({ name, role }) => ({ name, role })), boards: plan.boards.length,
          owned: plan.owned.filter(board => !board.archived).length, archived: plan.owned.filter(board => board.archived).length, missing: plan.missing, ...receipts.issue(Date.now(), basis) };
      }, 'DEFERRED');
    },
    /** Rend l’appartenance simple, jamais l’administration. La liste confirmée est celle qui a été montrée. */
    reactivate(organizationId, principal, userId, token) {
      return transaction(() => {
        const { plan, basis } = inspectReactivation(organizationId, principal, userId);
        try { receipts.verify(Date.now(), token, basis); } catch (error) {
          if (error instanceof RequestError) throw changed();
          throw error;
        }
        audit.admitReversible(organizationId, principal.accountId);
        // Les verrous de la base refusent toute entrée tant que la désactivation existe : elle part d’abord, avec sa demande.
        run('DELETE FROM organization_member_suspensions WHERE organization_id = ? AND user_id = ?').run(organizationId, userId);
        const change = organizations.readmit(organizationId, userId, plan);
        if (plan.guest) run('INSERT INTO organization_guests (organization_id, user_id, invited_by, joined_at) VALUES (?, ?, ?, ?)')
          .run(organizationId, userId, plan.guest.invitedBy, plan.guest.joinedAt);
        for (const { id } of plan.owned) projectMember(id, userId, 'owner');
        audit.record(organizationId, { type: 'organization.member.reactivated', actorId: principal.accountId, subjectId: userId, role: plan.guest ? 'guest' : 'member' });
        const active = plan.owned.filter(board => !board.archived).map(({ id }) => id);
        return { ...change, boardIds: [...new Set([...change.boardIds, ...active])], changed: true };
      });
    },
    decline(organizationId, principal, userId) {
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        const { changes } = run(`UPDATE organization_reactivation_requests SET declined_at = max(?, requested_at)
          WHERE organization_id = ? AND user_id = ? AND declined_at IS NULL`).run(now(), organizationId, userId);
        if (!changes) throw changed();
        audit.record(organizationId, { type: 'organization.reactivation.declined', actorId: principal.accountId, subjectId: userId });
      });
    },
    /** Pour la personne elle-même : le nom de l’espace et l’état de sa demande, rien de plus. */
    mine(principal) {
      if (!installed()) return [];
      return transaction(() => {
        requireSession(principal);
        return run(`SELECT o.id, o.name, r.requested_at AS requestedAt, r.declined_at AS declinedAt
          FROM organization_member_suspensions s JOIN organizations o ON o.id = s.organization_id
          LEFT JOIN organization_reactivation_requests r ON r.organization_id = s.organization_id AND r.user_id = s.user_id
          WHERE s.user_id = ? ORDER BY o.name COLLATE NOCASE, o.id`).all(principal.accountId)
          .filter(({ id }) => organizationVisible(id, principal))
          .map(({ id, name, requestedAt, declinedAt }) => ({ id, name,
            request: requestedAt === null ? 'none' : declinedAt === null ? 'pending' : now() < declinedAt + requestPause ? 'declined' : 'none' }));
      }, 'DEFERRED');
    },
    request(organizationId, principal) {
      return transaction(() => {
        requireSession(principal);
        if (organizations.roleOf(organizationId, principal.accountId)) throw new RequestError(409, 'organization_member_active', 'Vous avez déjà accès à cet espace.');
        if (!suspended.has(organizationId, principal.accountId)) throw missingOrganization();
        organizations.requireSso(organizationId, principal.accountId, principal);
        const time = now();
        const { changes } = run(`INSERT INTO organization_reactivation_requests (organization_id, user_id, requested_at) VALUES (?, ?, ?)
          ON CONFLICT (organization_id, user_id) DO UPDATE SET requested_at = excluded.requested_at, declined_at = NULL
            WHERE declined_at IS NOT NULL AND declined_at <= ?`).run(organizationId, principal.accountId, time, time - requestPause);
        if (changes) return { request: 'pending' };
        const { declinedAt } = run('SELECT declined_at AS declinedAt FROM organization_reactivation_requests WHERE organization_id = ? AND user_id = ?')
          .get(organizationId, principal.accountId);
        if (declinedAt !== null) throw new RequestError(409, 'organization_reactivation_declined', 'Votre demande a été refusée. Vous pourrez la refaire sept jours après ce refus.');
        return { request: 'pending' };
      });
    },
  };
}

export function suspensionInput(value) {
  const { userIds } = requireRecord(value);
  if (Object.keys(value).length !== 1 || !Array.isArray(userIds) || userIds.length < 1 || userIds.length > suspensionBatch
    || new Set(userIds).size !== userIds.length) throw invalid(phrase('Choisissez de 1 à {max} personnes.', { max: suspensionBatch }));
  return userIds.map(identifier);
}

export function reactivationInput(value) {
  const { token } = requireRecord(value);
  if (Object.keys(value).length !== 1 || typeof token !== 'string') throw invalid('Réactivation invalide.');
  return token;
}

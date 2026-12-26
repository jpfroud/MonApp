import { phrase, spokenReason } from './phrase.mjs';
import { archiveRecoveryWindow } from './board-archive.mjs';
import { boardSpaceMoveImpact } from './board-space-move.mjs';
import { selfAdvantage } from './organization-administrators.mjs';
import { invalid, RequestError } from './validation.mjs';

const changed = () => new RequestError(409, 'departure_changed', 'La situation a changé depuis cet aperçu. Vérifiez-la avant de confirmer.');
const refused = (code, message) => new RequestError(409, code, message);
const listed = boards => boards.slice(0, 5).map(({ name }) => `« ${name} »`).join(', ');
// Une archive ne se modifie pas : ses préparations ne s’effacent qu’une fois le tableau restauré.
const stagedBoards = boards => {
  const archived = boards.filter(board => board.archived);
  return archived.length
    ? phrase('Révélez ou effacez d’abord les préparations privées de {boards}. Pour cela, restaurez {archived}.', { boards: listed(boards), archived: listed(archived) })
    : phrase('Révélez ou effacez d’abord les préparations privées de {boards}.', { boards: listed(boards) });
};

/** Renommer, quitter ou supprimer un salon ; quitter un espace de travail. Aucun de ces gestes n’efface un tableau. */
export function createOrganizationDepartures(db, {
  transaction, organizations, roomNotes, roleLevels, spaceGroupGrants, frameStages, receipts, audit, accountActive, requireCurrentSession, now,
  boardMoved, transferBoard,
}) {
  const statement = Object.fromEntries(Object.entries({
    rename: 'UPDATE private_spaces SET name = ? WHERE id = ?',
    spaceBoards: `SELECT b.id, b.archived FROM organization_boards l JOIN boards b ON b.id = l.board_id WHERE l.space_id = ? ORDER BY b.id`,
    board: `SELECT b.id, b.owner_id, l.organization_id, l.space_id FROM organization_boards l JOIN boards b ON b.id = l.board_id WHERE b.id = ?`,
    placeRemaining: 'UPDATE organization_boards SET space_id = ? WHERE space_id = ?',
    clearMembers: 'DELETE FROM private_space_members WHERE space_id = ?',
    clearGroups: 'DELETE FROM space_group_grants WHERE space_id = ?',
    removeSpace: 'DELETE FROM private_spaces WHERE id = ?',
    directRole: 'SELECT role FROM private_space_members WHERE space_id = ? AND user_id = ?',
    groupRole: `SELECT 1 FROM space_group_grants g JOIN scim_group_members m ON m.directory_id = g.directory_id AND m.group_id = g.group_id
      WHERE g.space_id = ? AND m.user_id = ? LIMIT 1`,
    owner: `SELECT u.id, u.name FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? AND m.role = 'owner'`,
    member: 'SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?',
    managed: `SELECT 1 FROM scim_directory_users u JOIN scim_directories d ON d.id = u.directory_id WHERE d.organization_id = ? AND u.user_id = ?`,
    // Une archive au délai dépassé ne se restaure plus : elle reste où elle est.
    owned: `SELECT b.id, b.name, b.archived FROM organization_boards l JOIN boards b ON b.id = l.board_id
      LEFT JOIN board_archive_dates a ON a.board_id = b.id AND a.owner_id = b.owner_id
      WHERE l.organization_id = ? AND b.owner_id = ? AND (b.archived = 0 OR (b.archived = 1 AND a.archived_at > ?)) ORDER BY b.name COLLATE NOCASE, b.id`,
    shared: `SELECT b.id FROM organization_boards l JOIN boards b ON b.id = l.board_id JOIN board_members m ON m.board_id = b.id AND m.user_id = ?
      WHERE l.organization_id = ? AND b.owner_id <> m.user_id AND b.archived = 0 ORDER BY b.id`,
    // Perdre l’accès à un tableau efface les notes privées qu’on n’y a pas révélées.
    privateNotes: `SELECT count(*) AS count FROM private_workshop_notes n JOIN private_workshop_rounds r ON r.id = n.round_id
      WHERE n.user_id = ? AND n.status = 'pending' AND r.board_id IN (SELECT value FROM json_each(?))`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const privateNotes = (userId, boardIds) => statement.privateNotes.get(userId, JSON.stringify(boardIds)).count;

  function confirm(time, token, basis) {
    try { receipts.verify(time, token, basis); } catch (error) {
      if (error instanceof RequestError) throw changed();
      throw error;
    }
  }

  function opensFor(userId, plan) {
    const impact = boardSpaceMoveImpact(plan.rows.filter(row => row.userId === userId), roleLevels);
    return Boolean(impact.gained || impact.promoted);
  }

  function inspectRemoval(spaceId, userId, principal, destinationId) {
    const space = organizations.requireAdministeredSpace(spaceId, userId, principal);
    const rows = statement.spaceBoards.all(spaceId);
    const destination = destinationId === null ? null : organizations.requireSiblingSpace(space, userId, destinationId);
    const boards = rows.filter(board => !board.archived).map(({ id }) => statement.board.get(id));
    const plans = boards.map(board => ({ board, plan: organizations.planBoardMove(board, destination) }));
    const access = { gained: new Set(), lost: new Set(), promoted: new Set(), demoted: new Set() };
    for (const { plan } of plans) for (const row of plan.rows) {
      const impact = boardSpaceMoveImpact([row], roleLevels);
      for (const [change, people] of Object.entries(access)) if (impact[change]) people.add(row.userId);
    }
    // Vider un salon dans un autre où l’on a un accès ouvrirait ses tableaux ; une archive suit et rouvrirait de même une fois restaurée.
    if (space.organization_role !== 'owner' && (access.gained.has(userId) || access.promoted.has(userId)
      || rows.some(({ id, archived }) => archived && opensFor(userId, organizations.planBoardMove(statement.board.get(id), destination))))) throw selfAdvantage();
    const room = destination && plans.length ? plans[0].plan.destinationBoardLimit - plans[0].plan.destinationActiveBoards : Infinity;
    const members = spaceGroupGrants.roster(spaceId);
    const basis = ['space-removal', userId, principal?.sessionHash, spaceId, destination, rows, members, plans.map(({ plan }) => [plan.rows, plan.destinationActiveBoards])];
    return { space, destination, plans, members, basis, archived: rows.length - boards.length,
      access: Object.fromEntries(Object.entries(access).map(([change, people]) => [change, people.size])), fits: plans.length <= room };
  }

  function inspectSpaceExit(spaceId, userId, principal) {
    const space = organizations.requireVisibleSpace(spaceId, userId, principal);
    const direct = statement.directRole.get(spaceId, userId)?.role ?? null;
    const reason = statement.groupRole.get(spaceId, userId)
      ? 'Votre accès vient d’un groupe de votre organisation. Demandez à la personne qui gère le salon de le retirer au groupe.'
      : direct ? null : 'Vous n’êtes pas membre de ce salon.';
    const impact = reason ? null : organizations.spaceExitImpact(spaceId, userId, direct);
    const notes = impact ? privateNotes(userId, impact.lost) : 0;
    return { space, direct, reason, impact, notes, basis: ['space-exit', userId, principal?.sessionHash, spaceId, direct, impact, notes] };
  }

  function inspectExit(organizationId, userId, principal) {
    const organization = organizations.requireMembership(organizationId, userId, principal);
    const heir = statement.owner.get(organizationId);
    const owned = statement.owned.all(organizationId, userId, now() - archiveRecoveryWindow);
    const shared = statement.shared.all(userId, organizationId);
    const rooms = organizations.spacesOf(organizationId, userId);
    const staged = owned.filter(({ id }) => frameStages.hasPreparedBoard(id));
    const reason = organization.role === 'owner' ? 'Vous êtes propriétaire de cet espace de travail : il ne peut pas rester sans vous.'
      : statement.managed.get(organizationId, userId) ? 'Votre compte est géré par l’annuaire de cette organisation. Demandez à son administrateur de vous en retirer.'
        : owned.length && !accountActive(heir.id) ? 'Le propriétaire de cet espace ne peut pas recevoir vos tableaux pour le moment.'
          : staged.length ? stagedBoards(staged) : null;
    const notes = privateNotes(userId, [...owned, ...shared].map(({ id }) => id));
    const basis = ['organization-exit', userId, principal?.sessionHash, organizationId, organization.role, heir.id, owned, shared, rooms, notes];
    return { organization, heir, owned, shared, rooms, notes, reason, basis };
  }

  /** Retrait décidé par le propriétaire de l’espace : des nombres pour lui, jamais un titre qu’il n’a pas le droit de lire. */
  function inspectHandover(organizationId, actorId, memberId, heirId, principal) {
    const actor = organizations.requireMembership(organizationId, actorId, principal, 'administrator');
    if (memberId === actorId) throw new RequestError(403, 'forbidden', 'Vous ne pouvez pas vous retirer vous-même de cet espace.');
    const role = organizations.roleOf(organizationId, memberId);
    if (role === 'owner') throw new RequestError(403, 'forbidden', 'Le propriétaire de l’espace ne peut pas être retiré. Il le cède d’abord.');
    // Recevoir soi-même les contenus d’une autre personne est un avantage que seul le propriétaire peut se donner.
    if (heirId === actorId && actor.role !== 'owner') throw selfAdvantage();
    if (!role) throw new RequestError(404, 'organization_member_not_found', 'Cette personne n’est plus membre de l’espace.');
    if (heirId === memberId || [null, 'guest'].includes(organizations.roleOf(organizationId, heirId)) || !accountActive(heirId)) {
      throw refused('departure_heir_unavailable', 'La personne choisie ne peut pas recevoir ces tableaux. Choisissez un autre membre actif de l’espace.');
    }
    const owned = statement.owned.all(organizationId, memberId, now() - archiveRecoveryWindow);
    const prepared = owned.filter(({ id }) => frameStages.hasPreparedBoard(id)).map(({ id }) => id);
    // Le nombre de notes privées d’une autre personne ne se dit pas, ni par ce reçu : relu pendant une manche sans auteurs, il désignerait chaque contour.
    const basis = ['organization-handover', actorId, principal?.sessionHash, organizationId, memberId, role, heirId,
      owned.map(({ id, archived }) => [id, archived]), prepared];
    // Second reçu, sans la liste des tableaux : sans lui, une personne qui modifie sans cesse les siens empêcherait son retrait.
    const wholeBasis = ['organization-handover-whole', actorId, principal?.sessionHash, organizationId, memberId, heirId];
    return { role, owned, prepared, basis, wholeBasis };
  }

  return {
    /** Nom et description ; un champ absent ne change pas. */
    renameSpace(spaceId, userId, { name: wanted, description }, principal) {
      return transaction(() => {
        const space = organizations.requireAdministeredSpace(spaceId, userId, principal);
        const name = wanted ?? space.name;
        const isRenamed = space.name !== name;
        const isDescribed = description !== undefined && roomNotes.describe(spaceId, userId, description);
        if (isRenamed) {
          statement.rename.run(name, spaceId);
          audit.record(space.organization_id, { type: 'space.renamed', actorId: userId, spaceId });
        }
        if (isDescribed) audit.record(space.organization_id, { type: 'space.described', actorId: userId, spaceId });
        return { space: { id: spaceId, organizationId: space.organization_id, name, role: space.role }, changed: isRenamed || isDescribed,
          people: spaceGroupGrants.roster(spaceId).map(member => member.userId) };
      });
    },
    /** Sans destination indiquée, seulement le nombre de tableaux : le choix reste à faire. */
    previewSpaceRemoval(spaceId, userId, destinationId, principal) {
      return transaction(() => {
        const { plans, archived, members, access, fits, basis } = inspectRemoval(spaceId, userId, principal, destinationId ?? null);
        const counts = { boards: plans.length, archived, members: members.length };
        if (destinationId === undefined && (plans.length || archived)) return counts;
        return { ...counts, ...access, fits, ...receipts.issue(Date.now(), basis) };
      }, 'DEFERRED');
    },
    removeSpace(spaceId, userId, sessionHash, { destinationSpaceId, token }, principal) {
      return transaction(() => {
        const time = Date.now();
        requireCurrentSession(userId, sessionHash, time);
        const { space, destination, plans, members, fits, basis } = inspectRemoval(spaceId, userId, principal, destinationSpaceId);
        confirm(time, token, basis);
        if (!fits) throw refused('organization_limit', 'Le salon choisi n’a pas assez de place pour ces tableaux.');
        const createdAt = new Date(time).toISOString();
        const moved = plans.map(({ board, plan }) => {
          const { notifications } = organizations.placeBoard(board, destination, plan);
          boardMoved(board, spaceId, userId, createdAt);
          return { boardId: board.id, notifications };
        });
        // Il ne reste que des tableaux archivés : ils suivent, et leur propriétaire peut toujours les restaurer.
        statement.placeRemaining.run(destination?.id ?? null, spaceId);
        statement.clearMembers.run(spaceId);
        statement.clearGroups.run(spaceId);
        roomNotes.forgetRoom(spaceId);
        statement.removeSpace.run(spaceId);
        audit.record(space.organization_id, { type: 'space.deleted', actorId: userId, spaceId, createdAt });
        return { organizationId: space.organization_id, spaceId: destination?.id, moved, people: members.map(member => member.userId) };
      });
    },
    spaceMembership(spaceId, userId, principal) {
      return transaction(() => {
        const { space, reason, impact, notes, basis } = inspectSpaceExit(spaceId, userId, principal);
        if (reason) return { role: space.role, canLeave: false, ...spokenReason(reason) };
        return { role: space.role, canLeave: true, owned: impact.owned.length, kept: impact.kept.length, lost: impact.lost.length, notes,
          ...receipts.issue(Date.now(), basis) };
      }, 'DEFERRED');
    },
    leaveSpace(spaceId, userId, sessionHash, token, principal) {
      return transaction(() => {
        const time = Date.now();
        requireCurrentSession(userId, sessionHash, time);
        const { space, direct, reason, basis } = inspectSpaceExit(spaceId, userId, principal);
        if (reason) throw refused('space_inherited_access', reason);
        confirm(time, token, basis);
        const change = organizations.dropSpaceMember(spaceId, userId);
        audit.record(space.organization_id, { type: 'space.member.role_changed', actorId: userId, subjectId: userId, spaceId, previousRole: direct, role: null });
        return { ...change, changed: true };
      });
    },
    membership(organizationId, userId, principal) {
      return transaction(() => {
        const { organization, heir, owned, shared, rooms, notes, reason, basis } = inspectExit(organizationId, userId, principal);
        if (reason) return { role: organization.role, canLeave: false, ...spokenReason(reason) };
        return { role: organization.role, canLeave: true, ...(owned.length && { heir: heir.name }), notes, rooms: rooms.map(({ name }) => name),
          transferred: owned.map(({ name, archived }) => ({ name, ...(archived && { archived: true }) })), shared: shared.length,
          ...receipts.issue(Date.now(), basis) };
      }, 'DEFERRED');
    },
    leaveOrganization(organizationId, userId, sessionHash, token, principal) {
      return transaction(() => {
        const time = Date.now();
        requireCurrentSession(userId, sessionHash, time);
        const { organization, heir, owned, reason, basis } = inspectExit(organizationId, userId, principal);
        if (reason) throw refused('organization_exit_refused', reason);
        confirm(time, token, basis);
        const createdAt = new Date(time).toISOString();
        for (const { id } of owned) transferBoard(id, userId, heir.id, createdAt);
        const change = organizations.dropMember(organizationId, userId);
        audit.record(organizationId, { type: 'organization.member.removed', actorId: userId, subjectId: userId, previousRole: organization.role, createdAt });
        const active = owned.filter(board => !board.archived).map(({ id }) => id);
        return { heirId: heir.id, changed: true, notificationsChanged: change.notificationsChanged,
          boardIds: [...new Set([...change.boardIds, ...active])], revokedBoardIds: [...new Set([...change.revokedBoardIds, ...active])] };
      });
    },
    previewHandover(organizationId, actorId, memberId, heirId, principal) {
      return transaction(() => {
        const { owned, prepared, basis, wholeBasis } = inspectHandover(organizationId, actorId, memberId, heirId, principal);
        const archived = owned.filter(board => board.archived).length;
        const time = Date.now();
        return { active: owned.length - archived, archived, prepared: prepared.length, ...receipts.issue(time, basis),
          wholeToken: receipts.issue(time, wholeBasis).token };
      }, 'DEFERRED');
    },
    /** Tous les tableaux, puis le retrait, ou rien. Le départ d’une personne ne laisse aucun tableau sans propriétaire présent. */
    handOver(organizationId, actorId, memberId, sessionHash, { heirId, token, whole }, principal) {
      return transaction(() => {
        const time = Date.now();
        requireCurrentSession(actorId, sessionHash, time);
        let state;
        try { state = inspectHandover(organizationId, actorId, memberId, heirId, principal); } catch (error) {
          if (error instanceof RequestError && error.code === 'organization_member_not_found') throw changed();
          throw error;
        }
        const { role, owned, prepared, basis, wholeBasis } = state;
        confirm(time, token, whole ? wholeBasis : basis);
        const createdAt = new Date(time).toISOString();
        for (const id of prepared) frameStages.clearBoard(id);
        for (const { id } of owned) transferBoard(id, memberId, heirId, createdAt, actorId);
        const change = organizations.expelMember(organizationId, memberId, actorId);
        audit.admitReversible(organizationId, actorId);
        audit.record(organizationId, { type: 'organization.member.removed', actorId, subjectId: memberId, previousRole: role, createdAt });
        const active = owned.filter(board => !board.archived).map(({ id }) => id);
        return { transferred: owned.length > 0, changed: true, notificationsChanged: change.notificationsChanged,
          boardIds: [...new Set([...change.boardIds, ...active])], revokedBoardIds: [...new Set([...change.revokedBoardIds, ...active])] };
      });
    },
  };
}

export function handoverInput(input) {
  const { heirId, token, whole, ...rest } = input;
  if (Object.keys(rest).length || typeof heirId !== 'string' || typeof token !== 'string' || (whole !== undefined && whole !== true)) throw invalid('Retrait du membre invalide.');
  return { heirId, token, whole };
}

export function spaceRemovalInput(input) {
  const { destinationSpaceId, token } = input ?? {};
  if ((destinationSpaceId !== null && typeof destinationSpaceId !== 'string') || typeof token !== 'string') throw invalid('Suppression du salon invalide.');
  return { destinationSpaceId, token };
}

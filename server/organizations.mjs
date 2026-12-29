import { createHash, randomUUID } from 'node:crypto';
import { archiveRecoveryWindow } from './board-archive.mjs';
import { RequestError } from './validation.mjs';
import { selfAdvantage } from './organization-administrators.mjs';
import { guestForbidden } from './organization-guests.mjs';
import { inviteAuthor, organizationInviteId, revokeInvitesFrom } from './organization-invites.mjs';
import { accessSuspended } from './organization-suspensions.mjs';
import { organizationSsoOrganizationVisibility } from './organization-sso-gate.mjs';
import { phrase } from './phrase.mjs';

export const organizationSchema = `
  CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY, name TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS organization_members (
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    PRIMARY KEY (organization_id, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS organization_owner ON organization_members(organization_id) WHERE role = 'owner';
  CREATE INDEX IF NOT EXISTS organizations_by_member ON organization_members(user_id, organization_id);
  CREATE TABLE IF NOT EXISTS organization_invites (
    token_hash TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    expires_at INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS organization_invites_by_org ON organization_invites(organization_id);
  CREATE INDEX IF NOT EXISTS organization_invites_by_expiry ON organization_invites(expires_at);

  CREATE TABLE IF NOT EXISTS private_spaces (
    id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), name TEXT NOT NULL,
    UNIQUE (organization_id, id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS private_space_members (
    organization_id TEXT NOT NULL, space_id TEXT NOT NULL, user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
    PRIMARY KEY (space_id, user_id),
    FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces(organization_id, id),
    FOREIGN KEY (organization_id, user_id) REFERENCES organization_members(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS space_members_by_org_user ON private_space_members(organization_id, user_id);
  CREATE TABLE IF NOT EXISTS organization_boards (
    board_id TEXT PRIMARY KEY REFERENCES boards(id),
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    space_id TEXT,
    UNIQUE (organization_id, board_id),
    FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces(organization_id, id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS organization_boards_by_space ON organization_boards(space_id, board_id);
  CREATE TABLE IF NOT EXISTS organization_board_grants (
    organization_id TEXT NOT NULL, board_id TEXT NOT NULL, user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
    PRIMARY KEY (board_id, user_id),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id),
    FOREIGN KEY (organization_id, user_id) REFERENCES organization_members(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS organization_board_grants_by_member ON organization_board_grants(organization_id, user_id);
`;

const boardConfined = () => new RequestError(403, 'board_replication_restricted', 'La classification de ce tableau interdit la copie : il ne quitte pas son espace.');
const organizationLimit = 20;
const organizationMemberLimit = 200;
const organizationBoardLimit = 200;
const organizationInviteLimit = 50;
const spaceLimit = 20;
/** Les membres ne remplissent pas l’espace : son administration garde de quoi créer. */
const spacesForAdministration = 5;
const spaceBoardLimit = 100;
/** Tableaux actifs qu’un membre garde hors de tout salon : à lui seul, il ne remplit pas l’espace commun. */
export const looseBoardLimit = 40;
export const organizationLimits = { owned: organizationLimit, members: organizationMemberLimit, boards: organizationBoardLimit, invites: organizationInviteLimit, rooms: spaceLimit };

const missingOrganization = () => new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
const missingSpace = () => new RequestError(404, 'space_not_found', 'Salon introuvable.');
const forbidden = () => new RequestError(403, 'forbidden', 'Cette action demande un droit dans l’organisation.');
const badInvite = () => new RequestError(404, 'organization_invite_unavailable', 'Cette invitation a expiré ou a déjà été utilisée.');
const limited = (message) => new RequestError(409, 'organization_limit', message);
const alreadyCreated = () => new RequestError(409, 'organization_request_used', 'Cette demande a déjà été traitée. Rechargez la page.');

/** L’entrée libre s’arrête avant le plafond de l’espace : les places qui restent vont aux invitations, à l’annuaire et aux réactivations. */
const freeEntryMembers = 150;
const freeEntriesPerDay = 50;
const organizationSummary = ({ id, name, role }) => ({ id, name, role });
const spaceSummary = ({ id, organization_id, name, role }) => ({ id, organizationId: organization_id, name, role });
const memberSummary = ({ user_id, name, email, role }) => ({ userId: user_id, name, email, role });

const boardHeld = () => new RequestError(409, 'board_retention_hold', 'Votre espace conserve ce tableau : il ne peut pas en partir.');

export function createOrganizations(db, { transaction, roleLevels, projectMember, projectGroupRevocations, audit, boardGroupGrants, spaceGroupGrants, administrators, suspended, memberRules, joinRegister, ssoVisibilityFor, mayCreateSpace = () => true, requireOrganizationSso = () => {}, now = Date.now }) {
  const listQuery = (predicate = '') => `SELECT o.id, o.name, m.role FROM organization_members m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ?${predicate} ORDER BY o.name COLLATE NOCASE, o.id`;
  const statement = Object.fromEntries(Object.entries({
    organizations: listQuery(),
    ...(ssoVisibilityFor && { ssoOrganizations: listQuery(` AND ${organizationSsoOrganizationVisibility('o.id', '?')}`) }),
    organization: `SELECT o.id, o.name, m.role FROM organizations o JOIN organization_members m ON m.organization_id = o.id
      WHERE o.id = ? AND m.user_id = ?`,
    organizationExists: 'SELECT 1 FROM organizations WHERE id = ?',
    organizationName: 'SELECT name FROM organizations WHERE id = ?',
    createOrganization: 'INSERT INTO organizations (id, name) VALUES (?, ?)',
    renameOrganization: 'UPDATE organizations SET name = ? WHERE id = ?',
    organizationCount: "SELECT count(*) AS count FROM organization_members WHERE user_id = ? AND role = 'owner'",
    memberCount: 'SELECT count(*) AS count FROM organization_members WHERE organization_id = ?',
    member: 'SELECT role FROM organization_members WHERE organization_id = ? AND user_id = ?',
    addMember: 'INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)',
    deleteMember: "DELETE FROM organization_members WHERE organization_id = ? AND user_id = ? AND role <> 'owner'",
    members: `SELECT u.id AS user_id, u.name, u.email, m.role FROM organization_members m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ? ORDER BY m.role <> 'owner', u.name COLLATE NOCASE, u.id`,
    recoverableArchive: `SELECT 1 FROM organization_boards l JOIN boards b ON b.id = l.board_id
      JOIN board_archive_dates a ON a.board_id = b.id AND a.owner_id = b.owner_id
      WHERE l.organization_id = ? AND b.owner_id = ? AND b.archived = 1 AND a.archived_at > ? LIMIT 1`,
    organizationBoards: `SELECT l.board_id, l.space_id, b.owner_id, m.role AS previous_role
      FROM organization_boards l JOIN boards b ON b.id = l.board_id
      LEFT JOIN board_members m ON m.board_id = l.board_id AND m.user_id = ?
      WHERE l.organization_id = ? AND b.archived = 0`,
    looseBoardCount: `SELECT count(*) AS count FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.organization_id = ? AND l.space_id IS NULL AND b.owner_id = ? AND b.archived = 0`,
    boardMemberProjections: `SELECT l.board_id, l.space_id, b.owner_id, m.role AS previous_role, g.role AS direct_role
      FROM json_each(?) targets JOIN organization_boards l ON l.board_id = targets.value JOIN boards b ON b.id = l.board_id
      LEFT JOIN board_members m ON m.board_id = l.board_id AND m.user_id = ?
      LEFT JOIN organization_board_grants g ON g.board_id = l.board_id AND g.user_id = ?
      WHERE b.archived = 0 AND l.organization_id = ?`,
    organizationBoardCount: `SELECT count(*) AS count FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.organization_id = ? AND b.archived = 0`,
    deleteExpiredInvites: 'DELETE FROM organization_invites WHERE expires_at <= ?',
    inviteCount: 'SELECT count(*) AS count FROM organization_invites WHERE organization_id = ?',
    createInvite: 'INSERT INTO organization_invites (token_hash, organization_id, expires_at) VALUES (?, ?, ?)',
    invite: 'SELECT organization_id FROM organization_invites WHERE token_hash = ? AND expires_at > ?',
    consumeInvite: 'DELETE FROM organization_invites WHERE token_hash = ?',
    spaceCount: 'SELECT count(*) AS count FROM private_spaces WHERE organization_id = ?',
    spaces: 'SELECT * FROM private_spaces WHERE organization_id = ? ORDER BY name COLLATE NOCASE, id',
    space: `SELECT s.*, o.role AS organization_role FROM private_spaces s
      JOIN organization_members o ON o.organization_id = s.organization_id AND o.user_id = ? WHERE s.id = ?`,
    spaceOrganization: 'SELECT organization_id FROM private_spaces WHERE id = ?',
    createSpace: 'INSERT INTO private_spaces (id, organization_id, name) VALUES (?, ?, ?)',
    spaceMembers: `SELECT u.id AS user_id, u.name, u.email, m.role FROM private_space_members m JOIN users u ON u.id = m.user_id
      WHERE m.space_id = ? ORDER BY u.name COLLATE NOCASE, u.id`,
    spaceMember: 'SELECT role FROM private_space_members WHERE space_id = ? AND user_id = ?',
    setSpaceMember: `INSERT INTO private_space_members (organization_id, space_id, user_id, role) VALUES (?, ?, ?, ?)
      ON CONFLICT (space_id, user_id) DO UPDATE SET role = excluded.role`,
    deleteSpaceMember: 'DELETE FROM private_space_members WHERE space_id = ? AND user_id = ?',
    spaceBoards: `SELECT l.board_id, l.space_id, b.owner_id, m.role AS previous_role
      FROM organization_boards l JOIN boards b ON b.id = l.board_id
      LEFT JOIN board_members m ON m.board_id = l.board_id AND m.user_id = ?
      WHERE l.space_id = ? AND b.archived = 0`,
    spaceBoardCount: `SELECT count(*) AS count FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.space_id = ? AND b.archived = 0`,
    boardScope: 'SELECT organization_id, space_id FROM organization_boards WHERE board_id = ?',
    attachBoard: 'INSERT INTO organization_boards (board_id, organization_id, space_id) VALUES (?, ?, ?)',
    detachBoardSpace: 'UPDATE organization_boards SET space_id = NULL WHERE board_id = ? AND space_id IS NOT NULL',
    moveBoardSpace: 'UPDATE organization_boards SET space_id = ? WHERE board_id = ? AND organization_id = ? AND space_id IS ?',
    outsideMembers: `SELECT b.user_id AS userId, b.role AS previous, NULL AS direct, s.draft_scope AS scope,
        NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = b.user_id AND d.active = 0) AS active
      FROM board_members b LEFT JOIN board_draft_scopes s ON s.board_id = b.board_id AND s.user_id = b.user_id
      WHERE b.board_id = ? AND b.user_id <> ? AND NOT EXISTS (
        SELECT 1 FROM organization_members o WHERE o.organization_id = ? AND o.user_id = b.user_id) ORDER BY b.user_id`,
    moveBoardMembers: `SELECT o.user_id AS userId, b.role AS previous, g.role AS direct, s.draft_scope AS scope,
        NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = o.user_id AND d.active = 0) AS active
      FROM organization_members o
      LEFT JOIN board_members b ON b.board_id = ? AND b.user_id = o.user_id
      LEFT JOIN organization_board_grants g ON g.board_id = ? AND g.user_id = o.user_id AND g.organization_id = o.organization_id
      LEFT JOIN board_draft_scopes s ON s.board_id = b.board_id AND s.user_id = b.user_id
      WHERE o.organization_id = ? AND o.user_id <> ? ORDER BY o.user_id`,
    boardGrants: 'SELECT user_id, role FROM organization_board_grants WHERE board_id = ?',
    heldBoard: 'SELECT 1 FROM board_retention_holds WHERE board_id = ? AND held_at IS NOT NULL',
    forgetHold: 'DELETE FROM board_retention_holds WHERE board_id = ?',
    detachBoard: 'DELETE FROM organization_boards WHERE board_id = ? AND organization_id = ?',
    clearBoardGrants: 'DELETE FROM organization_board_grants WHERE board_id = ?',
    directRole: 'SELECT role FROM organization_board_grants WHERE board_id = ? AND user_id = ?',
    setDirectRole: `INSERT INTO organization_board_grants (organization_id, board_id, user_id, role) VALUES (?, ?, ?, ?)
      ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role`,
    clearDirectRole: 'DELETE FROM organization_board_grants WHERE board_id = ? AND user_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const guests = new Map();
  /** Requêtes sur les tables du contrat facultatif : à n’appeler que s’il est installé. */
  const guestSql = sql => {
    if (!guests.has(sql)) guests.set(sql, db.prepare(sql));
    return guests.get(sql);
  };
  const { administers } = administrators;
  const roleOf = (organizationId, userId) => {
    const member = statement.member.get(organizationId, userId);
    return member ? administrators.roleOf(organizationId, userId, member.role) : null;
  };
  /** Rôle réel de chacun : propriétaire, administrateur ou membre. */
  const withRole = (organization, userId) => ({ ...organization, role: administrators.roleOf(organization.id, userId, organization.role) });

  /** Un invité ne crée, ne reçoit et ne range aucun tableau dans l’espace. */
  function refuseGuest(role) { if (role === 'guest') throw guestForbidden(); }

  const guestInvites = organizationId => administrators.installed()
    ? guestSql('SELECT token_hash, expires_at, invited_by FROM organization_guest_invites WHERE organization_id = ? AND expires_at > ?').all(organizationId, Date.now()) : [];

  function findInvite(tokenHash) {
    const invite = statement.invite.get(tokenHash, Date.now());
    return invite ?? (administrators.installed()
      && guestSql('SELECT organization_id, invited_by FROM organization_guest_invites WHERE token_hash = ? AND expires_at > ?').get(tokenHash, Date.now()));
  }

  /** `level` : `administrator` pour qui administre l’espace, `owner` pour les seuls gestes gardés à son propriétaire. */
  function requireOrganization(id, userId, level = null) {
    const row = statement.organization.get(id, userId);
    if (!row) throw missingOrganization();
    const organization = withRole(row, userId);
    if (level !== null && !(level === 'owner' ? organization.role === 'owner' : level === 'administrator' && administers(organization.role))) throw forbidden();
    return organization;
  }

  function requireSpace(id, userId, administration = false) {
    const space = statement.space.get(userId, id);
    if (!space) throw missingSpace();
    const role = spaceGroupGrants.effectiveRole(id, userId);
    const organizationRole = administrators.roleOf(space.organization_id, userId, space.organization_role);
    const administered = administers(organizationRole);
    if (!administered && !role) throw missingSpace();
    if (administration && !administered) throw forbidden();
    return { ...space, role, administered, organization_role: organizationRole };
  }

  function requireOrganizationWithSso(id, userId, principal, level = null) {
    const organization = requireOrganization(id, userId, level);
    requireOrganizationSso(id, userId, principal);
    return organization;
  }

  function requireAdministeredSpaceWithSso(id, userId, principal) {
    const space = requireSpace(id, userId, true);
    requireOrganizationSso(space.organization_id, userId, principal);
    return space;
  }

  function strongerRole(current, candidate) {
    return (roleLevels.get(candidate) ?? 0) > (roleLevels.get(current) ?? 0) ? candidate : current;
  }

  function effectiveRole(boardId, userId, inheritedRole) {
    const directRole = statement.directRole.get(boardId, userId)?.role ?? null;
    return strongerRole(strongerRole(inheritedRole, directRole), boardGroupGrants.role(boardId, userId));
  }

  function refreshMember(boards, userId, { onlyEffectiveChanges = false, groupRoles = null } = {}) {
    const changedBoards = [];
    const revokedBoards = [];
    let notificationsChanged = false;
    const spaceRoles = new Map();
    for (const { board_id, owner_id, space_id, previous_role, direct_role } of boards) {
      if (owner_id === userId) continue;
      if (space_id && !spaceRoles.has(space_id)) spaceRoles.set(space_id, spaceGroupGrants.effectiveRole(space_id, userId));
      const inheritedRole = spaceRoles.get(space_id) ?? null;
      const role = groupRoles
        ? strongerRole(strongerRole(inheritedRole, direct_role), groupRoles.get(board_id))
        : effectiveRole(board_id, userId, inheritedRole);
      if (onlyEffectiveChanges && role === previous_role) continue;
      if ((role || !groupRoles) && projectMember(board_id, userId, role).notificationsChanged) {
        notificationsChanged = true;
      }
      if (previous_role || role) changedBoards.push(board_id);
      if (previous_role && !role) revokedBoards.push(board_id);
    }
    if (groupRoles && revokedBoards.length && projectGroupRevocations(userId, revokedBoards)) {
      notificationsChanged = true;
    }
    return { boardIds: changedBoards, revokedBoardIds: revokedBoards, notificationsChanged };
  }

  function currentSpace(board) {
    if (!board.space_id) return null;
    const source = statement.spaces.all(board.organization_id).find(space => space.id === board.space_id);
    if (!source) throw missingSpace();
    return { id: source.id, name: source.name };
  }

  /** Salon où un tableau archivé peut revenir : il existe encore et son propriétaire y a accès. */
  function returnSpace(scope, ownerId) {
    if (!scope?.space_id) return null;
    const space = statement.space.get(ownerId, scope.space_id);
    return space && (administers(administrators.roleOf(space.organization_id, ownerId, space.organization_role)) || spaceGroupGrants.effectiveRole(space.id, ownerId))
      ? { id: space.id, name: space.name } : null;
  }

  function validateBoardCapacity(organizationId, spaceId) {
    if (statement.organizationBoardCount.get(organizationId).count >= organizationBoardLimit) {
      throw limited('Cette organisation a atteint sa limite de tableaux actifs.');
    }
    if (spaceId && statement.spaceBoardCount.get(spaceId).count >= spaceBoardLimit) {
      throw limited('Ce salon a atteint sa limite de tableaux actifs.');
    }
  }

  /** Hors salon, rien d’autre ne borne une personne : sans ce plafond, un seul membre remplirait l’espace. */
  function requireLooseCapacity(organizationId, ownerId, message) {
    if (!administers(roleOf(organizationId, ownerId)) && statement.looseBoardCount.get(organizationId, ownerId).count >= looseBoardLimit) throw limited(message);
  }

  function listOrganizations(userId, principal) {
    return (ssoVisibilityFor ? statement.ssoOrganizations.all(userId, ssoVisibilityFor(userId, principal)) : statement.organizations.all(userId))
      .map(organization => withRole(organization, userId));
  }

  /** Un salon de n’importe lequel de ses espaces. `confined` : la classification interdit la copie, donc aussi de quitter l’espace. */
  function requireBoardSpace(board, userId, spaceId, { confined = false } = {}) {
    const organizationId = statement.spaceOrganization.get(spaceId)?.organization_id;
    if (!organizationId || !statement.member.get(organizationId, userId)) throw missingSpace();
    const space = requireSpace(spaceId, userId);
    refuseGuest(space.organization_role);
    if (!space.administered && space.role !== 'editor') throw forbidden();
    if (confined && board.organization_id && organizationId !== board.organization_id) throw boardConfined();
    return { id: space.id, name: space.name };
  }

  function enrollMember(organizationId, userId) {
    if (statement.memberCount.get(organizationId).count >= organizationMemberLimit) {
      throw limited('Cette organisation a atteint sa limite de membres.');
    }
    statement.addMember.run(organizationId, userId, 'member');
    joinRegister?.entered(organizationId, userId);
  }

  function removeMembership(organizationId, userId) {
    const boards = statement.organizationBoards.all(userId, organizationId);
    statement.deleteMember.run(organizationId, userId);
    return refreshMember(boards, userId);
  }

  /** L’annuaire suspend un compte : ses invitations d’espace ne servent plus à y revenir sous un autre nom. */
  function closeInvitesOf(userId) {
    for (const { organization_id: organizationId } of db.prepare('SELECT organization_id FROM organization_members WHERE user_id = ?').all(userId)) {
      revokeInvitesFrom(db, { organizationId, authorId: userId, actorId: userId, guests: guestInvites(organizationId), audit, unknownAuthor: false });
    }
  }

  /** Départ d’un invité : une entrée libre lui rendrait plus que ce qu’on lui avait laissé. */
  function dropMember(organizationId, userId) {
    const guest = roleOf(organizationId, userId) === 'guest';
    const change = removeMembership(organizationId, userId);
    if (guest) joinRegister?.expelled(organizationId, userId);
    return change;
  }

  /** Retrait décidé par quelqu’un d’autre : la personne ne garde pas de lien pour revenir. */
  function expelMember(organizationId, userId, actorId) {
    const change = removeMembership(organizationId, userId);
    revokeInvites(organizationId, userId, actorId);
    joinRegister?.expelled(organizationId, userId);
    return change;
  }

  function revokeInvites(organizationId, userId, actorId) {
    revokeInvitesFrom(db, { organizationId, authorId: userId, actorId, guests: guestInvites(organizationId), audit });
  }

  /** Une demande rejouée après une réponse perdue retrouve ce qu’elle a créé : son identifiant en découle, propre au compte. */
  const askedId = (kind, userId, requestId, scope = '') => createHash('sha256').update(JSON.stringify([kind, userId, scope, requestId])).digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/u, '$1-$2-$3-$4-$5');

  function createOrganization(userId, name, actorId, requestId, principal) {
    const asked = requestId && askedId('organization', userId, requestId);
    const known = asked && statement.organization.get(asked, userId);
    if (known) {
      requireOrganizationSso(asked, userId, principal);
      return withRole(known, userId);
    }
    if (asked && statement.organizationExists.get(asked)) throw alreadyCreated();
    if (statement.organizationCount.get(userId).count >= organizationLimit) {
      throw limited('Vous avez atteint la limite d’organisations que vous pouvez créer.');
    }
    const id = asked || randomUUID();
    statement.createOrganization.run(id, name);
    statement.addMember.run(id, userId, 'owner');
    audit.record(id, { type: 'organization.created', actorId, role: 'owner' });
    return { id, name, role: 'owner' };
  }

  return {
    closeInvitesOf, revokeInvites,
    requireAdministeredSpace: requireAdministeredSpaceWithSso,
    requireVisibleSpace(id, userId, principal) {
      const space = requireSpace(id, userId);
      requireOrganizationSso(space.organization_id, userId, principal);
      return space;
    },
    requireMembership: requireOrganizationWithSso,
    /** Autre salon du même espace de travail, vers lequel ses tableaux peuvent partir. */
    requireSiblingSpace(space, userId, id) {
      const sibling = requireSpace(id, userId, true);
      if (sibling.id === space.id || sibling.organization_id !== space.organization_id) throw missingSpace();
      return { id: sibling.id, name: sibling.name };
    },
    /** Salons où cette personne a un rôle. */
    spacesOf(organizationId, userId) {
      return statement.spaces.all(organizationId).filter(space => spaceGroupGrants.effectiveRole(space.id, userId)).map(({ id, name }) => ({ id, name }));
    },
    /** Tableaux du salon que cette personne garde, par propriété ou par un accès donné en propre, et ceux qu’elle ne verra plus. */
    spaceExitImpact(spaceId, userId, role) {
      const impact = { owned: [], kept: [], lost: [] };
      for (const { board_id, owner_id } of role ? statement.spaceBoards.all(userId, spaceId) : []) {
        impact[owner_id === userId ? 'owned' : effectiveRole(board_id, userId, null) ? 'kept' : 'lost'].push(board_id);
      }
      return impact;
    },
    dropSpaceMember(spaceId, userId) {
      const boards = statement.spaceBoards.all(userId, spaceId);
      statement.deleteSpaceMember.run(spaceId, userId);
      return refreshMember(boards, userId);
    },
    dropMember,
    expelMember,
    requireSso: requireOrganizationSso,
    /** Fin d’une désactivation : membre simple, avec les seuls accès donnés en propre qui existent encore. */
    readmit(organizationId, userId, { rooms, boards }) {
      enrollMember(organizationId, userId);
      for (const { id, role } of rooms) statement.setSpaceMember.run(organizationId, id, userId, role);
      for (const [boardId, role] of boards) statement.setDirectRole.run(organizationId, boardId, userId, role);
      return refreshMember(statement.organizationBoards.all(userId, organizationId), userId, { onlyEffectiveChanges: true });
    },
    /** Entrée sans invitation, une fois le droit d’entrer établi par l’appelant. `decided` : quelqu’un d’autre l’a acceptée. */
    admitFreely(organizationId, userId, { decided = false } = {}) {
      if (statement.member.get(organizationId, userId) || suspended.has(organizationId, userId)) throw missingOrganization();
      if (!decided) {
        audit.admitReturn(organizationId, userId);
        if (statement.memberCount.get(organizationId).count >= freeEntryMembers || audit.arrivals(organizationId) >= freeEntriesPerDay) {
          throw limited('Cet espace n’accepte plus d’entrée libre pour le moment. Demandez une invitation à ses responsables.');
        }
      }
      enrollMember(organizationId, userId);
      return { changed: true, ...refreshMember(statement.organizationBoards.all(userId, organizationId), userId, { onlyEffectiveChanges: true }) };
    },
    list(userId, principal) {
      return transaction(() => listOrganizations(userId, principal).map(organization => ({ ...organizationSummary(organization),
        ...(organization.role !== 'guest' && (administers(organization.role) || memberRules(organization.id).membersCreateRooms) && { createsRooms: true }) })), 'DEFERRED');
    },
    /** Dans une transaction déjà ouverte : ses espaces, avec son rôle dans chacun. */
    visibleTo: listOrganizations,
    requireAdministrator(organizationId, userId) { requireOrganization(organizationId, userId, 'administrator'); },
    requireOwner(organizationId, userId) { requireOrganization(organizationId, userId, 'owner'); },
    organizationForAdministeredSpace(spaceId, userId, principal) { return requireAdministeredSpaceWithSso(spaceId, userId, principal).organization_id; },
    roleOf,
    administers(organizationId, userId) { return administers(roleOf(organizationId, userId)); },
    /** Tableaux actifs ou archives récupérables. */
    ownsBoards(organizationId, userId) {
      return statement.organizationBoards.all(userId, organizationId).some(({ owner_id }) => owner_id === userId)
        || Boolean(statement.recoverableArchive.get(organizationId, userId, now() - archiveRecoveryWindow));
    },
    /** Un invité qui n’ouvre pas le tableau garde la réponse d’un tableau inexistant : le refus propre aux invités dirait qu’il existe. */
    isBoardGuest(boardId, userId) {
      if (!administrators.installed() || !guestSql('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?').get(boardId, userId)) return false;
      const scope = statement.boardScope.get(boardId);
      return Boolean(scope) && roleOf(scope.organization_id, userId) === 'guest';
    },
    nameOf: organizationId => statement.organizationName.get(organizationId)?.name,
    organizationOfBoard: boardId => statement.boardScope.get(boardId)?.organization_id ?? null,
    /** L’espace de ce tableau, si cette personne y est invitée. */
    guestSpaceOf(boardId, userId) {
      if (!administrators.installed()) return null;
      const scope = statement.boardScope.get(boardId);
      return scope && roleOf(scope.organization_id, userId) === 'guest' ? scope.organization_id : null;
    },
    /** À relire dans la transaction : une conversion peut arriver entre le contrôle de l’adresse et l’écriture. */
    refuseBoardGuest(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      if (scope) refuseGuest(roleOf(scope.organization_id, userId));
    },
    refuseGuestTransfer(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      if (scope && roleOf(scope.organization_id, userId) === 'guest') {
        throw new RequestError(409, 'board_owner_guest', 'Cette personne est invitée dans l’espace : elle ne peut pas y posséder de tableau.');
      }
    },
    requireLooseTransfer(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      if (scope && scope.space_id === null) requireLooseCapacity(scope.organization_id, userId, phrase('Cette personne ne peut pas recevoir un tableau hors salon de plus dans cet espace. Placez d’abord celui-ci dans un salon.'));
    },
    guestInvites,
    canOwnAnother(userId) { return statement.organizationCount.get(userId).count < organizationLimit; },
    applyGroupMemberships(boardIds, userIds, spaceIds = []) {
      const changes = [];
      const spaceAccounts = [];
      const organizationId = boardIds.length ? statement.boardScope.get(boardIds[0])?.organization_id
        : spaceIds.length ? statement.spaceOrganization.get(spaceIds[0])?.organization_id : null;
      const targets = JSON.stringify(boardIds);
      for (const userId of userIds) {
        if (!organizationId || !statement.member.get(organizationId, userId)) continue;
        if (spaceIds.length) spaceAccounts.push(userId);
        if (!boardIds.length) continue;
        const boards = statement.boardMemberProjections.all(targets, userId, userId, organizationId);
        const change = refreshMember(boards, userId, {
          onlyEffectiveChanges: true, groupRoles: boardGroupGrants.rolesForBoards(targets, userId),
        });
        if (change.boardIds.length) changes.push({ userId, ...change });
      }
      return { boardIds, changes, spaceAccounts };
    },
    enrollDirectoryMember(organizationId, userId) {
      if (!statement.organizationExists.get(organizationId)) throw new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
      enrollMember(organizationId, userId);
    },
    create(userId, name, requestId, principal) {
      return transaction(() => {
        if (!mayCreateSpace(userId)) throw new RequestError(403, 'space_creation_reserved', 'La création d’espaces est réservée aux personnes qui administrent Canevif. Demandez-leur un espace.');
        return createOrganization(userId, name, userId, requestId, principal);
      });
    },
    /** Pour une autre personne, dans la transaction de l’administration générale, qui a vérifié son droit. */
    createFor: (userId, name, actorId) => createOrganization(userId, name, actorId),
    members(organizationId, actor, principal) {
      return transaction(() => {
        requireOrganizationWithSso(organizationId, actor, principal, 'administrator');
        return statement.members.all(organizationId).map(member => memberSummary({ ...member, role: administrators.roleOf(organizationId, member.user_id, member.role) }));
      }, 'DEFERRED');
    },
    revokeMember(organizationId, actor, userId, principal) {
      return transaction(() => {
        requireOrganizationWithSso(organizationId, actor, principal, 'administrator');
        if (actor === userId) throw forbidden();
        const role = roleOf(organizationId, userId);
        // Le propriétaire de l’espace ne se retire pas, même par un administrateur : il le cède d’abord.
        if (role === 'owner') throw forbidden();
        if (!role && suspended.has(organizationId, userId)) {
          throw new RequestError(409, 'organization_member_suspended', 'Cette personne est désactivée. Réactivez-la avant de la retirer.');
        }
        if (!role) {
          return { boardIds: [], revokedBoardIds: [], notificationsChanged: false, changed: false };
        }
        const boards = statement.organizationBoards.all(userId, organizationId);
        if (boards.some(({ owner_id }) => owner_id === userId)) {
          throw new RequestError(409, 'organization_board_owner', 'Ce membre possède encore un tableau actif dans cette organisation.');
        }
        // Une page ouverte avant la transmission n’envoie pas de destinataire : ses archives n’auraient plus personne pour les restaurer.
        if (statement.recoverableArchive.get(organizationId, userId, now() - archiveRecoveryWindow)) {
          throw new RequestError(409, 'organization_board_owner', 'Ce membre possède encore un tableau archivé. Rechargez la page pour choisir qui le reçoit.');
        }
        audit.admitReversible(organizationId, actor);
        const change = expelMember(organizationId, userId, actor);
        audit.record(organizationId, { type: 'organization.member.removed', actorId: actor, subjectId: userId, previousRole: role });
        return { ...change, changed: true };
      });
    },
    /** Le nom de l’espace, par qui l’administre ; `people` : qui le voit dans sa liste. */
    rename(organizationId, userId, name, principal) {
      return transaction(() => {
        const organization = requireOrganizationWithSso(organizationId, userId, principal, 'administrator');
        const changed = organization.name !== name;
        if (changed) {
          statement.renameOrganization.run(name, organizationId);
          audit.record(organizationId, { type: 'organization.renamed', actorId: userId });
        }
        return { organization: organizationSummary({ ...organization, name }), people: changed ? statement.members.all(organizationId).map(member => member.user_id) : [] };
      });
    },
    createInvite(organizationId, userId, tokenHash, expiresAt, principal, role = 'member') {
      return transaction(() => {
        requireOrganizationWithSso(organizationId, userId, principal, 'administrator');
        const installed = administrators.installed();
        if (role === 'guest' && !installed) throw new RequestError(404, 'not_found', 'Ressource introuvable.');
        // Le lien serait refusé à la personne invitée, qui n’y peut rien.
        if (statement.memberCount.get(organizationId).count >= organizationMemberLimit) {
          throw limited('Cet espace est complet. Retirez une personne avant d’en inviter une autre.');
        }
        statement.deleteExpiredInvites.run(Date.now());
        if (installed) guestSql('DELETE FROM organization_guest_invites WHERE expires_at <= ?').run(Date.now());
        if (statement.inviteCount.get(organizationId).count + guestInvites(organizationId).length >= organizationInviteLimit) {
          throw limited('Cette organisation a déjà atteint sa limite d’invitations actives.');
        }
        // Jamais dans la table ordinaire : une image antérieure y verrait une invitation de membre.
        if (role === 'guest') guestSql('INSERT INTO organization_guest_invites (token_hash, organization_id, invited_by, expires_at) VALUES (?, ?, ?, ?)')
          .run(tokenHash, organizationId, userId, expiresAt);
        else statement.createInvite.run(tokenHash, organizationId, expiresAt);
        audit.admitAccess(organizationId, userId);
        audit.record(organizationId, { type: 'organization.invite.created', actorId: userId, subjectId: organizationInviteId(tokenHash), role });
      });
    },
    /** Ce que l’invitation ouvrirait à ce compte, sans l’accepter ni la consommer. */
    previewInvite(tokenHash, userId, principal) {
      return transaction(() => {
        const invite = findInvite(tokenHash);
        if (!invite) throw badInvite();
        const { organization_id } = invite;
        requireOrganizationSso(organization_id, userId, principal);
        const current = statement.organization.get(organization_id, userId);
        if (current) return { name: current.name, role: withRole(current, userId).role, member: true };
        if (suspended.has(organization_id, userId)) throw accessSuspended();
        return { name: statement.organizationName.get(organization_id).name, role: invite.invited_by ? 'guest' : 'member', member: false };
      }, 'DEFERRED');
    },
    redeemInvite(tokenHash, userId, principal) {
      return transaction(() => {
        const invite = findInvite(tokenHash);
        if (!invite) throw badInvite();
        const { organization_id } = invite;
        requireOrganizationSso(organization_id, userId, principal);
        const current = statement.organization.get(organization_id, userId);
        const membership = current && withRole(current, userId);
        // Qui gère l’espace peut essayer son propre lien : il attend toujours la personne invitée.
        if (membership && administers(membership.role) && (invite.invited_by ?? inviteAuthor(db, organization_id, tokenHash)) === userId) {
          return { organization: organizationSummary(membership), boardIds: [], revokedBoardIds: [], notificationsChanged: false, changed: false, inviteKept: true };
        }
        // Le lien reste valable : la personne l’utilisera peut-être une fois réactivée, et rien ne l’a fait entrer.
        if (!membership && suspended.has(organization_id, userId)) throw accessSuspended();
        let change = { boardIds: [], revokedBoardIds: [], notificationsChanged: false };
        if (!membership) {
          audit.admitReturn(organization_id, userId);
          enrollMember(organization_id, userId);
          if (invite.invited_by) guestSql('INSERT INTO organization_guests (organization_id, user_id, invited_by, joined_at) VALUES (?, ?, ?, ?)')
            .run(organization_id, userId, invite.invited_by, now());
          change = refreshMember(statement.organizationBoards.all(userId, organization_id), userId, { onlyEffectiveChanges: true });
        }
        if (invite.invited_by) guestSql('DELETE FROM organization_guest_invites WHERE token_hash = ?').run(tokenHash);
        else statement.consumeInvite.run(tokenHash);
        const organization = membership ?? withRole(statement.organization.get(organization_id, userId), userId);
        audit.record(organization_id, {
          type: 'organization.invite.redeemed', actorId: userId, subjectId: userId, previousRole: membership?.role, role: organization.role,
        });
        return { organization: organizationSummary(organization), ...change, changed: true };
      });
    },
    listSpaces(organizationId, userId, principal) {
      return transaction(() => {
        const { role } = requireOrganizationWithSso(organizationId, userId, principal);
        return statement.spaces.all(organizationId).map(space => spaceSummary({ ...space, role: spaceGroupGrants.effectiveRole(space.id, userId) }))
          .filter(space => administers(role) || space.role !== null);
      }, 'DEFERRED');
    },
    /** `outside` : salon préparé pour les tableaux d’autres personnes, comme un import. Qui administre l’espace n’y entre pas en le créant. */
    createSpace(organizationId, userId, name, principal, requestId, { outside = false } = {}) {
      return transaction(() => {
        const { role } = requireOrganizationWithSso(organizationId, userId, principal);
        refuseGuest(role);
        const asked = requestId && askedId('space', userId, requestId, organizationId);
        const known = asked && statement.spaces.all(organizationId).find(space => space.id === asked);
        if (known) return spaceSummary({ ...known, role: spaceGroupGrants.effectiveRole(asked, userId) ?? null });
        if (!administers(role)) {
          if (!memberRules(organizationId).membersCreateRooms) {
            throw new RequestError(403, 'room_creation_reserved', 'Cet espace réserve la création de salons aux personnes qui l’administrent.');
          }
          audit.admitRoom(organizationId, userId);
          if (statement.spaceCount.get(organizationId).count >= spaceLimit - spacesForAdministration) {
            throw limited('Les dernières places de salon sont gardées pour les personnes qui administrent l’espace. Demandez-leur ce salon.');
          }
        }
        if (statement.spaceCount.get(organizationId).count >= spaceLimit) {
          throw limited('Cette organisation a atteint sa limite de salons.');
        }
        const id = asked || randomUUID();
        statement.createSpace.run(id, organizationId, name);
        audit.record(organizationId, { type: 'space.created', actorId: userId, spaceId: id });
        // Le salon est vide : y écrire n’ouvre aucun tableau existant. « Salon créé » nomme déjà cette personne au journal.
        const joins = !outside || !administers(role);
        if (joins) statement.setSpaceMember.run(organizationId, id, userId, 'editor');
        return { id, organizationId, name, role: joins ? 'editor' : null };
      });
    },
    spaceMembers(spaceId, userId, principal) {
      return transaction(() => {
        requireAdministeredSpaceWithSso(spaceId, userId, principal);
        return statement.spaceMembers.all(spaceId).map(memberSummary);
      }, 'DEFERRED');
    },
    /** `expectedRole` est l’accès affiché ; absent pour une page plus ancienne. */
    changeSpaceMember(spaceId, actor, userId, role, principal, expectedRole) {
      return transaction(() => {
        const { organization_id, organization_role } = requireAdministeredSpaceWithSso(spaceId, actor, principal);
        if (actor === userId && organization_role !== 'owner') throw selfAdvantage();
        if (!statement.member.get(organization_id, userId)) throw missingOrganization();
        const previous = statement.spaceMember.get(spaceId, userId)?.role ?? null;
        if (expectedRole !== undefined && expectedRole !== previous) {
          throw new RequestError(409, 'space_role_changed', 'L’accès de cette personne a changé. Actualisez la liste avant de recommencer.');
        }
        const members = () => statement.spaceMembers.all(spaceId).map(memberSummary);
        if (role === previous) {
          return { members: members(), boardIds: [], revokedBoardIds: [], notificationsChanged: false, changed: false };
        }
        if (role) statement.setSpaceMember.run(organization_id, spaceId, userId, role);
        else statement.deleteSpaceMember.run(spaceId, userId);
        const change = refreshMember(statement.spaceBoards.all(userId, spaceId), userId);
        if (role) audit.admitAccess(organization_id, actor, { role, previousRole: previous });
        audit.record(organization_id, { type: 'space.member.role_changed', actorId: actor, subjectId: userId, spaceId, previousRole: previous, role });
        return { ...change, members: members(), changed: true };
      });
    },
    boardPlacement(spaceId, userId) {
      const space = requireSpace(spaceId, userId);
      refuseGuest(space.organization_role);
      if (!space.administered && space.role !== 'editor') throw forbidden();
      return { organizationId: space.organization_id, spaceId };
    },
    /** Dans l’espace, hors de tout salon : l’appartenance se vérifie avant la preuve d’identité, qui ne doit pas révéler l’espace. */
    boardPlacementWithoutSpace(organizationId, userId, principal) {
      const { role } = requireOrganizationWithSso(organizationId, userId, principal);
      refuseGuest(role);
      return { organizationId };
    },
    boardMoveDestinations(board, userId, principal, { confined = false } = {}) {
      const home = board.organization_id && requireOrganization(board.organization_id, userId);
      const held = Boolean(home) && statement.heldBoard.get(board.id) !== undefined;
      // Son espace d’abord ; les autres ne se proposent pas à un tableau qui ne peut pas en sortir.
      const scopes = home ? [home, ...confined || held ? [] : listOrganizations(userId, principal).filter(({ id }) => id !== home.id)] : listOrganizations(userId, principal);
      const destinations = scopes.filter(({ role }) => role !== 'guest').flatMap(organization => statement.spaces.all(organization.id)
        .filter(space => space.id !== board.space_id
          && (administers(organization.role) || spaceGroupGrants.effectiveRole(space.id, userId) === 'editor'))
        .map(({ id, name }) => ({ id, name, ...(organization.id !== board.organization_id && { organizationName: organization.name }) })));
      return { source: currentSpace(board), destinations, ...(home && confined && { confined: true }), ...(held && { held: true }) };
    },
    boardMoveTarget: requireBoardSpace,
    spaceOrganization: spaceId => statement.spaceOrganization.get(spaceId)?.organization_id,
    /** `destination` nulle : le tableau quitte son salon et reste dans l’organisation. */
    planBoardMove(board, destination) {
      const source = currentSpace(board);
      const organizationId = destination ? statement.spaceOrganization.get(destination.id).organization_id : board.organization_id;
      const leaving = Boolean(board.organization_id) && board.organization_id !== organizationId;
      // Dit dès l’aperçu, et de nouveau au moment du geste.
      if (leaving && statement.heldBoard.get(board.id)) throw boardHeld();
      const entering = !board.organization_id || leaving;
      // D’un espace à l’autre, seul le droit donné à une personne sur ce tableau la suit : ce que donnait l’ancien salon ou un groupe s’arrête.
      const own = new Map(leaving ? statement.boardGrants.all(board.id).map(({ user_id, role }) => [user_id, role]) : []);
      const fromRoles = new Map(source && !leaving ? spaceGroupGrants.roster(source.id).map(({ userId, role }) => [userId, role]) : []);
      const toRoles = new Map(destination ? spaceGroupGrants.roster(destination.id).map(({ userId, role }) => [userId, role]) : []);
      const boardRoles = entering ? new Map() : boardGroupGrants.roster(board.id);
      // Un tableau personnel garde ses invités qui sont membres de l’organisation ; les autres perdent l’accès.
      const outsiders = entering ? statement.outsideMembers.all(board.id, board.owner_id, organizationId)
        .map(row => ({ ...row, fromRole: null, toRole: null, group: null, next: null })) : [];
      const rows = statement.moveBoardMembers.all(board.id, board.id, organizationId, board.owner_id).map(member => {
        const row = leaving ? { ...member, direct: own.get(member.userId) ?? null } : entering ? { ...member, direct: member.previous } : member;
        const fromRole = fromRoles.get(row.userId) ?? null;
        const toRole = toRoles.get(row.userId) ?? null;
        const group = boardRoles.get(row.userId) ?? null;
        const retained = strongerRole(row.direct, group);
        return { ...row, fromRole, toRole, group, next: strongerRole(retained, toRole) };
      });
      return { source, organizationId, leaving, rows: [...rows, ...outsiders], destinationActiveBoards: destination ? statement.spaceBoardCount.get(destination.id).count : 0,
        destinationBoardLimit: spaceBoardLimit,
        organizationFull: entering && statement.organizationBoardCount.get(organizationId).count >= organizationBoardLimit };
    },
    placeBoard(board, destination, plan) {
      if (plan.destinationActiveBoards >= spaceBoardLimit) {
        throw limited('Ce salon a atteint sa limite de tableaux actifs.');
      }
      if (plan.leaving) {
        // Sortir puis entrer, comme un tableau personnel : liens visiteurs, intégrations, jetons et activités s’arrêtent avec la première ligne.
        statement.clearBoardGrants.run(board.id);
        boardGroupGrants.clearBoard(board.id);
        suspended.forgetBoard(board.organization_id, board.id);
        if (statement.heldBoard.get(board.id)) throw boardHeld();
        statement.forgetHold.run(board.id);
        statement.detachBoard.run(board.id, board.organization_id);
      }
      if (!board.organization_id || plan.leaving) {
        validateBoardCapacity(plan.organizationId, destination.id);
        statement.attachBoard.run(board.id, plan.organizationId, destination.id);
        for (const { userId, direct } of plan.rows) {
          if (direct) statement.setDirectRole.run(plan.organizationId, board.id, userId, direct);
        }
      } else if (statement.moveBoardSpace.run(destination?.id ?? null, board.id, board.organization_id, board.space_id).changes !== 1) {
        throw new Error('Board placement changed inside its move transaction');
      }
      const revokedUserIds = [];
      const notifications = [];
      for (const { userId, previous, next } of plan.rows) {
        if (next === previous) continue;
        if (projectMember(board.id, userId, next).notificationsChanged) notifications.push(userId);
        if (previous && !next) revokedUserIds.push(userId);
      }
      return { revokedUserIds, notifications };
    },
    attachBoard(boardId, { organizationId, spaceId = null }, ownerId) {
      refuseGuest(requireOrganization(organizationId, ownerId).role);
      validateBoardCapacity(organizationId, spaceId);
      if (!spaceId) requireLooseCapacity(organizationId, ownerId, phrase('Vous avez déjà {max} tableaux hors salon dans cet espace. Archivez-en un, ou créez celui-ci dans un salon.', { max: looseBoardLimit }));
      statement.attachBoard.run(boardId, organizationId, spaceId);
      if (spaceId) {
        for (const { userId, role } of spaceGroupGrants.roster(spaceId)) {
          if (userId !== ownerId) projectMember(boardId, userId, role);
        }
      }
    },
    boardScope: (boardId) => statement.boardScope.get(boardId),
    archivedBoardSpace(boardId, ownerId) { return returnSpace(statement.boardScope.get(boardId), ownerId); },
    /** Le salon n’est rendu que s’il a été annoncé à la personne qui restaure ; sinon le tableau revient pour elle seule. */
    /** `checkOnly` : les mêmes refus, sans rien écrire. */
    prepareRestore(boardId, ownerId, announcedSpaceId, { checkOnly = false } = {}) {
      const scope = statement.boardScope.get(boardId);
      if (!scope) return null;
      refuseGuest(requireOrganization(scope.organization_id, ownerId).role);
      validateBoardCapacity(scope.organization_id, null);
      if (!checkOnly) {
        statement.clearBoardGrants.run(boardId);
        boardGroupGrants.clearBoard(boardId);
        suspended.forgetBoard(scope.organization_id, boardId);
      }
      const space = announcedSpaceId ? returnSpace(scope, ownerId) : null;
      if (space && space.id === announcedSpaceId && statement.spaceBoardCount.get(space.id).count < spaceBoardLimit) return space;
      requireLooseCapacity(scope.organization_id, ownerId, phrase('Vous avez déjà {max} tableaux hors salon dans cet espace. Archivez-en un avant de restaurer celui-ci.', { max: looseBoardLimit }));
      if (!checkOnly) statement.detachBoardSpace.run(boardId);
      return null;
    },
    /** Retirer d’un tableau une personne désactivée : sa réactivation ne lui rendra pas cet accès. */
    forgetSuspendedAccess(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      if (scope) suspended.forgetBoard(scope.organization_id, boardId, userId);
    },
    /** Accès donnés par le salon à un tableau qui vient d’y revenir. */
    projectSpaceMembers(boardId, spaceId, ownerId) {
      for (const { userId, role } of spaceGroupGrants.roster(spaceId)) {
        if (userId !== ownerId) projectMember(boardId, userId, role);
      }
    },
    /** Entrée ouverte à tout l’espace : un invité n’entre que là où quelqu’un l’a mis. */
    canJoinFreely(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      return !scope || ![null, 'guest'].includes(roleOf(scope.organization_id, userId));
    },
    canJoinBoard(boardId, userId) {
      const scope = statement.boardScope.get(boardId);
      return !scope || Boolean(statement.member.get(scope.organization_id, userId));
    },
    setDirectGrant(boardId, userId, role, { preserveStronger = false } = {}) {
      const scope = statement.boardScope.get(boardId);
      if (!scope) return projectMember(boardId, userId, role);
      if (!statement.member.get(scope.organization_id, userId)) throw missingOrganization();
      const previousDirectRole = statement.directRole.get(boardId, userId)?.role ?? null;
      let directRole = previousDirectRole;
      if (role) {
        if (previousDirectRole !== role && (!preserveStronger || (roleLevels.get(previousDirectRole) ?? 0) < roleLevels.get(role))) {
          statement.setDirectRole.run(scope.organization_id, boardId, userId, role);
          directRole = role;
        }
      } else if (previousDirectRole !== null) {
        statement.clearDirectRole.run(boardId, userId);
        directRole = null;
      }
      const inherited = scope.space_id ? spaceGroupGrants.effectiveRole(scope.space_id, userId) : null;
      return { ...projectMember(boardId, userId, effectiveRole(boardId, userId, inherited)), previousDirectRole, directRole };
    },
  };
}

import { invalid, RequestError } from './validation.mjs';

/**
 * Accès général d’un tableau : qui entre avec sa simple adresse, et avec quel droit. Le réglage occupe une ligne réservée de
 * `board_invites`, au plus une par tableau. Son jeton n’est pas une empreinte : aucune invitation ne peut le désigner.
 */
const audiences = ['members', 'accounts'];
const roles = new Set(['viewer', 'commenter', 'editor']);
/** Dernière date que JavaScript sait écrire : le réglage vaut jusqu’au prochain changement. */
const never = 8_640_000_000_000_000;
const tokenOf = (audience, boardId) => `general:${audience}:${boardId}`;
/** Condition SQL qui écarte cette ligne partout où l’on compte ou annule de vraies invitations. */
export const personalInvite = "token_hash NOT LIKE 'general:%'";

export function generalAccessInput({ audience, role, ...rest }) {
  if (Object.keys(rest).length) throw invalid('Accès général invalide.');
  if (audience === 'restricted' && role === undefined) return null;
  if (!audiences.includes(audience) || !roles.has(role)) throw invalid('Accès général invalide.');
  return { audience, role };
}

export function createGeneralAccess(db, {
  accountsEnabled, transaction, requireBoard, access, boardScope, canJoinBoard, requireOrganizationSso, accountActive,
  updateMembership, roleLevels, recordEvent, missingBoard, entered,
}) {
  const statement = Object.fromEntries(Object.entries({
    board: 'SELECT owner_id FROM boards WHERE id = ? AND archived = 0',
    find: 'SELECT token_hash, role FROM board_invites WHERE board_id = ? AND token_hash IN (?, ?)',
    clear: 'DELETE FROM board_invites WHERE board_id = ? AND token_hash IN (?, ?)',
    insert: 'INSERT INTO board_invites (token_hash, board_id, role, expires_at) VALUES (?, ?, ?, ?)',
    organizationName: 'SELECT name FROM organizations WHERE id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));
  const tokens = boardId => audiences.map(audience => tokenOf(audience, boardId));

  function stored(boardId) {
    const row = statement.find.get(boardId, ...tokens(boardId));
    return row ? { audience: audiences.find(audience => tokenOf(audience, boardId) === row.token_hash), role: row.role } : null;
  }

  /** Un niveau que l’installation ou la place du tableau ne permet plus reste enregistré, sans ouvrir à personne. */
  const available = (audience, scope) => audience === 'members' ? Boolean(scope) : accountsEnabled && !scope;

  /** Droit donné à `userId` par le seul accès général, ou `null`. À relire dans la transaction qui s’en sert. */
  function grantedRole(boardId, userId) {
    const board = statement.board.get(boardId);
    const general = board && stored(boardId);
    if (!general || !available(general.audience, boardScope(boardId)) || !canJoinBoard(boardId, userId)
      // Un propriétaire désactivé dans l’espace n’en est plus membre : l’entrée se ferme avec lui, comme sous une suspension d’annuaire.
      || !canJoinBoard(boardId, board.owner_id) || !accountActive(userId) || !accountActive(board.owner_id)) return null;
    return general.role;
  }

  const level = role => roleLevels.get(role) ?? 0;

  function describe(boardId) {
    const scope = boardScope(boardId);
    const general = stored(boardId);
    return {
      general: general && { ...general, active: available(general.audience, scope) },
      accountsAvailable: available('accounts', scope),
      ...(scope && { organizationName: statement.organizationName.get(scope.organization_id).name }),
    };
  }

  /** Remplace le réglage dans la transaction ouverte par l’appelant ; `null` revient à « Restreint ». */
  function replace(boardId, actorId, next) {
    const previous = stored(boardId);
    if (previous?.audience === next?.audience && previous?.role === next?.role) return;
    statement.clear.run(boardId, ...tokens(boardId));
    if (next) statement.insert.run(tokenOf(next.audience, boardId), boardId, next.role, never);
    recordEvent(boardId, 'board.general_access.changed', actorId, { previousRole: previous?.role ?? null, role: next?.role ?? null });
  }

  return {
    /** Tout membre du tableau le lit : la phrase affichée à côté du lien doit être exacte pour lui aussi. */
    read(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return describe(boardId);
      }, 'DEFERRED');
    },
    set(boardId, userId, next, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, role => role === 'owner', principal);
        if (next && !available(next.audience, boardScope(boardId))) {
          throw new RequestError(409, 'general_access_unavailable', 'Ce niveau d’accès n’est pas disponible pour ce tableau.');
        }
        replace(boardId, userId, next);
        return describe(boardId);
      });
    },
    /** Pour retirer une personne et fermer l’entrée d’un seul geste, dans la transaction du retrait. */
    restrict: (boardId, actorId) => replace(boardId, actorId, null),
    /** L’accès général donnerait-il plus que le droit actuel ? La page rejoint alors le tableau avant de l’ouvrir. */
    raises(boardId, userId, role) {
      const granted = grantedRole(boardId, userId);
      return granted !== null && level(granted) > level(role);
    },
    /** Ce compte pourrait-il entrer par l’adresse du tableau ? Rien n’est écrit ; la même réponse que `join` à qui n’est pas couvert. */
    covers(boardId, userId, principal) {
      return transaction(() => {
        if (!grantedRole(boardId, userId)) throw missingBoard();
        requireOrganizationSso(boardScope(boardId)?.organization_id ?? null, userId, principal);
        return true;
      }, 'DEFERRED');
    },
    /** Entre par l’adresse du tableau. Tableau absent, archivé, fermé ou non couvert : la même réponse. */
    join(boardId, userId, principal) {
      return transaction(() => {
        const granted = grantedRole(boardId, userId);
        if (!granted) throw missingBoard();
        // Demandée aux seules personnes couvertes : sinon la demande révélerait l’existence du tableau.
        requireOrganizationSso(boardScope(boardId)?.organization_id ?? null, userId, principal);
        const previousRole = access(boardId, userId)?.role ?? null;
        if (level(previousRole) >= level(granted)) return { changed: false, arrived: false };
        updateMembership(boardId, userId, granted, { preserveStronger: true });
        recordEvent(boardId, 'board.general_access.joined', userId, { subjectId: userId, previousRole, role: access(boardId, userId).role });
        if (previousRole === null) entered(boardId, userId);
        return { changed: true, arrived: previousRole === null };
      });
    },
  };
}

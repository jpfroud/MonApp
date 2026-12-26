import { personalInvite } from './general-access.mjs';
import { invitationId } from './board-invitees.mjs';
import { RequestError } from './validation.mjs';

const isOwner = role => role === 'owner';

/** Ce que le propriétaire change aux accès déjà donnés : le droit d’une personne présente, ou une invitation qui n’a pas servi. */
export function createBoardSharing(db, { requireBoard, members, canJoinBoard, updateMembership, transaction, recordEvent, restrictGeneralAccess }) {
  const expire = db.prepare('DELETE FROM board_invites WHERE expires_at <= ?');
  const cancelOne = db.prepare('DELETE FROM board_invites WHERE board_id = ? AND token_hash = ?');
  const cancelAll = db.prepare(`DELETE FROM board_invites WHERE board_id = ? AND ${personalInvite}`);

  const inviteHashes = db.prepare(`SELECT token_hash FROM board_invites WHERE board_id = ? AND ${personalInvite}`);

  return {
    /** N’ajoute jamais personne : sans accès direct, la réponse ne dit rien d’un compte. */
    changeRole(boardId, userId, memberId, role, expectedRole, principal, { restrict = false } = {}) {
      return transaction(() => {
        requireBoard(boardId, userId, isOwner, principal);
        const member = memberId !== userId && members(boardId, userId, 'owner').find(item => item.userId === memberId);
        const current = member && (member.directRole === undefined ? member.role : member.directRole);
        if (!current || current !== expectedRole || !canJoinBoard(boardId, memberId)) {
          throw new RequestError(409, 'member_access_changed', 'Cet accès a changé entre-temps. Vérifiez la liste, puis recommencez.');
        }
        if (restrict) restrictGeneralAccess(boardId, userId);
        updateMembership(boardId, memberId, role, { auditActorId: userId });
        return members(boardId, userId, 'owner');
      });
    },
    /** Annule une invitation, ou toutes celles du tableau. Rend leur nombre : 0 si elles ont servi ou expiré. */
    cancelInvites(boardId, userId, { tokenHash, id } = {}, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, isOwner, principal);
        expire.run(Date.now());
        const target = id === undefined ? tokenHash : inviteHashes.all(boardId).find(row => invitationId(row.token_hash) === id)?.token_hash ?? '';
        const { changes } = target === undefined ? cancelAll.run(boardId) : cancelOne.run(boardId, target);
        for (let index = 0; index < changes; index++) recordEvent(boardId, 'board.invite.cancelled', userId);
        return Number(changes);
      });
    },
  };
}

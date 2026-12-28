import { personalInvite } from './general-access.mjs';
import { RequestError } from './validation.mjs';

/**
 * Qui invite sur un tableau : son propriétaire, et chaque éditeur tant que ni le tableau ni l’espace ne le réservent.
 * L’invitation d’un éditeur porte son compte à la suite de l’empreinte (« empreinte:compte ») : elle ne vaut que tant que son auteur pourrait encore
 * la donner. Une version plus ancienne ne trouve pas cette empreinte : le lien reste fermé, sans ouvrir plus qu’il ne devrait.
 */
export const signedInvite = (tokenHash, authorId) => `${tokenHash}:${authorId}`;
export const inviteAuthor = stored => stored.length > 65 ? stored.slice(65) : null;
const editorInvitesPerBoard = 50;

export function createBoardInviters(db, { requireBoard, access, accountActive, isGuest, boardAllows, spaceAllows, roleLevels }) {
  // Deux recherches dans la clé, jamais un parcours : le classement est celui des octets, sous SQLite comme sous PostgreSQL.
  const find = db.prepare(`SELECT i.token_hash, i.board_id, i.role, b.owner_id, b.name FROM board_invites i JOIN boards b ON b.id = i.board_id
    WHERE (i.token_hash = ? OR i.token_hash > ? AND i.token_hash < ?) AND i.expires_at > ? AND b.archived = 0`);
  const owned = db.prepare(`SELECT token_hash FROM board_invites WHERE board_id = ? AND ${personalInvite}`);
  const level = role => roleLevels().get(role) ?? 0;

  /** Éditeur en titre, membre de l’espace : un invité n’en fait entrer aucun autre. */
  const allowedHere = (boardId, userId) => spaceAllows(boardId) && !isGuest(boardId, userId);
  const mayInvite = (board, userId) => board.role === 'owner'
    || board.role === 'editor' && boardAllows(board.id) && allowedHere(board.id, userId);

  return {
    /** L’espace laisse cette personne inviter dès qu’elle modifie le tableau et que celui-ci ne le réserve pas. */
    spaceAllows: allowedHere,
    /** Rend le tableau et son rôle. Un lecteur ou un commentateur reçoit le refus habituel. */
    require(boardId, userId, principal, role) {
      const board = requireBoard(boardId, userId, value => value === 'owner' || value === 'editor', principal);
      if (!mayInvite(board, userId)) throw new RequestError(403, 'invitations_reserved', 'Seul le propriétaire invite sur ce tableau.');
      if (role && board.role !== 'owner' && level(role) > level(board.role)) throw new RequestError(403, 'forbidden', 'Vous ne pouvez pas donner plus de droits que les vôtres.');
      return board;
    },
    /** Les places du propriétaire et celles des éditeurs se comptent à part : personne ne lui retire les siennes. */
    requireRoom(boardId, byOwner) {
      const used = owned.all(boardId).filter(({ token_hash }) => (inviteAuthor(token_hash) === null) === byOwner).length;
      if (used >= editorInvitesPerBoard) throw new RequestError(409, 'invite_limit', 'Ce tableau a déjà 50 invitations actives.');
    },
    /** Une invitation encore valable, ou undefined : celle d’un éditeur tombe avec son droit de la donner. */
    find(tokenHash, time) {
      const invite = find.get(tokenHash, `${tokenHash}:`, `${tokenHash};`, time);
      const author = invite && inviteAuthor(invite.token_hash);
      if (!author) return invite;
      const board = accountActive(author) && access(invite.board_id, author);
      return board && mayInvite(board, author) && level(invite.role) <= level(board.role) ? invite : undefined;
    },
    /** Les invitations que cette personne voit et annule : toutes pour le propriétaire, les siennes pour un éditeur. */
    concerns: (board, userId, tokenHash) => board.role === 'owner' || inviteAuthor(tokenHash) === userId,
  };
}

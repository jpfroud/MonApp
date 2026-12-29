import { personalInvite } from './general-access.mjs';
import { RequestError } from './validation.mjs';

/**
 * Qui invite sur un tableau : son propriétaire, et chaque éditeur tant que ni le tableau ni l’espace ne le réservent.
 * L’invitation d’un éditeur porte son compte à la suite de l’empreinte (« empreinte:compte ») : elle ne vaut que tant que son auteur pourrait encore
 * la donner. Une version plus ancienne ne trouve pas cette empreinte : le lien reste fermé, sans ouvrir plus qu’il ne devrait.
 */
export const signedInvite = (tokenHash, authorId) => `${tokenHash}:${authorId}`;
export const inviteAuthor = stored => stored.length > 65 ? stored.slice(65) : null;
const invitesPerOwner = 50;
const invitesPerEditor = 20;
const invitesOfEditors = 200;

export function createBoardInviters(db, { requireBoard, access, accountActive, canJoinBoard, isGuest, boardAllows, spaceAllows, roleLevels }) {
  // Deux recherches dans la clé, jamais un parcours : le classement est celui des octets, sous SQLite comme sous PostgreSQL.
  const find = db.prepare(`SELECT i.token_hash, i.board_id, i.role, b.owner_id, b.name FROM board_invites i JOIN boards b ON b.id = i.board_id
    WHERE (i.token_hash = ? OR i.token_hash > ? AND i.token_hash < ?) AND i.expires_at > ? AND b.archived = 0`);
  const owned = db.prepare(`SELECT token_hash FROM board_invites WHERE board_id = ? AND ${personalInvite}`);
  const forgetOne = db.prepare('DELETE FROM board_invites WHERE board_id = ? AND substr(token_hash, 66) = ?');
  const forgetBoard = db.prepare('DELETE FROM board_invites WHERE board_id = ? AND length(token_hash) > 65');
  const forgetSpace = db.prepare('DELETE FROM board_invites WHERE length(token_hash) > 65 AND board_id IN (SELECT board_id FROM organization_boards WHERE organization_id = ?)');
  const forgetMember = db.prepare('DELETE FROM board_invites WHERE substr(token_hash, 66) = ? AND board_id IN (SELECT board_id FROM organization_boards WHERE organization_id = ?)');
  const forgetAuthor = db.prepare('DELETE FROM board_invites WHERE substr(token_hash, 66) = ?');
  const level = role => roleLevels().get(role) ?? 0;

  /** Éditeur en titre, membre de l’espace : un invité n’en fait entrer aucun autre. */
  const allowedHere = (boardId, userId) => spaceAllows(boardId) && !isGuest(boardId, userId);
  /** Sans propriétaire en état de voir et de retirer, personne n’entre plus par un éditeur : la règle de l’accès général. */
  const ownerStands = ({ id, owner_id }) => accountActive(owner_id) && canJoinBoard(id, owner_id) && !isGuest(id, owner_id);
  const mayInvite = (board, userId) => board.role === 'owner'
    || board.role === 'editor' && boardAllows(board.id) && allowedHere(board.id, userId) && ownerStands(board);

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
    /** Le propriétaire a ses places, chaque éditeur les siennes : aucun n’épuise celles d’un autre. `author` : null pour le propriétaire. */
    requireRoom(boardId, author) {
      const authors = owned.all(boardId).map(({ token_hash }) => inviteAuthor(token_hash));
      const own = authors.filter(item => item === author).length;
      if (author === null) {
        if (own >= invitesPerOwner) throw new RequestError(409, 'invite_limit', 'Ce tableau a déjà 50 invitations actives.');
      } else if (own >= invitesPerEditor || authors.filter(item => item !== null).length >= invitesOfEditors) {
        throw new RequestError(409, 'invite_limit', 'Trop d’invitations attendent sur ce tableau. Annulez-en, ou attendez qu’elles servent.');
      }
    },
    /** Un droit perdu efface les liens qu’il a donnés : retrouvé plus tard, il ne les rouvre pas. */
    forgetOne: (boardId, authorId) => { forgetOne.run(boardId, authorId); },
    forgetBoard: boardId => { forgetBoard.run(boardId); },
    forgetSpace: organizationId => { forgetSpace.run(organizationId); },
    /** Devenue invitée de l’espace, cette personne n’y fait plus entrer personne. */
    forgetMember: (organizationId, authorId) => { forgetMember.run(authorId, organizationId); },
    forgetAuthor: authorId => { forgetAuthor.run(authorId); },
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

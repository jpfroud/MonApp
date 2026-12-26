export const personBoardLimit = 30;
const isOwner = role => role === 'owner';

/** Page « Personnes » : ce que la liste des accès ne dit pas, pour le seul propriétaire du tableau. */
export function createBoardPeople(db, { requireBoard, members, isGuest, accountActive, transaction, boardsOf }) {
  const boardsIn = db.prepare('SELECT m.board_id, u.name FROM users u LEFT JOIN board_members m ON m.user_id = u.id WHERE u.id = ?');
  // Une publication sans auteurs ne compte pour personne : même le jour dirait qui a écrit. L’index par personne évite de lire les contenus.
  const lastRevisions = db.prepare(`SELECT user_id, max(revision) AS revision FROM board_operations
    WHERE board_id = ?1 AND revision NOT IN (SELECT revision FROM private_workshop_anonymous_operations WHERE board_id = ?1) GROUP BY user_id`);
  const madeAt = db.prepare('SELECT created_at FROM board_operations WHERE board_id = ? AND revision = ?');
  return {
    /**
     * Page d’une personne : les tableaux que celui qui regarde ouvre déjà et où elle a accès, du dernier modifié au plus ancien.
     * La liste des accès de chacun de ces tableaux la nomme déjà. Sans tableau commun, elle n’existe pas pour lui.
     */
    person(personId, userId, principal) {
      return transaction(() => {
        const rows = boardsIn.all(personId);
        const theirs = new Set(rows.map(row => row.board_id));
        const boardIds = boardsOf(userId, principal).filter(({ id }) => theirs.has(id)).map(({ id }) => id);
        if (personId !== userId && !boardIds.length) return null;
        return { person: { id: personId, name: rows[0].name }, boardIds: boardIds.slice(0, personBoardLimit), total: boardIds.length };
      }, 'DEFERRED');
    },
    list(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, isOwner, principal);
        const revisions = new Map(lastRevisions.all(boardId).map(row => [row.user_id, row.revision]));
        const people = members(boardId, userId, 'owner').map(member => {
          const revision = revisions.get(member.userId);
          return { ...member, type: isGuest(boardId, member.userId) ? 'guest' : 'member', active: accountActive(member.userId),
            // Le jour suffit à qui cherche les personnes devenues inactives.
            lastEdit: revision === undefined ? null : madeAt.get(boardId, revision).created_at.slice(0, 10) };
        });
        return { board: { id: board.id, name: board.name, organizationId: board.organization_id ?? null }, people };
      }, 'DEFERRED');
    },
  };
}

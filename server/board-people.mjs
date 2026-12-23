const isOwner = role => role === 'owner';

/** Page « Personnes » : ce que la liste des accès ne dit pas, pour le seul propriétaire du tableau. */
export function createBoardPeople(db, { requireBoard, members, isGuest, accountActive, transaction }) {
  // L’index unique par personne donne le dernier numéro sans lire les modifications elles-mêmes.
  const lastRevisions = db.prepare('SELECT user_id, max(revision) AS revision FROM board_operations WHERE board_id = ? GROUP BY user_id');
  const madeAt = db.prepare('SELECT created_at FROM board_operations WHERE board_id = ? AND revision = ?');
  return {
    list(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, isOwner, principal);
        const revisions = new Map(lastRevisions.all(boardId).map(row => [row.user_id, row.revision]));
        const people = members(boardId, userId, 'owner').map(member => {
          const revision = revisions.get(member.userId);
          return { ...member, type: isGuest(boardId, member.userId) ? 'guest' : 'member', active: accountActive(member.userId),
            // Le jour seulement : l’heure exacte rapprocherait une personne d’un contenu révélé sans auteur.
            lastEdit: revision === undefined ? null : madeAt.get(boardId, revision).created_at.slice(0, 10) };
        });
        return { board: { id: board.id, name: board.name, organizationId: board.organization_id ?? null }, people };
      }, 'DEFERRED');
    },
  };
}

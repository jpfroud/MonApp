import { signature } from './validation.mjs';

/** Types de colonnes et mises en forme de cellules : ils suivent un tableau quand il part, puis quand il revient. */
export function createTableSidecars({ tableFields, boardRichCells, boardRichText, tableCopyRecovery }) {
  function read(boardId, table, generation) {
    const { fields, rowLayout } = tableFields.read(boardId, table.id, generation, table.text);
    const format = boardRichCells.read(boardId, table.id, generation);
    return fields || format ? { ...(fields && { fields }), ...(rowLayout && { rowLayout }), ...(format && { format }) } : null;
  }

  // Les mises en forme de l’ancienne création passent à la nouvelle, si le tableau revient bien avec ses colonnes.
  function moveCells(boardId, objectId, generation, revision, written) {
    const format = boardRichCells.read(boardId, objectId, generation);
    if (!format) return written;
    boardRichCells.write(boardId, objectId, generation, null);
    tableCopyRecovery.restored(boardId, objectId);
    if (!written?.tableFields?.rowLayout) return written;
    boardRichCells.write(boardId, objectId, revision, format);
    return { ...written, tableTextFormat: format };
  }

  return {
    /** `described` vient de la page : le tableau a-t-il encore les colonnes et les mises en forme que l’auteur voyait ? */
    matches(boardId, table, generation, described) {
      const { objectId, ...expected } = described ?? {};
      return signature(read(boardId, table, generation)) === signature(described ? expected : null);
    },
    hasCells: (boardId, objectId, generation) => boardRichCells.read(boardId, objectId, generation) !== null,
    remove(boardId, objectId, generation, revision, write) {
      if (!boardRichCells.read(boardId, objectId, generation)) return write();
      const written = boardRichText.withPermit(boardId, objectId, write);
      // Gardées sous cette création le temps d’un retour, elles disparaissent ensuite avec le délai de récupération.
      tableCopyRecovery.restored(boardId, objectId);
      tableCopyRecovery.hold(boardId, objectId, generation, revision);
      return written;
    },
    restore(boardId, objectId, generation, revision, write) {
      if (!boardRichCells.read(boardId, objectId, generation)) return write();
      return boardRichText.withPermit(boardId, objectId, () => moveCells(boardId, objectId, generation, revision, write()));
    },
    moveCells,
  };
}

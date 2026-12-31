/** Une seule colonne de CSV, chaque texte entre guillemets. */
export const serializeDelimited = (cells: readonly string[]) => cells.map(cell => `"${cell.replaceAll('"', '""')}"`).join('\n');

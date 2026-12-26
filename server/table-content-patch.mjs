// Un changement de lignes ou de colonnes typées emporte aussi l’aspect qu’il décale : une écriture, une annulation.
const lookFields = ['points', 'x', 'y', 'w', 'h', 'fontSize', 'fontWeight', 'fontStyle', 'textColor', 'textAlign'];
const contentFields = new Set(['text', 'tableFields', 'tableRowLayout', ...lookFields]);

export const isTableContentField = field => contentFields.has(field);

/** Ce que l’objet lui-même retient ; les colonnes et les lignes typées vivent à côté de lui. */
export function tableObjectPatch({ tableFields, tableRowLayout, ...patch }) {
  return patch;
}

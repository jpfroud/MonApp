/**
 * Cadre d’un canevas borné : `{ width, height }`, avec `x` et `y` pour son centre s’il n’est pas à l’origine.
 * Toute comparaison d’une position à ce cadre passe par ces fonctions, au serveur comme dans la page.
 */
export function canvasArea({ width, height, x = 0, y = 0 }) {
  return { x: x - width / 2, y: y - height / 2, w: width, h: height };
}

/** Un objet est sur le canevas quand son centre y est. Sans cadre, il y est toujours. */
export function centeredOnCanvas(bounds, { x, y, w, h }) {
  return !bounds || Math.abs(x + w / 2 - (bounds.x ?? 0)) <= bounds.width / 2 && Math.abs(y + h / 2 - (bounds.y ?? 0)) <= bounds.height / 2;
}

/** L’objet tient en entier sur le canevas, à `tolerance` près. */
export function fitsOnCanvas(bounds, { x, y, w, h }, tolerance = 0) {
  if (!bounds) return true;
  const area = canvasArea(bounds);
  return x >= area.x - tolerance && y >= area.y - tolerance
    && x + w <= area.x + area.w + tolerance && y + h <= area.y + area.h + tolerance;
}

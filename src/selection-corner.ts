type Box = { x: number; y: number; width: number; height: number };

const gap = 12;

const overlap = (first: Box, second: Box) => first.x < second.x + second.width && second.x < first.x + first.width
  && first.y < second.y + second.height && second.y < first.y + first.height;

/**
 * Place d’un petit bouton au coin bas droit d’une sélection, en pixels d’écran : dehors quand la place suffit, sinon contre un
 * bord, sinon dans le coin. `free` est la partie du tableau que les barres laissent libre, `taken` la barre de la sélection.
 */
export function selectionCornerPlace(selection: Box, size: { width: number; height: number }, free: Box, taken?: Box) {
  if (!overlap(selection, free) || size.width > free.width || size.height > free.height) return;
  const right = selection.x + selection.width;
  const bottom = selection.y + selection.height;
  const outside = { x: right + gap, y: bottom + gap };
  const inside = { x: right - size.width - gap, y: bottom - size.height - gap };
  const places = [outside, { x: outside.x, y: bottom - size.height }, { x: right - size.width, y: outside.y }, inside];
  const fits = places.find(place => {
    const box = { ...place, ...size };
    return box.x >= free.x && box.y >= free.y && box.x + box.width <= free.x + free.width && box.y + box.height <= free.y + free.height
      && !(taken && overlap(box, taken));
  });
  if (fits) return fits;
  return { x: Math.max(free.x, Math.min(inside.x, free.x + free.width - size.width)),
    y: Math.max(free.y, Math.min(inside.y, free.y + free.height - size.height)) };
}

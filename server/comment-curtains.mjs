import { rotatedShapeBounds } from './shape-rotation.mjs';

/** Points entiers qu’une étape masquée cache : ceux dont le milieu du pixel est dessous. La page et le serveur jugent ainsi du même commentaire. */
export function commentCurtain(step) {
  const { x, y, w, h } = rotatedShapeBounds(step);
  const side = (start, size) => ({ from: Math.ceil(Math.min(start, start + size) - .5), to: Math.floor(Math.max(start, start + size) - .5) });
  return { across: side(x, w), down: side(y, h) };
}

const held = (value, { from, to }) => Math.max(from, Math.min(to, value));

/** Le point caché le plus proche. */
export const underCurtain = ({ across, down }, { x, y }) => ({ x: held(x, across), y: held(y, down) });

export const curtainHolds = ({ across, down }, { x, y }) => x >= across.from && x <= across.to && y >= down.from && y <= down.to;

export const curtainSurface = ({ across, down }) => (across.to - across.from) * (down.to - down.from);

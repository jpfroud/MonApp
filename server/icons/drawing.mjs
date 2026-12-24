// Dessine une icône de la bibliothèque sans navigateur : le même masque, au pixel près, chez chacun et sur le serveur.
// Seules les quatre opérations servent ici. Racines et sinus peuvent différer d’un moteur JavaScript à l’autre.
export const iconSize = 192;
/** Une ligne de PNG : le filtre 0, puis deux opacités de 4 bits par octet. */
export const rowBytes = 1 + iconSize / 2;

const unit = 100; // Les tracés ont deux décimales sur une grille de 24 : on compte en centièmes.
const pixel = 24 * unit / iconSize;
const reach = unit + pixel / 2; // Demi-trait d’une unité, plus un demi-pixel de lissage.
// limits[n] : carré de la distance au tracé sous laquelle un pixel atteint l’opacité n + 1 sur 15.
const limits = Array.from({ length: 15 }, (_, level) => {
  const distance = reach - pixel * (level + 0.5) / 15;
  return distance * distance;
});
const operands = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, z: 0 };

/** Segments droits d’un tracé, en centièmes d’unité : [x0, y0, x1, y1, …]. */
export function iconSegments(path) {
  const tokens = path.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/giu) ?? [];
  const segments = [];
  let at = 0;
  let command = '';
  let x = 0, y = 0, startX = 0, startY = 0, handleX = 0, handleY = 0;
  const line = (toX, toY) => { segments.push(x, y, toX, toY); x = toX; y = toY; };
  while (at < tokens.length) {
    if (/[a-z]/iu.test(tokens[at])) command = tokens[at++];
    const kind = command.toLowerCase();
    if (!Object.hasOwn(operands, kind)) throw new RangeError('Tracé d’icône illisible.');
    const relative = command === kind;
    const values = tokens.slice(at, at += operands[kind]).map(token => Math.round(Number(token) * unit));
    if (values.length < operands[kind] || values.some(value => !Number.isSafeInteger(value))) throw new RangeError('Tracé d’icône illisible.');
    const baseX = relative ? x : 0, baseY = relative ? y : 0;
    if (kind === 'm') {
      x = startX = baseX + values[0];
      y = startY = baseY + values[1];
      command = relative ? 'l' : 'L';
    } else if (kind === 'l') line(baseX + values[0], baseY + values[1]);
    else if (kind === 'h') line(baseX + values[0], y);
    else if (kind === 'v') line(x, baseY + values[0]);
    else if (kind === 'z') line(startX, startY);
    else {
      const short = kind === 's';
      const ax = short ? 2 * x - handleX : baseX + values[0], ay = short ? 2 * y - handleY : baseY + values[1];
      const [bx, by, toX, toY] = values.slice(-4).map((value, index) => value + (index % 2 ? baseY : baseX));
      curve(ax, ay, bx, by, toX, toY);
      handleX = bx;
      handleY = by;
      continue;
    }
    handleX = x;
    handleY = y;
  }
  return segments;

  function curve(ax, ay, bx, by, toX, toY) {
    const fromX = x, fromY = y;
    const length = Math.abs(ax - fromX) + Math.abs(ay - fromY) + Math.abs(bx - ax) + Math.abs(by - ay) + Math.abs(toX - bx) + Math.abs(toY - by);
    const steps = Math.min(32, 4 + Math.floor(length / unit)); // Écart à la courbe : moins d’un dixième de pixel.
    const cube = steps * steps * steps;
    for (let step = 1; step <= steps; step++) {
      const rest = steps - step;
      const p = rest * rest * rest, q = 3 * rest * rest * step, r = 3 * rest * step * step, s = step * step * step;
      line((p * fromX + q * ax + r * bx + s * toX) / cube, (p * fromY + q * ay + r * by + s * toY) / cube);
    }
  }
}

/** Lignes brutes du PNG : opacité de 0 à 15 pour chaque pixel, selon sa distance au trait. */
export function iconRows(path) {
  const segments = iconSegments(path);
  const nearest = new Float64Array(iconSize * iconSize).fill(Infinity);
  const low = value => Math.max(0, Math.floor((value - reach) / pixel - 0.5));
  const high = value => Math.min(iconSize - 1, Math.ceil((value + reach) / pixel - 0.5));
  for (let i = 0; i < segments.length; i += 4) {
    const x0 = segments[i], y0 = segments[i + 1], x1 = segments[i + 2], y1 = segments[i + 3];
    const dx = x1 - x0, dy = y1 - y0;
    const length = dx * dx + dy * dy;
    const left = low(Math.min(x0, x1)), right = high(Math.max(x0, x1));
    for (let row = low(Math.min(y0, y1)), end = high(Math.max(y0, y1)); row <= end; row++) {
      const fromY = (row + 0.5) * pixel - y0;
      for (let column = left; column <= right; column++) {
        const fromX = (column + 0.5) * pixel - x0;
        const along = fromX * dx + fromY * dy;
        let distance;
        if (along <= 0) distance = fromX * fromX + fromY * fromY;
        else if (along >= length) distance = (fromX - dx) * (fromX - dx) + (fromY - dy) * (fromY - dy);
        else {
          const across = fromX * dy - fromY * dx;
          distance = across * across / length;
        }
        const index = row * iconSize + column;
        if (distance < nearest[index]) nearest[index] = distance;
      }
    }
  }
  const rows = new Uint8Array(iconSize * rowBytes);
  for (let index = 0; index < nearest.length; index++) {
    let level = 0;
    while (level < 15 && nearest[index] <= limits[level]) level++;
    if (!level) continue;
    const column = index % iconSize;
    const byte = (index - column) / iconSize * rowBytes + 1 + (column >> 1);
    rows[byte] |= column % 2 ? level : level << 4;
  }
  return rows;
}

/** Lignes brutes de la partie gardée d’une icône. */
export function cropRows(rows, { left, top, width, height }) {
  const bytes = 1 + Math.ceil(width / 2);
  const kept = new Uint8Array(height * bytes);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const from = left + column, pair = rows[(top + row) * rowBytes + 1 + (from >> 1)];
      const level = from % 2 ? pair & 15 : pair >> 4;
      kept[row * bytes + 1 + (column >> 1)] |= column % 2 ? level : level << 4;
    }
  }
  return kept;
}

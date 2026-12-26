export type SnowView = { x: number; y: number; zoom: number };
export type Flake = {
  x: number; y: number;
  /** De 0, tout petit et lointain, à 1, grand et proche. */
  size: number; shape: number; opacity: number;
  fall: number; sway: number; rhythm: number; phase: number;
  angle: number; spin: number;
  /** De 0 à 1 : un flocon paraît et s’efface en douceur. */
  shown: number;
};

/** Diamètre des flocons à l’écran, en pixels. */
export const flakeSizes = { smallest: 5, largest: 30 };
/** Débord hors de l’écran : un flocon y change de bord sans qu’on le voie. */
export const snowMargin = 48;
/** Les premières formes, étoiles et pétales, se lisent même toutes petites. */
export const flakeShapes = 6;
const plainShapes = 3;
/** Un flocon pour 8 700 px² : 200 sur un écran de 1920 × 910. */
const areaPerFlake = 8700;
const mostFlakes = 900;
const fadeTime = .45;

const wrap = (value: number, length: number) => value - Math.floor(value / length) * length;

/**
 * La neige tombe dans le tableau : chaque flocon garde sa place parmi les objets quand la vue bouge.
 * Seul ce qui sort de l’écran revient, par le bord opposé après un déplacement, là où il manque de la neige après un zoom.
 * Places comptées depuis le coin du débord, en pixels.
 */
export function createSnowfall(random: () => number = Math.random) {
  let flakes: Flake[] = [];
  let leaving: Flake[] = [];
  let width = 0;
  let height = 0;
  let view: SnowView | undefined;

  function flake(x: number, y: number, shown: number): Flake {
    // Beaucoup de petits, peu de grands ; les grands, plus proches, tombent un peu plus vite.
    const size = random() ** 2;
    // Trop petite, une forme pleine ou chargée ne serait qu’un point : les plus petits sont de simples étoiles.
    const shape = Math.floor(random() * (size < .12 ? plainShapes : flakeShapes));
    return { x, y, shown, size, shape, opacity: .5 + random() * .45,
      fall: 20 + size * 22 + random() * 14, sway: 5 + random() * 13, rhythm: .35 + random() * .6, phase: random() * 2 * Math.PI,
      angle: random() * 2 * Math.PI, spin: (random() < .5 ? -1 : 1) * (.08 + random() * .4) };
  }

  /** Rend sa neige à la zone neuve ou éclaircie ; `wanted` dit la part qui manque en ce point. */
  function placed(wanted: (x: number, y: number) => number) {
    for (let attempt = 0; ; attempt++) {
      const x = random() * width, y = random() * height;
      if (attempt === 2000 || random() < wanted(x, y)) return { x, y };
    }
  }

  function resize(screenWidth: number, screenHeight: number) {
    const before = { width, height };
    width = screenWidth + 2 * snowMargin;
    height = screenHeight + 2 * snowMargin;
    if (width === before.width && height === before.height) return;
    const count = Math.min(mostFlakes, Math.round(width * height / areaPerFlake));
    if (!before.width) {
      // Une grille, un flocon au hasard dans chaque case : ni trou ni paquet.
      const columns = Math.max(1, Math.round(Math.sqrt(count * width / height)));
      const rows = Math.ceil(count / columns);
      flakes = Array.from({ length: count }, (_, index) => flake((index % columns + random()) * width / columns, (Math.floor(index / columns) + random()) * height / rows, 1));
      return;
    }
    flakes = flakes.filter(({ x, y }) => x < width && y < height);
    // Au plafond, une fenêtre agrandie partage la neige qu’elle a.
    const share = Math.round(count * Math.min(width, before.width) * Math.min(height, before.height) / (width * height));
    while (flakes.length > share) flakes.splice(Math.floor(random() * flakes.length), 1);
    const grown = width > before.width || height > before.height;
    while (flakes.length < count) {
      const { x, y } = placed((left, top) => !grown || left >= before.width || top >= before.height ? 1 : 0);
      flakes.push(flake(x, y, 0));
    }
  }

  /** Dit si la vue a bougé. */
  function follow(next: SnowView) {
    const from = view;
    view = { x: next.x, y: next.y, zoom: next.zoom };
    if (!from || !flakes.length || (from.x === next.x && from.y === next.y && from.zoom === next.zoom)) return false;
    const scale = next.zoom / from.zoom;
    const left = next.x + snowMargin - (from.x + snowMargin) * scale;
    const top = next.y + snowMargin - (from.y + snowMargin) * scale;
    const move = (item: Flake) => { item.x = item.x * scale + left; item.y = item.y * scale + top; };
    leaving.forEach(move);
    flakes.forEach(move);
    if (scale === 1) {
      for (const item of flakes) {
        item.x = wrap(item.x, width);
        item.y = wrap(item.y, height);
      }
      return true;
    }
    // En dézoomant, la neige se resserre : une part s’efface et revient autour. En zoomant, elle s’écarte : ce qui sort revient dedans.
    const kept = Math.min(1, scale * scale);
    const missing = 1 - Math.min(1, 1 / (scale * scale));
    const wanted = (x: number, y: number) => x >= left && x < left + width * scale && y >= top && y < top + height * scale ? missing : 1;
    // Plus le zoom change vite, plus l’échange est franc : sinon les partants feraient un paquet au milieu d’un écran vide.
    const born = Math.max(1 - kept, Math.sqrt(missing));
    for (const item of leaving) item.shown *= kept;
    flakes = flakes.map(item => {
      const inside = item.x >= 0 && item.x < width && item.y >= 0 && item.y < height;
      if (inside && random() < kept) return item;
      if (inside && leaving.length < mostFlakes) {
        item.shown *= kept;
        leaving.push(item);
      }
      const { x, y } = placed(wanted);
      return flake(x, y, born);
    });
    return true;
  }

  function fall(seconds: number) {
    const advance = (item: Flake) => {
      item.y += item.fall * seconds;
      item.phase += item.rhythm * seconds;
      item.angle += item.spin * seconds;
    };
    for (const item of flakes) {
      advance(item);
      if (item.y >= height) item.y -= height;
      item.shown = Math.min(1, item.shown + seconds / fadeTime);
    }
    for (const item of leaving) {
      advance(item);
      item.shown -= seconds / fadeTime;
    }
    if (leaving.length) leaving = leaving.filter(({ shown }) => shown > 0);
  }

  return { resize, follow, fall, flakes: () => flakes, leaving: () => leaving };
}

/** Place à l’écran, balancement compris. */
export const flakeLeft = (item: Flake) => item.x - snowMargin + Math.sin(item.phase) * item.sway;
export const flakeTop = (item: Flake) => item.y - snowMargin;
/** En zoomant, un flocon grossit à peine : jamais géant, jamais perdu. */
export const flakeZoom = (zoom: number) => Math.min(1.25, Math.max(.75, zoom ** .25));

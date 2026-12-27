import type { SnowView } from './snowfall.ts';

type Box = { x: number; y: number; width: number; height: number };
/** Ce que la neige lit d’un objet, sans jamais y écrire. */
export type SnowObject = { id: string; type: string; x: number; y: number; w: number; h: number; text?: string; color?: string; shape?: string; opacity?: number;
  rotation?: number; rotationActive?: boolean; turned?: boolean };
export type SnowGround = {
  /** Du fond vers l’avant. */
  ordered: readonly SnowObject[];
  objects: ReadonlyMap<string, SnowObject>;
  /** Choisis ou en cours d’écriture. */
  held: readonly string[];
  /** Tenus par la souris, et leur chemin depuis leur place. */
  moving?: { ids: readonly string[]; x: number; y: number };
  /** Un autre geste change des objets sans dire lesquels : la neige posée s’efface le temps qu’il finisse. */
  unsettled: boolean;
  /** Tout ce qu’un objet peint, titre, réactions et étiquettes compris. */
  bounds: (object: SnowObject) => Box;
  /** Sous cette hauteur, une zone ou une forme vide ne montre que son fond ; absente, l’objet ne se couvre jamais. */
  openBelow: (object: SnowObject) => number | undefined;
  /** Son aspect vient d’ailleurs : la neige ne le connaît pas. */
  mirrored: (id: string) => boolean;
};
export type Snowbank = {
  object: SnowObject;
  /** Secondes de neige reçues. */
  age: number;
  /** Relief propre à ce post-it, de 0 à 1, d’un coin à l’autre. */
  profile: number[];
  /** Vérifiée à l’écran : assez large, et rien contre elle. Sinon, elle garde son âge sans se montrer. */
  clear: boolean;
  /** De 0 à 1 : elle reparaît en douceur. */
  shown: number;
  /** Depuis quand la couche est tombée, en secondes ; absent tant qu’elle tient. */
  fallen?: number;
};

/** Hauteur d’une couche pleine, en unités du tableau : jamais assez pour cacher un texte ou un voisin. */
export const deepestSnow = 8;
/** Elle mord à peine sur le post-it, pour en épouser le bord arrondi. */
const overlap = 1.6;
const inset = 1.5;
/** Un post-it plus étroit à l’écran n’en porte pas : on ne la verrait pas. */
const narrowest = 60;
const mostBanks = 100;
const fallTime = .5;

export function snowDepth({ object, age }: Snowbank) {
  return Math.min(deepestSnow, object.h * .05) * (1 - Math.exp(-age / 16));
}

/** Le même post-it garde le même relief : il naît de son identifiant. */
export function snowProfile(id: string, width: number) {
  let seed = 2166136261;
  for (let index = 0; index < id.length; index++) seed = Math.imul(seed ^ id.charCodeAt(index), 16777619);
  const next = () => {
    seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 0x9e3779b9 | 0;
    return ((seed ^ seed >>> 13) >>> 0) / 4294967296;
  };
  const steps = Math.min(24, Math.max(6, Math.round(width / 13)));
  const [slow, quick, turn] = [next() * 6.28, next() * 6.28, 1.5 + next() * 2];
  return Array.from({ length: steps + 1 }, (_, index) => {
    const at = index / steps;
    // Effilée aux deux coins.
    const edge = Math.min(1, Math.min(at, 1 - at) * 7) ** .6;
    return edge * (.62 + .2 * Math.sin(slow + at * turn * 6.28) + .1 * Math.sin(quick + at * 25) + .08 * next());
  });
}

const touches = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const strip = ({ x, y, w }: SnowObject): Box => ({ x, y: y - deepestSnow - 1, width: w, height: deepestSnow + 1 });
const turned = ({ rotation, rotationActive, turned }: SnowObject) => Boolean((rotationActive || turned) && rotation);
const sameNote = (a: SnowObject, b: SnowObject) => a === b || a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.text === b.text
  && a.color === b.color && a.shape === b.shape && a.opacity === b.opacity && turned(a) === turned(b);

/** La neige qui se pose sur le bord haut des post-it. Rien n’en sort : ni enregistrement, ni envoi, ni changement du tableau. */
export function createSnowbanks() {
  const banks = new Map<string, Snowbank>();
  let falling: Snowbank[] = [];
  /** De 0 à 1, pendant un geste qui change le tableau. */
  let settled = 1;

  function drop(id: string, bank: Snowbank) {
    banks.delete(id);
    if (bank.age > 1 && bank.shown > .5 && settled > .5) falling.push({ ...bank, fallen: 0 });
  }

  /** À chaque image : la couche d’un post-it pris, déplacé ou modifié tombe aussitôt. */
  function check({ objects, held, moving, unsettled }: SnowGround) {
    if (!banks.size) return;
    for (const id of held) {
      const bank = banks.get(id);
      if (bank) drop(id, bank);
    }
    for (const [id, bank] of banks) {
      const object = objects.get(id);
      if (!object || !sameNote(object, bank.object)) drop(id, bank);
      else bank.object = object;
    }
    // Un simple appui ne bouge rien ; un geste trop vaste a déjà effacé la neige posée.
    if (!moving || unsettled || !moving.x && !moving.y) return;
    for (const id of moving.ids) {
      const object = objects.get(id);
      if (!object) continue;
      const box = { x: object.x + moving.x, y: object.y + moving.y, width: object.w, height: object.h };
      for (const [other, bank] of banks) if (other === id || touches(strip(bank.object), box)) drop(other, bank);
    }
  }

  /** De temps en temps : quels post-it peuvent porter de la neige, à l’écran et juste autour. */
  function settle({ ordered, held, bounds, openBelow, mirrored, unsettled }: SnowGround, { x, y, zoom }: SnowView, width: number, height: number) {
    if (unsettled) return;
    const around = 200 / zoom;
    const screen = { x: -x / zoom - around, y: -y / zoom - around, width: width / zoom + 2 * around, height: height / zoom + 2 * around };
    const reach = { x: screen.x, y: screen.y - deepestSnow, width: screen.width, height: screen.height + 2 * deepestSnow };
    const chosen = new Set(held);
    const bare = ordered.flatMap((object, index) => object.type === 'sticky' && object.shape !== 'ellipse' && object.w * zoom >= narrowest
      && !turned(object) && (object.opacity ?? 1) === 1 && !chosen.has(object.id) && !mirrored(object.id) && touches(strip(object), screen) ? [index] : []);
    // Seuls les objets proches peuvent gêner.
    const near = bare.length ? ordered.flatMap((object, index) => {
      if (object.opacity === 0) return [];
      const box = bounds(object);
      return touches(box, reach) ? [{ index, box, open: openBelow(object) }] : [];
    }) : [];
    const clear = new Set<string>();
    const crowded = new Set<string>();
    for (const index of bare) {
      const object = ordered[index]!;
      const top = strip(object);
      const free = near.every(({ index: other, box, open }) => other === index || !touches(box, top)
        || other < index && open !== undefined && open <= top.y && box.x <= top.x && box.x + box.width >= top.x + top.width && box.y + box.height >= top.y + top.height);
      if (!free) crowded.add(object.id);
      else if (clear.size < mostBanks) {
        clear.add(object.id);
        if (!banks.has(object.id)) banks.set(object.id, { object, age: 0, profile: snowProfile(object.id, object.w), clear: true, shown: 1 });
      }
    }
    for (const [id, bank] of banks) {
      bank.clear = clear.has(id);
      if (crowded.has(id)) drop(id, bank);
      else if (!bank.clear) {
        bank.shown = 0;
        if (banks.size > mostBanks * 4) banks.delete(id);
      }
    }
  }

  function grow(seconds: number, unsettled: boolean) {
    settled = Math.min(1, Math.max(0, settled + seconds / (unsettled ? -.12 : .5)));
    for (const bank of banks.values()) {
      bank.age += seconds;
      if (bank.clear) bank.shown = Math.min(1, bank.shown + seconds / .4);
    }
    for (const bank of falling) bank.fallen! += seconds;
    if (falling.length) falling = falling.filter(({ fallen }) => fallen! < fallTime);
  }

  return { check, settle, grow, banks: () => banks.values(), falling: () => falling, settled: () => settled };
}

/** Trace les couches visibles, sous la neige qui tombe. */
export function drawSnowbanks(context: CanvasRenderingContext2D, snowbanks: ReturnType<typeof createSnowbanks>, { x, y, zoom }: SnowView, ratio: number, width: number, height: number) {
  const scale = zoom * ratio;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#fcfdff';
  context.strokeStyle = '#a9bdd6';
  context.lineJoin = 'round';
  context.lineWidth = Math.max(.75, .7 * ratio);
  const draw = (bank: Snowbank, opacity: number, below: number) => {
    const { object, profile } = bank;
    const left = (x + (object.x + inset) * zoom) * ratio, base = (y + object.y * zoom) * ratio + below, across = (object.w - 2 * inset) * scale;
    const depth = snowDepth(bank) * scale;
    if (opacity <= 0 || depth < .4 || across < narrowest * ratio * .6 || left > width || left + across < 0 || base < 0 || base - depth > height) return;
    context.globalAlpha = opacity;
    const step = across / (profile.length - 1);
    const top = (index: number) => base - profile[index]! * depth;
    context.beginPath();
    context.moveTo(left, base);
    // Une courbe douce par les milieux : des bosses, jamais de pointes.
    for (let index = 1; index < profile.length - 1; index++) {
      context.quadraticCurveTo(left + index * step, top(index), left + (index + .5) * step, (top(index) + top(index + 1)) / 2);
    }
    context.lineTo(left + across, base);
    // Le dessous pend un peu, moins haut que le dessus.
    const hang = Math.min(overlap * scale, depth * .5);
    for (let index = profile.length - 2; index > 0; index--) {
      const low = (at: number) => base + hang * Math.min(1, profile[at]! * (at % 3 ? 1 : .5));
      context.quadraticCurveTo(left + index * step, low(index), left + (index - .5) * step, (low(index) + low(index - 1)) / 2);
    }
    context.closePath();
    context.fill();
    context.stroke();
  };
  const settled = snowbanks.settled();
  for (const bank of snowbanks.banks()) if (bank.clear) draw(bank, settled * bank.shown, 0);
  for (const bank of snowbanks.falling()) draw(bank, settled * (1 - bank.fallen! / fallTime), 90 * bank.fallen! ** 2 * scale);
}

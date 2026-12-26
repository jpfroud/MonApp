import { emojiCropOf, emojiIdOf, emojiOriginalOf, type EmojiCrop } from '../../server/emojis/image.mjs';
import { emojiDrawing, emojiSource, loadEmojiDrawings, withoutDrawing } from './emoji-drawings.ts';

export { emojiIdOf };

/** Un émoji posé, dessiné par son tracé. L’image du tableau reste celle qu’une version précédente affiche. */
export type PlacedEmoji = { source: string; image: HTMLImageElement; rasters: Map<number, HTMLCanvasElement> };
type Placed = { url: string; id: string; crop?: EmojiCrop; emoji?: PlacedEmoji; asked?: Promise<void>; refused?: boolean; failures: number; retryAt: number };

const keptUrls = 4_000;
const patience = [15_000, 60_000, 300_000];
/** Côtés des copies gardées pour dessiner vite ; au-delà, le tracé se dessine directement. */
const sides = [64, 128, 256, 512];
/** Environ 64 Mo d’images. */
const keptPixels = 16_000_000;

/** Images comparées en même temps. */
const groupSize = 16;
/** Un tableau de plus d’images différentes ne vide pas la réserve à chaque dessin : il se redessinerait sans fin. */
const emptyingPause = 60_000;
let emptied = -Infinity;

const placed = new Map<string, Placed | null>();
/** Un même émoji posé par deux navigateurs a deux images, mais un seul dessin, partagé dès sa demande. */
const shown = new Map<string, Promise<PlacedEmoji>>();
const drawn = new Set<PlacedEmoji>();
const listeners = new Set<() => void>();
let reachable = true, pixels = 0;
export function keepEmojiImages() { reachable = false; }

function find(url: string) {
  if (!reachable) return null;
  let entry = placed.get(url);
  if (entry !== undefined) return entry;
  const whole = emojiIdOf(url), crop = whole ? undefined : emojiCropOf(url), id = whole ?? crop?.id;
  if (!id) return null;
  if (placed.size >= keptUrls) {
    if (performance.now() - emptied < emptyingPause) return null;
    emptied = performance.now();
    placed.clear();
    // Chaque cadrage a son image : elles partent avec lui.
    shown.clear();
    drawn.clear();
    pixels = 0;
  }
  entry = { url, id, crop, failures: 0, retryAt: 0 };
  placed.set(url, entry);
  return entry;
}

function draw(id: string, drawing: string, crop?: EmojiCrop) {
  const key = crop ? [id, crop.left, crop.top, crop.width, crop.height].join() : id;
  let emoji = shown.get(key);
  if (!emoji) {
    const image = new Image(), source = emojiSource(drawing, crop);
    image.src = source;
    emoji = image.decode().then(() => {
      const ready: PlacedEmoji = { source, image, rasters: new Map() };
      drawn.add(ready);
      return ready;
    });
    emoji.catch(() => shown.delete(key));
    shown.set(key, emoji);
  }
  return emoji;
}

const announce = () => { for (const listener of listeners) listener(); };
let retry: ReturnType<typeof setTimeout> | undefined, retryTime = Infinity;
/** Redessine à la prochaine échéance : un tableau immobile redemande ainsi ce qui a manqué. */
function retryLater(at: number) {
  if (at >= retryTime) return;
  clearTimeout(retry);
  retryTime = at;
  retry = setTimeout(() => { retryTime = Infinity; announce(); }, at - Date.now() + 50);
}

async function recognize(item: Placed, compare?: typeof import('./recognize-emoji.ts')) {
  const { id, url, crop } = item;
  try {
    const drawing = emojiDrawing(id);
    if (withoutDrawing(id)) item.refused = true;
    else if (!drawing || !compare) throw new Error('Dessin d’émoji absent.'); // hors traduction : jamais affiché.
    else {
      const emoji = await draw(id, drawing);
      const original = crop ? emojiOriginalOf(url) : url;
      // Recadré, l’émoji porte son image entière : elle doit être l’émoji, et la partie montrée en venir.
      if (original && await compare.sameEmoji(original, emoji.image) && (!crop || await compare.sameRegion(url, original, crop))) {
        item.emoji = crop ? await draw(id, drawing, crop) : emoji;
      } else item.refused = true;
    }
  } catch {
    item.retryAt = Date.now() + patience[Math.min(item.failures++, patience.length - 1)];
    retryLater(item.retryAt);
  }
  item.asked = undefined;
}

let waiting: Placed[] = [], next: Promise<void> | undefined;
/** Demande ensemble les dessins réclamés par un même affichage. */
function ask(entry: Placed) {
  waiting.push(entry);
  next ??= new Promise<void>(resolve => { setTimeout(resolve); }).then(async () => {
    const asked = waiting;
    waiting = [];
    next = undefined;
    // Une panne du réseau laisse l’image, et se retente plus tard.
    await loadEmojiDrawings(asked.map(({ id }) => id)).catch(() => {});
    const compare = await import('./recognize-emoji.ts').catch(() => undefined);
    for (let from = 0; from < asked.length; from += groupSize) {
      await Promise.all(asked.slice(from, from + groupSize).map(item => recognize(item, compare)));
    }
    announce();
  });
  entry.asked = next;
}

/** Le dessin d’un émoji posé. `undefined` pour toute autre image, une image retouchée, ou un dessin qui n’est pas encore là. */
export function placedEmoji(url: string | undefined): PlacedEmoji | undefined {
  const entry = url ? find(url) : null;
  if (!entry) return;
  if (!entry.emoji && !entry.refused && !entry.asked && Date.now() >= entry.retryAt) ask(entry);
  return entry.emoji;
}

/** Ce qu’il reste à attendre avant d’exporter ces images. */
export function awaitedEmojis(urls: Iterable<string>) {
  const waited = new Set<Promise<void>>();
  for (const url of urls) {
    const entry = find(url);
    if (!entry || entry.emoji || entry.refused) continue;
    if (!entry.asked) ask(entry);
    waited.add(entry.asked!);
  }
  return waited;
}

export function onPlacedEmojis(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Dessine l’émoji à la finesse du canevas. */
export function drawPlacedEmoji(context: CanvasRenderingContext2D, { image, rasters }: PlacedEmoji, x: number, y: number, width: number, height = width) {
  const { a, b } = context.getTransform();
  const side = Math.max(width, height), wanted = side * Math.hypot(a, b);
  const size = sides.find(choice => choice >= wanted);
  if (!size) { context.drawImage(image, x, y, width, height); return; }
  const across = Math.max(1, Math.round(size * width / side)), down = Math.max(1, Math.round(size * height / side));
  let raster = rasters.get(size);
  if (!raster) {
    if (pixels + across * down > keptPixels) {
      for (const emoji of drawn) emoji.rasters.clear();
      pixels = 0;
    }
    raster = document.createElement('canvas');
    raster.width = across;
    raster.height = down;
    raster.getContext('2d')?.drawImage(image, 0, 0, across, down);
    rasters.set(size, raster);
    pixels += across * down;
  }
  context.drawImage(raster, x, y, width, height);
}

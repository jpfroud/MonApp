import { emojiIdPattern } from './emoji-id.ts';
import { emojiDrawing, emojiSource, loadEmojiDrawings, withoutDrawing } from './emoji-drawings.ts';

/** Un émoji posé, dessiné par son tracé. L’image du tableau reste celle qu’une version précédente affiche. */
export type PlacedEmoji = { source: string; image: HTMLImageElement; rasters: Map<number, HTMLCanvasElement> };
type Placed = { url: string; id: string; emoji?: PlacedEmoji; asked?: Promise<void>; refused?: boolean; failures: number; retryAt: number };

const prefix = 'data:image/png;base64,';
/** Signature et premier bloc du PNG : l’identifiant vient juste après, sur une frontière Base64. */
const header = prefix.length + 44;
/** Base64 de la signature, puis d’un en-tête de 144 pixels sur 144. */
const size = 'iVBORw0KGgoAAAANSUhEUgAAAJAAAACQ';
const maxLength = 120_000;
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

/** Identifiant que porte l’image d’un émoji posé depuis le panneau ; `undefined` pour toute autre image. */
export function emojiIdOf(url: string) {
  if (url.length > maxLength || url.length < header + 120 || !url.startsWith(prefix)) return;
  const encoded = url.slice(header, header + 120);
  // La taille se lit avant tout décodage : une image géante ne passe pas pour un émoji.
  if (!/^[a-zA-Z\d+/]+$/u.test(encoded) || !url.startsWith(size, prefix.length)) return;
  const text = atob(encoded);
  if (!text.startsWith('tEXtEmoji\0', 4)) return;
  const id = text.slice(14, 8 + text.charCodeAt(3));
  return emojiIdPattern.test(id) ? id : undefined;
}

function find(url: string) {
  if (!reachable) return null;
  let entry = placed.get(url);
  if (entry !== undefined) return entry;
  const id = emojiIdOf(url);
  if (!id) return null;
  if (placed.size >= keptUrls) {
    if (performance.now() - emptied < emptyingPause) return null;
    emptied = performance.now();
    placed.clear();
  }
  entry = { url, id, failures: 0, retryAt: 0 };
  placed.set(url, entry);
  return entry;
}

function draw(id: string, drawing: string) {
  let emoji = shown.get(id);
  if (!emoji) {
    const image = new Image(), source = emojiSource(drawing);
    image.src = source;
    emoji = image.decode().then(() => {
      const ready: PlacedEmoji = { source, image, rasters: new Map() };
      drawn.add(ready);
      return ready;
    });
    emoji.catch(() => shown.delete(id));
    shown.set(id, emoji);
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

async function recognize(item: Placed, sameEmoji?: (url: string, drawing: HTMLImageElement) => Promise<boolean>) {
  const { id, url } = item;
  try {
    const drawing = emojiDrawing(id);
    if (withoutDrawing(id)) item.refused = true;
    else if (!drawing || !sameEmoji) throw new Error('Dessin d’émoji absent.'); // hors traduction : jamais affiché.
    else {
      const emoji = await draw(id, drawing);
      if (await sameEmoji(url, emoji.image)) item.emoji = emoji;
      else item.refused = true;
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
    const { sameEmoji } = await import('./recognize-emoji.ts').catch(() => ({ sameEmoji: undefined }));
    for (let from = 0; from < asked.length; from += groupSize) {
      await Promise.all(asked.slice(from, from + groupSize).map(item => recognize(item, sameEmoji)));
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
export function drawPlacedEmoji(context: CanvasRenderingContext2D, { image, rasters }: PlacedEmoji, x: number, y: number, side: number) {
  const { a, b } = context.getTransform();
  const wanted = side * Math.hypot(a, b);
  const size = sides.find(choice => choice >= wanted);
  if (!size) { context.drawImage(image, x, y, side, side); return; }
  let raster = rasters.get(size);
  if (!raster) {
    if (pixels + size * size > keptPixels) {
      for (const emoji of drawn) emoji.rasters.clear();
      pixels = 0;
    }
    raster = document.createElement('canvas');
    raster.width = raster.height = size;
    raster.getContext('2d')?.drawImage(image, 0, 0, size, size);
    rasters.set(size, raster);
    pixels += size * size;
  }
  context.drawImage(raster, x, y, side, side);
}

import { emojiDrawing, emojiSource, loadEmojiDrawings, withoutDrawing } from './emoji-drawings.ts';

/** Un émoji posé, dessiné par son tracé. L’image du tableau reste celle qu’une version précédente affiche. */
export type PlacedEmoji = { source: string; image: HTMLImageElement; rasters: Map<number, HTMLCanvasElement> };
type Placed = { url: string; id: string; emoji?: PlacedEmoji; asked?: Promise<void>; refused?: boolean; failures: number; retryAt: number };

const prefix = 'data:image/png;base64,';
/** Signature et premier bloc du PNG : l’identifiant vient juste après, sur une frontière Base64. */
const header = prefix.length + 44;
const maxLength = 120_000;
const keptUrls = 4_000;
const patience = [15_000, 60_000, 300_000];
/** Côtés des copies gardées pour dessiner vite ; au-delà, le tracé se dessine directement. */
const sides = [64, 128, 256, 512];
/** Environ 64 Mo d’images. */
const keptPixels = 16_000_000;

const placed = new Map<string, Placed | null>();
/** Un même émoji posé par deux navigateurs a deux images, mais un seul dessin. */
const shown = new Map<string, PlacedEmoji>();
const listeners = new Set<() => void>();
let reachable = true, pixels = 0;
export function keepEmojiImages() { reachable = false; }

/** Identifiant que porte l’image d’un émoji posé depuis le panneau ; `undefined` pour toute autre image. */
export function emojiIdOf(url: string) {
  if (url.length > maxLength || url.length < header + 120 || !url.startsWith(prefix)) return;
  const encoded = url.slice(header, header + 120);
  if (!/^[a-zA-Z\d+/]+$/u.test(encoded)) return;
  const id = /^[^]{4}tEXtEmoji\0([a-f\d-]{2,69})/u.exec(atob(encoded))?.[1];
  // Le texte est suivi de sa somme de contrôle, qui peut ressembler à la suite de l’identifiant : sa longueur tranche.
  return id?.slice(0, atob(encoded).charCodeAt(3) - 6);
}

function find(url: string) {
  if (!reachable) return null;
  let entry = placed.get(url);
  if (entry !== undefined) return entry;
  const id = emojiIdOf(url);
  if (!id) return null;
  if (placed.size >= keptUrls) return null;
  entry = { url, id, failures: 0, retryAt: 0 };
  placed.set(url, entry);
  return entry;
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
    await Promise.all(asked.map(async item => {
      const { id, url } = item;
      const drawing = emojiDrawing(id);
      try {
        if (withoutDrawing(id)) item.refused = true;
        else if (!drawing || !sameEmoji) throw new Error('Dessin d’émoji absent.');
        else {
          let emoji = shown.get(id);
          if (!emoji) {
            const image = new Image(), source = emojiSource(drawing);
            image.src = source;
            await image.decode();
            emoji = { source, image, rasters: new Map() };
            shown.set(id, emoji);
          }
          if (await sameEmoji(url, emoji.image)) item.emoji = emoji;
          else item.refused = true;
        }
      } catch { item.retryAt = Date.now() + patience[Math.min(item.failures++, patience.length - 1)]; }
      item.asked = undefined;
    }));
    for (const listener of listeners) listener();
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
      for (const emoji of shown.values()) emoji.rasters.clear();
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

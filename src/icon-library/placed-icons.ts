import { drawingOffset, iconCropOf, looksLikeIcon, pictogramColor, type IconCrop } from '../../server/icons/color.mjs';
import { awaitedEmojis, keepEmojiImages, onPlacedEmojis, placedEmoji } from '../emoji/placed-emojis.ts';

/** Le tracé d’une icône, sur une grille de 24. Il vient toujours de la liste fermée du serveur, jamais du tableau. */
type Tracing = { d: string; path?: Path2D };
/** `crop` : la partie montrée d’une icône recadrée, sur ses 192 pixels de côté. */
export type PlacedIcon = { id: string; color: string; tracing: Tracing; crop?: IconCrop };
/** `data` : ce qui suit la palette, commun à toutes les couleurs. */
type Drawing = { data: string; id?: string; crop?: IconCrop & { id: string }; tracing?: Tracing; asked?: Promise<void>; refused?: boolean; failures: number; retryAt: number };

/** Côté d’une icône posée, en pixels : le cadrage se compte sur lui. */
const iconSide = 192;
/** Longueur au-delà de laquelle une image n’est pas une icône posée. */
const maxLength = 6_000;
const keptUrls = 5_000;
/** Un tableau de plus d’icônes différentes ne vide pas la réserve à chaque dessin : il se redessinerait sans fin. */
const emptyingPause = 60_000;
let emptied = -Infinity;
const batchSize = 48;
/** Attente avant de redemander un tracé qui n’est pas venu : hors ligne, ou serveur d’une version précédente. */
const patience = [15_000, 60_000, 300_000];

const icons = new Map<string, { color: string; drawing: Drawing } | null>();
const drawings = new Map<string, Drawing>();
const tracings = new Map<string, Tracing>();
const listeners = new Set<() => void>();
let queue: Drawing[] = [];
/** Faux dans un tableau intégré à un autre site : sa politique de sécurité n’autorise que son propre contenu. */
let reachable = true;
export function keepIconImages() { reachable = false; keepEmojiImages(); }

let next: Promise<void> | undefined;

function iconOf(url: string) {
  if (!reachable || url.length > maxLength) return null;
  let icon = icons.get(url);
  if (icon !== undefined) return icon;
  if (!looksLikeIcon(url)) return null;
  const color = pictogramColor(url);
  if (icons.size >= keptUrls) {
    if (performance.now() - emptied < emptyingPause) return null;
    emptied = performance.now();
    icons.clear();
    drawings.clear();
  }
  if (!color) icon = null;
  else {
    const data = url.slice(drawingOffset), crop = iconCropOf(url);
    // Deux cadrages d’une même taille diffèrent par leur suite ; deux tailles, par leur en-tête.
    const key = crop ? `${crop.width}x${crop.height}/${data}` : data;
    const drawing = drawings.get(key) ?? { data, crop, failures: 0, retryAt: 0 };
    drawings.set(key, drawing);
    icon = { color, drawing };
  }
  icons.set(url, icon);
  return icon;
}

/** Demande ensemble les tracés réclamés par un même dessin du tableau. */
function ask(drawing: Drawing) {
  queue.push(drawing);
  next ??= new Promise<void>(resolve => { setTimeout(resolve); }).then(() => {
    const asked = queue;
    queue = [];
    next = undefined;
    return trace(asked);
  });
  drawing.asked = next;
}

async function trace(asked: readonly Drawing[]) {
  for (let from = 0; from < asked.length; from += batchSize) {
    const batch = asked.slice(from, from + batchSize);
    try {
      const { recognizeIcon, sameCroppedDrawing, sameDrawing } = await import('./recognize-icon.ts');
      const named = batch.map(drawing => {
        // Une image illisible ne prive pas les autres de leur tracé.
        try { return { drawing, id: drawing.crop?.id ?? recognizeIcon(drawing.data) }; } catch { return { drawing, id: undefined }; }
      });
      const missing = new Set(named.flatMap(({ id }) => id && !tracings.has(id) ? [id] : []));
      if (missing.size) {
        const response = await fetch('/api/icons?ids=' + [...missing].sort().join(','), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error('Tracés d’icônes indisponibles.'); // hors traduction : jamais affiché.
        const { paths } = await response.json() as { paths: Record<string, unknown> };
        for (const id of missing) {
          const d = Object.hasOwn(paths, id) ? paths[id] : undefined;
          // Un point est un trait de longueur nulle, que certains canevas ne dessinent pas.
          if (typeof d === 'string' && /^[a-z\d .-]+$/iu.test(d)) tracings.set(id, { d: d.replace(/h0(?![\d.])/gu, 'h.001') });
        }
      }
      for (const { drawing, id } of named) {
        const tracing = id === undefined ? undefined : tracings.get(id);
        if (tracing && (drawing.crop ? sameCroppedDrawing(drawing.data, drawing.crop, tracing.d) : sameDrawing(drawing.data, id!, tracing.d))) {
          drawing.id = id;
          drawing.tracing = tracing;
        } else drawing.refused = true;
      }
    } catch {
      for (const drawing of batch) drawing.retryAt = Date.now() + patience[Math.min(drawing.failures++, patience.length - 1)];
    }
    for (const drawing of batch) drawing.asked = undefined;
    for (const listener of listeners) listener();
  }
}

/** Le tracé d’une icône posée. `undefined` pour toute autre image, une icône retouchée, ou un tracé qui n’est pas encore là : l’image du tableau sert alors. */
export function placedIcon(url: string | undefined): PlacedIcon | undefined {
  const icon = url ? iconOf(url) : null;
  if (!icon) return;
  const { color, drawing } = icon;
  if (drawing.tracing) return { id: drawing.id!, color, tracing: drawing.tracing, crop: drawing.crop };
  if (!drawing.refused && !drawing.asked && Date.now() >= drawing.retryAt) ask(drawing);
}

/** Attend les tracés des icônes et des émojis d’un export. Au-delà du délai, l’export garde l’image. */
export async function loadPlacedIcons(objects: readonly { type: string; url?: string }[], delay = 5_000) {
  const waited = awaitedEmojis(objects.flatMap(({ type, url }) => type === 'image' && url ? [url] : []));
  for (const { type, url } of objects) {
    const icon = type === 'image' && url ? iconOf(url) : null;
    if (!icon || icon.drawing.tracing || icon.drawing.refused) continue;
    if (!icon.drawing.asked) ask(icon.drawing);
    waited.add(icon.drawing.asked!);
  }
  if (!waited.size) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(waited), new Promise(resolve => { timer = setTimeout(resolve, delay); })]);
  clearTimeout(timer);
}

export function onPlacedIcons(listener: () => void) {
  listeners.add(listener);
  const forgetEmojis = onPlacedEmojis(listener);
  return () => { listeners.delete(listener); forgetEmojis(); };
}

/** Où se place l’icône entière quand ce qu’on en montre occupe `x`, `y` et `width`. */
export function wholeIconPlace({ crop }: PlacedIcon, x: number, y: number, width: number) {
  if (!crop) return { x, y, side: width };
  const unit = width / crop.width;
  return { x: x - crop.left * unit, y: y - crop.top * unit, side: iconSide * unit };
}

/** Dessine l’icône, ou la partie gardée, à la finesse du canevas. */
export function strokePlacedIcon(context: CanvasRenderingContext2D, icon: PlacedIcon, left: number, top: number, width: number, height = width) {
  const { color, tracing, crop } = icon, { x, y, side } = wholeIconPlace(icon, left, top, width);
  tracing.path ??= new Path2D(tracing.d);
  context.save();
  if (crop) {
    context.beginPath();
    context.rect(left, top, width, height);
    context.clip();
  }
  context.translate(x, y);
  context.scale(side / 24, side / 24);
  context.lineWidth = 2;
  context.lineCap = context.lineJoin = 'round';
  context.setLineDash([]);
  context.strokeStyle = color;
  context.stroke(tracing.path);
  context.restore();
}

/** Attributs SVG du trait d’une icône, sur une grille de 24. */
export const placedIconMarkup = ({ color, tracing }: PlacedIcon) =>
  `<path d="${tracing.d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Source d’une balise `img` : l’icône ou l’émoji en SVG si son tracé est connu, sinon l’image du tableau. */
export function sharpSource(url: string) {
  const icon = placedIcon(url);
  const { left, top, width, height } = icon?.crop ?? { left: 0, top: 0, width: iconSide, height: iconSide }, unit = 24 / iconSide;
  return icon ? 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left * unit} ${top * unit} ${width * unit} ${height * unit}">${placedIconMarkup(icon)}</svg>`) : placedEmoji(url)?.source ?? url;
}

import { textStyle } from '../canvas-object-style.ts';
import { unpackPreview, type PackedPreview, type PreviewObject } from '../../server/board-preview-format.mjs';
import { loadPlacedIcons } from '../icon-library/placed-icons.ts';
import { readTagColors, type TagColors } from '../board-tags.ts';
import type { BoardObject, BoardSummary, Snapshot } from '../model';

export type PreviewState = { url?: string; failed?: boolean };
const tileFrame = { width: 480, height: 300, margin: 14, enlarge: 1.1 };
const limits = { kept: 120, objects: 1200, svgBytes: 6_000_000, simultaneous: 2, bytes: 6_000_000, decoding: 6_000 };

/** Images du compte connecté, gardées en mémoire et jetées au changement de compte. */
let owner: string | undefined;
let kept = new Map<string, PreviewState>();
let running = 0;
let waiting: (() => void)[] = [];

export function clearBoardPreviews() {
  for (const { url } of kept.values()) if (url) URL.revokeObjectURL(url);
  kept = new Map();
  owner = undefined;
}

/** Masquer ou révéler une étape change le dessin sans dater le tableau : son image se relit au prochain passage à l’accueil. */
export function forgetBoardPreview(boardId: string) {
  for (const [key, { url }] of kept) {
    if (!key.startsWith(`${boardId} `)) continue;
    kept.delete(key);
    if (url) URL.revokeObjectURL(url);
  }
}

function remember(key: string, state: PreviewState) {
  kept.set(key, state);
  if (kept.size <= limits.kept) return;
  const [oldest, { url }] = kept.entries().next().value!;
  kept.delete(oldest);
  if (url) URL.revokeObjectURL(url);
}

/** Attend une place de dessin ; `false` pour une tuile partie avant d’en avoir une, qui n’a donc rien à rendre. */
async function takeTurn(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  if (running < limits.simultaneous) { running++; return true; }
  return new Promise(resolve => {
    const enter = () => { signal.removeEventListener('abort', leave); resolve(true); };
    const leave = () => { waiting = waiting.filter(entry => entry !== enter); resolve(false); };
    waiting.push(enter);
    signal.addEventListener('abort', leave, { once: true });
  });
}

function endTurn() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

/** Un texte illisible se devine : un trait léger par ligne, quatre au plus. */
function scribbles(object: BoardObject, lines: number): BoardObject[] {
  const { id, type, x, y, w, h, layer, textAlign, fontSize = 17 } = object;
  const count = Math.min(4, Math.ceil(lines));
  const spacing = Math.max(1, lines / count) * fontSize * 1.3;
  const align = textAlign ?? (type === 'text' ? 'left' : 'center');
  const stroke = textStyle(object).textColor;
  return Array.from({ length: count }, (_, line) => {
    const width = w * (type === 'sticky' || type === 'rect' ? 0.66 : 0.85) * (line < count - 1 ? 1 : 0.4 + 0.6 * Math.min(1, lines - line));
    const left = align === 'left' ? 0 : align === 'right' ? w - width : (w - width) / 2;
    return { id: `${id}-${line}`, type: 'pen', layer, x: x + left, w: width, h: 0, points: [{ x: 0, y: 0 }, { x: width, y: 0 }],
      y: y + (type === 'text' ? 0 : (h - count * spacing) / 2) + (line + 0.5) * spacing, stroke, strokeWidth: spacing * 0.3, opacity: 0.42 };
  });
}

/** Une image légère du dessin, à sa place dans un cadre. */
export async function paint(svg: Blob, { width, height, margin, enlarge } = tileFrame): Promise<Blob | null> {
  const source = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = source;
    // Une image démesurée ne retient pas la place des suivantes. L’échec n’est pas gardé : un onglet caché ne décode rien, et reprend au retour.
    await Promise.race([image.decode(), new Promise((_, reject) => { setTimeout(reject, limits.decoding, new Error('decoding')); })]);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context || !image.naturalWidth || !image.naturalHeight) return null;
    const scale = Math.min((width - margin * 2) / image.naturalWidth, (height - margin * 2) / image.naturalHeight, enlarge);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .86));
  } finally { URL.revokeObjectURL(source); }
}

/** Lit une réponse jusqu’à une limite ; au-delà, la lecture s’arrête. */
async function readLimited(response: Response): Promise<string | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (let bytes = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > limits.bytes) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Lit ce qui se voit d’un tableau dans une tuile : le serveur l’allège et borne la réponse. Un serveur plus ancien ne connaît
 * pas cette lecture ; le tableau entier la remplace alors, jusqu’à une taille raisonnable. `null` signale un échec.
 */
async function readContent(accountId: string, boardId: string, signal: AbortSignal): Promise<{ objects: PreviewObject[]; tagColors?: TagColors } | null> {
  const path = `/api/boards/${encodeURIComponent(boardId)}`;
  const options: RequestInit = { credentials: 'same-origin', headers: { 'X-Canevif-Account': accountId },
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) };
  let response = await fetch(`${path}/preview`, options);
  const unknown = response.status === 404 && (await response.json().catch(() => null))?.code === 'not_found';
  if (unknown) response = await fetch(path, options);
  if (!response.ok) return null;
  const text = await readLimited(response);
  if (text === null) return { objects: [] };
  if (!unknown) {
    const preview = JSON.parse(text) as PackedPreview;
    return { objects: unpackPreview(preview), tagColors: readTagColors(preview.tagColors) };
  }
  const { objects } = JSON.parse(text) as Pick<Snapshot, 'objects'>;
  return { objects: objects.length > limits.objects ? [] : objects };
}

/** Dessine le contenu d’un tableau ; sans adresse, il est vide ou trop lourd, et `failed` signale une lecture à reprendre. */
export async function readBoardPreview(accountId: string, board: Pick<BoardSummary, 'id' | 'updatedAt'>, signal: AbortSignal): Promise<PreviewState> {
  if (owner !== accountId) { clearBoardPreviews(); owner = accountId; }
  const key = `${board.id} ${board.updatedAt}`;
  const known = kept.get(key);
  if (known) return known;
  if (!await takeTurn(signal)) return {};
  try {
    const content = await readContent(accountId, board.id, signal);
    if (!content) return { failed: true };
    const { objects, tagColors } = content;
    let state: PreviewState = {};
    if (objects.length) {
      const [{ renderBoardSvg }, { readHiddenSteps }] = await Promise.all([import('../board-svg'), import('../outline/step-label'), loadPlacedIcons(objects, 2_000)]);
      const svg = renderBoardSvg(readHiddenSteps(objects).flatMap(({ lines, ...object }) => lines ? [object, ...scribbles(object, lines)] : [object]), { tagColors });
      const picture = svg.size <= limits.svgBytes ? await paint(svg) : null;
      if (picture) state = { url: URL.createObjectURL(picture) };
    }
    if (signal.aborted || owner !== accountId) {
      if (state.url) URL.revokeObjectURL(state.url);
      return {};
    }
    remember(key, state);
    return state;
  } catch { return { failed: true }; } finally { endTurn(); }
}

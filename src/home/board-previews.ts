import { readBoardTags, tagColorsOf } from '../board-tags';
import type { BoardSummary, Snapshot } from '../model';

export type PreviewState = { url?: string; failed?: boolean };
const width = 480;
const height = 300;
const limits = { kept: 120, objects: 1200, svgBytes: 6_000_000, simultaneous: 2, bytes: 4_000_000 };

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

function remember(key: string, state: PreviewState) {
  kept.set(key, state);
  if (kept.size <= limits.kept) return;
  const [oldest, { url }] = kept.entries().next().value!;
  kept.delete(oldest);
  if (url) URL.revokeObjectURL(url);
}

async function takeTurn(signal: AbortSignal) {
  if (running >= limits.simultaneous) await new Promise<void>(resolve => {
    waiting.push(resolve);
    signal.addEventListener('abort', () => {
      if (!waiting.includes(resolve)) return;
      waiting = waiting.filter(entry => entry !== resolve);
      running++;
      resolve();
    }, { once: true });
  });
  else running++;
}

function endTurn() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

async function paint(svg: Blob): Promise<Blob | null> {
  const source = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context || !image.naturalWidth || !image.naturalHeight) return null;
    const margin = 14;
    const scale = Math.min((width - margin * 2) / image.naturalWidth, (height - margin * 2) / image.naturalHeight, 1.1);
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

/** Dessine le contenu d’un tableau ; sans adresse, il est vide ou trop lourd, et `failed` signale une lecture à reprendre. */
export async function readBoardPreview(accountId: string, board: Pick<BoardSummary, 'id' | 'updatedAt'>, signal: AbortSignal): Promise<PreviewState> {
  if (owner !== accountId) { clearBoardPreviews(); owner = accountId; }
  const key = `${board.id} ${board.updatedAt}`;
  const known = kept.get(key);
  if (known) return known;
  await takeTurn(signal);
  try {
    signal.throwIfAborted();
    const response = await fetch(`/api/boards/${encodeURIComponent(board.id)}`, { credentials: 'same-origin',
      headers: { 'X-MonApp-Account': accountId }, signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
    if (!response.ok) return { failed: true };
    const text = await readLimited(response);
    const { objects, boardTags } = (text === null ? { objects: [] } : JSON.parse(text)) as Pick<Snapshot, 'objects' | 'boardTags'>;
    let state: PreviewState = {};
    if (objects.length > 0 && objects.length <= limits.objects) {
      const { renderBoardSvg } = await import('../board-svg');
      const svg = renderBoardSvg(objects, { tagColors: tagColorsOf(readBoardTags(boardTags)?.tags) });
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

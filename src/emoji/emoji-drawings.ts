import { emojiSide, type EmojiCrop } from '../../server/emojis/image.mjs';

/** Dessins d’émojis reçus du serveur, par identifiant. Ils viennent de sa liste fermée, jamais d’un tableau. */
const drawings = new Map<string, string>();
/** Émojis que le serveur ne sait pas dessiner : trop récents, ou identifiant inventé dans un fichier. */
const unknown = new Set<string>();
const awaited = new Map<string, Promise<void>>();
const batchSize = 48;

const shape = /^<[a-zA-Z\d\s"=#.,()<>/-]+>$/u;

export const emojiDrawing = (id: string) => drawings.get(id);
export const withoutDrawing = (id: string) => unknown.has(id);

/** Image SVG de l’émoji, ou de la partie `crop` de son image, avec une petite marge autour. Sa grande taille propre la garde nette une fois agrandie. */
export function emojiSource(drawing: string, { left, top, width, height }: Omit<EmojiCrop, 'id'> = { left: 0, top: 0, width: emojiSide, height: emojiSide }) {
  const longest = Math.max(width, height), unit = 40 / emojiSide;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width * 1024 / longest}" height="${height * 1024 / longest}"`
    + ` viewBox="${left * unit - 2} ${top * unit - 2} ${width * unit} ${height * unit}">${drawing}</svg>`);
}

async function ask(ids: readonly string[]) {
  const response = await fetch('/api/emojis?ids=' + ids.join(','), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('Dessins d’émojis indisponibles.'); // hors traduction : jamais affiché.
  const { drawings: received } = await response.json() as { drawings: Record<string, unknown> };
  for (const id of ids) {
    const drawing = Object.hasOwn(received, id) ? received[id] : undefined;
    if (typeof drawing === 'string' && shape.test(drawing)) drawings.set(id, drawing);
    else unknown.add(id);
  }
}

/** Demande les dessins qui manquent, par lots et dans l’ordre reçu. `arrived` est appelé après chaque lot. */
export async function loadEmojiDrawings(ids: Iterable<string>, arrived?: () => void) {
  const missing = [...new Set(ids)].filter(id => !drawings.has(id) && !unknown.has(id));
  const fresh = missing.filter(id => !awaited.has(id));
  for (let from = 0; from < fresh.length; from += batchSize) {
    const batch = fresh.slice(from, from + batchSize);
    const answer = ask(batch).finally(() => { for (const id of batch) awaited.delete(id); });
    for (const id of batch) awaited.set(id, answer);
  }
  // Un lot en échec n’empêche pas d’attendre les autres.
  const answers = await Promise.allSettled([...new Set(missing.flatMap(id => awaited.get(id) ?? []))].map(answer => answer.then(arrived)));
  if (answers.some(({ status }) => status === 'rejected')) throw new Error('Dessins d’émojis indisponibles.'); // hors traduction : jamais affiché.
}

/** Le contenu d’une archive de Mural n’est pas documenté : ses PDF y sont pris d’abord, sinon ses CSV. Rien d’autre n’est ouvert. */
export const archiveLimits = Object.freeze({ entries: 2000, files: 10, bytes: 100 * 1024 * 1024 });

type Unpacked = { name: string; bytes: Uint8Array };
type Entry = { name: string; locked: boolean; method: number; size: number; announced: number; at: number };
/** `left` : fichiers reconnus mais laissés de côté, au-delà des limites. `unreadable` : abîmée, piégée, ou d’une sorte que Canevif n’ouvre pas. */
type Contents = { files: Unpacked[]; left: number; unreadable?: true };

/** Assez petit pour qu’un morceau très comprimé ne donne pas plus de quelques mébioctets avant d’être compté. */
const piece = 4096;
class Unreadable extends Error {}

/** Beaucoup d’outils écrivent de l’UTF-8 sans le dire. */
function named(bytes: Uint8Array) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('latin1').decode(bytes); }
}

/** Le sommaire est à la fin. Son compte se vérifie avant de le parcourir : une archive piégée en annonce des milliards. */
function listed(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.byteLength - 22;
  while (end >= 0 && bytes.byteLength - end < 65_558 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Unreadable();
  const count = Math.max(view.getUint16(end + 8, true), view.getUint16(end + 10, true));
  // Un second sommaire, ZIP64, donnerait un autre compte : aucun export de cette taille n’en a besoin.
  if (count > archiveLimits.entries || end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) throw new Unreadable();
  const entries: Entry[] = [];
  for (let at = view.getUint32(end + 16, true), index = 0; index < count; index += 1) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw new Unreadable();
    const name = bytes.subarray(at + 46, at + 46 + view.getUint16(at + 28, true));
    entries.push({ name: named(name), locked: Boolean(view.getUint16(at + 8, true) & 1), method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true), announced: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true) });
    at += 46 + name.length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/**
 * Le contenu d’une entrée, par le décompresseur du navigateur : il refuse un flux abîmé, coupé ou suivi d’autre chose.
 * Donné par petits morceaux, il rend la main à la page et s’arrête quand la personne le demande. La sortie réelle se compte : au premier morceau de trop, l’archive ment sur sa taille et tout s’arrête.
 */
async function content(bytes: Uint8Array, { locked, method, size, announced, at }: Entry, pause: () => Promise<void> | undefined) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (locked || size === 0xffffffff || announced === 0xffffffff || at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50) throw new Unreadable();
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true), packed = bytes.subarray(start, start + size);
  if (packed.length !== size || method !== 0 && method !== 8 || method === 0 && size !== announced) throw new Unreadable();
  if (method === 0) return packed.slice();
  const whole = new Uint8Array(announced);
  let written = 0;
  let from = 0;
  const pieces = new ReadableStream<BufferSource>({ async pull(controller) {
    await pause();
    if (from >= size) { controller.close(); return; }
    controller.enqueue(packed.slice(from, from += piece));
  } }, { highWaterMark: 0 });
  const reader = pieces.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      if (written + next.value.length > announced) throw new Unreadable();
      whole.set(next.value, written);
      written += next.value.length;
      await pause();
    }
  } finally { void reader.cancel().catch(() => {}); }
  if (written !== announced) throw new Unreadable();
  return whole;
}

export async function unpackAll(bytes: Uint8Array, pause: () => Promise<void> | undefined = () => undefined): Promise<Contents> {
  try {
    const entries = listed(bytes).filter(({ name, announced }) => announced > 0 && !/(?:^|[\\/])(?:\.|__MACOSX[\\/])/u.test(name));
    const documents = entries.filter(({ name }) => /\.pdf$/iu.test(name)), wanted = documents.length ? documents : entries.filter(({ name }) => /\.csv$/iu.test(name));
    const files: Unpacked[] = [];
    let left = 0, room = archiveLimits.bytes;
    for (const entry of wanted) {
      // La plus grande des deux tailles se décompte : des entrées qui se recouvrent ne se relisent pas sans fin.
      const cost = Math.max(entry.size, entry.announced);
      if (entry.announced !== 0xffffffff && (files.length >= archiveLimits.files || cost > room)) { left += 1; continue; }
      room -= cost;
      files.push({ name: entry.name.split(/[\\/]/u).at(-1)!, bytes: await content(bytes, entry, pause) });
    }
    return { files, left };
  } catch (error) {
    // Une annulation reste une annulation ; le reste est un contenu abîmé, ou un navigateur trop ancien pour l’ouvrir.
    if (error instanceof DOMException && ['AbortError', 'TimeoutError'].includes(error.name)) throw error;
    return { files: [], left: 0, unreadable: true };
  }
}

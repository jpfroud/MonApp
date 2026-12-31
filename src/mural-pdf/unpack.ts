import { Inflate } from 'fflate';

/** Le contenu d’une archive de Mural n’est pas documenté : ses PDF y sont pris d’abord, sinon ses CSV. Rien d’autre n’est ouvert. */
export const archiveLimits = Object.freeze({ entries: 2000, files: 10, bytes: 100 * 1024 * 1024 });

type Unpacked = { name: string; bytes: Uint8Array };
type Entry = { name: string; method: number; size: number; announced: number; at: number };
/** `left` : fichiers reconnus mais laissés de côté, au-delà des limites. `unreadable` : abîmée, piégée, ou d’une sorte que Canevif n’ouvre pas. */
type Contents = { files: Unpacked[]; left: number; unreadable?: true };

/** Ce qu’une étape comprimée peut produire au plus avant d’être comptée : environ mille fois ce morceau. */
const piece = 4096;
class Unreadable extends Error {}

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
    const flags = view.getUint16(at + 8, true), name = bytes.subarray(at + 46, at + 46 + view.getUint16(at + 28, true));
    if (flags & 1) throw new Unreadable(); // Chiffrée.
    entries.push({ name: new TextDecoder(flags & 2048 ? 'utf-8' : 'latin1').decode(name), method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true), announced: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true) });
    at += 46 + name.length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Le contenu d’une entrée. La sortie réelle se compte : au premier octet de trop, l’archive ment sur sa taille et tout s’arrête. */
async function content(bytes: Uint8Array, { method, size, announced, at }: Entry, pause: () => Promise<void> | undefined) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50) throw new Unreadable();
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true), packed = bytes.subarray(start, start + size);
  if (packed.length !== size || method !== 0 && method !== 8 || method === 0 && size !== announced) throw new Unreadable();
  if (method === 0) return packed.slice();
  const whole = new Uint8Array(announced);
  let written = 0;
  const inflate = new Inflate(chunk => {
    if (written + chunk.length > announced) throw new Unreadable();
    whole.set(chunk, written);
    written += chunk.length;
  });
  for (let from = 0; from < size; from += piece) {
    inflate.push(packed.subarray(from, from + piece), from + piece >= size);
    await pause();
  }
  if (written !== announced) throw new Unreadable();
  return whole;
}

export async function unpackAll(bytes: Uint8Array, pause: () => Promise<void> | undefined = () => undefined): Promise<Contents> {
  try {
    const entries = listed(bytes).filter(({ name, announced }) => announced > 0 && !/(?:^|\/)(?:\.|__MACOSX\/)/u.test(name));
    const documents = entries.filter(({ name }) => /\.pdf$/iu.test(name)), wanted = documents.length ? documents : entries.filter(({ name }) => /\.csv$/iu.test(name));
    const files: Unpacked[] = [];
    let left = 0, room = archiveLimits.bytes;
    for (const entry of wanted) {
      // La plus grande des deux tailles se décompte : des entrées qui se recouvrent ne se relisent pas sans fin.
      const cost = Math.max(entry.size, entry.announced);
      if (files.length >= archiveLimits.files || cost > room) { left += 1; continue; }
      room -= cost;
      files.push({ name: entry.name.split('/').at(-1)!, bytes: await content(bytes, entry, pause) });
    }
    return { files, left };
  } catch (error) {
    // Une annulation reste une annulation ; fflate a ses propres erreurs pour un contenu abîmé.
    if (error instanceof DOMException) throw error;
    return { files: [], left: 0, unreadable: true };
  }
}

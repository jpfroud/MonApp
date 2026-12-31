import { unzipSync } from 'fflate';

/** Le contenu d’une archive de Mural n’est pas documenté : ses PDF y sont pris d’abord, sinon ses CSV. Rien d’autre n’est ouvert. */
export const archiveLimits = Object.freeze({ entries: 2000, files: 10, bytes: 100 * 1024 * 1024 });

type Unpacked = { name: string; bytes: Uint8Array };
/** `left` : fichiers reconnus mais laissés de côté, au-delà des limites. */
export function unpackAll(bytes: Uint8Array): { files: Unpacked[]; left: number } {
  const none = { files: [], left: 0 };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Le sommaire est à la fin. Le compte se vérifie avant de le parcourir : une archive piégée en annonce des milliards.
  let end = bytes.byteLength - 22;
  while (end >= 0 && bytes.byteLength - end < 65_558 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50 || Math.max(view.getUint16(end + 8, true), view.getUint16(end + 10, true)) > archiveLimits.entries) return none;
  const wanted = (extension: RegExp): { files: Unpacked[]; left: number } => {
    let count = 0, omitted = 0, left = archiveLimits.bytes;
    try {
      // La taille annoncée borne la mémoire : la sortie ne la dépasse jamais.
      const files = unzipSync(bytes, { filter: ({ name, originalSize }) => {
        if (!extension.test(name) || /(?:^|\/)(?:\.|__MACOSX\/)/u.test(name) || !(originalSize > 0)) return false;
        const taken = count < archiveLimits.files && originalSize <= left;
        if (taken) { count += 1; left -= originalSize; }
        else omitted += 1;
        return taken;
      } });
      return { files: Object.entries(files).map(([name, content]) => ({ name: name.split('/').at(-1)!, bytes: content })), left: omitted };
    } catch { return none; }
  };
  const documents = wanted(/\.pdf$/iu);
  return documents.files.length + documents.left ? documents : wanted(/\.csv$/iu);
}

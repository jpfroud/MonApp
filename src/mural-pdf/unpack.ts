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
  // Un second sommaire, ZIP64, remplacerait ce compte par le sien : aucun export de cette taille n’en a besoin.
  if (end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) return none;
  const wanted = (extension: RegExp): { files: Unpacked[]; left: number } => {
    let seen = 0, count = 0, omitted = 0, left = archiveLimits.bytes;
    try {
      // Une entrée comprimée ne sort jamais plus que sa taille annoncée ; une entrée copiée telle quelle, si : les deux tailles y sont donc égales.
      // La plus grande des deux se décompte : des entrées qui se recouvrent ne se copient pas sans fin.
      const files = unzipSync(bytes, { filter: ({ name, compression, size, originalSize }) => {
        if ((seen += 1) > archiveLimits.entries || compression === 0 && size !== originalSize) throw new Error('zip');
        if (!extension.test(name) || /(?:^|\/)(?:\.|__MACOSX\/)/u.test(name) || !(originalSize > 0)) return false;
        const cost = Math.max(size, originalSize), taken = count < archiveLimits.files && cost <= left;
        if (taken) { count += 1; left -= cost; }
        else omitted += 1;
        return taken;
      } });
      return { files: Object.entries(files).map(([name, content]) => ({ name: name.split('/').at(-1)!, bytes: content })), left: omitted };
    } catch { return none; }
  };
  const documents = wanted(/\.pdf$/iu);
  return documents.files.length + documents.left ? documents : wanted(/\.csv$/iu);
}

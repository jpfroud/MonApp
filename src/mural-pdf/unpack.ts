import { unzipSync } from 'fflate';

/** Le contenu d’une archive de Mural n’est pas documenté : un PDF y est pris d’abord, sinon un CSV. Rien d’autre n’est ouvert. */
export const archiveLimits = Object.freeze({ entries: 2000, bytes: 100 * 1024 * 1024 });

export function unpack(bytes: Uint8Array): { name: string; bytes: Uint8Array } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Le sommaire est à la fin. Le compte se vérifie avant de le parcourir : une archive piégée en annonce des milliards.
  let end = bytes.byteLength - 22;
  while (end >= 0 && bytes.byteLength - end < 65_558 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50 || view.getUint16(end + 10, true) > archiveLimits.entries) return;
  const wanted = (extension: RegExp) => {
    let chosen = '';
    try {
      // La taille annoncée borne la mémoire : la sortie ne la dépasse jamais.
      const files = unzipSync(bytes, { filter: ({ name, originalSize }) => !chosen && extension.test(name) && !/(?:^|\/)(?:\.|__MACOSX\/)/u.test(name) && originalSize > 0 && originalSize <= archiveLimits.bytes && Boolean(chosen = name) });
      return files[chosen] && { name: chosen.split('/').at(-1)!, bytes: files[chosen] };
    } catch { return; }
  };
  return wanted(/\.pdf$/iu) ?? wanted(/\.csv$/iu);
}

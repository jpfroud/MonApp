import { zipSync } from 'fflate';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

export const nativeArchiveBatchLimit = 10;
export const nativeArchiveFileBytes = 15 * 1024 * 1024;
export const nativeArchiveBatchBytes = 32 * 1024 * 1024;
export const nativeArchiveBatchFilename = 'sauvegardes-canevif.zip';

export function nativeArchiveBatchInput(input) {
  const { boardIds } = requireRecord(input);
  if (Object.keys(input).length !== 1 || !Array.isArray(boardIds)
    || boardIds.length < 2 || boardIds.length > nativeArchiveBatchLimit) {
    throw invalid('Sélectionnez entre 2 et 10 tableaux.');
  }
  const ids = boardIds.map(identifier);
  if (new Set(ids).size !== ids.length) throw invalid('Sélectionnez des tableaux distincts.');
  return ids;
}

export function nativeArchiveBatchForbidden() {
  return new RequestError(403, 'native_archive_batch_forbidden',
    'La sélection contient un tableau indisponible pour la sauvegarde. Aucun fichier n’a été téléchargé.');
}

export function nativeArchiveBatchTooLarge() {
  return new RequestError(413, 'native_archive_batch_too_large',
    'Le lot dépasse 32 Mio ou contient un tableau de plus de 15 Mio. Réduisez la sélection.');
}

export function packNativeArchiveBatch(archives) {
  const files = Object.create(null);
  const mtime = new Date(2000, 0, 1);
  let total = 0;
  let index = 0;
  for (const archive of archives) {
    const bytes = Buffer.from(JSON.stringify(archive));
    total += bytes.byteLength;
    if (bytes.byteLength > nativeArchiveFileBytes || total > nativeArchiveBatchBytes) throw nativeArchiveBatchTooLarge();
    const sanitized = archive.name.normalize('NFC').replace(/[<>:"/\\|?*\p{C}]/gu, '_').trim();
    const title = Array.from(sanitized).slice(0, 52).join('').replace(/[. ]+$/u, '') || 'Tableau';
    const rank = String(++index).padStart(2, '0');
    files[`${rank} - ${title}.canevif.json`] = [bytes, { mtime }];
  }
  return zipSync(files, { level: 0 });
}

import { serverText, t } from './i18n/text.ts';
import { downloadFile } from './board-files';

export const libraryArchiveSelectionLimit = 10;
// ZIP headers repeat each of the ten entry names, including multibyte names.
const zipByteLimit = 32 * 1024 * 1024 + 8192;

export async function downloadLibraryNativeArchives(boardIds: string[], accountId: string, signal: AbortSignal,
  report: (progress: number) => void) {
  const response = await fetch('/api/boards/native-archive-batch', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': accountId },
    body: JSON.stringify({ boardIds }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error((response.status < 500 && serverText(data)) || t('Le téléchargement des sauvegardes a échoué.'));
  }
  const invalid = () => new Error(t('L’archive est incomplète. Relancez le téléchargement.'));
  const length = Number(response.headers.get('content-length'));
  if (!response.body || response.headers.get('content-type') !== 'application/zip'
    || !Number.isSafeInteger(length) || length < 1 || length > zipByteLimit) {
    await response.body?.cancel();
    throw invalid();
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  report(0);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      received += value.byteLength;
      if (received > length) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(value);
      report(Math.floor(100 * received / length));
    }
  } finally {
    reader.releaseLock();
  }
  if (received !== length) throw invalid();
  signal.throwIfAborted();
  downloadFile(new Blob(chunks, { type: 'application/zip' }), t('sauvegardes-canevif.zip'));
  // Étapes masquées que cette personne ne peut pas révéler : elles n’y sont pas.
  return Number(response.headers.get('x-canevif-omitted-steps')) || 0;
}

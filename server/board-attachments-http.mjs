import { attachmentPreviewLimits } from './attachment-previews.mjs';
import { attachmentLimits, attachmentName } from './board-attachments.mjs';
import { RequestError, invalid } from './validation.mjs';

const transferLimit = 4;
const transferTimeout = 20_000;
/** Un fichier de 8 Mio sur une liaison lente prend plus de vingt secondes. Au-delà, il faut avancer d’au moins 64 Kio/s, et finir en deux minutes. */
const longestTransfer = 120_000;
const slowestPace = 64 * 1024 / 1000;

function watchPace(progress, stop) {
  const started = performance.now();
  const timer = setInterval(() => {
    const elapsed = performance.now() - started;
    if (elapsed >= longestTransfer || elapsed >= transferTimeout && progress() < elapsed * slowestPace) stop();
  }, 1_000).unref();
  return () => clearInterval(timer);
}

function onlyHeader(request, name) {
  const values = request.headersDistinct[name];
  if (values?.length === 1) return values[0];
  if (values !== undefined) throw invalid('En-tête de fichier répété.');
  return undefined;
}

function oversized() {
  return new RequestError(413, 'attachment_too_large', 'Ce fichier dépasse la taille autorisée.');
}

function binaryLength(request, limit) {
  if (onlyHeader(request, 'content-type') !== 'application/octet-stream' || onlyHeader(request, 'content-encoding')) {
    throw new RequestError(415, 'unsupported_attachment_type', 'Le fichier doit être transmis sous forme binaire.');
  }
  const declared = onlyHeader(request, 'content-length');
  if (!declared || !/^\d+$/u.test(declared)) throw new RequestError(411, 'attachment_length_required', 'La taille du fichier doit être indiquée.');
  const length = Number(declared);
  if (length > limit) throw oversized();
  if (length < 1) throw invalid('Le fichier est vide.');
  return length;
}

export const attachmentPreviewLength = request => binaryLength(request, attachmentPreviewLimits.bytes);

export function attachmentUploadInfo(request) {
  const length = binaryLength(request, attachmentLimits.fileBytes);
  const encoded = onlyHeader(request, 'x-canevif-file-name');
  if (!encoded || encoded.length > 2400) throw invalid('Nom de fichier invalide.');
  let filename;
  try { filename = decodeURIComponent(encoded); } catch { throw invalid('Nom de fichier invalide.'); }
  return { length, name: attachmentName(filename) };
}

export function attachmentVersion(request) {
  const value = onlyHeader(request, 'if-match');
  if (!value || !/^"[1-9]\d{0,14}"$/u.test(value)) throw invalid('Version de fichier invalide.');
  return Number(value.slice(1, -1));
}

export function attachmentWriteScope(request) {
  return onlyHeader(request, 'x-canevif-draft-scope');
}

export function createAttachmentTransfers() {
  const active = { upload: new Map(), download: new Map(), publication: new Map(), preview: new Map() };
  return function reserve(kind, accountId) {
    const transfers = active[kind];
    const current = transfers.get(accountId) ?? 0;
    // Une vignette est petite, et plusieurs PDF ajoutés ensemble donnent chacun la leur.
    const small = kind === 'preview';
    const accountLimit = small ? 4 : kind === 'upload' ? 1 : 2;
    if (current >= accountLimit || Array.from(transfers.values()).reduce((total, count) => total + count, 0) >= (small ? 32 : transferLimit)) {
      throw new RequestError(429, 'attachment_transfer_busy', 'Trop de fichiers sont en cours de transfert. Réessayez.');
    }
    transfers.set(accountId, current + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = transfers.get(accountId) - 1;
      if (remaining) transfers.set(accountId, remaining);
      else transfers.delete(accountId);
    };
  };
}

export async function withAttachmentReadDeadline(request, read) {
  const timeout = setTimeout(() => request.destroy(), transferTimeout).unref();
  try { return await read(); }
  finally { clearTimeout(timeout); }
}

export async function readAttachmentBytes(request, length) {
  const data = Buffer.allocUnsafe(length);
  let received = 0;
  const stop = watchPace(() => received, () => request.destroy());
  try {
    for await (const part of request.iterator({ destroyOnReturn: false })) {
      if (part.length > length - received) throw oversized();
      data.set(part, received);
      received += part.length;
    }
    if (!request.complete || received !== length) throw invalid('Le transfert du fichier est incomplet.');
    return data;
  } finally { stop(); }
}

export function finishAttachmentTransfer(response, release) {
  const { socket } = response;
  // Ce que le client a reçu : les octets écrits, moins ceux qui attendent encore ici.
  const sent = () => (socket?.bytesWritten ?? 0) - (socket?.writableLength ?? 0);
  const before = sent();
  const stop = watchPace(() => sent() - before, () => { response.destroy(); finish(); });
  function finish() {
    stop();
    response.off('close', finish);
    response.off('finish', finish);
    release();
  }
  response.once('close', finish);
  response.once('finish', finish);
  if (response.destroyed) finish(); // Partie pendant une attente : « close » est déjà passé et ne reviendra pas.
  return finish;
}

function disposition(name) {
  const fallback = name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9_. -]/giu, '_');
  const encoded = encodeURIComponent(name).replace(/['()*!]/gu, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function sendAttachment(response, file, bytes) {
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': file.byteLength,
    'Content-Disposition': disposition(file.name),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    ETag: `"${file.version}"`,
  });
  response.end(bytes ?? undefined);
}

export function sendAttachmentPreview(response, bytes) {
  response.writeHead(200, {
    'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
  });
  response.end(bytes);
}

import { attachmentPreviewLimits } from './attachment-previews.mjs';
import { attachmentLimits, attachmentName } from './board-attachments.mjs';
import { createTransferPlaces, sendSteadily } from './steady-transfers.mjs';
import { RequestError, invalid } from './validation.mjs';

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

const busy = () => new RequestError(429, 'attachment_transfer_busy', 'Trop de fichiers sont en cours de transfert. Réessayez.');

/** `share` : l’espace du tableau. Un espace entier laisse toujours des places aux autres. */
export function createAttachmentTransfers(options) {
  const places = { upload: { account: 1 }, download: { account: 2 }, publication: { account: 2 },
    // Une vignette est petite, et plusieurs PDF ajoutés ensemble donnent chacun la leur.
    preview: { account: 4, total: 32, share: 24 } };
  const takes = Object.fromEntries(Object.entries(places).map(([kind, limits]) => [kind, createTransferPlaces({ busy, ...limits, ...options })]));
  return (kind, accountId, share) => takes[kind](accountId, share);
}

/** La mémoire se prend au fil des octets reçus, et non d’après la taille annoncée. */
export async function readAttachmentBytes(request, length, place) {
  place.cutWith(() => request.destroy());
  const parts = [];
  let received = 0;
  for await (const part of request.iterator({ destroyOnReturn: false })) {
    if (part.length > length - received) throw oversized();
    parts.push(part);
    received += part.length;
    place.moved(part.length);
  }
  place.cutWith(undefined); // Tout est lu : ce qui suit appartient au serveur.
  if (!request.complete || received !== length) throw invalid('Le transfert du fichier est incomplet.');
  return Buffer.concat(parts, received);
}

function disposition(name) {
  const fallback = name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9_. -]/giu, '_');
  const encoded = encodeURIComponent(name).replace(/['()*!]/gu, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function sendAttachment(response, file, bytes, place) {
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
  if (bytes) sendSteadily(response, bytes, place);
  else response.end();
}

export function sendAttachmentPreview(response, bytes) {
  response.writeHead(200, {
    'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
  });
  response.end(bytes);
}

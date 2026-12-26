import { inspectJpegStructure, isJfifSegment } from './jpeg-structure.mjs';
import { attachmentId, invalid, RequestError } from './validation.mjs';

/**
 * Première page d’un PDF du tableau, dessinée par le navigateur qui l’ajoute ou qui l’ouvre : le serveur n’ouvre jamais un document.
 *
 * Comme les étiquettes (`board-tags.mjs`), elle occupe une ligne de `board_objects` que les lectures d’objets ignorent
 * (`deleted = 1`) et qu’aucune requête d’objet ne peut viser. Une purge des objets supprimés doit épargner ces lignes ;
 * en perdre une est sans gravité, le navigateur la redessine.
 */
export const attachmentPreviewLimits = Object.freeze({ bytes: 96 * 1024, side: 640 });
const row = id => `:file:${id}`;
const invalidPreview = () => invalid('La vignette doit être un JPEG de 640 pixels au plus.');
const missing = () => new RequestError(404, 'attachment_preview_not_found', 'Ce fichier n’a pas de vignette.');

const jpeg = {
  maxBytes: attachmentPreviewLimits.bytes,
  invalidJpeg: invalidPreview,
  validateDimensions(width, height) {
    if (!width || !height || Math.max(width, height) > attachmentPreviewLimits.side) throw invalidPreview();
  },
  // Ni position, ni date, ni commentaire : le dessin seul.
  validateMetadata: (marker, bytes, _first, beforeScan) => beforeScan && (marker === 0xe0 && isJfifSegment(bytes) || marker === 0xee && bytes.length === 12
    || marker === 0xe2 && bytes.length > 14 && bytes.length < 32 * 1024 && Buffer.from(bytes.subarray(0, 12)).equals(Buffer.from('ICC_PROFILE\0'))),
};

/** Rangement seul, dont les fichiers se servent pour ne jamais laisser la vignette d’un fichier retiré. */
export function createAttachmentPreviewStore(db) {
  const select = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const listed = db.prepare("SELECT id FROM board_objects WHERE board_id = ? AND id >= ':file:' AND id < ':file;' AND deleted = 1");
  const insert = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1) ON CONFLICT (board_id, id) DO NOTHING');
  const remove = db.prepare("DELETE FROM board_objects WHERE board_id = ? AND id = ? AND id >= ':file:' AND id < ':file;'");
  return {
    ids: boardId => new Set(listed.all(boardId).map(({ id }) => id.slice(6))),
    read(boardId, id) {
      const saved = select.get(boardId, row(id));
      return saved && Buffer.from(JSON.parse(saved.payload).jpeg, 'base64');
    },
    save: (boardId, id, bytes) => insert.run(boardId, row(id), JSON.stringify({ jpeg: bytes.toString('base64') })).changes > 0,
    copy(sourceId, id, targetId, targetFileId) {
      const saved = select.get(sourceId, row(id));
      if (saved) insert.run(targetId, row(targetFileId), saved.payload);
    },
    forget: (boardId, id) => remove.run(boardId, row(id)),
  };
}

export function createAttachmentPreviews(store, { requireBoard, requireWriteBoard, requireReplication, requirePdf, requireActive, requireOpenRound, transaction }) {
  return {
    /** Mêmes droits que le téléchargement du fichier : la vignette en montre une page. */
    read(boardId, userId, inputId, principal) {
      const id = attachmentId(inputId);
      return transaction(() => {
        requireReplication(requireBoard(boardId, userId, undefined, principal));
        requireActive(boardId, userId, id);
        const bytes = store.read(boardId, id);
        if (!bytes) throw missing();
        return bytes;
      }, 'DEFERRED');
    },
    /** Une fois posée, une vignette ne change plus : son fichier non plus. */
    save(boardId, userId, scope, inputId, version, bytes, principal) {
      const id = attachmentId(inputId);
      inspectJpegStructure(bytes, jpeg);
      return transaction(() => {
        requireReplication(requireWriteBoard(boardId, userId, scope, principal));
        requirePdf(boardId, userId, id, version);
        // La vignette vient de la page de la personne : rien ne dit qu’elle montre ce fichier. Elle se refait après la manche.
        requireOpenRound(boardId);
        return { changed: store.save(boardId, id, bytes) };
      });
    },
  };
}

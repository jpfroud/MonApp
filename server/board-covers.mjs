import { createHash } from 'node:crypto';
import { inspectJpegStructure, isJfifSegment } from './jpeg-structure.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

export const boardCoverWidth = 480;
export const boardCoverHeight = 270;
export const boardCoverByteLimit = 160 * 1024;
const base64Limit = 4 * Math.ceil(boardCoverByteLimit / 3);
export const boardCoverBodyLimit = base64Limit + 256;

export const boardCoversSchema = `
  CREATE TABLE IF NOT EXISTS board_covers (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    tag TEXT NOT NULL CHECK (length(tag) = 64 AND tag NOT GLOB '*[^0-9a-f]*'),
    bytes BLOB NOT NULL CHECK (length(bytes) BETWEEN 4 AND ${boardCoverByteLimit})
  ) STRICT, WITHOUT ROWID;
`;

function invalidJpeg() {
  return invalid('La couverture doit être un JPEG normalisé de 480 × 270 pixels, sans métadonnées ni contenu ajouté.');
}

export function decodeBoardCoverBase64(value) {
  if (typeof value !== 'string' || value.length > base64Limit || value.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/iu.test(value)) {
    throw invalid('L’image de couverture doit être encodée en Base64 canonique.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > boardCoverByteLimit || bytes.toString('base64') !== value) {
    throw invalid('L’image de couverture doit être encodée en Base64 canonique et mesurer au plus 160 Kio.');
  }
  return bytes;
}

const coverJpeg = {
  maxBytes: boardCoverByteLimit,
  invalidJpeg,
  tooLarge: () => invalid('Le fichier JPEG de la couverture dépasse 160 Kio.'),
  validateDimensions(width, height) {
    if (width !== boardCoverWidth || height !== boardCoverHeight) {
      throw invalid('La couverture JPEG doit mesurer exactement 480 × 270 pixels.');
    }
  },
  validateMetadata(marker, bytes, first) {
    return marker === 0xe0 && first && isJfifSegment(bytes);
  },
};

export function validateBoardCoverJpeg(bytes) {
  inspectJpegStructure(bytes, coverJpeg);
  return bytes;
}

function expectedCoverTag(value) {
  if (value !== null && (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))) {
    throw invalid('Indiquez l’empreinte actuelle de la couverture ou utilisez null pour un tableau sans couverture.');
  }
  return value;
}

function conflict() {
  return new RequestError(409, 'board_cover_changed', 'La couverture a changé. Actualisez le tableau avant de réessayer.');
}

function summary(row) {
  return row ? { tag: row.tag, width: boardCoverWidth, height: boardCoverHeight, byteLength: row.byteLength } : null;
}

export function createBoardCovers(db) {
  const meta = db.prepare('SELECT tag, length(bytes) AS byteLength FROM board_covers WHERE board_id = ?');
  const full = db.prepare('SELECT tag, length(bytes) AS byteLength, bytes FROM board_covers WHERE board_id = ?');
  const insert = db.prepare('INSERT INTO board_covers (board_id, tag, bytes) VALUES (?, ?, ?) ON CONFLICT(board_id) DO NOTHING');
  const replace = db.prepare('UPDATE board_covers SET tag = ?, bytes = ? WHERE board_id = ? AND tag = ?');
  const remove = db.prepare('DELETE FROM board_covers WHERE board_id = ? AND tag = ?');

  return {
    copying(sourceId) {
      const row = full.get(sourceId);
      return targetId => row && insert.run(targetId, row.tag, row.bytes);
    },
    metadata(boardId) { return summary(meta.get(identifier(boardId))); },
    get(boardId) {
      const row = full.get(identifier(boardId));
      return row ? { ...summary(row), bytes: row.bytes } : null;
    },
    set(boardId, expectedTag, input) {
      const id = identifier(boardId);
      const expected = expectedCoverTag(expectedTag);
      const bytes = validateBoardCoverJpeg(input);
      const tag = createHash('sha256').update(bytes).digest('hex');
      const cover = summary({ tag, byteLength: bytes.length });
      if (expected === tag) {
        if (meta.get(id)?.tag !== expected) throw conflict();
        return { cover, changed: false };
      }
      const result = expected === null ? insert.run(id, tag, bytes) : replace.run(tag, bytes, id, expected);
      if (!result.changes) throw conflict();
      return { cover, changed: true };
    },
    clear(boardId, expectedTag) {
      const id = identifier(boardId);
      const expected = expectedCoverTag(expectedTag);
      if (expected === null) {
        if (meta.get(id)) throw conflict();
        return { cover: null, changed: false };
      }
      if (!remove.run(id, expected).changes) throw conflict();
      return { cover: null, changed: true };
    },
  };
}

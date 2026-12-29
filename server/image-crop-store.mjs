import { createHash } from 'node:crypto';
import { invalid } from './validation.mjs';

const rasterUrlLimit = 750_000;
const rasterAxisLimit = 1_400;
const rasterUrl = /^data:image\/(?:png|webp);base64,([A-Za-z0-9+/]+={0,2})$/iu;
const cropWrites = ['url', 'x', 'y', 'w', 'h', 'locked', 'groupId', 'frameParentId', 'opacity', 'type']
  .map(field => `json_type(NEW.payload, '$.patch.${field}') IS NOT NULL`).join(' OR ');

// Old clients can replace a bitmap with identical bytes. Only the committed operation proves that intent.
export const imageCropStoreSchema = `
  CREATE TABLE IF NOT EXISTS board_image_crops (
    board_id TEXT NOT NULL, object_id TEXT NOT NULL, generation INTEGER NOT NULL,
    source_revision INTEGER NOT NULL CHECK (source_revision > generation AND source_revision > 0),
    crop_revision INTEGER NOT NULL CHECK (crop_revision >= source_revision),
    original_url TEXT NOT NULL CHECK (length(CAST(original_url AS BLOB)) BETWEEN 1 AND ${rasterUrlLimit}),
    visible_digest TEXT NOT NULL CHECK (length(visible_digest) = 64 AND visible_digest NOT GLOB '*[^0-9a-f]*'),
    source_width INTEGER NOT NULL CHECK (source_width BETWEEN 1 AND ${rasterAxisLimit}),
    source_height INTEGER NOT NULL CHECK (source_height BETWEEN 1 AND ${rasterAxisLimit}),
    crop_left INTEGER NOT NULL CHECK (crop_left >= 0), crop_top INTEGER NOT NULL CHECK (crop_top >= 0),
    crop_width INTEGER NOT NULL CHECK (crop_width > 0 AND crop_left + crop_width <= source_width),
    crop_height INTEGER NOT NULL CHECK (crop_height > 0 AND crop_top + crop_height <= source_height),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS board_image_edit_stamps (
    board_id TEXT NOT NULL, object_id TEXT NOT NULL,
    generation INTEGER NOT NULL, revision INTEGER NOT NULL CHECK (revision > generation),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS board_image_crops_replace_after_url_write
  AFTER INSERT ON board_operations
  WHEN CASE WHEN json_valid(NEW.payload) THEN json_extract(NEW.payload, '$.kind') = 'update'
    AND json_type(NEW.payload, '$.patch.url') IS NOT NULL ELSE 0 END
  BEGIN
    DELETE FROM board_image_crops WHERE board_id = NEW.board_id AND object_id = json_extract(NEW.payload, '$.objectId');
  END;

  CREATE TRIGGER IF NOT EXISTS board_image_edit_stamp_after_write
  AFTER INSERT ON board_operations
  WHEN CASE WHEN json_valid(NEW.payload) THEN json_extract(NEW.payload, '$.kind') = 'update'
    AND (${cropWrites}) ELSE 0 END
  BEGIN
    INSERT INTO board_image_edit_stamps (board_id, object_id, generation, revision)
    SELECT board_id, id, created_revision, NEW.revision FROM board_objects
    WHERE board_id = NEW.board_id AND id = json_extract(NEW.payload, '$.objectId')
      AND deleted = 0 AND json_extract(payload, '$.type') = 'image'
    ON CONFLICT (board_id, object_id) DO UPDATE SET generation = excluded.generation, revision = excluded.revision;
  END;

  CREATE TRIGGER IF NOT EXISTS board_image_crops_invalidate_incarnation
  AFTER UPDATE OF created_revision, deleted, payload ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_image_crops WHERE board_id = OLD.board_id AND object_id = OLD.id)
    AND (NEW.created_revision IS NOT OLD.created_revision OR NEW.deleted <> 0
      OR CASE WHEN json_valid(NEW.payload) THEN json_extract(NEW.payload, '$.type') IS NOT 'image' ELSE 1 END)
  BEGIN
    DELETE FROM board_image_crops WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;

  CREATE TRIGGER IF NOT EXISTS board_image_edit_stamp_invalidate_incarnation
  AFTER UPDATE OF created_revision, deleted, payload ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_image_edit_stamps WHERE board_id = OLD.board_id AND object_id = OLD.id)
    AND (NEW.created_revision IS NOT OLD.created_revision OR NEW.deleted <> 0
      OR CASE WHEN json_valid(NEW.payload) THEN json_extract(NEW.payload, '$.type') IS NOT 'image' ELSE 1 END)
  BEGIN
    DELETE FROM board_image_edit_stamps WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;
`;

function normalizedRaster(value) {
  if (typeof value !== 'string' || value.length > rasterUrlLimit) return false;
  const parsed = rasterUrl.exec(value);
  return parsed?.[0] === value && parsed[1].length % 4 === 0;
}

export function validateImageCropMetadata({ sourceWidth, sourceHeight, left, top, width, height }) {
  if (![sourceWidth, sourceHeight, left, top, width, height].every(Number.isSafeInteger)
    || sourceWidth <= 0 || sourceWidth > rasterAxisLimit || sourceHeight <= 0 || sourceHeight > rasterAxisLimit
    || left < 0 || top < 0 || width <= 0 || height <= 0 || left + width > sourceWidth || top + height > sourceHeight) {
    throw invalid('La zone de recadrage dépasse les dimensions de l’image.');
  }
}

export const imageCropVisibleDigest = url => createHash('sha256').update(url).digest('hex');

export function createImageCropStore(db) {
  const stamp = db.prepare(`SELECT revision FROM board_image_edit_stamps WHERE board_id = ? AND object_id = ? AND generation = ?`);
  const row = db.prepare(`SELECT c.* FROM board_image_crops c JOIN board_objects o
    ON o.board_id = c.board_id AND o.id = c.object_id AND o.created_revision = c.generation
    WHERE c.board_id = ? AND c.object_id = ? AND c.generation = ? AND o.deleted = 0`);
  const insert = db.prepare(`INSERT INTO board_image_crops (board_id, object_id, generation, source_revision, crop_revision,
    original_url, visible_digest, source_width, source_height, crop_left, crop_top, crop_width, crop_height)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const saved = db.prepare('SELECT * FROM board_image_crops WHERE board_id = ? AND object_id = ? AND generation = ?');

  return {
    /** La ligne telle quelle, objet présent ou supprimé : seulement pour la garder d’une suppression à son retour. */
    saved: (boardId, objectId, generation) => saved.get(boardId, objectId, generation),
    keep(crop) {
      insert.run(crop.board_id, crop.object_id, crop.generation, crop.source_revision, crop.crop_revision, crop.original_url, crop.visible_digest,
        crop.source_width, crop.source_height, crop.crop_left, crop.crop_top, crop.crop_width, crop.crop_height);
    },
    stamp(boardId, objectId, generation) { return stamp.get(boardId, objectId, generation)?.revision ?? generation; },
    read(boardId, objectId, generation, visibleUrl) {
      const current = row.get(boardId, objectId, generation);
      if (!current || typeof visibleUrl !== 'string' || imageCropVisibleDigest(visibleUrl) !== current.visible_digest) return null;
      return { sourceRevision: current.source_revision, cropRevision: current.crop_revision, originalUrl: current.original_url,
        sourceWidth: current.source_width, sourceHeight: current.source_height, left: current.crop_left, top: current.crop_top,
        width: current.crop_width, height: current.crop_height };
    },
    write(boardId, objectId, generation, cropRevision, sourceRevision, originalUrl, visibleUrl, crop) {
      if (!db.isTransaction) throw new Error('Image crop persistence requires a transaction');
      if (!normalizedRaster(originalUrl) || !normalizedRaster(visibleUrl)) throw invalid('Sélectionnez une image PNG ou WebP prise en charge.');
      validateImageCropMetadata(crop);
      insert.run(boardId, objectId, generation, sourceRevision, cropRevision, originalUrl, imageCropVisibleDigest(visibleUrl),
        crop.sourceWidth, crop.sourceHeight, crop.left, crop.top, crop.width, crop.height);
    },
  };
}

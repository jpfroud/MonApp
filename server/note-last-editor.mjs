import { createHash, createHmac, randomBytes } from 'node:crypto';
import { signature } from './validation.mjs';

const contentFields = ['text', 'fill', 'color', 'stroke', 'strokeWidth', 'textColor', 'fontSize', 'fontWeight', 'fontStyle',
  'textAlign', 'opacity', 'tags'];
const journalEdit = richField => `CASE WHEN json_valid(NEW.payload)
  THEN json_extract(NEW.payload, '$.kind') = 'update' AND (
    ${[...contentFields.map(field => `$.patch.${field}`), `$.${richField}`]
    .map(path => `json_type(NEW.payload, '${path}') IS NOT NULL`).join(' OR ')}
  ) ELSE 0 END`;

export const noteLastEditorSchema = `
  CREATE TABLE IF NOT EXISTS board_note_last_editor_proofs (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    through_revision INTEGER NOT NULL CHECK (through_revision > 0),
    editor_revision INTEGER CHECK (editor_revision > 0 AND editor_revision <= through_revision),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_note_last_editor_badges (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS retire_last_note_editor_on_replacement
    AFTER UPDATE OF deleted, created_revision ON board_objects
    WHEN NEW.deleted = 1 OR OLD.created_revision <> NEW.created_revision BEGIN
      DELETE FROM board_note_last_editor_proofs WHERE board_id = NEW.board_id AND object_id = NEW.id;
      DELETE FROM board_note_last_editor_badges WHERE board_id = NEW.board_id AND object_id = NEW.id;
    END;
  CREATE TRIGGER IF NOT EXISTS forget_unattested_member_note_editor
    AFTER INSERT ON board_operations WHEN ${journalEdit('richTextHash')} BEGIN
      DELETE FROM board_note_last_editor_proofs WHERE board_id = NEW.board_id
        AND object_id = json_extract(NEW.payload, '$.objectId') AND through_revision < NEW.revision;
    END;
  CREATE TRIGGER IF NOT EXISTS forget_unattested_visitor_note_editor
    AFTER INSERT ON board_visitor_operations WHEN ${journalEdit('visitorRichText')} BEGIN
      DELETE FROM board_note_last_editor_proofs WHERE board_id = NEW.board_id
        AND object_id = NEW.object_id AND through_revision < NEW.revision;
    END;
  CREATE TRIGGER IF NOT EXISTS forget_unattested_note_outline_or_sketch
    AFTER UPDATE OF payload ON board_objects
    WHEN OLD.deleted = 0 AND NEW.deleted = 0 AND OLD.created_revision = NEW.created_revision
      AND json_extract(OLD.payload, '$.type') = 'sticky' AND json_extract(NEW.payload, '$.type') = 'sticky'
      AND ((json_extract(OLD.payload, '$.shape') IS 'ellipse') <> (json_extract(NEW.payload, '$.shape') IS 'ellipse')
        OR json_extract(OLD.payload, '$.stickySketch') IS NOT json_extract(NEW.payload, '$.stickySketch')) BEGIN
      DELETE FROM board_note_last_editor_proofs WHERE board_id = NEW.board_id AND object_id = NEW.id;
    END;
`;

export function isNoteEditorPatch(patch) {
  return contentFields.some(field => Object.hasOwn(patch, field)) || Object.hasOwn(patch, 'shape') || Object.hasOwn(patch, 'stickySketch');
}

function canonicalColor(color) {
  const hex = color.toLowerCase();
  if (/^#[\da-f]{3}$/u.test(hex)) return `#${[...hex.slice(1)].map(channel => channel + channel).join('')}`;
  return /^#[\da-f]{6}ff$/u.test(hex) ? hex.slice(0, 7) : hex;
}

function noteAppearance(object) {
  return [object.text ?? '', canonicalColor(object.fill ?? object.color ?? '#fff1a5'),
    canonicalColor(object.stroke ?? '#25244614'), object.strokeWidth ?? 1, canonicalColor(object.textColor ?? '#29263d'),
    object.fontSize ?? null, object.fontWeight ?? 'normal', object.fontStyle ?? 'normal', object.textAlign ?? 'center',
    object.opacity ?? 1, object.tags ?? [], object.shape === 'ellipse', object.stickySketch ?? null];
}

export function noteEditorChanged(before, after, formatChanged = false) {
  return before.type === 'sticky' && after.type === 'sticky'
    && (formatChanged || signature(noteAppearance(before)) !== signature(noteAppearance(after)));
}

const nativeEditorTypes = ['text', 'rect', 'ellipse'];

export function isNativeEditorPatch(patch) {
  return contentFields.some(field => field !== 'tags' && Object.hasOwn(patch, field));
}

function nativeAppearance(object) {
  const text = object.type === 'text';
  return [object.text ?? '', canonicalColor(object.textColor ?? (text ? object.color ?? '#29263d' : '#29263d')),
    object.fontSize ?? (text ? 23 : 17), object.fontWeight ?? 'normal', object.fontStyle ?? 'normal',
    object.textAlign ?? (object.shape?.startsWith('bpmn-') ? 'center' : 'left'), object.opacity ?? 1,
    ...(text ? [] : [canonicalColor(object.fill ?? object.color ?? '#e3e8f0'), canonicalColor(object.stroke ?? object.color ?? '#8065e9'),
      object.strokeWidth ?? 1.8])];
}

export function nativeEditorChanged(before, after, formatChanged = false) {
  return before.type === after.type && nativeEditorTypes.includes(before.type)
    && (formatChanged || signature(nativeAppearance(before)) !== signature(nativeAppearance(after)));
}

const nearTypes = new Set(['sticky', ...nativeEditorTypes]);
// Les points d’un trait disent où il passe, ceux d’une zone ses mesures de planificateur ; ceux d’un tableau portent ses couleurs.
const placedByPoints = new Set(['pen', 'line', 'arrow', 'connector', 'frame']);
/** Place, ordre, verrou et rattachements : les changer ne fait pas de quelqu’un le dernier éditeur. */
const placementFields = new Set(['id', 'x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'turned', 'layer', 'groupId', 'locked',
  'frameParentId', 'gridArea', 'fromId', 'toId', 'mindMapParentId']);

/** Tous les autres types : zones, traits, liaisons, images, cartes, tableaux, code, documents, graphiques, vidéos. */
export const isOtherEditorType = type => !nearTypes.has(type);

export const isObjectEditorPatch = patch => Object.keys(patch).some(field => !placementFields.has(field));

function objectContent(object) {
  return Object.entries(object).filter(([field, value]) => value != null && !placementFields.has(field)
    && (field !== 'points' || !placedByPoints.has(object.type)))
    .map(([field, value]) => [field, typeof value === 'string' && value.startsWith('#') ? canonicalColor(value) : value])
    .sort(([one], [other]) => one < other ? -1 : 1);
}

export const objectEditorChanged = (before, after, formatChanged = false) =>
  Boolean(formatChanged) || signature(objectContent(before)) !== signature(objectContent(after));

/**
 * Empreinte rangée à la place de la génération. Une version précédente du serveur ne note rien pour ces types :
 * si elle a changé le contenu, l’empreinte ne correspond plus et l’auteur redevient inconnu, sans table ni déclencheur de plus.
 */
function contentTag(object, generation) {
  const digest = createHash('sha256').update(signature([generation, objectContent(object)])).digest();
  return -(2 ** 48 + digest.readUIntBE(0, 6));
}

export function createNoteLastEditor(db, activeName) {
  const keySalt = randomBytes(32);
  const key = (boardId, kind, id) => createHmac('sha256', keySalt).update(signature([boardId, kind, id])).digest('base64url');
  const save = db.prepare(`INSERT INTO board_note_last_editor_proofs(board_id, object_id, generation, through_revision, editor_revision)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(board_id, object_id) DO UPDATE SET
    editor_revision = CASE WHEN excluded.editor_revision IS NOT NULL THEN excluded.editor_revision
      WHEN generation = excluded.generation THEN editor_revision ELSE NULL END,
    generation = excluded.generation, through_revision = excluded.through_revision
    WHERE through_revision < excluded.through_revision`);
  const proofGeneration = db.prepare('SELECT generation FROM board_note_last_editor_proofs WHERE board_id = ? AND object_id = ?');
  const badgeRows = `FROM board_note_last_editor_badges AS badge JOIN board_objects AS current ON current.board_id = badge.board_id
    AND current.id = badge.object_id AND current.created_revision = badge.generation AND current.deleted = 0`;
  const hasBadge = db.prepare(`SELECT 1 ${badgeRows} WHERE badge.board_id = ? LIMIT 1`);
  const hasObjectBadge = db.prepare(`SELECT 1 ${badgeRows} WHERE badge.board_id = ? AND badge.object_id = ? AND badge.generation = ?`);
  const setBadge = db.prepare(`INSERT INTO board_note_last_editor_badges (board_id, object_id, generation) VALUES (?, ?, ?)
    ON CONFLICT(board_id, object_id) DO UPDATE SET generation = excluded.generation WHERE generation <> excluded.generation`);
  const clearBadge = db.prepare('DELETE FROM board_note_last_editor_badges WHERE board_id = ? AND object_id = ? AND generation = ?');
  // Tout objet né d’une manche anonyme garde son secret : même si une version précédente, qui ne notait que les post-it,
  // l’a révélé, supprimé puis rétabli. Chaque lecture relit donc les créations marquées.
  const secrets = `WITH secret AS MATERIALIZED (
      SELECT object_id FROM board_anonymous_note_attributions WHERE board_id = ?2
      UNION SELECT json_extract(creation.payload, '$.object.id') FROM private_workshop_anonymous_operations marker
        JOIN board_operations creation ON creation.board_id = marker.board_id AND creation.revision = marker.revision
        WHERE marker.board_id = ?2 AND json_extract(creation.payload, '$.kind') = 'create'
      UNION SELECT kept.id FROM private_workshop_anonymous_operations marker
        JOIN board_objects kept ON kept.board_id = marker.board_id AND kept.created_revision = marker.revision
        WHERE marker.board_id = ?2
    )`;
  const noteEvidence = (native = false) => `${secrets} SELECT n.id,
          (a.object_id IS NOT NULL ${native ? "OR workshop.revision IS NOT NULL" : ""}) AS anonymous,
          member.user_id AS memberId, visitor.author_id AS visitorId,
          'Visiteur ' || upper(substr(visitor.author_id, 1, 8)) AS visitorName, badge.generation IS NOT NULL AS shown
    FROM board_objects n LEFT JOIN secret a ON a.object_id = n.id
    LEFT JOIN board_note_last_editor_proofs proof ON proof.board_id = n.board_id AND proof.object_id = n.id
      AND proof.generation = ${native ? "CASE WHEN json_extract(n.payload, '$.type') = 'sticky' THEN n.created_revision ELSE -n.created_revision - 1 END" : 'n.created_revision'}
      AND proof.through_revision <= ?1
    ${native ? `LEFT JOIN private_workshop_anonymous_operations workshop ON workshop.board_id = proof.board_id
      AND workshop.revision = proof.editor_revision` : ''}
    LEFT JOIN board_operations member ON member.board_id = proof.board_id AND member.revision = proof.editor_revision
      AND a.object_id IS NULL
    LEFT JOIN board_visitor_operations visitor ON visitor.board_id = proof.board_id AND visitor.revision = proof.editor_revision
      AND a.object_id IS NULL
    LEFT JOIN board_note_last_editor_badges badge ON badge.board_id = n.board_id AND badge.object_id = n.id
      AND badge.generation = n.created_revision
    WHERE n.board_id = ?2 AND n.deleted = 0 AND json_extract(n.payload, '$.type') IN (${native ? "'sticky', 'text', 'rect', 'ellipse'" : "'sticky'"})
      AND (badge.generation IS NOT NULL OR (?3 = 0 AND (a.object_id IS NOT NULL OR proof.editor_revision IS NOT NULL)))`;
  const allEvidence = (single = false) => `${secrets} SELECT n.id, n.created_revision AS generation, proof.generation AS tag,
      CASE WHEN json_extract(n.payload, '$.type') NOT IN ('sticky', 'text', 'rect', 'ellipse') THEN n.payload END AS content,
      (a.object_id IS NOT NULL OR workshop.revision IS NOT NULL) AS anonymous,
      member.user_id AS memberId, visitor.author_id AS visitorId,
      'Visiteur ' || upper(substr(visitor.author_id, 1, 8)) AS visitorName, badge.generation IS NOT NULL AS shown
    FROM board_objects n LEFT JOIN secret a ON a.object_id = n.id
    LEFT JOIN board_note_last_editor_proofs proof ON proof.board_id = n.board_id AND proof.object_id = n.id
      AND proof.generation = CASE WHEN json_extract(n.payload, '$.type') = 'sticky' THEN n.created_revision
        WHEN json_extract(n.payload, '$.type') IN ('text', 'rect', 'ellipse') THEN -n.created_revision - 1 ELSE proof.generation END
      AND proof.through_revision <= ?1
    LEFT JOIN private_workshop_anonymous_operations workshop ON workshop.board_id = proof.board_id AND workshop.revision = proof.editor_revision
    LEFT JOIN board_operations member ON member.board_id = proof.board_id AND member.revision = proof.editor_revision
    LEFT JOIN board_visitor_operations visitor ON visitor.board_id = proof.board_id AND visitor.revision = proof.editor_revision
    LEFT JOIN board_note_last_editor_badges badge ON badge.board_id = n.board_id AND badge.object_id = n.id AND badge.generation = n.created_revision
    WHERE n.board_id = ?2 AND n.deleted = 0 AND (badge.generation IS NOT NULL
      OR (?3 = 0 AND (a.object_id IS NOT NULL OR proof.editor_revision IS NOT NULL)))${single ? ' AND n.id = ?4' : ''}`;
  let everyEvidence;
  let oneEvidence;
  const notesWithEvidence = db.prepare(noteEvidence());
  const noteWithEvidence = db.prepare(noteEvidence() + ' AND n.id = ?4');
  let objectsWithEvidence;
  let objectWithEvidence;

  return {
    remember(boardId, id, generation, revision, changed) {
      if (!db.isTransaction) throw new Error('Une preuve d’édition de note exige une transaction SQLite.');
      // The scene writer records the observation before inserting the corresponding journal entry.
      save.run(boardId, id, generation, revision, changed ? revision : null);
    },
    rememberNative(boardId, id, generation, revision, changed) {
      if (!db.isTransaction) throw new Error('Une preuve d’édition exige une transaction SQLite.');
      // The involution -generation-1 tags native evidence without changing the historical schema.
      // It always differs from the original generation, even for imported objects with negative generations.
      // Old readers join the original generation; old conversions reset tagged evidence.
      // A no-op on a converted note may keep its original note evidence for a later conversion undo.
      const previous = proofGeneration.get(boardId, id);
      const scopedGeneration = !changed && previous?.generation === generation ? generation : -generation - 1;
      save.run(boardId, id, scopedGeneration, revision, changed ? revision : null);
    },
    /** Les autres types, où la preuve vaut pour un contenu précis. */
    rememberObject(boardId, object, generation, revision, changed) {
      if (!db.isTransaction) throw new Error('Une preuve d’édition exige une transaction SQLite.');
      save.run(boardId, object.id, contentTag(object, generation), revision, changed ? revision : null);
    },
    hasBadges: boardId => Boolean(hasBadge.get(boardId)),
    hasObjectBadge: (boardId, objectId, generation) => Boolean(hasObjectBadge.get(boardId, objectId, generation)),
    setBadge(boardId, id, generation, show) {
      if (!db.isTransaction) throw new Error('Un réglage de post-it exige une transaction SQLite.');
      return (show ? setBadge : clearBadge).run(boardId, id, generation).changes > 0;
    },
    /** `native` : `true` pour les textes et les formes en plus des post-it, `'all'` pour tous les types. */
    read(boardId, revision, badgesOnly = false, objectId, native = false) {
      const names = new Map();
      const result = [];
      const rows = native === 'all'
        ? objectId === undefined ? (everyEvidence ??= db.prepare(allEvidence())).iterate(revision, boardId, Number(badgesOnly))
          : (oneEvidence ??= db.prepare(allEvidence(true))).iterate(revision, boardId, Number(badgesOnly), objectId)
        : native
        ? objectId === undefined ? (objectsWithEvidence ??= db.prepare(noteEvidence(true))).iterate(revision, boardId, 0)
          : (objectWithEvidence ??= db.prepare(noteEvidence(true) + ' AND n.id = ?4')).iterate(revision, boardId, 0, objectId)
        : objectId === undefined ? notesWithEvidence.iterate(revision, boardId, Number(badgesOnly))
          : noteWithEvidence.iterate(revision, boardId, Number(badgesOnly), objectId);
      for (const { id, anonymous, content, tag, generation, shown, ...author } of rows) {
        const badge = shown ? { badge: true } : {};
        if (anonymous) {
          result.push({ objectId: id, kind: 'anonymous', ...badge });
          continue;
        }
        // L’empreinte relit tout le contenu : elle ne se calcule que s’il y a quelqu’un à nommer.
        const attested = !content || !(author.memberId || author.visitorId) || tag === contentTag(JSON.parse(content), generation);
        const { memberId, visitorId, visitorName } = attested ? author : {};
        if (!memberId) {
          if (visitorId) result.push({ objectId: id, kind: 'visitor', name: visitorName, key: key(boardId, 'visitor', visitorId), ...badge });
          else if (shown) result.push({ objectId: id, kind: 'unknown', ...badge });
          continue;
        }
        if (!names.has(memberId)) names.set(memberId, activeName(boardId, memberId));
        const name = names.get(memberId);
        if (name) result.push({ objectId: id, kind: 'member', name, key: key(boardId, 'member', memberId), ...badge });
        else if (shown) result.push({ objectId: id, kind: 'unknown', ...badge });
      }
      return result;
    },
  };
}

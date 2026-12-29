import { createHash } from 'node:crypto';
import { joinSavedHighlights, projectEditableLabelFormat, richTextHighlights } from './board-rich-text.mjs';

/**
 * Passages surlignés d’un texte, gardés hors de `board_rich_text`.
 *
 * La version précédente refuse un champ inconnu dans un format et rendrait le texte non modifiable. Chaque surlignage occupe donc une
 * ligne de `board_objects` que les lectures d’objets ignorent (`deleted = 1`) et qu’aucune requête ne peut viser : `identifier` refuse un
 * identifiant qui commence par « : ». Cette ligne ne contient aucun texte, seulement des positions, des couleurs et l’empreinte du texte
 * visé ; elle ne vaut plus si l’objet a été recréé ou son texte réécrit. `earlier` y garde le surlignage du texte précédent : un visiteur ou
 * une page d’avant, qui ne l’envoie pas, le retrouve en annulant ce qu’il a effacé. Une purge des objets supprimés doit l’épargner.
 */
const objectRow = ':highlight:';
export { objectRow as highlightRow };
const versionRow = ':highlights:version:';
/** Borne haute d’un intervalle de clés : le caractère qui suit « : ». */
const after = prefix => `${prefix.slice(0, -1)};`;

const basisOf = text => (text ?? '').replace(/\r\n?/gu, '\n');
const digest = text => createHash('sha256').update(basisOf(text)).digest('hex').slice(0, 32);

/** Sépare ce que la version précédente sait lire du surlignage. */
export function splitHighlights(format) {
  return { base: projectEditableLabelFormat(format, { highlights: false }), marks: richTextHighlights(format) };
}

/** Réunit les deux ; un surlignage qui ne correspond plus au texte, ou qui dépasserait les limites du format, est ignoré. */
export function joinHighlights(base, saved, text) {
  if (!saved?.marks.length || saved.basis !== digest(text)) return base;
  try { return joinSavedHighlights(base, saved.marks, basisOf(text)); }
  catch { return base; }
}

const inRange = `h.board_id = ? AND h.id >= '${objectRow}' AND h.id < '${after(objectRow)}'`;
const highlightedObject = `o.board_id = h.board_id AND o.id = substr(h.id, ${objectRow.length + 1})`;

export function prepareActiveHighlights(db) {
  return db.prepare(`SELECT o.id AS object_id, h.payload AS saved, json_extract(o.payload, '$.text') AS text
    FROM board_objects h JOIN board_objects o ON ${highlightedObject}
    WHERE ${inRange} AND o.deleted = 0 AND o.created_revision = json_extract(h.payload, '$.generation') ORDER BY o.id`);
}

export function createBoardTextHighlights(db) {
  const find = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const among = db.prepare('SELECT id FROM board_objects WHERE board_id = ? AND id IN (SELECT value FROM json_each(?)) AND deleted = 1');
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const remove = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND id = ? AND id >= '${objectRow}' AND id < '${after(objectRow)}'`);
  const active = prepareActiveHighlights(db);
  // Un objet supprimé dont la copie de secours a expiré ne revient plus : son surlignage part avec elle.
  const forget = db.prepare(`DELETE FROM board_objects AS h WHERE ${inRange} AND NOT EXISTS (
    SELECT 1 FROM board_objects o LEFT JOIN board_object_preimages p ON p.board_id = o.board_id AND p.object_id = o.id
    WHERE ${highlightedObject} AND (o.deleted = 0 OR p.object_id IS NOT NULL))`);
  // Préparée à la première version : ses deux tables peuvent être créées après cette fabrique.
  let forgetStatement;
  const forgetVersions = boardId => (forgetStatement ??= db.prepare(`DELETE FROM board_objects WHERE board_id = :boardId AND id >= '${versionRow}' AND id < '${after(versionRow)}'
    AND NOT EXISTS (SELECT 1 FROM board_versions v WHERE v.id = substr(board_objects.id, ${versionRow.length + 1}))
    AND NOT EXISTS (SELECT 1 FROM board_auto_versions v WHERE v.id = substr(board_objects.id, ${versionRow.length + 1}))`)).run({ boardId });

  const parse = row => row && JSON.parse(row.payload);

  return {
    /** Surlignage de cette génération de l’objet, sans vérifier son texte. */
    find(boardId, objectId, generation) {
      const saved = parse(find.get(boardId, objectRow + objectId));
      return saved?.generation === generation ? saved : undefined;
    },
    /** Ceux de ces objets qui ont pu être surlignés, à relire un par un. */
    among: (boardId, ids) => new Set(among.all(boardId, JSON.stringify(ids.map(id => objectRow + id))).map(({ id }) => id.slice(objectRow.length))),
    active: boardId => active.all(boardId).map(({ object_id: objectId, saved, text }) => ({ objectId, saved: JSON.parse(saved), text })),
    write(boardId, objectId, generation, marks, text, fresh = false) {
      const previous = fresh ? undefined : parse(find.get(boardId, objectRow + objectId));
      const known = previous?.generation === generation ? previous : undefined;
      const basis = digest(text);
      const { basis: before, marks: held = [] } = known ?? {};
      // Retirée du même texte, même seule, une plage l’est pour de bon ; perdue avec un passage effacé, elle attend son retour.
      const kept = held.every(({ start, end, highlight }) => marks.some(mark => mark.highlight === highlight && mark.start <= start && mark.end >= end));
      const past = before === basis ? (kept ? known.earlier : undefined) : held.length ? { basis: before, marks: held } : known?.earlier;
      const earlier = past?.basis === basis ? undefined : past;
      if (marks.length || earlier) save.run(boardId, objectRow + objectId, JSON.stringify({ generation, basis, marks, ...(earlier && { earlier }) }));
      else if (previous) remove.run(boardId, objectRow + objectId);
    },
    /** Surlignage que ce texte portait avant d’être réécrit, s’il revient tel quel. */
    earlier(boardId, objectId, generation, text) {
      const saved = parse(find.get(boardId, objectRow + objectId));
      if (saved?.generation !== generation) return [];
      const basis = digest(text);
      return [saved, saved.earlier].find(state => state?.basis === basis)?.marks ?? [];
    },
    /** À appeler quand des copies de secours expirent, pas à chaque suppression : la requête parcourt tout le surlignage du tableau. */
    forgetDeleted(boardId) { forget.run(boardId); },
    /** `entries` : texte JSON d’une liste `{ objectId, basis, marks }`, préparée par `versionHighlights`. */
    writeVersion(boardId, versionId, entries) {
      forgetVersions(boardId);
      forget.run(boardId);
      if (entries) save.run(boardId, versionRow + versionId, entries);
    },
    version(boardId, versionId) { return new Map((parse(find.get(boardId, versionRow + versionId)) ?? []).map(entry => [entry.objectId, entry])); },
    forgetVersions,
  };
}

/** Surlignages du tableau pour une version, en texte JSON ; `null` sans surlignage. `check` reçoit les octets déjà réunis et arrête un dépassement. */
export function versionHighlights(rows, check = () => {}) {
  const entries = [];
  let bytes = 2;
  for (const { object_id: objectId, saved, text } of rows) {
    const { basis, marks } = JSON.parse(saved);
    if (!marks.length || basis !== digest(text)) continue;
    const entry = JSON.stringify({ objectId, basis, marks });
    bytes += Buffer.byteLength(entry) + (entries.length ? 1 : 0);
    check(bytes);
    entries.push(entry);
  }
  return entries.length ? `[${entries.join(',')}]` : null;
}

/** Octets que le surlignage ajoute à ce qu’un visiteur lit, et place qu’une version nommée lui consacre. */
export const highlightBytes = `coalesce((SELECT sum(octet_length(h.payload)) FROM board_objects h
  WHERE h.board_id = :boardId AND h.id >= '${objectRow}' AND h.id < '${after(objectRow)}'), 0)`;
export const versionHighlightBytes = version => `coalesce((SELECT octet_length(h.payload) FROM board_objects h
  WHERE h.board_id = ${version}.board_id AND h.id = '${versionRow}' || ${version}.id), 0)`;

/** Pour une lecture SQL directe : colonne de surlignage à passer à `joinHighlights`. */
export const highlightColumn = object => `(SELECT h.payload FROM board_objects h WHERE h.board_id = ${object}.board_id
  AND h.id = '${objectRow}' || ${object}.id AND json_extract(h.payload, '$.generation') = ${object}.created_revision)`;

/** Tous les surlignages d’un tableau, pour qui lit tous ses objets : l’objet, sa création et la colonne ci-dessus. */
export const boardHighlightsSql = `SELECT substr(id, ${objectRow.length + 1}) AS id, json_extract(payload, '$.generation') AS generation, payload FROM board_objects
  WHERE board_id = ? AND id >= '${objectRow}' AND id < '${after(objectRow)}'`;

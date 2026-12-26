import { boardTagLimit, boardTagList, changeBoardTags } from './board-tag-rules.mjs';
import { stickyTagKey } from './sticky-tags.mjs';
import { invalid, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

/**
 * Étiquettes d’un tableau, avec leur couleur : `{ version, tags: [{ label, color? }] }`.
 *
 * Le schéma SQLite est figé pendant une bascule. Le registre occupe donc une ligne de `board_objects` que les lectures d’objets
 * ignorent (`deleted = 1`) et qu’aucune requête ne peut viser : `identifier` refuse un identifiant qui commence par « : ».
 * Une version plus ancienne la garde sans la voir. Une purge des objets supprimés doit épargner cette ligne.
 */
export const boardTagsRow = ':tags';

const changed = () => new RequestError(409, 'board_tags_changed', 'Cette étiquette vient d’être modifiée. Vérifiez-la, puis réessayez.');
const full = () => new RequestError(409, 'board_tags_full', phrase('Un tableau accepte {max} étiquettes. Supprimez-en une avant d’en créer une autre.', { max: boardTagLimit }));
const workshop = () => new RequestError(409, 'board_tags_private_workshop', 'Quittez le mode privé pour modifier les étiquettes du tableau.');

const rejections = new Map([['board_tags_changed', changed], ['board_tags_full', full], ['board_tags_private_workshop', workshop]]);
export const isBoardTagsRejection = code => rejections.has(code);
export const boardTagsRejection = code => rejections.get(code)?.();

/**
 * Opération sans la part du registre, telle qu’elle est diffusée et signée. La version précédente ignore cette part :
 * elle doit reconnaître une opération déjà enregistrée qu’un onglet lui renvoie après un retour arrière, et non la refuser.
 */
export function withoutBoardTags(operation) {
  if (operation.boardTags === undefined) return operation;
  const { boardTags, ...applied } = operation;
  return applied;
}

/** Registre reçu d’une archive. */
export function boardTagsInput(value) {
  const tags = boardTagList(value);
  if (!tags) throw invalid('Les étiquettes du tableau sont invalides.');
  return tags;
}

export function createBoardTags(db, privateRound) {
  const select = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ?');
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const carried = db.prepare(`SELECT json_extract(payload, '$.tags') AS labels FROM board_objects
    WHERE board_id = ? AND deleted = 0 AND json_type(payload, '$.tags') = 'array'`);

  function read(boardId) {
    const row = select.get(boardId, boardTagsRow);
    if (!row) return { version: 0, tags: [] };
    const { version, tags } = JSON.parse(row.payload);
    return { version, tags };
  }

  function carriedKeys(boardId) {
    const keys = new Set();
    for (const { labels } of carried.iterate(boardId)) for (const label of JSON.parse(labels)) keys.add(stickyTagKey(label));
    return keys;
  }

  /** À appeler après l’écriture des post-it, dans un point de reprise commun : un refus annule les deux. */
  function apply(boardId, change) {
    const { version, tags } = read(boardId);
    let keys;
    const result = changeBoardTags(tags, change, key => (keys ??= carriedKeys(boardId)).has(key));
    if (result.conflict) throw changed();
    if (result.limit) throw full();
    if (result.tags === tags) return undefined;
    const next = { version: version + 1, tags: result.tags };
    save.run(boardId, boardTagsRow, JSON.stringify(next));
    return next;
  }

  return {
    read,
    apply,
    /** Écrit un post-it, puis le registre. */
    write(boardId, change, writeNote) {
      if (privateRound(boardId)) throw workshop();
      db.exec('SAVEPOINT board_tags');
      try {
        const written = writeNote();
        const tags = apply(boardId, change);
        db.exec('RELEASE board_tags');
        return { written, tags };
      } catch (error) {
        db.exec('ROLLBACK TO board_tags; RELEASE board_tags;');
        throw error;
      }
    },
    /**
     * Couleurs d’un contenu venu d’ailleurs, à inscrire avant ses post-it. Une étiquette que le tableau emploie déjà, même sans
     * couleur, garde son aspect ; au-delà de la limite, les suivantes restent sans couleur. Rend celles qui ont été ajoutées.
     */
    adopt(boardId, offered) {
      if (!offered.length) return undefined;
      const { version, tags } = read(boardId);
      const known = carriedKeys(boardId);
      for (const { label } of tags) known.add(stickyTagKey(label));
      const added = offered.filter(({ label }) => !known.has(stickyTagKey(label))).slice(0, Math.max(0, boardTagLimit - tags.length));
      if (!added.length) return undefined;
      const next = { version: version + 1, tags: [...tags, ...added] };
      save.run(boardId, boardTagsRow, JSON.stringify(next));
      return { added, registry: next };
    },
    /** Registre d’un tableau neuf : copie, version restaurée ou archive. */
    fill(boardId, tags) {
      if (tags.length) save.run(boardId, boardTagsRow, JSON.stringify({ version: 1, tags }));
    },
  };
}

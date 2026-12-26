import { hasCardMirrorContent, invalid, RequestError, validateCardMirrorShape } from './validation.mjs';
import { phrase } from './phrase.mjs';

const sourceId = "json_extract(payload, '$.cardMirrorOf')";
const liveMirrors = "deleted = 0 AND json_type(payload, '$.cardMirrorOf') = 'text'";
const sourceIndex = 'board_card_mirrors_source';

export const cardMirrorSchema = `
  CREATE INDEX IF NOT EXISTS ${sourceIndex}
    ON board_objects(board_id, ${sourceId}) WHERE ${liveMirrors};
  CREATE TABLE IF NOT EXISTS board_card_recovery_origins (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    origin INTEGER NOT NULL CHECK (origin < generation),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
`;

const messages = new Map([
  ['card_mirror_source', phrase('La carte d’origine doit être présente sur ce tableau.')],
  ['card_mirror_immutable', phrase('La carte d’origine d’un miroir ne peut pas être changée.')],
  ['card_mirror_content', phrase('Modifiez le contenu sur la carte d’origine.')],
  ['card_has_mirrors', phrase('Retirez les miroirs de cette carte avant de la supprimer.')],
]);

export const isCardMirrorRejection = code => messages.has(code);

export function cardMirrorRejection(code) {
  const message = messages.get(code);
  return message ? new RequestError(409, code, message) : undefined;
}

const hasSource = object => Object.hasOwn(object, 'cardMirrorOf');
const isOriginal = object => object?.type === 'card' && !hasSource(object);

export function validateCardMirrorArchive(objects) {
  const mirrors = objects.filter(hasSource);
  if (!mirrors.length) return;
  const byId = new Map(objects.map(object => [object.id, object]));
  for (const mirror of mirrors) {
    validateCardMirrorShape(mirror);
    if (!isOriginal(byId.get(mirror.cardMirrorOf))) throw invalid(messages.get('card_mirror_source'));
  }
}

export function createCardMirrors(db, readBoardObject) {
  const references = db.prepare(`SELECT 1 FROM board_objects INDEXED BY ${sourceIndex}
    WHERE board_id = ? AND ${liveMirrors} AND ${sourceId} = ? LIMIT 1`);
  const recoveredOrigin = db.prepare(`SELECT origin FROM board_card_recovery_origins
    WHERE board_id = ? AND object_id = ? AND generation = ?`);
  const recordOrigin = db.prepare(`INSERT INTO board_card_recovery_origins (board_id, object_id, generation, origin)
    VALUES (?, ?, ?, ?) ON CONFLICT (board_id, object_id) DO UPDATE SET generation = excluded.generation, origin = excluded.origin`);

  function origin(boardId, objectId, generation) {
    return recoveredOrigin.get(boardId, objectId, generation)?.origin ?? generation;
  }

  return {
    create(boardId, object, previous) {
      if (!hasSource(object)) return;
      validateCardMirrorShape(object);
      const source = readBoardObject(boardId, object.cardMirrorOf);
      if (!source || source.deleted || !isOriginal(JSON.parse(source.payload))) throw cardMirrorRejection('card_mirror_source');
      if (previous?.deleted && origin(boardId, object.cardMirrorOf, source.created_revision) > Math.max(0, previous.created_revision)) {
        throw cardMirrorRejection('card_mirror_source');
      }
    },
    update(object, patch) {
      if (hasSource(patch)) throw cardMirrorRejection('card_mirror_immutable');
      if (hasSource(object) && hasCardMirrorContent(patch)) throw cardMirrorRejection('card_mirror_content');
    },
    remove(boardId, object) {
      if (isOriginal(object) && references.get(boardId, object.id)) throw cardMirrorRejection('card_has_mirrors');
    },
    recordRecovery(boardId, object, previous, generation) {
      if (!isOriginal(object)) return;
      if (!previous?.deleted) throw new Error('A recovered card must have a deleted generation');
      recordOrigin.run(boardId, object.id, generation, origin(boardId, object.id, previous.created_revision));
    },
  };
}

import { createHash } from 'node:crypto';
import { boardObjectInput, invalid, requireRecord, RequestError } from './validation.mjs';

/**
 * Images et tableaux posés pendant une manche privée.
 *
 * La note de la manche ne garde que leur nature, leur place et leur taille. Leur contenu occupe une ligne masquée de `board_objects`
 * (`deleted = 1`), le schéma étant figé pendant une bascule. Aucune requête ne peut viser son identifiant : `identifier` refuse un nom qui
 * commence par « ~ ». Ce signe se range après tous les objets : sous « : », chaque recherche de verrou ou de surlignage relisait ces images. La ligne porte la manche, l’auteur et la note : seul ce module la lit, pour son auteur ou pour la révélation.
 * Une version plus ancienne ne la voit pas ; elle montrerait à la place un post-it vide.
 */
export const heldPrefix = '~private:';
const range = prefix => [prefix, `${prefix.slice(0, -1)};`];
const roundPrefix = roundId => `${heldPrefix}${roundId}:`;
const authorPrefix = (roundId, userId) => `${roundPrefix(roundId)}${userId}:`;

/** Octets gardés pour une personne, et pour toute la manche. La part de chacun y compte par paliers : un refus ne mesure pas les fichiers des autres. */
export const heldLimits = { author: 8_000_000, round: 32_000_000, step: 250_000 };
/** Une image admise par le tableau, son texte alternatif et sa description. */
export const heldBodyLimit = 832 * 1024;

/** Rien qui mène à un autre objet, à un fichier ou à un lien : une liste fermée par type. */
const fieldsByType = new Map([
  ['image', ['url', 'imageAlt', 'text', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor', 'fill', 'stroke', 'strokeWidth', 'opacity', 'shape', 'rotation', 'turned']],
  ['table', ['text', 'points', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor', 'color', 'fill', 'stroke', 'strokeWidth', 'opacity']],
]);
export const isHeldType = type => fieldsByType.has(type);

const digestPattern = /^[\w-]{43}$/u;

/** Description complète d’un contenu neuf, ou `content` seul pour un contenu déjà rangé dont seules la place ou la taille changent. */
export function heldObjectInput(input) {
  const { type, w, h, content, ...fields } = requireRecord(input);
  const base = { id: 'prive', type, x: 0, y: 0, w, h };
  // Un objet sans surface ne se tourne pas : il bloquerait la révélation.
  if (!(w >= 1 && h >= 1)) throw invalid('Taille d’objet privé invalide.');
  if (content !== undefined) {
    if (typeof content !== 'string' || !digestPattern.test(content) || Object.keys(fields).length) throw invalid('Objet privé invalide.');
    const size = boardObjectInput(base);
    return { type, w: size.w, h: size.h, content };
  }
  if (Object.keys(fields).some(field => !fieldsByType.get(type).includes(field))) throw invalid('Objet privé invalide.');
  if (type === 'image' ? !fields.url : typeof fields.text !== 'string') throw invalid('Le contenu de cet objet privé manque.');
  const { id: _id, x: _x, y: _y, ...object } = boardObjectInput({ ...fields, ...base });
  return object;
}

const contentMissing = () => new RequestError(409, 'private_content_missing', 'Le contenu de cet objet privé n’est pas arrivé. Il va être renvoyé.');
const contentLimit = () => new RequestError(409, 'private_workshop_limit', 'Il n’y a plus assez de place en privé pour ajouter ce contenu.');

/** Propre à cette connexion, sans trace dans le fichier : un contenu disparaît avec sa note ou sa manche, quel que soit le chemin. */
export const heldContentGuard = `CREATE TEMP TRIGGER IF NOT EXISTS private_content_with_note
    AFTER UPDATE OF status ON main.private_workshop_notes WHEN OLD.status = 'pending' AND NEW.status <> 'pending'
    BEGIN DELETE FROM board_objects WHERE board_id = (SELECT board_id FROM private_workshop_rounds WHERE id = NEW.round_id)
      AND id = '${heldPrefix}' || NEW.round_id || ':' || NEW.user_id || ':' || NEW.id; END;
  CREATE TEMP TRIGGER IF NOT EXISTS private_content_with_round
    BEFORE DELETE ON main.private_workshop_rounds
    BEGIN DELETE FROM board_objects WHERE board_id = OLD.board_id
      AND id >= '${heldPrefix}' || OLD.id || ':' AND id < '${heldPrefix}' || OLD.id || ';'; END;`;

export function createHeldContent(db) {
  db.exec(heldContentGuard);
  const between = 'board_id = ? AND id >= ? AND id < ?';
  const read = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const sizes = db.prepare(`SELECT id, octet_length(payload) AS bytes FROM board_objects WHERE ${between}`);
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const clear = db.prepare(`DELETE FROM board_objects WHERE ${between}`);
  const key = (round, userId, noteId) => authorPrefix(round.id, userId) + noteId;
  /** Place prise par chaque personne de la manche. */
  function shares(round) {
    const taken = new Map();
    for (const { id, bytes } of sizes.all(round.board_id, ...range(roundPrefix(round.id)))) {
      const author = id.split(':')[2];
      taken.set(author, (taken.get(author) ?? 0) + bytes);
    }
    return taken;
  }
  // Ce qu’une version sans ces déclencheurs a laissé : une manche close, une note retirée ou publiée.
  const orphans = `FROM boards JOIN board_objects AS kept ON kept.board_id = boards.id AND kept.id >= '${heldPrefix}' AND kept.id < '${heldPrefix.slice(0, -1)};'
    WHERE NOT EXISTS (SELECT 1 FROM private_workshop_rounds AS rounds JOIN private_workshop_notes AS notes ON notes.round_id = rounds.id
      WHERE rounds.board_id = kept.board_id AND notes.status = 'pending' AND kept.id = '${heldPrefix}' || rounds.id || ':' || notes.user_id || ':' || notes.id)`;
  if (db.prepare(`SELECT 1 ${orphans} LIMIT 1`).get()) {
    try { db.exec(`DELETE FROM board_objects WHERE (board_id, id) IN (SELECT kept.board_id, kept.id ${orphans})`); }
    // Base tenue par l’ancien serveur pendant une bascule : le démarrage passe, la prochaine manche ou le prochain démarrage effacera ces restes.
    catch (error) { if (error.code !== 'ERR_SQLITE_ERROR' || ![5, 6].includes(error.errcode & 0xff)) throw error; }
  }

  return {
    digest: ({ w: _w, h: _h, ...object }) => createHash('sha256').update(JSON.stringify(object)).digest('base64url'),
    /** Range un contenu neuf, ou vérifie que celui dont parle la page est toujours là. */
    keep(round, userId, noteId, { w, h, ...object }, saved) {
      if (object.content !== undefined) {
        const kept = saved?.content === object.content && this.read(round, userId, noteId);
        if (!kept) throw contentMissing();
        // La révélation ne doit pas découvrir un objet impossible : la taille se vérifie avec le contenu.
        if (w !== saved.w || h !== saved.h) boardObjectInput({ ...kept, id: 'prive', type: object.type, x: 0, y: 0, w, h });
        return { type: object.type, w, h, content: object.content };
      }
      const content = this.digest(object);
      if (saved?.content === content && this.read(round, userId, noteId)) return { type: object.type, w, h, content };
      const payload = JSON.stringify(object);
      const id = key(round, userId, noteId);
      const added = Buffer.byteLength(payload) - Buffer.byteLength(read.get(round.board_id, id)?.payload ?? '');
      if (added > 0) {
        const taken = shares(round);
        taken.set(userId, (taken.get(userId) ?? 0) + added);
        const stepped = [...taken.values()].reduce((total, bytes) => total + Math.ceil(bytes / heldLimits.step) * heldLimits.step, 0);
        if (taken.get(userId) > heldLimits.author || stepped > heldLimits.round) throw contentLimit();
      }
      save.run(round.board_id, id, payload);
      return { type: object.type, w, h, content };
    },
    read(round, userId, noteId) {
      const row = read.get(round.board_id, key(round, userId, noteId));
      return row && JSON.parse(row.payload);
    },
    /** Octets gardés pour chaque note, sans les lire. */
    weights(round) {
      const known = new Map(sizes.all(round.board_id, ...range(roundPrefix(round.id))).map(({ id, bytes }) => [id, bytes]));
      return ({ user_id: userId, id }) => known.get(key(round, userId, id)) ?? 0;
    },
    /** Restes d’une manche close par une version qui ignore ces lignes : personne ne peut les lire, elles partent à la suivante. */
    sweep: boardId => clear.run(boardId, ...range(heldPrefix)),
  };
}

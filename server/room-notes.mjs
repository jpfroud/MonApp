import { identifier, invalid, nameText, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

// Favoris et descriptions des salons. Comme les favoris de modèles, ils tiennent dans une ligne de `boards` à l’état 4 : sans membre,
// sans organisation, hors de toute lecture de tableau et de la recherche. Une version précédente du serveur les ignore et les garde.
const shelfState = 4;
const favoriteLimit = 200;
export const roomDescriptionLimit = 300;
const favoritesId = userId => `room:favorites:${userId}`;
const aboutId = roomId => `room:about:${roomId}`;

/** Une phrase sur une ligne ; vide, elle retire la description. */
export function roomDescription(value) {
  if (typeof value !== 'string' || value.trim().length > roomDescriptionLimit) {
    throw invalid(phrase('La description du salon contient au plus {max} caractères.', { max: roomDescriptionLimit }));
  }
  return value.trim() && nameText(value.replace(/\s+/gu, ' '), 'La description du salon', roomDescriptionLimit);
}

export function createRoomNotes(db, { transaction, requireCurrentSession, requireVisibleSpace }) {
  const statement = {
    read: db.prepare(`SELECT part.payload FROM boards b JOIN board_objects part ON part.board_id = b.id AND part.id = 'value'
      WHERE b.id = ? AND b.archived = ${shelfState}`),
    insert: db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived)
      VALUES (?, ?, ?, ?, ?, '#ffffff', ${shelfState})`),
    write: db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, 'value', ?, 0)
      ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`),
    clear: db.prepare('DELETE FROM board_objects WHERE board_id = ?'),
    remove: db.prepare(`DELETE FROM boards WHERE id = ? AND archived = ${shelfState}`),
  };
  function read(id) {
    const row = statement.read.get(id);
    return row && JSON.parse(row.payload);
  }
  function write(id, label, userId, value) {
    if (!statement.read.get(id)) {
      const time = new Date().toISOString();
      statement.insert.run(id, label, userId, time, time);
    }
    statement.write.run(id, JSON.stringify(value));
  }
  function forget(id) {
    if (!statement.read.get(id)) return;
    statement.clear.run(id);
    statement.remove.run(id);
  }
  const favorites = userId => read(favoritesId(userId)) ?? [];

  return {
    /** Complète des salons que l’appelant vient de lire avec les droits de ce compte. */
    annotate(userId, rooms) {
      const chosen = new Set(favorites(userId));
      return rooms.map(room => {
        const description = read(aboutId(room.id));
        return { ...room, ...(chosen.has(room.id) && { favorite: true }), ...(description && { description }) };
      });
    },
    favorite(userId, sessionHash, roomId, chosen, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const id = identifier(roomId);
        // Un salon quitté ou supprimé se retire encore des favoris.
        if (chosen) requireVisibleSpace(id, userId, principal);
        const current = favorites(userId);
        if (current.includes(id) === chosen) return { favorite: chosen };
        const others = current.filter(entry => entry !== id);
        const next = chosen ? [id, ...others].slice(0, favoriteLimit) : others;
        if (next.length) write(favoritesId(userId), 'Salons favoris', userId, next);
        else forget(favoritesId(userId));
        return { favorite: chosen };
      });
    },
    /** Dans la transaction de l’appelant, qui a vérifié que ce compte règle le salon. Rend `true` si le texte change. */
    describe(roomId, userId, description) {
      if ((read(aboutId(roomId)) ?? '') === description) return false;
      if (description) write(aboutId(roomId), 'Description de salon', userId, description);
      else forget(aboutId(roomId));
      return true;
    },
    /** Avec la suppression du salon, dans sa transaction. */
    forgetRoom(roomId) { forget(aboutId(roomId)); },
  };
}

/** Un champ absent ne bouge pas : décrire un salon n’annule pas un renommage fait entre-temps. Sans description, le nom reste obligatoire. */
export function roomSettingsInput(input) {
  const { name, description } = requireRecord(input);
  return { ...((name !== undefined || description === undefined) && { name: nameText(name, 'Le nom du salon', 120) }), ...(description !== undefined && { description: roomDescription(description) }) };
}

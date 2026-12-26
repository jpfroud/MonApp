import { randomUUID } from 'node:crypto';
import { readTypingStyle } from './typing-format.mjs';

export const typingTextLimit = 8192;
export const typingLongText = 2000;
/** Sans nouvelle de la page qui écrit, son aperçu s’efface : réseau coupé, onglet figé. */
export const typingLifetime = 5000;
export const typingStreamLimit = 120;
/** Les visiteurs ont leur propre place : aussi nombreux soient-ils, ils n’en prennent pas aux membres. */
export const visitorTypingStreamLimit = 60;
/** Une page en envoie quatre par seconde au plus ; au-delà, ceux d’un visiteur se perdent. */
const visitorBurst = 8;
const visitorRate = 6;
/** Texte montré à la fois dans un tableau, toutes personnes comprises : il borne ce que reçoit une personne qui arrive. */
export const typingRoomTextLimit = 256 * 1024;
/** Un caractère s’écrit en six octets au plus dans un message JSON ; la mise en forme prend la place que laisse le texte. */
const messageLimit = typingTextLimit * 6 + 512;
/** Un peu moins que l’écart entre deux envois d’une page (250 ms, puis 1 s) : le suivant n’attend jamais un tour de plus. */
const publishInterval = 200;
const longPublishInterval = 900;
const tableSide = 1000;
const hiddenControls = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu;
const idPattern = /^[\w-]{1,128}$/u;
const position = value => Number.isSafeInteger(value) && value >= 0 && value < tableSide;

/** Débit d’un visiteur, tous onglets compris. `undefined` : cet aperçu se perd. */
export function paceVisitorTyping(previous, time) {
  const credit = previous ? Math.min(visitorBurst, previous.credit + (time - previous.at) * visitorRate / 1000) : visitorBurst;
  return credit < 1 ? undefined : { credit: credit - 1, at: time };
}

/**
 * Lit un message de frappe. `undefined` : à ignorer, sans réponse. Sans objet, la personne n’écrit plus ;
 * sans texte, elle garde son champ ouvert.
 */
export function typingInput(input, byteLength) {
  if (byteLength > messageLimit) return undefined;
  const { objectId, text, cell, format } = input;
  if (objectId === undefined) return {};
  if (typeof objectId !== 'string' || !idPattern.test(objectId)) return undefined;
  if (text === undefined) return { objectId };
  if (typeof text !== 'string' || text.length > typingTextLimit) return undefined;
  if (cell !== undefined && !(cell && position(cell.row) && position(cell.column))) return undefined;
  const clean = text.toWellFormed().replace(hiddenControls, '');
  const style = cell || clean !== text ? undefined : readTypingStyle(format, text);
  return { objectId, text: clean, ...(cell && { cell: { row: cell.row, column: cell.column } }), ...(style !== undefined && { format: style }) };
}

/**
 * Texte en cours de frappe dans un tableau. Il reste en mémoire et ne devient jamais une modification. Chaque personne n’a qu’un aperçu,
 * celui de l’onglet où elle écrit. `flush` relit pour chacun s’il peut partir : un refus l’efface chez les autres, et il revient si l’objet
 * redevient visible. `client.visitor` : la personne vient par un lien, et compte à part.
 */
export function createTypingPreviews() {
  const streams = new Map();
  const removed = new Set();
  /** Dernier envoi de chaque personne : fermer un champ ou changer de cellule ne l’avance pas. */
  const published = new Map();
  /** Texte montré par les membres, puis par les visiteurs : chacun son plafond. */
  const shares = { members: { length: 0, streams: 0, limit: typingStreamLimit }, visitors: { length: 0, streams: 0, limit: visitorTypingStreamLimit } };
  const shareOf = client => client.visitor ? shares.visitors : shares.members;

  function withdraw(stream) {
    if (stream.published) removed.add(stream.id);
    stream.published = false;
    stream.dirty = true;
  }
  function remove(userId, stream) {
    withdraw(stream);
    const share = shareOf(stream.client);
    share.length -= stream.length;
    share.streams--;
    streams.delete(userId);
  }
  const project = ({ id, client, objectId, cell, text, format }) => ({
    id, userId: client.session.user.id, name: client.session.user.name, ...(client.visitor && { animal: client.session.user.animal }), color: client.presence.color, objectId, ...(cell && { cell }), text, ...(format !== undefined && { format }),
  });
  /** Le même objet tant que l’aperçu n’a pas changé. */
  const shown = () => [...streams.values()].flatMap(stream => stream.published ? [stream.shown] : []);
  const samePlace = (stream, { objectId, cell }) => stream.objectId === objectId
    && stream.cell?.row === cell?.row && stream.cell?.column === cell?.column;

  return {
    /** Les aperçus que le prochain `flush` doit contrôler. */
    asked: () => [...streams.values()],
    get idle() { return !streams.size && !removed.size && !published.size; },
    update(client, input, time) {
      const { id: userId } = client.session.user;
      let stream = streams.get(userId);
      const { objectId, cell, text, format } = input;
      if (text === undefined) {
        if (stream?.client !== client) return;
        if (stream.objectId === objectId) stream.expiresAt = time + typingLifetime;
        else if (objectId === undefined) remove(userId, stream);
        return;
      }
      if (stream && (stream.client !== client || !samePlace(stream, input))) {
        remove(userId, stream);
        stream = undefined;
      }
      const share = shareOf(client);
      const style = format && JSON.stringify(format), length = text.length + (style?.length ?? 0);
      if (share.length - (stream?.length ?? 0) + length > typingRoomTextLimit) {
        // Un texte en retard tromperait : mieux vaut n’en montrer aucun.
        if (stream) remove(userId, stream);
        return;
      }
      if (!stream) {
        if (share.streams >= share.limit) return;
        share.streams++;
        streams.set(userId, stream = { id: randomUUID(), client, objectId, cell, text: '', length: 0, published: false, dirty: true });
      }
      share.length += length - stream.length;
      stream.dirty ||= stream.text !== text || stream.style !== style;
      Object.assign(stream, { text, format, style, length });
      stream.expiresAt = time + typingLifetime;
    },
    clear(client) {
      const { id: userId } = client.session.user;
      const stream = streams.get(userId);
      if (stream?.client === client) remove(userId, stream);
    },
    clearAll() {
      for (const [userId, stream] of streams) remove(userId, stream);
    },
    /** À appeler juste avant d’envoyer : `allows` dit si l’aperçu peut encore partir ; undefined, qu’il n’a pas été contrôlé et attend. Rend ce qui a changé, ou rien. */
    flush(time, allows) {
      const updates = [];
      for (const [userId, at] of published) if (time - at >= longPublishInterval) published.delete(userId);
      for (const [userId, stream] of streams) {
        if (stream.expiresAt <= time) { remove(userId, stream); continue; }
        const allowed = allows(stream);
        if (allowed === undefined) continue;
        if (!allowed) { withdraw(stream); continue; }
        if (!stream.dirty || time - (published.get(userId) ?? -Infinity) < (stream.text.length > typingLongText ? longPublishInterval : publishInterval)) continue;
        Object.assign(stream, { dirty: false, published: true, shown: project(stream) });
        published.set(userId, time);
        updates.push(stream.shown);
      }
      if (!updates.length && !removed.size) return null;
      const frame = { type: 'typing', updates, removed: [...removed] };
      removed.clear();
      return frame;
    },
    /** Tout ce que montrent les autres écrans, pour qui arrive ou a manqué un envoi. Seulement après `flush`, qui vient de le contrôler. */
    current: () => ({ type: 'typing', reset: true, updates: shown(), removed: [] }),
    shown,
  };
}

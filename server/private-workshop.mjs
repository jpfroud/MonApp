import { randomInt, randomUUID } from 'node:crypto';
import { createMutationRate } from './mutation-rate.mjs';
import { defaultPrivateNoteStyle, packPrivateNote, privateNoteStyleInput, privateNoteText } from './private-note-style.mjs';
import { createHeldContent, isHeldType } from './private-held-content.mjs';
import { coarseObject, coarseSize, drawnAgain, measuredLength, packPrivateObject, privateObjectInput, privateObjectTools, privateSize, unpackPrivateObject } from './private-object-style.mjs';
import { boardObjectInput, coordinate, identifier, invalid, RequestError, requiredText, requireRecord } from './validation.mjs';
import { workshopToolRestriction } from './workshop-tools.mjs';

export const privateWorkshopSchema = `
  CREATE TABLE IF NOT EXISTS private_workshop_rounds (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL UNIQUE REFERENCES boards(id),
    initiator_id TEXT NOT NULL REFERENCES users(id),
    anonymous INTEGER NOT NULL CHECK (anonymous IN (0, 1)),
    allow_others_to_close INTEGER NOT NULL CHECK (allow_others_to_close IN (0, 1)),
    allow_self_reveal INTEGER NOT NULL CHECK (allow_self_reveal IN (0, 1)),
    started_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS private_workshop_notes (
    ordinal INTEGER PRIMARY KEY,
    round_id TEXT NOT NULL REFERENCES private_workshop_rounds(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'published', 'discarded')),
    text TEXT, x REAL, y REAL,
    UNIQUE (round_id, user_id, id),
    CHECK (
      (status = 'pending' AND text IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL) OR
      (status = 'published' AND text IS NULL AND x IS NOT NULL AND y IS NOT NULL) OR
      (status = 'discarded' AND text IS NULL AND x IS NULL AND y IS NULL)
    )
  ) STRICT;
  CREATE TABLE IF NOT EXISTS private_workshop_anonymous_operations (
    board_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (board_id, revision),
    FOREIGN KEY (board_id, revision) REFERENCES board_operations(board_id, revision) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
`;

const roundsRow = ':rounds';
const roundChanged = () => new RequestError(409, 'private_round_changed', 'Ce tour privé a changé ou est terminé.');

export const anonymousWorkshopIdentity = { userId: 'private-workshop', authorName: 'Participant anonyme' };

const noteLimit = 1000;
const authorNoteLimit = 200;
// Une note retirée garde sa ligne, vidée, pour que son identifiant ne resserve pas : ce plafond borne la table.
const authorRowLimit = 1000;
const noteTextLimit = 1000;
// Chaque relecture rend à une personne tout ce qu’elle a posé, tracés compris. Compté en octets.
const authorStoredLimit = 1_600_000;
/** Une série collée part en quelques envois : un par un, elle mettait plus de trente secondes et la fin de la manche la coupait. */
const batchNoteLimit = 40;
const mutationWindow = 10_000;
const mutationLimit = 30;
const maxTrackedUsers = 8192;
/** Au-delà de ce poids, une révélation se publie par parts : écrite d’un bloc, une manche pleine d’images arrêtait le serveur plusieurs secondes. */
const revealPartBytes = 1_250_000;
/** Et au-delà de ce nombre : une part retient les autres écritures du tableau, et tout ce que le fil principal écrit. */
const revealPartNotes = 25;
const gridColumns = 4;
const coordinateLimit = 1e8;
const gridGap = 24;
// Une place au dixième d’unité près redit le zoom et le défilement de son auteur, que son curseur montre à côté de son nom.
// Ce pas dépasse l’écart entre deux pixels au zoom le plus éloigné, 12 % : la place ne désigne plus personne.
const placeStep = 10;
const coarse = ({ x, y }) => ({ x: Math.round(x / placeStep) * placeStep, y: Math.round(y / placeStep) * placeStep });

function boolean(value) {
  if (typeof value !== 'boolean') throw invalid('Option d’atelier privé invalide.');
  return value;
}

export function privateWorkshopAction(input) {
  const { action } = input;
  switch (action) {
    case 'start':
      return {
        action, anonymous: boolean(input.anonymous), allowOthersToClose: boolean(input.allowOthersToClose),
        allowSelfReveal: input.allowSelfReveal === undefined ? false : boolean(input.allowSelfReveal),
      };
    case 'settings':
      return { action, roundId: identifier(input.roundId), allowSelfReveal: boolean(input.allowSelfReveal) };
    case 'save-notes': {
      const { notes } = input;
      if (!Array.isArray(notes) || !notes.length || notes.length > batchNoteLimit) throw invalid('Série d’objets privés invalide.');
      const roundId = identifier(input.roundId);
      // Chaque note passe par le contrôle d’un envoi seul. Un contenu rangé à part, lui, part toujours seul.
      const checked = Array.from(notes, note => privateWorkshopAction({ ...requireRecord(note), action: 'save-note', roundId }));
      if (checked.some(({ object }) => isHeldType(object?.type)) || new Set(checked.map(({ noteId }) => noteId)).size !== checked.length) {
        throw invalid('Série d’objets privés invalide.');
      }
      return { action, roundId, notes: checked };
    }
    case 'save-note': {
      const style = input.style === undefined ? undefined : privateNoteStyleInput(input.style);
      const object = input.object === undefined ? undefined : privateObjectInput(input.object);
      if (style && object) throw invalid('Un contenu privé est un post-it ou un objet.');
      // Le texte d’un tableau fait partie de son contenu, rangé à part.
      const text = isHeldType(object?.type) ? '' : typeof input.text === 'string' ? privateNoteText(input.text) : input.text;
      return {
        action, roundId: identifier(input.roundId), noteId: identifier(input.noteId),
        // Un post-it posé sur le canevas peut attendre son texte ; l’ancien formulaire, sans style, exige toujours le sien.
        text: (style || object) && typeof text === 'string' && text.length <= noteTextLimit ? text : requiredText(text, 'Le post-it privé', noteTextLimit),
        x: coordinate(input.x), y: coordinate(input.y), ...(style && { style }), ...(object && { object }),
      };
    }
    case 'delete-note':
      return { action, roundId: identifier(input.roundId), noteId: identifier(input.noteId) };
    case 'reveal-own':
    case 'close':
      return { action, roundId: identifier(input.roundId) };
    default:
      throw invalid('Action d’atelier privé inconnue.');
  }
}

const forbidden = () => new RequestError(403, 'forbidden', 'Ce rôle ou les réglages du tour interdisent cette action.');

export function createPrivateWorkshop(db, { canEdit, requireBoard, transaction, publish, votingOpen, canFacilitate, canUseTool, isIcon }) {
  const held = createHeldContent(db);
  const statement = Object.fromEntries(Object.entries({
    hasRound: 'SELECT 1 FROM private_workshop_rounds WHERE board_id = ?',
    round: 'SELECT * FROM private_workshop_rounds WHERE board_id = ?',
    start: 'INSERT INTO private_workshop_rounds VALUES (?, ?, ?, ?, ?, ?, ?)',
    configure: 'UPDATE private_workshop_rounds SET allow_self_reveal = ? WHERE id = ?',
    close: 'DELETE FROM private_workshop_rounds WHERE board_id = ?',
    // Une ligne masquée du tableau, comme ses réglages : elle survit à la manche, dont la ligne disparaît.
    passed: `SELECT json_extract(payload, '$.anonymous') AS count FROM board_objects WHERE board_id = ? AND id = '${roundsRow}'`,
    countRound: `INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, '${roundsRow}', ?, 0, 1)
      ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`,
    notesByAuthor: `SELECT id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id = ? AND status = 'pending' ORDER BY ordinal`,
    pendingByAuthor: `SELECT ordinal, user_id, id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id = ? AND status = 'pending' ORDER BY ordinal`,
    pending: `SELECT ordinal, user_id, id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND status = 'pending' ORDER BY ordinal`,
    outlines: `SELECT substr(text, 1, ${measuredLength}) AS text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id <> ? AND status = 'pending'`,
    counts: `SELECT count(*) FILTER (WHERE status <> 'discarded') AS total,
      count(*) FILTER (WHERE user_id = $user AND status = 'pending') AS own, count(*) FILTER (WHERE user_id = $user) AS rows,
      coalesce(sum(length(CAST(text AS BLOB))) FILTER (WHERE user_id = $user AND status = 'pending'), 0) AS stored
      FROM private_workshop_notes WHERE round_id = $round`,
    note: 'SELECT ordinal, status, text FROM private_workshop_notes WHERE round_id = ? AND user_id = ? AND id = ?',
    insertNote: `INSERT INTO private_workshop_notes (round_id, user_id, id, status, text, x, y)
      VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
    updateNote: 'UPDATE private_workshop_notes SET text = ?, x = ?, y = ? WHERE ordinal = ?',
    deleteNote: `UPDATE private_workshop_notes SET status = 'discarded', text = NULL, x = NULL, y = NULL
      WHERE ordinal = ? AND status = 'pending'`,
    publishNote: "UPDATE private_workshop_notes SET status = 'published', text = NULL WHERE ordinal = ?",
    publishedOrigins: `SELECT x, y, count(*) AS count FROM private_workshop_notes
      WHERE round_id = ? AND status = 'published' GROUP BY x, y`,
    discardMember: `UPDATE private_workshop_notes SET status = 'discarded', text = NULL, x = NULL, y = NULL
      WHERE round_id = (SELECT id FROM private_workshop_rounds WHERE board_id = ?) AND user_id = ? AND status = 'pending'`,
    discardBoardNotesByMember: `UPDATE private_workshop_notes SET status = 'discarded', text = NULL, x = NULL, y = NULL
      WHERE user_id = ? AND status = 'pending' AND round_id IN (
        SELECT id FROM private_workshop_rounds WHERE board_id IN (SELECT value FROM json_each(?))
      )`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const rateLimit = createMutationRate({ db, limit: mutationLimit, window: mutationWindow, maxUsers: maxTrackedUsers,
    message: 'Trop d’actions dans l’atelier privé. Réessayez dans un instant.' });

  /** Manches sans auteurs commencées sur ce tableau : une page coupée pendant l’une d’elles l’apprend à son retour. */
  const anonymousRounds = boardId => statement.passed.get(boardId)?.count ?? 0;

  function permissions(board, round, userId) {
    const editor = canEdit(board.role);
    const contributor = editor && Boolean(round);
    const moderator = contributor && canFacilitate(board, userId);
    return {
      canStart: !round && canFacilitate(board, userId), canSubmit: contributor, canConfigure: moderator,
      canRevealOwn: moderator || (contributor && Boolean(round.allow_self_reveal)),
      canClose: moderator || (contributor && Boolean(round.allow_others_to_close)),
    };
  }

  const pack = (text, { style, object }) => object ? packPrivateObject(text, object) : packPrivateNote(text, style ?? defaultPrivateNoteStyle);
  const requireTools = (board, userId, object) => {
    if (!privateObjectTools(object, isIcon).every(tool => canUseTool(board.id, userId, tool))) throw workshopToolRestriction();
  };

  // Une place et une taille, rien d’autre : ni texte, ni couleur, ni forme, ni identifiant.
  // Le tri par position efface l’ordre d’arrivée, qui regrouperait les notes d’une même personne.
  function outlines(roundId, userId) {
    return statement.outlines.all(roundId, userId).map(({ text, x, y }) => {
      const { w, h } = coarseSize(privateSize(text), placeStep);
      // Un trait n’a pas d’épaisseur : son contour reste visible, et ne se distingue pas d’un petit objet.
      return { ...coarse({ x, y }), w: Math.max(w, 2 * placeStep), h: Math.max(h, 2 * placeStep) };
    }).sort((a, b) => a.y - b.y || a.x - b.x || a.w - b.w || a.h - b.h);
  }

  function state(board, userId) {
    const round = statement.round.get(board.id);
    const allowed = permissions(board, round, userId);
    return {
      round: round ? {
        id: round.id, initiatorId: round.initiator_id, anonymous: Boolean(round.anonymous),
        allowOthersToClose: Boolean(round.allow_others_to_close), allowSelfReveal: Boolean(round.allow_self_reveal),
        startedAt: round.started_at,
      } : null,
      notes: allowed.canSubmit ? statement.notesByAuthor.all(round.id, userId).map(note => {
        const { text, style, object } = unpackPrivateObject(note.text);
        return { ...note, text, ...(style !== defaultPrivateNoteStyle && { style }), ...(object && { object }) };
      }) : [],
      outlines: round ? outlines(round.id, userId) : [],
      permissions: allowed,
      // Une page récente sait ainsi que ce serveur garde aussi textes, formes et traits.
      objects: true,
      // Et images et tableaux, dont le contenu se lit à part.
      contents: true,
      // Nombre d’objets qu’un même envoi peut porter.
      batch: batchNoteLimit,
    };
  }

  const limitReached = () => new RequestError(409, 'private_workshop_limit', 'La limite de contributions de ce tour est atteinte.');
  /** `counts` : comptes déjà relevés par la série en cours, tenus à jour note après note au lieu d’être relus. */
  function requireRoom(round, userId, added, counts) {
    if (counts.stored === undefined) Object.assign(counts, statement.counts.get({ user: userId, round: round.id }));
    if (counts.stored + added > authorStoredLimit) throw limitReached();
    return counts;
  }

  function saveNote(board, round, userId, input, counts = {}) {
    const previous = statement.note.get(round.id, userId, input.noteId);
    if (previous) {
      if (previous.status !== 'pending') throw new RequestError(409, 'private_note_closed', 'Ce post-it privé a déjà été traité.');
      const saved = unpackPrivateObject(previous.text);
      // Une page plus ancienne prend un objet pour un post-it : elle en change le texte et la place, pas la nature.
      const next = saved.object ? { object: input.object ?? saved.object } : input.object ? input : { style: input.style ?? saved.style };
      if (isHeldType(next.object?.type) || isHeldType(saved.object?.type)) {
        if (next.object?.type !== saved.object?.type) throw invalid('Un objet privé garde sa nature.');
        const { content } = saved.object;
        const kept = held.keep(round, userId, input.noteId, next.object, saved.object);
        // Une autre image demande l’outil, comme une image neuve ; écrire dans son tableau, non.
        if (kept.content !== content && kept.type === 'image') requireTools(board, userId, next.object);
        next.object = kept;
      } else if (next.object && (next.object.type !== saved.object?.type || drawnAgain(saved.object, next.object))) requireTools(board, userId, next.object);
      // Une page plus ancienne n’en connaît pas le contenu : son texte ne le remplace pas.
      const written = pack(isHeldType(next.object?.type) ? '' : input.text, next);
      const added = Buffer.byteLength(written) - Buffer.byteLength(previous.text);
      if (added > 0) requireRoom(round, userId, added, counts);
      statement.updateNote.run(written, input.x, input.y, previous.ordinal);
      if (counts.stored !== undefined) counts.stored += added;
      return;
    }
    const holds = isHeldType(input.object?.type);
    // Sans son contenu, l’objet n’a rien à montrer ni à révéler.
    if (!holds || input.object.content === undefined) requireTools(board, userId, input.object);
    const { own, total, rows } = requireRoom(round, userId, 0, counts);
    if (own >= authorNoteLimit || total >= noteLimit || rows >= authorRowLimit) throw limitReached();
    const written = pack(input.text, holds ? { object: held.keep(round, userId, input.noteId, input.object) } : input);
    const added = Buffer.byteLength(written);
    requireRoom(round, userId, added, counts);
    statement.insertNote.run(round.id, userId, input.noteId, written, input.x, input.y);
    counts.own += 1; counts.total += 1; counts.rows += 1; counts.stored += added;
  }

  function deleteNote(round, userId, noteId) {
    const existing = statement.note.get(round.id, userId, noteId);
    if (!existing) throw new RequestError(404, 'private_note_not_found', 'Post-it privé introuvable.');
    if (existing.status === 'published') throw new RequestError(409, 'private_note_closed', 'Ce post-it est déjà sur le tableau.');
    statement.deleteNote.run(existing.ordinal);
  }

  /**
   * `part` : ne garde que le début de l’ordre de publication, le reste attend la part suivante. `laid` : places des objets des parts déjà
   * publiées, qui ne décalent pas un post-it, comme dans une révélation d’un bloc.
   */
  function revealNotes(board, round, rows, time, laid = new Map(), part = undefined) {
    if (!rows.length) return [];
    const originOf = round.anonymous ? coarse : ({ x, y }) => ({ x, y });
    const originKey = ({ x, y }) => `${x},${y}`;
    const occupied = new Map();
    for (const { count, ...origin } of statement.publishedOrigins.all(round.id)) {
      const key = originKey(originOf(origin));
      occupied.set(key, (occupied.get(key) ?? 0) + count);
    }
    for (const [key, count] of laid) occupied.set(key, (occupied.get(key) ?? 0) - count);
    const notes = [];
    rows = rows.map(row => {
      const { text, style, object } = unpackPrivateObject(row.text);
      return { ...row, ...originOf(row), text: text.trim(), style: round.anonymous ? { ...style, ...coarseSize(style, placeStep) } : style, object: object && round.anonymous ? coarseObject(object, placeStep) : object };
    });
    // Sans auteurs, l’ordre de publication ne redit pas l’ordre d’écriture : il suit la place montrée, puis le hasard.
    // À la même place, le plus grand passe dessous : un texte reste lisible sur sa forme.
    const area = ({ object, style: { w, h } }) => object ? object.w * object.h : w * h;
    if (round.anonymous) rows = rows.map(row => ({ row, tie: randomInt(2 ** 32) })).sort((a, b) => a.row.y - b.row.y || a.row.x - b.row.x || area(b.row) - area(a.row) || a.tie - b.tie).map(({ row }) => row);
    if (part) rows = part(rows);
    for (const row of rows) {
      if (row.object) {
        // Un texte resté vide ne se verrait pas : il ne rejoint pas le tableau.
        if (row.object.type === 'text' && !row.text) { statement.deleteNote.run(row.ordinal); continue; }
        const { content, ...object } = row.object;
        const kept = content === undefined ? {} : held.read(round, row.user_id, row.id);
        if (!kept) { statement.deleteNote.run(row.ordinal); continue; }
        notes.push({ userId: row.user_id, object: boardObjectInput({ ...kept, ...object, id: randomUUID(), x: row.x, y: row.y, ...(row.text && !isHeldType(object.type) && { text: row.text }) }) });
        statement.publishNote.run(row.ordinal);
        laid.set(originKey(row), (laid.get(originKey(row)) ?? 0) + 1);
        continue;
      }
      const key = originKey(row);
      const previous = occupied.get(key) ?? 0;
      occupied.set(key, previous + 1);
      const { text, style: { w, h, color, round: circle } } = row;
      const stepX = w + gridGap;
      const stepY = h + gridGap;
      const x = row.x + (row.x > coordinateLimit - (gridColumns - 1) * stepX ? -1 : 1) * (previous % gridColumns) * stepX;
      const y = row.y + (row.y > coordinateLimit - Math.ceil(noteLimit / gridColumns) * stepY ? -1 : 1) * Math.floor(previous / gridColumns) * stepY;
      const object = boardObjectInput({
        id: randomUUID(), type: 'sticky', text, x, y, w, h, color, ...(circle && { shape: 'ellipse' }),
      });
      notes.push({ userId: row.user_id, object });
      statement.publishNote.run(row.ordinal);
    }
    if (!notes.length) return [];
    return publish(board, notes, Boolean(round.anonymous), time);
  }

  function rowsToReveal(board, round, userId, { action }) {
    const allowed = permissions(board, round, userId);
    if (!(action === 'close' ? allowed.canClose : allowed.canRevealOwn)) throw forbidden();
    return action === 'close' ? statement.pending.all(round.id) : statement.pendingByAuthor.all(round.id, userId);
  }

  function apply(board, round, userId, input, laid) {
    const allowed = permissions(board, round, userId);
    const time = new Date().toISOString();
    if (input.action === 'start') {
      requireStart(board, userId, round);
      held.sweep(board.id);
      statement.start.run(randomUUID(), board.id, userId, Number(input.anonymous), Number(input.allowOthersToClose),
        Number(input.allowSelfReveal), time);
      if (input.anonymous) statement.countRound.run(board.id, JSON.stringify({ anonymous: anonymousRounds(board.id) + 1 }));
      return { notify: 'all', commits: [] };
    }
    if (round?.id !== input.roundId) throw roundChanged();

    switch (input.action) {
      case 'settings':
        if (!allowed.canConfigure) throw forbidden();
        statement.configure.run(Number(input.allowSelfReveal), round.id);
        return { notify: 'all', commits: [] };
      case 'save-note':
        saveNote(board, round, userId, input);
        return { notify: 'author', commits: [] };
      // Dans la même transaction : toutes entrent, ou aucune.
      case 'save-notes': {
        const counts = {};
        for (const note of input.notes) saveNote(board, round, userId, note, counts);
        return { notify: 'author', commits: [] };
      }
      case 'delete-note':
        deleteNote(round, userId, input.noteId);
        return { notify: 'author', commits: [] };
      case 'reveal-own':
        return { notify: 'author', commits: revealNotes(board, round, rowsToReveal(board, round, userId, input), time, laid) };
      case 'close': {
        const commits = revealNotes(board, round, rowsToReveal(board, round, userId, input), time, laid);
        statement.close.run(board.id);
        return { notify: 'all', commits };
      }
      default:
        throw invalid('Action d’atelier privé inconnue.');
    }
  }

  function requireStart(board, userId, round) {
    if (!canFacilitate(board, userId)) throw new RequestError(403, 'forbidden', 'Seules les personnes qui animent le tableau lancent le mode privé.');
    if (round) throw new RequestError(409, 'private_round_active', 'Un tour privé est déjà en cours.');
    if (votingOpen(board.id)) throw new RequestError(409, 'private_voting_open', 'Terminez le vote avant de lancer le mode privé.');
  }

  /** Une page restée ouverte sous un autre compte enverrait un texte privé au nom de la personne connectée depuis. */
  function requireOwnPage(boardId, userId, allowed, principal) {
    const board = requireBoard(boardId, userId, allowed, principal);
    const pins = principal?.accountPins ?? [];
    if (pins.length && (pins.length !== 1 || pins[0] !== userId)) {
      throw new RequestError(403, 'private_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour continuer.');
    }
    return board;
  }

  return {
    isActive: (boardId) => Boolean(statement.hasRound.get(boardId)),
    anonymousRounds,
    read(boardId, userId, principal) {
      return transaction(() => state(requireOwnPage(boardId, userId, undefined, principal), userId), 'DEFERRED');
    },
    /** Contenu d’une image ou d’un tableau privé, pour son seul auteur. Une note d’une autre personne répond comme une note absente. */
    readContent(boardId, userId, noteId, principal) {
      return transaction(() => {
        const board = requireOwnPage(boardId, userId, undefined, principal);
        const round = statement.round.get(board.id);
        const note = permissions(board, round, userId).canSubmit && statement.note.get(round.id, userId, noteId);
        const content = note?.status === 'pending' && unpackPrivateObject(note.text).object?.content;
        const object = content && held.read(round, userId, noteId);
        if (!object) throw new RequestError(404, 'private_note_not_found', 'Post-it privé introuvable.');
        return { content, object };
      }, 'DEFERRED');
    },
    checkStart(boardId, userId, principal) {
      return transaction(() => {
        const board = requireOwnPage(boardId, userId, canEdit, principal);
        rateLimit(userId, false);
        requireStart(board, userId, statement.hasRound.get(boardId));
      }, 'DEFERRED');
    },
    /** Dans le fil principal, comme les autres gestes de la manche : chaque poste compterait pour lui. */
    countReveal: userId => rateLimit(userId),
    /**
     * Publie la première part d’une révélation lourde ou nombreuse, la manche restant ouverte ; `null` quand `change` peut publier le reste d’un bloc.
     * Chaque part est complète : interrompue, la révélation se reprend en la redemandant. La demande compte une fois,
     * par `countReveal` ; ses parts et sa fin ne comptent plus, sinon une révélation commencée s’arrêterait en route.
     */
    revealPart(boardId, userId, input, principal, laid) {
      let placed; // Copie : `laid` ne change pas, la part rend le sien une fois enregistrée.
      const done = transaction(() => {
        placed = new Map(laid);
        const board = requireOwnPage(boardId, userId, canEdit, principal);
        const round = statement.round.get(boardId);
        if (round?.id !== input.roundId) throw roundChanged();
        const rows = rowsToReveal(board, round, userId, input);
        const heldBytes = held.weights(round);
        const weights = new Map(rows.map(row => [row.ordinal, Buffer.byteLength(row.text) + heldBytes(row)]));
        if (weights.values().reduce((total, bytes) => total + bytes, 0) <= revealPartBytes && rows.length <= revealPartNotes) return null;
        let published;
        const commits = revealNotes(board, round, rows, new Date().toISOString(), placed, ordered => {
          let bytes = 0;
          const end = ordered.findIndex(({ ordinal }) => (bytes += weights.get(ordinal)) > revealPartBytes);
          return published = ordered.slice(0, Math.min(revealPartNotes, end < 0 ? ordered.length : Math.max(1, end)));
        });
        return { commits, authors: new Set(published.map(row => row.user_id)) };
      });
      return done && { ...done, laid: placed };
    },
    change(boardId, userId, input, principal, laid) {
      return transaction(() => {
        const board = requireOwnPage(boardId, userId, canEdit, principal);
        if (!laid) rateLimit(userId);
        const result = apply(board, statement.round.get(boardId), userId, input, laid && new Map(laid));
        return { ...result, state: state(board, userId) };
      });
    },
    discardMember: (boardId, userId) => statement.discardMember.run(boardId, userId),
    discardBoardNotesByMember: (userId, boards) => statement.discardBoardNotesByMember.run(userId, boards),
    discardRound: (boardId) => statement.close.run(boardId),
  };
}

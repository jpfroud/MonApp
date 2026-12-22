import { randomInt, randomUUID } from 'node:crypto';
import { createMutationRate } from './mutation-rate.mjs';
import { defaultPrivateNoteStyle, packPrivateNote, privateNoteStyleInput, privateNoteText, unpackPrivateNote } from './private-note-style.mjs';
import { boardObjectInput, coordinate, identifier, invalid, RequestError, requiredText } from './validation.mjs';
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

export const anonymousWorkshopIdentity = { userId: 'private-workshop', authorName: 'Participant anonyme' };

const noteLimit = 200;
const authorNoteLimit = 20;
// Une note retirée garde sa ligne, vidée, pour que son identifiant ne resserve pas : ce plafond borne la table.
const authorRowLimit = 200;
const noteTextLimit = 1000;
const mutationWindow = 10_000;
const mutationLimit = 30;
const maxTrackedUsers = 8192;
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
    case 'save-note': {
      const style = input.style === undefined ? undefined : privateNoteStyleInput(input.style);
      const text = typeof input.text === 'string' ? privateNoteText(input.text) : input.text;
      return {
        action, roundId: identifier(input.roundId), noteId: identifier(input.noteId),
        // Un post-it posé sur le canevas peut attendre son texte ; l’ancien formulaire, sans style, exige toujours le sien.
        text: style && typeof text === 'string' && text.length <= noteTextLimit ? text : requiredText(text, 'La note privée', noteTextLimit),
        x: coordinate(input.x), y: coordinate(input.y), ...(style && { style }),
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

export function createPrivateWorkshop(db, { canEdit, requireBoard, transaction, publish, votingOpen, canFacilitate, canWriteNotes }) {
  const statement = Object.fromEntries(Object.entries({
    hasRound: 'SELECT 1 FROM private_workshop_rounds WHERE board_id = ?',
    round: 'SELECT * FROM private_workshop_rounds WHERE board_id = ?',
    start: 'INSERT INTO private_workshop_rounds VALUES (?, ?, ?, ?, ?, ?, ?)',
    configure: 'UPDATE private_workshop_rounds SET allow_self_reveal = ? WHERE id = ?',
    close: 'DELETE FROM private_workshop_rounds WHERE board_id = ?',
    notesByAuthor: `SELECT id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id = ? AND status = 'pending' ORDER BY ordinal`,
    pendingByAuthor: `SELECT ordinal, user_id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id = ? AND status = 'pending' ORDER BY ordinal`,
    pending: `SELECT ordinal, user_id, text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND status = 'pending' ORDER BY ordinal`,
    outlines: `SELECT text, x, y FROM private_workshop_notes
      WHERE round_id = ? AND user_id <> ? AND status = 'pending'`,
    counts: `SELECT count(*) FILTER (WHERE status <> 'discarded') AS total,
      count(*) FILTER (WHERE user_id = $user AND status = 'pending') AS own, count(*) FILTER (WHERE user_id = $user) AS rows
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

  const rateLimit = createMutationRate({ limit: mutationLimit, window: mutationWindow, maxUsers: maxTrackedUsers,
    message: 'Trop d’actions dans l’atelier privé. Réessaie dans un instant.' });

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

  // Une place et une taille, rien d’autre : ni texte, ni couleur, ni forme, ni identifiant.
  // Le tri par position efface l’ordre d’arrivée, qui regrouperait les notes d’une même personne.
  function outlines(roundId, userId) {
    return statement.outlines.all(roundId, userId).map(({ text, x, y }) => {
      const { w, h } = unpackPrivateNote(text).style;
      return { ...coarse({ x, y }), w, h };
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
        const { text, style } = unpackPrivateNote(note.text);
        return { ...note, text, ...(style !== defaultPrivateNoteStyle && { style }) };
      }) : [],
      outlines: round ? outlines(round.id, userId) : [],
      permissions: allowed,
    };
  }

  function saveNote(board, round, userId, input) {
    const previous = statement.note.get(round.id, userId, input.noteId);
    if (previous) {
      if (previous.status !== 'pending') throw new RequestError(409, 'private_note_closed', 'Cette note privée a déjà été traitée.');
      const style = input.style ?? unpackPrivateNote(previous.text).style;
      statement.updateNote.run(packPrivateNote(input.text, style), input.x, input.y, previous.ordinal);
      return;
    }
    if (!canWriteNotes(board.id, userId)) throw workshopToolRestriction();
    const { own, total, rows } = statement.counts.get({ user: userId, round: round.id });
    if (own >= authorNoteLimit || total >= noteLimit || rows >= authorRowLimit) {
      throw new RequestError(409, 'private_workshop_limit', 'La limite de contributions de ce tour est atteinte.');
    }
    statement.insertNote.run(round.id, userId, input.noteId, packPrivateNote(input.text, input.style ?? defaultPrivateNoteStyle), input.x, input.y);
  }

  function deleteNote(round, userId, noteId) {
    const existing = statement.note.get(round.id, userId, noteId);
    if (!existing) throw new RequestError(404, 'private_note_not_found', 'Note privée introuvable.');
    if (existing.status === 'published') throw new RequestError(409, 'private_note_closed', 'Cette note est déjà sur le tableau.');
    statement.deleteNote.run(existing.ordinal);
  }

  function revealNotes(board, round, rows, time) {
    if (!rows.length) return [];
    const originOf = round.anonymous ? coarse : ({ x, y }) => ({ x, y });
    const originKey = ({ x, y }) => `${x},${y}`;
    const occupied = new Map();
    for (const { count, ...origin } of statement.publishedOrigins.all(round.id)) {
      const key = originKey(originOf(origin));
      occupied.set(key, (occupied.get(key) ?? 0) + count);
    }
    const notes = [];
    rows = rows.map(row => ({ ...row, ...originOf(row) }));
    // Sans auteurs, l’ordre de publication ne redit pas l’ordre d’écriture : il suit la place montrée, puis le hasard.
    if (round.anonymous) rows = rows.map(row => ({ row, tie: randomInt(2 ** 32) })).sort((a, b) => a.row.y - b.row.y || a.row.x - b.row.x || a.tie - b.tie).map(({ row }) => row);
    for (const row of rows) {
      const key = originKey(row);
      const previous = occupied.get(key) ?? 0;
      occupied.set(key, previous + 1);
      const { text, style: { w, h, color, round: circle } } = unpackPrivateNote(row.text);
      const stepX = w + gridGap;
      const stepY = h + gridGap;
      const x = row.x + (row.x > coordinateLimit - (gridColumns - 1) * stepX ? -1 : 1) * (previous % gridColumns) * stepX;
      const y = row.y + (row.y > coordinateLimit - Math.ceil(noteLimit / gridColumns) * stepY ? -1 : 1) * Math.floor(previous / gridColumns) * stepY;
      const object = boardObjectInput({
        id: randomUUID(), type: 'sticky', text: text.trim(), x, y, w, h, color, ...(circle && { shape: 'ellipse' }),
      });
      notes.push({ userId: row.user_id, object });
      statement.publishNote.run(row.ordinal);
    }
    return publish(board, notes, Boolean(round.anonymous), time);
  }

  function apply(board, round, userId, input) {
    const allowed = permissions(board, round, userId);
    const time = new Date().toISOString();
    if (input.action === 'start') {
      requireStart(board, userId, round);
      statement.start.run(randomUUID(), board.id, userId, Number(input.anonymous), Number(input.allowOthersToClose),
        Number(input.allowSelfReveal), time);
      return { notify: 'all', commits: [] };
    }
    if (round?.id !== input.roundId) throw new RequestError(409, 'private_round_changed', 'Ce tour privé a changé ou est terminé.');

    switch (input.action) {
      case 'settings':
        if (!allowed.canConfigure) throw forbidden();
        statement.configure.run(Number(input.allowSelfReveal), round.id);
        return { notify: 'all', commits: [] };
      case 'save-note':
        saveNote(board, round, userId, input);
        return { notify: 'author', commits: [] };
      case 'delete-note':
        deleteNote(round, userId, input.noteId);
        return { notify: 'author', commits: [] };
      case 'reveal-own':
        if (!allowed.canRevealOwn) throw forbidden();
        return { notify: 'author', commits: revealNotes(board, round, statement.pendingByAuthor.all(round.id, userId), time) };
      case 'close': {
        if (!allowed.canClose) throw forbidden();
        const commits = revealNotes(board, round, statement.pending.all(round.id), time);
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
    read(boardId, userId, principal) {
      return transaction(() => state(requireOwnPage(boardId, userId, undefined, principal), userId), 'DEFERRED');
    },
    checkStart(boardId, userId, principal) {
      return transaction(() => {
        const board = requireOwnPage(boardId, userId, canEdit, principal);
        rateLimit(userId, false);
        requireStart(board, userId, statement.hasRound.get(boardId));
      }, 'DEFERRED');
    },
    change(boardId, userId, input, principal) {
      return transaction(() => {
        const board = requireOwnPage(boardId, userId, canEdit, principal);
        rateLimit(userId);
        const result = apply(board, statement.round.get(boardId), userId, input);
        return { ...result, state: state(board, userId) };
      });
    },
    discardMember: (boardId, userId) => statement.discardMember.run(boardId, userId),
    discardBoardNotesByMember: (userId, boards) => statement.discardBoardNotesByMember.run(userId, boards),
    discardRound: (boardId) => statement.close.run(boardId),
  };
}

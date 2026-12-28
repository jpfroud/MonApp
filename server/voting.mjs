import { createHash } from 'node:crypto';
import { openingHash, plainText, uuid } from './activities.mjs';
import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';
import { acceptsVote, cutText, votableKind, votableKinds, votesPerPersonLimit, voteText, votingNameLimit, votingSelectionLimit } from './voting-objects.mjs';
import { phrase } from './phrase.mjs';

/**
 * Votes sur les objets d’un tableau (docs/adr/0003-votes-sur-les-objets.md).
 *
 * Une session est une ligne `board_activities` de type `text` avec `settings.voting`. Un bulletin est la liste des
 * objets choisis, séparés par des espaces : l’image précédente le lit comme une réponse libre.
 *
 * Anonymat : pendant le vote, un bulletin n’est rendu qu’à son auteur et seul le nombre de votants est public.
 * La clôture ne garde que des totaux, puis efface tous les bulletins. À un ou deux votants, ces totaux peuvent désigner
 * un choix : l’interface prévient avant de voter et avant de terminer.
 */
/** Pour les membres, et autant pour les visiteurs : un lien qui circule ne ferme pas le vote aux membres. */
const voterLimit = 2000;
const resultEntryLimit = 100;
const historyLimit = 50;
const labelLimit = 500;
/** Valeur enregistrée, traduite par la page. */
const concealed = 'Contenu masqué';
const conflict = (code, message) => new RequestError(409, code, message);
const changedVote = () => conflict('voting_changed', 'Ce vote a changé. Vérifiez son état avant de réessayer.');
const canModerate = role => role === 'owner' || role === 'editor';

function exact(input, ...fields) {
  const record = requireRecord(input);
  if (Object.keys(record).length !== fields.length || fields.some(field => !Object.hasOwn(record, field))) throw invalid('Données de vote invalides.');
  return record;
}

function sessionId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid('Identifiant de vote invalide.');
  return value.toLowerCase();
}

function objectList(value, limit) {
  if (!Array.isArray(value) || value.length > limit) throw invalid('Liste d’objets invalide.');
  return Array.from(value, identifier);
}

export function votingAction(input) {
  const { action } = requireRecord(input);
  switch (action) {
    case 'start': {
      const { id, name, votes, closers, kinds, objectIds } = exact(input, 'action', 'id', 'name', 'votes', 'closers', 'kinds', 'objectIds');
      if (!Number.isSafeInteger(votes) || votes < 1 || votes > votesPerPersonLimit) {
        throw invalid(phrase('Donnez de 1 à {max} votes par personne.', { max: votesPerPersonLimit }));
      }
      if (closers !== 'owner' && closers !== 'editors') throw invalid('Choisissez qui peut terminer le vote.');
      if (!Array.isArray(kinds) || kinds.some(kind => !votableKinds.includes(kind)) || new Set(kinds).size !== kinds.length) {
        throw invalid('Types d’objets invalides.');
      }
      const selection = objectIds === null ? null : [...new Set(objectList(objectIds, votingSelectionLimit))].sort();
      if (selection ? !selection.length : !kinds.length) throw invalid('Choisissez au moins un type d’objet ou un objet.');
      return { action, id: sessionId(id), name: plainText(name, votingNameLimit, 'Le nom du vote'),
        settings: { voting: { votes, closers, kinds: selection ? [] : votableKinds.filter(kind => kinds.includes(kind)), objectIds: selection } } };
    }
    case 'vote': {
      const { id, expectedVersion, votes } = exact(input, 'action', 'id', 'expectedVersion', 'votes');
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw invalid('Version de bulletin invalide.');
      // L’ordre des choix n’a pas à être connu du serveur.
      return { action, id: sessionId(id), expectedVersion, votes: objectList(votes, votesPerPersonLimit).sort() };
    }
    case 'close':
    case 'delete':
      return { action, id: sessionId(exact(input, 'action', 'id').id) };
    default:
      throw invalid('Action de vote inconnue.');
  }
}

export function votingSessionId(value) { return sessionId(value); }

/** Identité d’un visiteur propre à une session de vote : la base ne la rapproche ni de ses notes, ni d’un autre vote sans refaire ce calcul. */
function visitorVoter(id, sessionHash) {
  const digest = createHash('sha256').update(JSON.stringify(['voting', id, sessionHash])).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;
}

export function createVoting(db, { requireBoard, canFacilitate, transaction, authorizeVisitor, authorizeVisitorReader, curtain = () => null, covers = () => [], privateRoundActive, recordDeletion = () => {} }) {
  const columns = 'id, prompt, settings, opened_at, closed_at, results';
  const voting = "AND json_type(settings, '$.voting') = 'object'";
  const newest = db.prepare(`SELECT ${columns} FROM board_activities WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1`);
  const byId = db.prepare(`SELECT ${columns} FROM board_activities WHERE board_id = ? AND id = ? ${voting}`);
  const closedSessions = `FROM board_activities WHERE board_id = ? AND closed_at IS NOT NULL ${voting}`;
  const lastClosed = db.prepare(`SELECT id, prompt AS name, closed_at AS closedAt ${closedSessions} ORDER BY ordinal DESC LIMIT 1`);
  const history = db.prepare(`SELECT id, prompt AS name, opened_at AS openedAt, closed_at AS closedAt,
    CASE WHEN json_type(results, '$.voteCount') = 'integer' OR json_type(results, '$.withheld') = 'true' THEN json_extract(results, '$.responseCount') END AS voters,
    json_extract(results, '$.voteCount') AS voteCount ${closedSessions} ORDER BY ordinal DESC LIMIT ?`);
  const recentClosed = db.prepare(`SELECT ${columns} ${closedSessions} ORDER BY ordinal DESC LIMIT ?`);
  const known = db.prepare('SELECT 1 FROM board_activities WHERE board_id = ? AND id = ?');
  const discarded = db.prepare('SELECT opening_hash FROM discarded_board_activities WHERE board_id = ? AND id = ?');
  const rememberDiscarded = db.prepare('INSERT INTO discarded_board_activities (board_id, id, opening_hash) VALUES (?, ?, ?)');
  const open = db.prepare("INSERT INTO board_activities (board_id, id, kind, prompt, settings, opened_at) VALUES (?, ?, 'text', ?, ?, ?)");
  const close = db.prepare('UPDATE board_activities SET closed_at = ?, results = ? WHERE board_id = ? AND id = ? AND closed_at IS NULL');
  const rewrite = db.prepare('UPDATE board_activities SET results = ? WHERE board_id = ? AND id = ? AND closed_at IS NOT NULL');
  const everyClosed = db.prepare(`SELECT id, results ${closedSessions}`);
  const closedNaming = db.prepare(`SELECT id, results ${closedSessions} AND instr(results, ?) > 0`);
  const remove = db.prepare('DELETE FROM board_activities WHERE board_id = ? AND id = ?');
  // Chaque relecture vérifie les objets d’un bulletin : le contenu d’une image n’a pas à être chargé pour cela.
  const objectById = db.prepare("SELECT id, json_extract(payload, '$.type') AS type FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0");
  const payloadById = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');

  function ballots(table, voter) {
    return {
      own: db.prepare(`SELECT version, value FROM ${table} WHERE board_id = ? AND activity_id = ? AND ${voter} = ?`),
      write: db.prepare(`INSERT INTO ${table} (board_id, activity_id, ${voter}, version, value) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(board_id, activity_id, ${voter}) DO UPDATE SET version = excluded.version, value = excluded.value`),
      all: db.prepare(`SELECT ordinal, value FROM ${table} WHERE board_id = ? AND activity_id = ?`),
      // Un bulletin vidé garde sa version, mais ne compte pas comme un votant.
      count: db.prepare(`SELECT count(*) AS total, count(*) FILTER (WHERE value <> '""') AS voters FROM ${table} WHERE board_id = ? AND activity_id = ?`),
      dropEmpty: db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND activity_id = ? AND value = '""'`),
      drop: db.prepare(`DELETE FROM ${table} WHERE ordinal = ?`),
      // Une session close par l’image précédente garde ses bulletins : ils partent au premier geste d’animation.
      forget: db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND activity_id IN (SELECT id ${closedSessions})`),
    };
  }
  const members = ballots('board_activity_responses', 'user_id');
  const visitors = ballots('board_activity_guest_responses', 'participant_id');

  const scopeOf = row => JSON.parse(row.settings).voting;
  const active = boardId => {
    const row = newest.get(boardId);
    return row?.closed_at === null && scopeOf(row) ? row : null;
  };

  /** Objets encore votables parmi ceux d’un bulletin ; un objet supprimé rend sa voix. */
  function createReader(boardId, scope) {
    const objects = new Map();
    function read(id) {
      if (!objects.has(id)) {
        const object = objectById.get(boardId, id);
        objects.set(id, object && acceptsVote(scope, object) ? object : null);
      }
      return objects.get(id);
    }
    return { read, votes: value => {
      const ballot = JSON.parse(value);
      return typeof ballot === 'string' ? ballot.split(' ').filter(id => id && read(id)).slice(0, scope.votes) : [];
    } };
  }

  /**
   * Bulletins déposés, même si leurs objets ont disparu depuis : un nombre qui baisserait à la suppression d’un objet dirait qui l’avait choisi.
   * Le dépouillement peut donc en retenir moins.
   */
  const countVoters = (boardId, id) => members.count.get(boardId, id).voters + visitors.count.get(boardId, id).voters;

  function activeState(boardId, voter, table) {
    const row = active(boardId);
    if (!row) return null;
    const scope = scopeOf(row);
    const ballot = table.own.get(boardId, row.id, voter(row.id));
    const votes = ballot ? createReader(boardId, scope).votes(ballot.value) : [];
    const spent = ballot ? JSON.parse(ballot.value).split(' ').filter(Boolean).length : 0;
    return { id: row.id, name: row.prompt, ...scope, openedAt: row.opened_at, voters: countVoters(boardId, row.id),
      // `spent` : voix de ce bulletin tel que `remaining` le compte, quand un objet supprimé en a rendu.
      mine: { version: ballot?.version ?? 0, votes, ...(spent !== votes.length && { spent }) } };
  }

  /**
   * Résultat relu ; `null` si l’image précédente a clos la session sans connaître les votes. `withheld` marque une
   * session close quand les totaux de moins de trois votants n’étaient pas gardés : il n’en reste que leur nombre.
   */
  function readResults(row) {
    const results = JSON.parse(row.results);
    return results.withheld || Number.isSafeInteger(results.voteCount) ? results : null;
  }

  /**
   * Personnes présentes à qui il reste des votes, en nombre seulement. Chaque page relit le vote toutes les deux secondes :
   * ce compte se partage pendant une seconde.
   */
  const remainingCounts = new Map();
  function countRemaining(boardId, present) {
    const row = active(boardId);
    if (!row) {
      remainingCounts.delete(boardId);
      return undefined;
    }
    const time = Date.now();
    const known = remainingCounts.get(boardId);
    if (known?.id === row.id && time - known.at < 1_000) return known.count;
    const scope = scopeOf(row);
    // Voix déposées, objet supprimé compris : sinon, supprimer un objet dirait combien de personnes l’avaient choisi.
    const unfinished = (table, voter) => {
      const ballot = table.own.get(boardId, row.id, voter);
      const votes = ballot && JSON.parse(ballot.value);
      return typeof votes !== 'string' || votes.split(' ').filter(Boolean).length < scope.votes;
    };
    const { users, sessions } = present();
    const count = users.filter(id => unfinished(members, id)).length
      + sessions.filter(hash => unfinished(visitors, visitorVoter(row.id, hash))).length;
    if (remainingCounts.size >= 1_000) remainingCounts.clear();
    remainingCounts.set(boardId, { id: row.id, at: time, count });
    return count;
  }

  function memberState(board, userId) {
    const current = activeState(board.id, () => userId, members);
    const facilitates = canFacilitate(board, userId);
    return { active: current && { ...current, canClose: facilitates || current.closers === 'editors' && canModerate(board.role) },
      canManage: facilitates, last: lastClosed.get(board.id) ?? null };
  }

  function start(boardId, { id, name, settings }) {
    const stored = JSON.stringify(settings);
    const previous = byId.get(boardId, id);
    if (previous && previous.prompt === name && previous.settings === stored) return;
    const retired = discarded.get(boardId, id);
    if (retired?.opening_hash === openingHash('text', name, stored)) return;
    if (retired || known.get(boardId, id)) throw conflict('voting_id_conflict', 'Cet identifiant désigne un autre vote.');
    const current = newest.get(boardId);
    if (current?.closed_at === null) {
      throw scopeOf(current) ? conflict('voting_open', 'Un vote est déjà en cours sur ce tableau.')
        : conflict('activity_open', 'Fermez l’activité ouverte avant de lancer un vote.');
    }
    if (privateRoundActive(boardId)) throw conflict('voting_private_round', 'Terminez le mode privé avant de lancer un vote.');
    const { objectIds } = settings.voting;
    if (objectIds && !objectIds.some(createReader(boardId, settings.voting).read)) {
      throw conflict('voting_selection_empty', 'Les objets choisis ne sont plus votables. Refaites la sélection.');
    }
    open.run(boardId, id, name, stored, Date.now());
  }

  function vote(boardId, voter, { id, expectedVersion, votes }, table) {
    const row = active(boardId);
    if (row?.id !== id) throw conflict('voting_closed', 'Ce vote est terminé.');
    const scope = scopeOf(row);
    if (votes.length > scope.votes) throw conflict('voting_limit', 'Vous avez utilisé tous vos votes.');
    const reader = createReader(boardId, scope);
    for (const objectId of new Set(votes)) {
      if (!reader.read(objectId) && objectById.get(boardId, objectId)) throw invalid('Cet objet ne fait pas partie du vote.');
    }
    const previous = table.own.get(boardId, id, voter);
    const valid = votes.filter(reader.read);
    // Les voix d’un objet supprimé restent dans la place libre : les ôter ici ferait remonter « votent encore », et dirait qui l’avait choisi.
    const written = previous ? JSON.parse(previous.value) : '';
    const lost = typeof written === 'string' ? written.split(' ').filter(objectId => objectId && !reader.read(objectId)) : [];
    const value = JSON.stringify([...valid, ...lost.slice(0, scope.votes - valid.length)].join(' '));
    const version = previous?.version ?? 0;
    if (previous?.value === value && (expectedVersion === version - 1 || expectedVersion === version)) return;
    if (expectedVersion !== version) throw conflict('voting_ballot_changed', 'Vos votes ont changé dans une autre fenêtre.');
    // Un bulletin vide n’est pas une voix : le premier ne s’écrit pas, et ceux des visiteurs s’effacent quand la place manque.
    if (!previous && value === '""') return;
    if (!previous && table.count.get(boardId, id).total >= voterLimit) table.dropEmpty.run(boardId, id);
    if (!previous && table.count.get(boardId, id).total >= voterLimit) {
      throw conflict('voting_voter_limit', 'Ce vote a atteint la limite de 2 000 votants.');
    }
    table.write.run(boardId, id, voter, version + 1, value);
  }

  function finish(boardId, row) {
    const scope = scopeOf(row);
    const reader = createReader(boardId, scope);
    const totals = new Map();
    let responseCount = 0;
    let voteCount = 0;
    const counted = [];
    for (const table of [members, visitors]) {
      for (const { ordinal, value } of table.all.all(boardId, row.id)) {
        const votes = reader.votes(value);
        if (!votes.length) {
          table.drop.run(ordinal);
          continue;
        }
        counted.push([table, ordinal]);
        responseCount++;
        voteCount += votes.length;
        for (const id of votes) {
          const total = totals.get(id) ?? { count: 0, voters: 0 };
          total.count++;
          totals.set(id, total);
        }
        for (const id of new Set(votes)) totals.get(id).voters++;
      }
    }
    // Le texte gardé survit à l’objet : celui d’une étape masquée n’y entre pas, sinon sa suppression le montrerait.
    const hides = curtain(boardId);
    const ranked = [...totals].map(([objectId, { count, voters }]) => {
      const object = JSON.parse(payloadById.get(boardId, objectId).payload);
      return { label: hides?.(objectId) ? concealed : cutText(voteText(object), labelLimit).toWellFormed() || 'Objet sans texte', count, voters, objectId, kind: votableKind(object) };
      // L’égalité se départage par l’identifiant, jamais par l’ordre d’arrivée des bulletins.
    }).sort((left, right) => right.count - left.count || right.voters - left.voters || (left.objectId < right.objectId ? -1 : 1));
    const omitted = Math.max(0, ranked.length - resultEntryLimit);
    close.run(Math.max(Date.now(), row.opened_at), JSON.stringify({ responseCount, voteCount, entries: ranked.slice(0, resultEntryLimit),
      ...(omitted && { omittedEntryCount: omitted }) }), boardId, row.id);
    // Le déclencheur de clôture a comparé les totaux aux bulletins : ils n’ont plus d’usage.
    for (const [table, ordinal] of counted) table.drop.run(ordinal);
  }

  function visitorState(boardId, sessionHash, present) {
    const state = activeState(boardId, id => visitorVoter(id, sessionHash), visitors);
    return state && present ? { ...state, remaining: countRemaining(boardId, () => present(boardId)) } : state;
  }

  function requireVisitorTurn(boardId) {
    if (privateRoundActive(boardId)) throw conflict('visitor_private_workshop', 'La contribution par lien reprend à la fin de l’atelier privé.');
  }

  /**
   * Totaux qu’un visiteur peut lire. Dès qu’une étape est masquée, les objets cachés ou supprimés en sortent, et avec eux tout nombre qui
   * les compterait : la réponse ne dit pas si un contenu masqué a reçu des voix.
   */
  function visibleTotals(boardId, results) {
    const hides = curtain(boardId);
    const entries = results.entries.filter(({ objectId }) => !hides?.(objectId)).map(({ objectId, count, voters, kind }) => ({ objectId, count, voters, kind }));
    return { entries, withheld: Boolean(results.withheld), voters: hides ? null : results.responseCount,
      voteCount: hides ? entries.reduce((total, { count }) => total + count, 0) : results.voteCount ?? null, omitted: hides ? 0 : results.omittedEntryCount ?? 0 };
  }

  /** Votes terminés d’un tableau que ce visiteur peut lire, hors mode privé. */
  const visitedVotes = (visit, read) => transaction(() => {
    const boardId = authorizeVisitorReader(...visit);
    requireVisitorTurn(boardId);
    return read(boardId);
  }, 'DEFERRED');

  /**
   * Un objet caché va être supprimé. Son texte, gardé par les votes terminés, ne doit pas reparaître avec sa disparition : tout ce que les
   * étapes masquées cachent encore le perd, car supprimer une étape découvrirait aussi ce qu’elle porte. Un objet qui reste garde son texte sur le tableau.
   */
  function concealBeforeRemoval(boardId, removedId) {
    const hides = curtain(boardId);
    if (!hides?.(removedId)) return;
    // Seule une étape en découvre d’autres en partant ; sinon, les votes qui nomment cet objet suffisent.
    const step = covers(boardId).some(({ id }) => id === removedId);
    for (const row of step ? everyClosed.all(boardId) : closedNaming.all(boardId, JSON.stringify(removedId))) {
      const results = readResults(row);
      let changed = false;
      for (const entry of results?.entries ?? []) {
        // Déjà supprimé, un objet n’est plus derrière aucune étape : son texte était lisible à ce moment, ou il a déjà été retiré.
        if (entry.label === concealed || !step && entry.objectId !== removedId || !objectById.get(boardId, entry.objectId) || !hides(entry.objectId)) continue;
        entry.label = concealed;
        changed = true;
      }
      if (changed) rewrite.run(JSON.stringify(results), boardId, row.id);
    }
  }

  return {
    concealBeforeRemoval,
    requireVisitorTurn,
    isOpen: boardId => Boolean(active(boardId)),
    /** Ajoute à un état déjà autorisé le nombre de personnes présentes qui votent encore. */
    withRemaining: (boardId, state, present) => state.active
      ? { ...state, active: { ...state.active, remaining: transaction(() => countRemaining(boardId, present), 'DEFERRED') } } : state,
    /** Vrai si l’objet fait partie du vote ouvert et n’en ferait plus partie ainsi modifié : ses voix seraient perdues. */
    leaves(boardId, before, after) {
      const row = active(boardId);
      if (!row) return false;
      const scope = scopeOf(row);
      return acceptsVote(scope, before) && !acceptsVote(scope, after);
    },
    /** Le vote ouvert peut recevoir une voix sur l’un de ces objets. Sans lire les bulletins : la réponse trahirait un choix. */
    covers(boardId, ids) {
      const row = active(boardId);
      return Boolean(row) && ids.some(createReader(boardId, scopeOf(row)).read);
    },
    read(boardId, userId, principal) {
      return transaction(() => memberState(requireBoard(boardId, userId, undefined, principal), userId), 'DEFERRED');
    },
    history(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return { sessions: history.all(boardId, historyLimit) };
      }, 'DEFERRED');
    },
    results(boardId, userId, id, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const row = byId.get(boardId, id);
        if (!row || row.closed_at === null) throw new RequestError(404, 'voting_not_found', 'Résultat de vote introuvable.');
        const results = readResults(row);
        return { session: { id: row.id, name: row.prompt, votes: scopeOf(row).votes, openedAt: row.opened_at, closedAt: row.closed_at,
          voters: results?.responseCount ?? null, voteCount: results?.voteCount ?? null, entries: results?.entries ?? null, omitted: results?.omittedEntryCount ?? 0, withheld: Boolean(results?.withheld) } };
      }, 'DEFERRED');
    },
    /** Totaux des derniers votes terminés, pour un appelant qui a déjà établi le droit de lire le tableau. Aucun votant n’y figure. */
    closedTotals: (boardId, limit) => recentClosed.all(boardId, limit).flatMap(row => {
      const results = readResults(row);
      return results && !results.withheld ? [{ id: row.id, name: row.prompt, entries: results.entries.map(({ objectId, count }) => ({ objectId, count })) }] : [];
    }),
    /** Faux dès qu’un de ces votes terminés a été effacé. */
    keepsClosed: (boardId, ids) => ids.every(id => typeof byId.get(boardId, id)?.closed_at === 'number'),
    /** `changed` : appelé si un vote commence, finit ou s’efface vraiment ; une demande rejouée ne change rien. */
    change(boardId, userId, input, principal, changed = () => {}) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, input.action === 'vote' ? undefined : canModerate, principal);
        const facilitates = input.action !== 'vote' && canFacilitate(board, userId);
        if (!facilitates && (input.action === 'start' || input.action === 'delete')) {
          throw new RequestError(403, 'forbidden', 'Seules les personnes qui animent le tableau gèrent les votes.');
        }
        if (input.action === 'vote') vote(boardId, userId, input, members);
        else {
          const before = JSON.stringify(byId.get(boardId, input.id));
          for (const table of [members, visitors]) table.forget.run(boardId, boardId);
          if (input.action === 'start') start(boardId, input);
          const row = byId.get(boardId, input.id);
          if (input.action === 'close') {
            if (!row) throw changedVote();
            if (!facilitates && scopeOf(row).closers !== 'editors') {
              throw new RequestError(403, 'voting_close_forbidden', 'Seules les personnes qui animent le tableau terminent ce vote.');
            }
            if (row.closed_at === null) finish(boardId, row);
          }
          if (input.action === 'delete' && row) {
            if (row.closed_at === null) throw conflict('voting_open', 'Terminez ce vote avant de le supprimer.');
            rememberDiscarded.run(boardId, row.id, openingHash('text', row.prompt, row.settings));
            remove.run(boardId, row.id);
            recordDeletion(boardId, userId);
          }
          if (JSON.stringify(byId.get(boardId, input.id)) !== before) changed();
        }
        return memberState(board, userId);
      });
    },
    /** Un visiteur ne reçoit que sa session, son bulletin et les totaux du vote qu’il a suivi. */
    readVisitor(sessionHash, linkId, scope, followed, present) {
      return transaction(() => {
        const boardId = authorizeVisitor(sessionHash, linkId, scope);
        const row = followed && byId.get(boardId, followed);
        const results = row && row.closed_at !== null ? readResults(row) : null;
        const totals = results && visibleTotals(boardId, results);
        return { active: visitorState(boardId, sessionHash, present),
          closed: totals && { id: row.id, name: row.prompt, voters: totals.voters, voteCount: totals.voteCount, withheld: totals.withheld,
            entries: totals.entries.map(({ objectId, count, voters }) => ({ objectId, count, voters })) } };
      }, 'DEFERRED');
    },
    /** Les votes terminés, pour qui lit le tableau par un lien, en contribution ou en lecture. */
    visitorHistory: visit => visitedVotes(visit, boardId => ({
      // Sans total ni nombre de votants : comparés au classement, ils diraient combien de voix sont allées à un contenu masqué.
      sessions: history.all(boardId, historyLimit).map(({ id, name, openedAt, closedAt }) => ({ id, name, openedAt, closedAt })),
      // Un lien en lecture ne reçoit pas le vote en cours : il sait seulement qu’il y en a un, pour ranger les totaux du précédent.
      ...(active(boardId) && { open: true }),
    })),
    /**
     * Le classement d’un vote terminé, sans le texte des objets : enregistré à la clôture, il montrerait encore ce qui a été effacé ou
     * réécrit depuis. La page lit celui des objets qu’elle a reçus.
     */
    visitorResults: (visit, id) => visitedVotes(visit, boardId => {
      const row = byId.get(boardId, id);
      if (!row || row.closed_at === null) throw new RequestError(404, 'voting_not_found', 'Résultat de vote introuvable.');
      const results = readResults(row);
      return { session: { id: row.id, name: row.prompt, votes: scopeOf(row).votes, openedAt: row.opened_at, closedAt: row.closed_at,
        ...(results ? visibleTotals(boardId, results) : { voters: null, voteCount: null, entries: null, omitted: 0, withheld: false }) } };
    }),
    voteVisitor(sessionHash, linkId, scope, input, present) {
      return transaction(() => {
        const boardId = authorizeVisitor(sessionHash, linkId, scope);
        if (input.action !== 'vote') throw new RequestError(403, 'voting_visitor_forbidden', 'Un visiteur vote sans pouvoir lancer ni terminer un vote.');
        requireVisitorTurn(boardId);
        vote(boardId, visitorVoter(input.id, sessionHash), input, visitors);
        return { active: visitorState(boardId, sessionHash, present), closed: null };
      });
    },
  };
}

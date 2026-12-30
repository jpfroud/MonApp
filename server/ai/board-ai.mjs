import { identifier, invalid, RequestError, requireRecord } from '../validation.mjs';
import { phrase } from '../phrase.mjs';
import { parseTableText } from '../table-text.mjs';
import { withoutPeople } from '../template-scene.mjs';
import { aiObjectLimit, features } from './features.mjs';
import { plainLine } from './text.mjs';
import { inReadingOrder } from './whole-board.mjs';

// Ce que l’IA peut lire d’un tableau, et qui peut le lui demander. Le réglage d’un espace tient dans une ligne de `boards` à l’état 3,
// comme la bibliothèque de contenu : aucune lecture de tableau ne la voit, et une version antérieure l’ignore et la garde.
const hiddenState = 3;
const untouched = Object.freeze({ enabled: true, blockedLabels: [], revision: 0 });
const labelPattern = /^[a-z0-9_-]{1,64}$/u;
const labelLimit = 30;
export const aiPromptLimit = 2000;
const voteLimit = 3;
const invalidPolicy = () => invalid('Le réglage de l’IA est invalide.');

export const aiOff = () => new RequestError(403, 'ai_unavailable_here', 'L’IA n’est pas disponible sur ce tableau.');

/**
 * Un espace compte pour tel si l’exploitation l’a autorisé (`spaces`). Sans liste, tous comptent, sauf si l’IA est fermée hors des espaces :
 * chacun la rouvrirait en créant le sien. Un espace pas autorisé suit la règle des tableaux personnels.
 */
const authorized = (organizationId, { personalBoards, spaces }) => Boolean(organizationId) && (spaces ? spaces.includes(organizationId) : personalBoards);
export const aiReaches = (organizationId, offer) => offer.personalBoards || authorized(organizationId, offer);

export function aiRequestInput(feature, value) {
  const definition = Object.hasOwn(features, feature) ? features[feature] : undefined;
  if (!definition) throw new RequestError(404, 'not_found', 'Ressource introuvable.');
  const { draftScope, objectIds = [], options = {}, prompt, ...rest } = requireRecord(value);
  if (Object.keys(rest).length || !Array.isArray(objectIds) || objectIds.length > aiObjectLimit || new Set(objectIds).size !== objectIds.length) {
    throw invalid(phrase('Choisissez au plus {count} objets.', { count: aiObjectLimit }));
  }
  // Une demande écrite ne choisit pas d’objets : ce qui part se limite alors à ce que la page a annoncé.
  if (definition.reads && objectIds.length || !definition.prompted && prompt !== undefined) throw invalid('Cette demande à l’IA est invalide.');
  if (definition.prompted && (typeof prompt !== 'string' || !prompt.trim() || prompt.length > aiPromptLimit)) throw invalid(phrase('Écrivez votre demande, en {count} caractères au plus.', { count: aiPromptLimit }));
  return { feature, ...(definition.prompted && { prompt: prompt.toWellFormed().trim() }), draftScope: identifier(draftScope), objectIds: objectIds.map(identifier), options: definition.options(requireRecord(options)) };
}

export function aiPolicyInput(value) {
  const { enabled, blockedLabels, expectedRevision, ...rest } = requireRecord(value);
  if (Object.keys(rest).length || typeof enabled !== 'boolean' || !Array.isArray(blockedLabels) || blockedLabels.length > labelLimit
    || new Set(blockedLabels).size !== blockedLabels.length || !blockedLabels.every(id => typeof id === 'string' && labelPattern.test(id))
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw invalidPolicy();
  return { enabled, blockedLabels: [...blockedLabels].sort(), expectedRevision };
}

/** Le texte tel qu’il se lit ; les cellules d’un tableau se suivent, ligne par ligne, sans les personnes choisies dans une colonne « Personne ». */
function readableText(object) {
  const { type, text } = object.type === 'table' ? withoutPeople(object) : object;
  if (typeof text !== 'string') return '';
  const shown = type === 'table' ? parseTableText(text).map(row => row.filter(cell => cell.trim()).join(' | ')).filter(Boolean).join('\n') : text;
  return shown.trim();
}

export function createBoardAi(db, { transaction, access, organizations, requireCurrentSession, requireWriteBoard, canEdit, privateRound, curtain, mayReveal, linkedCopy,
  replicationRestricted, levelOf, labelsOf, closedVotes, keepsVotes, recordEvent, now = Date.now }) {
  const key = organizationId => `space-ai:${organizationId}`;
  const statement = {
    read: db.prepare("SELECT payload FROM board_objects WHERE board_id = ? AND id = 'settings'"),
    host: db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) VALUES (?, 'Réglage de l’IA', ?, ?, ?, '#ffffff', ${hiddenState})
      ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at`),
    write: db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, 'settings', ?, 0)
      ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`),
    object: db.prepare('SELECT payload, created_revision FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0'),
    // Sans l’adresse d’une image, qui pèse jusqu’à 750 Ko.
    objects: db.prepare("SELECT id, json_remove(payload, '$.url') AS payload, created_revision FROM board_objects WHERE board_id = ? AND deleted = 0"),
    ids: db.prepare('SELECT id FROM board_objects WHERE board_id = ? AND deleted = 0'),
    steps: db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?'),
  };
  function policy(organizationId) {
    const row = statement.read.get(key(organizationId));
    if (!row) return untouched;
    const { enabled, blockedLabels, revision } = JSON.parse(row.payload);
    return { enabled, blockedLabels, revision };
  }

  /** Ni visiteur, ni invité de l’espace, ni lecteur. Une classification qui réserve la copie au propriétaire réserve aussi l’envoi. */
  function permitted(board, userId, offer) {
    if (!canEdit(board.role)) return false;
    const organizationId = board.organization_id;
    if (!aiReaches(organizationId, offer)) return false;
    if (!organizationId) return true;
    if (organizations.roleOf(organizationId, userId) === 'guest' || replicationRestricted(board)) return false;
    const { enabled, blockedLabels } = policy(organizationId);
    if (!enabled) return false;
    // Le niveau affiché, et celui qui reste dessous après une analyse.
    const { labelId, floorId } = blockedLabels.length ? levelOf(board.id, organizationId) : {};
    return ![labelId, floorId].some(id => id && blockedLabels.includes(id));
  }

  function requireAllowed(boardId, userId, { draftScope, offer }, principal) {
    const board = requireWriteBoard(boardId, userId, draftScope, principal);
    if (!permitted(board, userId, offer)) throw aiOff();
    if (privateRound(boardId)) throw new RequestError(409, 'ai_private_round', 'L’IA attend la fin du mode privé.');
    return board;
  }

  /** Tout ce que cette personne peut faire lire, dans l’ordre de lecture, avec les totaux des derniers votes terminés. Ce qui en est écarté ne se compte pas. */
  function wholeBoard(boardId, hides) {
    const rows = statement.objects.all(boardId);
    const scene = new Map(rows.map(({ id, payload }) => [id, { ...JSON.parse(payload), id }]));
    const visible = rows.filter(({ id, created_revision: revision }) => !hides?.(id, other => scene.get(other)) && !linkedCopy(boardId, id, revision));
    const read = inReadingOrder(visible.map(({ id }) => scene.get(id))).flatMap(object => {
      const text = readableText(object);
      return text ? [{ id: object.id, type: object.type, text }] : [];
    });
    const known = new Set(read.map(({ id }) => id));
    const votes = closedVotes(boardId, voteLimit).flatMap(({ id, name, entries }) => {
      const results = entries.filter(({ objectId, count }) => count > 0 && known.has(objectId)).map(({ objectId, count }) => ({ id: objectId, count })).sort((left, right) => right.count - left.count);
      return results.length ? [{ id, name: plainLine(name, 80) || 'Vote', results }] : [];
    });
    // Deux votes du même nom restent deux votes.
    const names = new Set();
    for (const vote of votes) {
      const { name } = vote;
      for (let turn = 2; names.has(vote.name); turn += 1) vote.name = `${name} (${turn})`;
      names.add(vote.name);
    }
    const received = new Map();
    for (const { name, results } of votes) for (const { id, count } of results) received.set(id, { ...received.get(id), [name]: count });
    return { items: read.map(item => received.has(item.id) ? { ...item, votes: received.get(item.id) } : item), voteIds: votes.map(({ id }) => id), votes: votes.map(({ name, results }) => ({ name, results: results.slice(0, 5) })) };
  }

  function administers(organizationId, principal) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    organizations.requireMembership(organizationId, principal.accountId, principal, 'administrator');
    return organizations.roleOf(organizationId, principal.accountId) === 'owner';
  }

  return {
    /** Après la lecture du tableau, dont le droit est déjà établi. */
    offered: (boardId, userId, offer) => { const board = access(boardId, userId); return Boolean(board) && permitted(board, userId, offer); },
    /**
     * Le droit se relit pendant l’attente et avant chaque envoi ; ce qui a été lu doit aussi être resté visible. Rend les objets supprimés depuis.
     * Un vote effacé depuis arrête la demande : ses totaux sont déjà mêlés aux textes. Avec `seen`, les objets ne se comparent de nouveau que si le tableau, son plan ou le droit de révéler a changé.
     */
    check(boardId, userId, input, principal, { items, voteIds = [] }, seen) {
      return transaction(() => {
        const board = requireAllowed(boardId, userId, input, principal);
        if (!keepsVotes(boardId, voteIds)) throw new RequestError(409, 'ai_vote_removed', 'Un vote que l’IA a lu vient d’être effacé. Refaites la demande.');
        if (!items.length) return new Set();
        const reveals = mayReveal(boardId, userId);
        const state = seen && `${board.revision}/${reveals}/${statement.steps.get(boardId)?.steps ?? ''}`;
        if (seen && seen.state === state) return seen.gone;
        const hides = reveals ? null : curtain(boardId);
        const scene = hides ? new Map(statement.objects.all(boardId).map(({ id, payload }) => [id, { ...JSON.parse(payload), id }])) : new Set(statement.ids.all(boardId).map(({ id }) => id));
        const gone = new Set(items.flatMap(({ id }) => scene.has(id) ? [] : [id]));
        if (hides && items.some(({ id }) => !gone.has(id) && hides(id, other => scene.get(other)))) throw new RequestError(409, 'ai_source_hidden', 'Une étape masquée cache maintenant une partie de ce que l’IA a lu. Refaites la demande.');
        if (seen) Object.assign(seen, { state, gone });
        return gone;
      }, 'DEFERRED');
    },
    /**
     * Les textes choisis, et eux seuls. Ce qu’une étape masquée cache à cette personne n’en fait pas partie, ni le double d’une carte qui
     * appartient à un autre tableau. Aucun nom d’auteur n’est lu ici.
     */
    source(boardId, userId, input, principal) {
      const { feature, objectIds } = input;
      return transaction(() => {
        const board = requireAllowed(boardId, userId, input, principal);
        const space = authorized(board.organization_id, input.offer) ? board.organization_id : null;
        const { minimum, first, reads, accepts = () => true } = features[feature];
        if (reads === 'nothing') return { items: [], skipped: 0, space };
        const hides = mayReveal(boardId, userId) ? null : curtain(boardId);
        if (reads === 'board') {
          const contents = wholeBoard(boardId, hides);
          if (!contents.items.length) throw new RequestError(422, 'ai_nothing_to_read', 'Ce tableau ne contient aucun texte que l’IA puisse lire.');
          return { ...contents, skipped: 0, space };
        }
        let skipped = 0;
        const items = objectIds.flatMap(id => {
          const row = statement.object.get(boardId, id);
          const object = row && JSON.parse(row.payload);
          const text = object && readableText(object);
          if (!text || !accepts(object.type) || hides?.(id) || linkedCopy(boardId, id, row.created_revision)) { skipped += 1; return []; }
          return [{ id, type: object.type, text, raw: object.text, ...(first && { parent: object.mindMapParentId }) }];
        });
        if (first && items[0]?.id !== objectIds[0]) throw new RequestError(422, 'ai_nothing_to_read', 'Écrivez d’abord dans ce nœud : l’IA part de son texte.');
        if (items.length < minimum) {
          throw new RequestError(422, 'ai_nothing_to_read', minimum > 1 ? phrase('Choisissez au moins {minimum} post-it qui contiennent du texte.', { minimum }) : 'Choisissez au moins un objet qui contienne du texte.');
        }
        return { items, skipped, space };
      }, 'DEFERRED');
    },
    readPolicy(organizationId, principal) {
      return transaction(() => {
        const owner = administers(organizationId, principal);
        return { ...policy(organizationId), mayChange: owner, labels: labelsOf(organizationId) };
      }, 'DEFERRED');
    },
    /** Le réglage du propriétaire ferme-t-il l’IA à ce niveau ? */
    blocks: (organizationId, labelId) => policy(organizationId).blockedLabels.includes(labelId),
    changePolicy(organizationId, principal, input) {
      const { enabled, blockedLabels, expectedRevision } = aiPolicyInput(input);
      return transaction(() => {
        if (!administers(organizationId, principal)) throw new RequestError(403, 'ai_policy_owner_only', 'Seul le propriétaire de l’espace règle l’IA.');
        const previous = policy(organizationId);
        if (previous.revision !== expectedRevision) throw new RequestError(409, 'ai_policy_changed', 'Le réglage de l’IA a changé. Vérifiez-le avant d’enregistrer de nouveau.');
        if (previous.enabled === enabled && previous.blockedLabels.join() === blockedLabels.join()) return { ...previous, mayChange: true, labels: labelsOf(organizationId) };
        const next = { enabled, blockedLabels, revision: previous.revision + 1 };
        const time = new Date(now()).toISOString();
        statement.host.run(key(organizationId), principal.accountId, time, time);
        statement.write.run(key(organizationId), JSON.stringify({ id: 'settings', ...next }));
        recordEvent(organizationId, { type: 'organization.ai_policy.changed', actorId: principal.accountId });
        return { ...next, mayChange: true, labels: labelsOf(organizationId) };
      });
    },
  };
}

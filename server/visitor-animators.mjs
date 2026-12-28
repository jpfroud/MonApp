import { createHmac, randomBytes } from 'node:crypto';
import { invalid } from './validation.mjs';
import { withoutAddress } from './visitor-identity.mjs';

/** Même rythme que la vue d’un membre que personne ne suit d’aussi près. */
const viewsEvery = 125;
/** Réglage, présence et animation se relisent à ce rythme ; un changement fait ici s’applique sans attendre. */
const rulesEvery = 1_000;
const most = 20;
export const isAnimatorsMessage = message => message?.type === 'visitor-animators-watch' || message?.type === 'visitor-follow';

/**
 * Ce qu’un lien en lecture apprend des personnes : le nom des animateurs présents, et leur vue pour qui les suit, si le propriétaire l’a permis.
 * Rien ne va dans l’autre sens : ce visiteur ne se présente pas, et personne ne sait qu’il regarde. Les autres membres ne se comptent même pas.
 * `present` et `view` : la salle des membres ; `paused` : un vote ou une manche privée arrête le suivi.
 */
export function createVisitorAnimators({ allowed, paused, report = () => {}, now = Date.now }) {
  const key = randomBytes(32);
  const boards = new Map();
  let members = { present: () => [], view: () => undefined };
  let timer;
  const idOf = (boardId, userId) => `anime-${createHmac('sha256', key).update(JSON.stringify([boardId, userId])).digest('hex').slice(0, 24)}`;
  // Une lecture qui échoue ferme : ni nom, ni vue.
  const watched = (read, otherwise) => (...input) => { try { return read(...input); } catch (error) { report(error); return otherwise; } };
  const [shows, halts] = [watched(allowed, false), watched(paused, true)];

  function end(watcher, reason) {
    const { following: id } = watcher;
    if (!id) return;
    watcher.following = null;
    watcher.tell({ type: 'visitor-follow-ended', id, reason });
  }

  function relist(boardId, board) {
    board.ruledAt = now();
    const people = shows(boardId) ? members.present(boardId).slice(0, most) : [];
    board.people = new Map(people.map(({ userId, name, color }) => [idOf(boardId, userId), { userId, name: withoutAddress(name), color }]));
    const list = [...board.people].map(([id, { name, color }]) => ({ id, name, color }));
    const message = JSON.stringify({ type: 'visitor-people', total: list.length, people: list });
    if (message !== board.message) { board.message = message; for (const watcher of board.watchers) watcher.late = true; }
    for (const watcher of board.watchers) if (watcher.following && !board.people.has(watcher.following)) end(watcher, 'left');
  }

  function flush() {
    for (const [boardId, board] of boards) {
      if (now() - board.ruledAt >= rulesEvery) relist(boardId, board);
      const following = [...board.watchers].filter(watcher => watcher.following);
      if (following.length && halts(boardId)) for (const watcher of following) end(watcher, 'paused');
      const views = new Map();
      for (const watcher of board.watchers) {
        if (watcher.late) watcher.late = !watcher.offer(board.message);
        const { following: id } = watcher;
        if (!id) continue;
        if (!views.has(id)) views.set(id, members.view(boardId, board.people.get(id).userId));
        const view = views.get(id);
        if (view && view !== watcher.view && watcher.offer(JSON.stringify({ type: 'visitor-follow-view', id, view }))) watcher.view = view;
      }
    }
  }

  return {
    connect(room) { members = room; },
    attach(client, { boardId, offer, tell }) { client.watcher = { boardId, offer, tell, following: null, view: undefined, late: true, listed: false }; },
    receive(client, message) {
      const { watcher } = client;
      const fields = Object.keys(message).length;
      if (!watcher) throw invalid('Demande de suivi invalide.');
      if (message.type === 'visitor-animators-watch') {
        if (fields !== 1) throw invalid('Demande de suivi invalide.');
        if (watcher.listed) return;
        watcher.listed = true;
        let board = boards.get(watcher.boardId);
        if (!board) boards.set(watcher.boardId, board = { watchers: new Set(), people: new Map(), message: '', ruledAt: -Infinity });
        board.watchers.add(watcher);
        timer ??= setInterval(flush, viewsEvery).unref();
        return;
      }
      if (fields !== 2 || message.id !== null && typeof message.id !== 'string') throw invalid('Demande de suivi invalide.');
      if (!watcher.listed) throw invalid('Demande de suivi invalide.');
      const board = boards.get(watcher.boardId);
      if (message.id !== null && watcher.following === message.id) return;
      watcher.following = null;
      watcher.view = undefined;
      if (message.id === null) return;
      const refuse = reason => watcher.tell({ type: 'visitor-follow-ended', id: message.id, reason });
      if (!board.people.has(message.id)) return refuse('left');
      // Un vote ou une manche privée l’arrête au passage suivant, avant toute vue : une demande ne lit pas la base.
      watcher.following = message.id;
    },
    detach(client) {
      const { watcher } = client;
      client.watcher = undefined;
      const board = watcher && boards.get(watcher.boardId);
      if (!board) return;
      board.watchers.delete(watcher);
      if (!board.watchers.size) boards.delete(watcher.boardId);
      if (!boards.size) { clearInterval(timer); timer = undefined; }
    },
    /** Le réglage ou une manche privée change : tout de suite, et non au passage suivant. */
    refresh(boardId) {
      const board = boards.get(boardId);
      if (!board) return;
      relist(boardId, board);
      flush();
    },
    close() { clearInterval(timer); timer = undefined; boards.clear(); },
  };
}

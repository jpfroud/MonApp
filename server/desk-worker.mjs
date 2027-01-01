/** Un poste : un fil qui ouvre le même stockage sur sa propre connexion, et joue un travail à la fois (board-desks.mjs). */
import { workerData } from 'node:worker_threads';
import { deskWork, hearNews, isLost, sentError, sentValue } from './desk-work.mjs';
import { createStore } from './store.mjs';

const { port, bell, dbPath, options: [versions, archives, deletedObjects, rest], epoch, slot, passport } = workerData;
/** Sous quel numéro de pod et de bail ce poste écrit : ceux du travail en cours. Sans `passport`, un seul pod sert. */
let current = { ...passport };
const fence = passport && { get seat() { return current.seat; }, pod: () => current.pod, lease: board => board === current.board ? current.lease : undefined };
/** Ce que ce fil vient d’apprendre et que les autres doivent savoir ; part avec la réponse, donc avant tout travail suivant. */
let news = [];
const answer = message => {
  port.postMessage({ ...message, events: news });
  news = []; // Une réponse impossible à transmettre laisse ses nouvelles à l’erreur qui la remplace.
  Atomics.add(bell, 0, 1);
  Atomics.notify(bell, 0);
};

let store;
try {
  store = createStore(dbPath, versions, archives, deletedObjects, {
    ...rest, desk: { epoch, slot }, fence,
    // Le plan d’un regroupement par mots-clés arrive tout fait ; l’avoir préparé reste l’affaire du fil principal.
    keywordPlanner: { plan() { throw new Error('A desk receives a plan that is already prepared.'); }, checkCapacity() {} },
    onPassages: passages => news.push(['passages', passages]),
    onRestoredCovers: boardId => news.push(['covers', boardId]),
    onObjectsForgotten: boardId => news.push(['objects', boardId]),
    publishComments: (boardId, comments) => news.push(['comments', boardId, comments]),
    // Une salle vit dans le fil principal : aucun travail d’un poste ne doit en dépendre.
    visitorBreakoutActive() { throw new Error('A desk does not know the breakout groups in progress.'); },
  });
  store.onRights(token => news.push(['withdrawn', token]));
  store.onPodNews(() => news.push(['wake']));
  store.onDatabaseLost(error => answer({ lost: sentError(error) }));
  answer({ ready: true });
} catch (error) { answer({ failed: sentError(error) }); }

port.on('message', ({ rank, name, boardId, args, hear, close, passport: given }) => {
  if (hear) { if (store) hearNews(store, hear); return; }
  if (close) { store?.close(); port.close(); return; }
  if (given) current = { ...given, board: boardId };
  try { answer({ rank, value: sentValue(name, deskWork[name](store, boardId, ...args)) }); }
  catch (error) { answer({ rank, error: sentError(error), lostLink: isLost(error) }); }
});

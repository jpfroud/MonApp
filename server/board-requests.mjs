/**
 * Les demandes HTTP qui écrivent dans un tableau — commentaires, votes, réactions, verrous, présentation, visiteurs — jouées par un poste (board-desks.mjs), à leur
 * place derrière les gestes déjà reçus : elles n’endorment plus le fil principal jusqu’à la fin des autres travaux.
 * Sans poste, chacune se joue sur place, comme avant.
 */
import { pageLanguage } from './board-words.mjs';
import { RequestError } from './validation.mjs';

const batchWaitMs = 6;
const batchLimit = 128;
/** Demandes d’une personne ou d’une visite qui attendent déjà : au-delà, elle retiendrait les autres, et leurs contenus la mémoire. */
const mostWaiting = 32;

/**
 * `lead(boardId)` fait partir les gestes qui attendent encore dans la salle ; le travail suivant passe donc derrière eux.
 * `voters(boardId)` : les personnes dans la salle.
 */
export function createBoardRequests({ desks, lead, voters = () => undefined }) {
  const ballots = new Map(); // Tableau → { entries, timer } : les bulletins arrivés ensemble s’enregistrent d’un coup.

  const waiting = new Map();
  /** Prend une place pour `who` et rend de quoi la rendre ; refuse sans rien mettre en file. */
  function reserve(who) {
    const count = waiting.get(who) ?? 0;
    if (count >= mostWaiting) throw Object.assign(new RequestError(429, 'rate_limited', 'Trop de requêtes. Réessaie dans une minute.'), { retryAfter: 1 });
    waiting.set(who, count + 1);
    return () => {
      const left = waiting.get(who) - 1;
      if (left) waiting.set(who, left); else waiting.delete(who);
    };
  }

  /** `publish` reçoit la réponse avant tout ce que le fil principal écrit ensuite ; la promesse, elle, peut aboutir après. */
  async function send(who, boardId, work, input, publish = value => value) {
    lead(boardId);
    const release = reserve(who);
    const { promise, resolve, reject } = Promise.withResolvers();
    desks.run(boardId, work, input, (error, value) => {
      release();
      if (error) return reject(error);
      try { resolve(publish(value)); } catch (thrown) { reject(thrown); }
    }, 'write');
    return promise;
  }
  /** `args`, ou `args()` lu au départ du travail : l’état d’une salle (sous-groupes, présentation) vaut alors pour cette écriture-là. */
  const fresh = (first, args) => typeof args === 'function' ? () => [...first, ...args()] : [...first, ...args];
  const write = (boardId, name, member, args, publish) => send(member.userId, boardId, 'request', fresh([name, { ...member, language: pageLanguage() }], args), publish);
  /** `sessionHash` désigne la visite ; le travail la reçoit en premier argument. */
  const visit = (boardId, name, sessionHash, args, publish) => send(sessionHash, boardId, 'visit', fresh([name, sessionHash], args), publish);

  function sendBallots(boardId) {
    const { entries, timer } = ballots.get(boardId);
    clearTimeout(timer);
    ballots.delete(boardId);
    lead(boardId);
    const present = () => entries.some(({ ballot }) => ballot.visitor) ? voters(boardId) : undefined;
    desks.run(boardId, 'ballots', () => [entries.map(({ ballot }) => ballot), present()], (error, outcomes) => {
      for (const [index, { resolve, reject, release }] of entries.entries()) {
        release();
        const outcome = outcomes?.[index];
        if (error || !outcome.ok) reject(error ?? outcome.error);
        else resolve(outcome.value);
      }
    }, 'write');
  }
  async function vote(boardId, ballot) {
    const release = reserve(ballot.member?.userId ?? ballot.visitor[0]);
    const { promise, resolve, reject } = Promise.withResolvers();
    let batch = ballots.get(boardId);
    if (!batch) ballots.set(boardId, batch = { entries: [], timer: setTimeout(() => sendBallots(boardId), batchWaitMs) });
    batch.entries.push({ ballot, resolve, reject, release });
    if (batch.entries.length >= batchLimit) sendBallots(boardId);
    return promise;
  }
  return { write, visit, vote, get parallel() { return desks.parallel; } };
}

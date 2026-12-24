/**
 * Les demandes HTTP qui écrivent dans un tableau — commentaires, votes, minuteur, réactions — jouées par un poste (board-desks.mjs), à leur
 * place derrière les gestes déjà reçus : elles n’endorment plus le fil principal jusqu’à la fin des autres travaux.
 * Sans poste, chacune se joue sur place, comme avant.
 */
const batchWaitMs = 6;
const batchLimit = 128;

/** `lead(boardId)` fait partir les gestes qui attendent encore dans la salle ; le travail suivant passe donc derrière eux. */
export function createBoardRequests({ desks, lead }) {
  const ballots = new Map(); // Tableau → { entries, timer } : les bulletins arrivés ensemble s’enregistrent d’un coup.

  /** `publish` reçoit la réponse avant tout ce que le fil principal écrit ensuite ; la promesse, elle, peut aboutir après. */
  function write(boardId, name, member, args, publish = value => value) {
    const { promise, resolve, reject } = Promise.withResolvers();
    lead(boardId);
    desks.run(boardId, 'request', [name, member, ...args], (error, value) => {
      if (error) return reject(error);
      try { resolve(publish(value)); } catch (thrown) { reject(thrown); }
    }, 'write');
    return promise;
  }

  function sendBallots(boardId) {
    const { entries, timer } = ballots.get(boardId);
    clearTimeout(timer);
    ballots.delete(boardId);
    lead(boardId);
    desks.run(boardId, 'ballots', [entries.map(({ ballot }) => ballot)], (error, outcomes) => {
      for (const [index, { resolve, reject }] of entries.entries()) {
        const outcome = outcomes?.[index];
        if (error || !outcome.ok) reject(error ?? outcome.error);
        else resolve(outcome.value);
      }
    }, 'write');
  }
  function vote(boardId, ballot) {
    const { promise, resolve, reject } = Promise.withResolvers();
    let batch = ballots.get(boardId);
    if (!batch) ballots.set(boardId, batch = { entries: [], timer: setTimeout(() => sendBallots(boardId), batchWaitMs) });
    batch.entries.push({ ballot, resolve, reject });
    if (batch.entries.length >= batchLimit) sendBallots(boardId);
    return promise;
  }
  return { write, vote, get parallel() { return desks.parallel; } };
}

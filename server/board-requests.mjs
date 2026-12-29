/**
 * Les demandes HTTP qui écrivent dans un tableau — commentaires, votes, réactions, verrous, présentation, visiteurs — jouées par un poste (board-desks.mjs), à leur
 * place derrière les gestes déjà reçus : elles n’endorment plus le fil principal jusqu’à la fin des autres travaux.
 * Sans poste, chacune se joue sur place, comme avant.
 */
import { currentRequest, unasked } from './asker.mjs';
import { boardLeaseLost } from './postgres/codes.mjs';
import { pageLanguage } from './board-words.mjs';
import { RequestError } from './validation.mjs';

const batchWaitMs = 6;
const batchLimit = 128;
/** Demandes d’une personne ou d’une visite qui attendent déjà : au-delà, elle retiendrait les autres, et leurs contenus la mémoire. */
const mostWaiting = 32;
/** Participations du public qui attendent, toutes activités réunies. */
const mostGuests = 2048;
const tooMany = () => Object.assign(new RequestError(429, 'rate_limited', 'Trop de requêtes. Réessayez dans une minute.'), { retryAfter: 1 });

/**
 * `lead(boardId)` fait partir les gestes qui attendent encore dans la salle ; le travail suivant passe donc derrière eux.
 * `voters(boardId)` : les personnes dans la salle. `reaches(boardId, userId)` : cette personne peut atteindre ce tableau.
 */
export function createBoardRequests({ desks, lead, voters = () => undefined, reaches = () => true }) {
  /**
   * Tableau tenu par un autre pod, ou par aucun : le poste n’a pas pu lire le droit. À qui ne l’a pas, répondre comme si le tableau n’existait pas.
   * Un pod entier qui a perdu son bail ne dit rien du tableau, et la base peut être muette : ne rien lui demander.
   */
  function told(error, boardId, userId) {
    if (error?.code !== boardLeaseLost || userId === undefined) return error;
    try { return reaches(boardId, userId) ? error : new RequestError(404, 'board_not_found', 'Tableau introuvable.'); } catch { return error; }
  }
  const ballots = new Map(); // Tableau → { entries, timer } : les bulletins arrivés ensemble s’enregistrent d’un coup.

  const waiting = new Map();
  const reading = new Map(); // Personne → sa lecture en cours.
  /** Prend une place pour `who` et rend de quoi la rendre ; refuse sans rien mettre en file. */
  function reserve(who) {
    const count = waiting.get(who) ?? 0;
    if (count >= mostWaiting) throw tooMany();
    waiting.set(who, count + 1);
    return () => {
      const left = waiting.get(who) - 1;
      if (left) waiting.set(who, left); else waiting.delete(who);
    };
  }

  /** `publish` reçoit la réponse avant tout ce que le fil principal écrit ensuite ; la promesse, elle, peut aboutir après. */
  async function send(who, boardId, work, input, publish = value => value, userId, kind = 'write') {
    lead(boardId);
    const release = reserve(who);
    const { promise, resolve, reject } = Promise.withResolvers();
    desks.run(boardId, work, input, (error, value) => {
      release();
      if (error) return reject(told(error, boardId, userId));
      try { resolve(publish(value)); } catch (thrown) { reject(thrown); }
    }, kind);
    return promise;
  }
  /** `args`, ou `args()` lu au départ du travail : l’état d’une salle (sous-groupes, présentation) vaut alors pour cette écriture-là. */
  const fresh = (first, args) => typeof args === 'function' ? () => [...first, ...args()] : [...first, ...args];
  const write = (boardId, name, member, args, publish) => send(member.userId, boardId, 'request', fresh([name, { ...member, language: pageLanguage() }], args), publish, member.userId);
  /** À sa place derrière les gestes déjà reçus, sans rien écrire. */
  async function read(boardId, name, member, args) {
    const work = fresh([name, { ...member, language: pageLanguage() }], args);
    const release = reserve(`lecture ${member.userId}`);
    const before = reading.get(member.userId);
    // Une à la fois par personne : elle ne prend jamais tous les postes.
    const mine = Promise.resolve(before).then(() => send(member.userId, boardId, 'request', work, undefined, member.userId, 'read'));
    const done = mine.catch(() => {});
    reading.set(member.userId, done);
    try { return await mine; }
    finally { release(); if (reading.get(member.userId) === done) reading.delete(member.userId); }
  }
  /** `sessionHash` désigne la visite ; le travail la reçoit en premier argument. */
  const visit = (boardId, name, sessionHash, args, publish) => send(sessionHash, boardId, 'visit', fresh([name, sessionHash], args), publish);

  function sendBallots(boardId) {
    const { entries, timer } = ballots.get(boardId);
    clearTimeout(timer);
    ballots.delete(boardId);
    lead(boardId);
    const present = () => entries.some(({ ballot }) => ballot.visitor) ? voters(boardId) : undefined;
    desks.run(boardId, 'ballots', () => [entries.map(({ ballot }) => ballot), present()], (error, outcomes) => {
      for (const [index, { ballot, resolve, reject, release }] of entries.entries()) {
        release();
        const outcome = outcomes?.[index];
        if (error || !outcome.ok) reject(told(error ?? outcome.error, boardId, ballot.member?.userId));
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
  /** Un post-it écrit avec un jeton (board-note-grants.mjs). */
  const tokenNote = (boardId, token, action, args, publish) => send(token, boardId, 'tokenNote', [action, token, ...args], publish);

  /** Entrer ou partir. `boardId`, si ce pod tient ce tableau : derrière ce que la visite lui a déjà envoyé. Sinon, dans une file à part. */
  function pass(boardId, name, sessionHash, args, publish) {
    if (ballots.has(boardId)) sendBallots(boardId);
    return send(sessionHash ? `${name} ${sessionHash}` : Symbol(name), boardId, 'visit', [name, ...args], publish);
  }

  let guests = []; // Les participations arrivées ensemble s’enregistrent d’un coup.
  let guestTimer;
  let underway = 0;
  let guestsWaiting = 0;
  function sendGuests() {
    clearTimeout(guestTimer);
    guestTimer = undefined;
    if (!guests.length) return;
    const entries = guests;
    guests = [];
    underway++;
    unasked(() => desks.run('audience', 'audience', [entries.map(({ name, args }) => [name, args])], (error, outcomes) => {
      underway--;
      guestsWaiting -= entries.length;
      for (const [index, { resolve, reject }] of entries.entries()) {
        const outcome = outcomes?.[index];
        if (error || !outcome.ok) reject(error ?? outcome.error); else resolve(outcome.value);
      }
    }, 'write'), entries.map(({ request }) => request));
  }
  /** Le public d’une activité ne dépend que de la base : ce qu’il envoie a sa propre file. */
  async function guest(name, args) {
    if (guestsWaiting >= mostGuests) throw tooMany();
    guestsWaiting++;
    const { promise, resolve, reject } = Promise.withResolvers();
    guests.push({ name, args, resolve, reject, request: currentRequest() });
    guestTimer ??= setTimeout(sendGuests, batchWaitMs);
    if (guests.length >= batchLimit) sendGuests();
    return promise;
  }
  /** Fait partir les participations qui attendent ; vrai s’il en reste en cours. */
  function flushGuests() { sendGuests(); return underway > 0; }
  return { write, read, visit, vote, told, tokenNote, pass, guest, flushGuests, get parallel() { return desks.parallel; } };
}

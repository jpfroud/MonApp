/**
 * Plusieurs pods sur une même base (ADR-0007). Un tableau ouvert appartient à un seul pod.
 *
 * Le pod porte un bail de 5 s, renouvelé toutes les 1,5 s par un fil à part (postgres/pod-heart.mjs). Un tableau appartient à un pod sous un numéro qui ne
 * revient jamais en arrière, et seulement tant que ce pod vit. Deux gardes, et la première suffit :
 * — PostgreSQL vérifie pod et numéro dans chaque transaction qui écrit, sous ses verrous, à sa propre horloge (cv_fenced). Prendre un tableau
 *   demande les mêmes verrous, donc attend la fin de ce que l’ancien pod écrivait encore ;
 * — ce pod compte son échéance depuis l’envoi de sa demande, avec une horloge qui ne se règle pas : il cesse donc avant que PostgreSQL ne l’oublie.
 *
 * Sans CANEVIF_POD_PORT, rien de ceci n’existe : `openPods` n’est pas appelé et un seul processus sert, comme avant.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { postgresLocation } from './postgres/location.mjs';
import { leaseLost } from './postgres/refusals.mjs';
import { createPodNews } from './pod-news.mjs';

export const leaseLife = 5000;
export const leaseBeat = 1500;
/** Un tableau que plus personne n’emploie se garde un instant : une page qui se recharge le retrouve. */
const lingering = 3000;
/** Le fil principal dort parfois en attendant la base, 30 s au plus. */
const longestSilence = 45_000;
/** Le pod qui précédait peut n’être oublié qu’à la fin de son bail. */
const entry = 20_000;
const tasks = 'service:tasks';
/** Un nom de tâche n’est jamais un tableau, d’où qu’il vienne : personne ne prend ni ne rend la tâche de fond par une adresse. */
const isBoard = subject => !String(subject).startsWith('service:');
/** Pods ensemble, mise à jour comprise, sans réglage contraire. Le schéma en admet 64. */
const testedPods = 16;
const podName = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/u;

/**
 * Réglages d’un pod parmi d’autres, ou undefined : un seul sert, et c’est le cas tant que personne ne donne CANEVIF_POD_PORT. Plusieurs demandent aussi des clés
 * communes (CANEVIF_KEYS, vérifiées entre pods avant de servir) et le schéma à jour ; les appels de groupe restent refusés (index.mjs).
 */
export function podSettings(env) {
  if (env.CANEVIF_POD_PORT === undefined || env.CANEVIF_POD_PORT === '') return undefined;
  const wrong = message => Object.assign(new Error(message), { code: 'pods_refused' });
  const port = /^\d{4,5}$/u.test(env.CANEVIF_POD_PORT) ? Number(env.CANEVIF_POD_PORT) : 0;
  if (port < 1024 || port > 65_535 || port === Number(env.PORT ?? 4173)) throw wrong('CANEVIF_POD_PORT must be a port from 1024 to 65535, other than PORT.');
  if (!podName.test(env.CANEVIF_POD_NAME ?? '')) throw wrong('CANEVIF_POD_NAME must give the name of the pod.');
  if (!isIP(env.CANEVIF_POD_IP ?? '') || /^[0:.]+$/u.test(env.CANEVIF_POD_IP)) throw wrong('CANEVIF_POD_IP must give the IP address of the pod, the one where the others reach it.');
  const most = env.CANEVIF_PODS_MAX || String(testedPods);
  if (!/^\d{1,2}$/u.test(most) || Number(most) < 2 || Number(most) > 64) throw wrong('CANEVIF_PODS_MAX must be a number from 2 to 64; 16 when not set.');
  return { most: Number(most), name: env.CANEVIF_POD_NAME, address: env.CANEVIF_POD_IP, port };
}

/**
 * Fait entrer ce pod, et ne revient qu’une fois reconnu ; sinon lève une erreur (`pods_full`, `pod_name_taken`, `postgres_unreachable`…).
 * `onFailed(error)` : le fil du bail s’est arrêté, ce processus ne peut plus servir.
 */
export function openPods(database, { name, address, port, most = testedPods }, { onFailed = () => {}, silence = longestSilence, report = error => console.error('Canevif pods:', error.code ?? error.name) } = {}) {
  const { port1: line, port2 } = new MessageChannel();
  const state = new BigInt64Array(new SharedArrayBuffer(32)); // Échéance du bail en millisecondes, messages envoyés, dernier signe de vie du fil principal, numéro du pod.
  const beat = () => Atomics.store(state, 2, process.hrtime.bigint() / 1_000_000n);
  beat();
  const pulse = setInterval(beat, 1000).unref();
  const worker = new Worker(new URL('./postgres/pod-heart.mjs', import.meta.url), {
    workerData: { port: port2, location: postgresLocation(database), name, address, door: port, most, life: leaseLife, beat: leaseBeat, silence, state }, transferList: [port2], execArgv: [], env: {},
  });
  const news = createPodNews();
  const leases = new Map(); // Tableau ou tâche → numéro de bail, ce que le fil du bail a confirmé.
  const uses = new Map(); // Tableau → { count, timer }.
  const waiting = new Map(); // Rang de la demande → sa réponse.
  const asked = new Map(); // Tableau → prise en cours, commune à ceux qui la demandent ensemble.
  const lost = new Set();
  const given = new Set();
  const context = new AsyncLocalStorage();
  let pod;
  let seat;
  let rank = 0;
  let closing;
  let ended = false; // Plus personne ne répondra.

  const clock = () => process.hrtime.bigint() / 1_000_000n;
  const alive = () => pod !== undefined && clock() < Atomics.load(state, 0) && Atomics.load(state, 3) === BigInt(pod);
  const tell = (among, ...args) => { for (const listener of [...among]) try { listener(...args); } catch (error) { report(error); } };
  const kept = (among, listener) => { among.add(listener); return () => among.delete(listener); };
  function dropped(boards) {
    const mine = boards.filter(board => leases.delete(board) && board !== tasks);
    if (mine.length) tell(lost, mine);
  }
  const taken = new Set();
  const ask = message => ended ? Promise.resolve({ busy: true }) : new Promise(resolve => { waiting.set(++rank, resolve); line.postMessage({ rank, ...message }); });

  function hear(message) {
    if (message.pod !== undefined) {
      ({ pod, seat } = message);
      if (message.again) news.miss();
    }
    if (message.lost) { pod = undefined; dropped([...leases.keys()]); }
    if (message.news) news.deliver(message.news);
    if (message.missed) news.miss();
    if (message.closed) return closing?.resolve();
    if (message.subject !== undefined) {
      const { subject, number } = message;
      if (number === undefined) dropped([subject]);
      else {
        const fresh = leases.get(subject) !== number;
        leases.set(subject, number);
        if (fresh && subject !== tasks) tell(taken, subject);
        if (message.given && subject !== tasks) { rest(subject); tell(given, subject); }
      }
    }
    if (message.rank !== undefined) { waiting.get(message.rank)?.(message); waiting.delete(message.rank); }
  }

  /** Le tableau se rend si personne ne l’emploie d’ici là. */
  function rest(board) {
    if (uses.get(board)?.count || closing) return;
    clearTimeout(uses.get(board)?.timer);
    uses.set(board, { count: 0, timer: setTimeout(() => { uses.delete(board); if (leases.delete(board)) void ask({ leave: true, subject: board }); }, lingering).unref() });
  }
  function use(board) {
    if (!isBoard(board)) return () => {};
    const current = uses.get(board) ?? { count: 0 };
    clearTimeout(current.timer);
    uses.set(board, { count: current.count + 1 });
    let left = false;
    return () => {
      if (left) return;
      left = true;
      const now = uses.get(board);
      if (now && --now.count === 0) { if (leases.has(board)) rest(board); else uses.delete(board); }
    };
  }
  const number = subject => alive() ? leases.get(subject) : undefined;
  const lease = board => isBoard(board) ? number(board) : undefined;

  const pods = {
    name,
    news,
    get seat() { return seat; },
    /** Ce pod est reconnu, donc peut écrire. */
    alive,
    /** Numéro de ce pod ; undefined s’il n’est plus reconnu. Il change quand le pod revient après une coupure. */
    number: () => alive() ? pod : undefined,
    /** Numéro du bail de ce tableau ; undefined s’il n’est pas à ce pod en ce moment. Immédiat : à relire à chaque emploi, jamais à garder. */
    lease,
    /**
     * Avant de lire ou d’écrire un tableau pour quelqu’un, une fois son droit d’accès vérifié : la réponse dit si le tableau est ouvert ailleurs.
     * → { held: true, leave } : il est à ce pod tant que `leave()` n’est pas appelé ; tout ce qu’un pod précédent avait confirmé se lit déjà ;
     * → { held: false, owner: { name, address, port } } : c’est à ce pod-là de répondre (D4) ;
     * → { held: false, unknown: true } : ce tableau n’existe pas ; { held: false } : personne ne le sait encore, à redemander.
     */
    async enter(board) {
      if (!isBoard(board)) return { held: false, unknown: true };
      const leave = use(board);
      if (lease(board) !== undefined) return { held: true, leave };
      let answer;
      try {
        if (!asked.has(board)) asked.set(board, ask({ subject: board }).finally(() => asked.delete(board)));
        answer = await asked.get(board);
      } catch (error) { leave(); throw error; }
      if (lease(board) !== undefined) return { held: true, leave };
      leave();
      return { held: false, ...(answer.owner && { owner: answer.owner }), ...(answer.unknown && { unknown: true }) };
    },
    /** Les autres pods en service : [{ name, address, port }], ou undefined si PostgreSQL ne répond pas. */
    others: async () => (await ask({ peers: true })).peers,
    /** Garde un tableau déjà tenu un moment de plus ; rend de quoi le quitter. */
    hold: use,
    /**
     * Donne un tableau à un autre pod. L’appelant a déjà cessé d’y écrire et fermé sa salle. Vrai : `target` l’a, sous un nouveau numéro.
     * Faux : `target` ne vit pas ou le tableau n’était plus ici ; il est alors libre.
     */
    async cede(board, target) {
      if (!isBoard(board)) return false;
      clearTimeout(uses.get(board)?.timer);
      if (!leases.delete(board)) return false;
      return (await ask({ leave: true, subject: board, heir: target })).done === true;
    },
    /** Les tableaux tenus par ce pod. */
    boards: () => alive() ? [...leases.keys()].filter(board => board !== tasks) : [],
    /** `listener(boards)` : ces tableaux ne sont plus à ce pod, sans qu’il l’ait voulu. Leurs salles se ferment, sans rien enregistrer. */
    onLost: listener => kept(lost, listener),
    /** `listener(board)`, avant que `enter` ne réponde : ce tableau vient d’arriver sous un nouveau bail. Tout ce qui était gardé de lui en mémoire s’oublie. */
    onTaken: listener => kept(taken, listener),
    /** `listener(board)` : un autre pod vient de céder ce tableau à celui-ci, qui le rend bientôt si personne n’y entre. */
    onGiven: listener => kept(given, listener),
    /** Vrai sur un seul pod à la fois : celui qui fait les tâches de fond communes. */
    tends: () => number(tasks) !== undefined,
    /** Toutes les écritures de `work`, même hors d’un poste, exigent en plus que ce tableau soit à ce pod. Suit les attentes de `work`. */
    guard: (board, work) => context.run(board, work),
    /** PostgreSQL vient de refuser une écriture : le fil du bail vérifie sans attendre son prochain battement. */
    doubt() { if (!closing) line.postMessage({ check: true }); },
    /** Une annonce vient de s’enregistrer (pod-news.mjs). */
    wake() { if (!closing) line.postMessage({ wake: true }); },
    /** Ce que reçoit la connexion du fil principal ; un poste reçoit la même chose par valeur, avec chaque travail (board-desks.mjs). */
    fence: { get seat() { return seat; }, pod: () => pods.number(), lease, board: () => context.getStore() },
    /** Ce qu’un poste joint à son travail : PostgreSQL le vérifiera quand il écrira, même si tout a changé entre-temps. */
    passport: board => ({ seat, pod: pods.number(), lease: board === undefined ? undefined : lease(board) }),
    /** Rend tout. À appeler une fois les postes et le stockage fermés : plus rien ne doit écrire. */
    async close() {
      if (closing) return closing.promise;
      closing = Promise.withResolvers();
      ended = true;
      clearInterval(pulse);
      for (const { timer } of uses.values()) clearTimeout(timer);
      leases.clear();
      for (const answer of waiting.values()) answer({ busy: true });
      waiting.clear();
      const forced = setTimeout(() => closing.resolve(), 3000);
      line.ref();
      line.postMessage({ close: true });
      await closing.promise;
      clearTimeout(forced);
      line.close();
      await worker.terminate();
    },
  };

  const limit = performance.now() + entry;
  for (;;) {
    const seen = Atomics.load(state, 1);
    const message = receiveMessageOnPort(line)?.message;
    beat();
    if (message?.failed || !message && performance.now() >= limit) {
      clearInterval(pulse);
      void worker.terminate();
      const { code = 'postgres_unreachable', message: text = 'PostgreSQL does not answer: this pod cannot join.' } = message?.failed ?? {};
      throw ['42883', '42P01'].includes(code)
        ? Object.assign(new Error('This PostgreSQL database does not have the steps for several pods yet. First run: node server/postgres/manage.mjs migrate.'), { code: 'postgres_schema_incompatible' })
        : code === '42501' ? Object.assign(new Error('PostgreSQL answers, but this account does not have its rights on the database, which was probably restored. Run the canevif-schema Job again, then the pods: docs/operations/postgresql.md.'), { code })
        : Object.assign(new Error(text), { code });
    }
    if (message) { hear(message); if (pod !== undefined) break; continue; }
    Atomics.wait(state, 1, seen, Math.max(1, Math.min(500, limit - performance.now())));
  }
  line.on('message', message => { if (message.failed) report(message.failed); else hear(message); });
  line.unref();
  worker.unref();
  function stopped(error) {
    ended = true;
    if (closing) return closing.resolve();
    clearInterval(pulse);
    Atomics.store(state, 0, 0n);
    hear({ lost: true });
    for (const answer of waiting.values()) answer({ busy: true });
    waiting.clear();
    onFailed(error);
  }
  worker.on('error', stopped);
  worker.on('exit', () => stopped(leaseLost(true)));
  return pods;
}

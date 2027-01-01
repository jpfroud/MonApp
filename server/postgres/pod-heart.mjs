/**
 * Fil du bail d’un pod (../pods.mjs). Le fil principal dort souvent en attendant la base : seul un fil à part renouvelle à l’heure.
 * Une liaison ne fait que renouveler : rien ne la retarde. Une autre lit et efface les annonces. Quatre autres, ouvertes au besoin, prennent et
 * rendent : elles attendent parfois la fin d’une écriture.
 */
import { setTimeout as pause } from 'node:timers/promises';
import { workerData } from 'node:worker_threads';
import { clientOf } from './session.mjs';
import { createNewsReader, newsLife, newsRelay } from '../pod-news.mjs';

const { port, location, name, address, door, most, life, beat, silence, state } = workerData;
const clock = () => Number(process.hrtime.bigint() / 1_000_000n);
/** Une réponse plus lente que cela ne laisserait plus le temps d’un second essai avant la fin du bail. */
const patience = Math.floor(life / 4);
const tasks = 'service:tasks';
/** Muet plus de `silence`, le fil principal est bloqué : ses tableaux passent à d’autres. */
const stuck = () => clock() - Number(Atomics.load(state, 2)) > silence;
const say = message => { port.postMessage(message); Atomics.add(state, 1, 1n); Atomics.notify(state, 1); };
const reader = createNewsReader();

let pod; // Numéro de ce pod, ou undefined tant qu’il n’est pas reconnu.
let former; // Le précédent : il ne sert plus, même si PostgreSQL le croit encore en vie.
let entered = false;
let deadline = 0; // Fin du bail à l’horloge d’ici, comptée depuis l’envoi : toujours avant celle de PostgreSQL.
let closing = false;
let wake = false;
let told;
const held = new Map(); // Sujet → numéro de bail.
const moving = new Set(); // Sujets dont une demande est en cours.
const changed = new Map(); // Sujet → rang du dernier changement demandé ici : un relevé parti avant ne dit rien de lui.
let changes = 0;
const touch = subject => changed.set(subject, ++changes);

/** Une liaison qui se rouvre seule. Une demande sans réponse dans son délai la coupe. */
function link(settings, onOpen = async () => {}) {
  let opened;
  const drop = client => { if (opened?.client === client) opened = undefined; client.connection?.stream.destroy(); };
  async function open() {
    const client = clientOf(location, settings, { connectionTimeoutMillis: patience });
    client.on('error', () => drop(client));
    client.on('end', () => drop(client));
    const late = setTimeout(() => drop(client), 2 * patience);
    try { await client.connect(); await onOpen(client); } catch (error) { drop(client); throw error; } finally { clearTimeout(late); }
    return client;
  }
  return {
    async query(text, values, wait = patience) {
      if (!opened) {
        const attempt = { client: undefined };
        attempt.ready = open().then(client => { attempt.client = client; return client; });
        opened = attempt;
        attempt.ready.catch(() => { if (opened === attempt) opened = undefined; });
      }
      const client = await opened.ready;
      const late = setTimeout(() => drop(client), wait);
      try { return (await client.query(text, values)).rows; }
      catch (error) { if (!error.severity) drop(client); throw error; } // Une erreur sans gravité ne vient pas de PostgreSQL : la liaison est finie.
      finally { clearTimeout(late); }
    },
    async close() { const current = opened; opened = undefined; const client = await current?.ready.catch(() => {}); await client?.end().catch(() => {}); },
  };
}
const short = { statement_timeout: String(patience), lock_timeout: String(patience), idle_in_transaction_session_timeout: '2s', tcp_user_timeout: String(life) };
const pulse = link(short);
const mail = link(short, async client => {
  client.on('notification', () => void readNews());
  await client.query('LISTEN cv_news');
});
/** Attendent une écriture en cours sur le tableau, une seconde à la fois. */
const works = Array.from({ length: 4 }, () => link({ ...short, statement_timeout: '3s', lock_timeout: '1s' }));

function report(error) {
  const cause = error.code ?? error.name;
  if (cause !== told) console.error('Canevif pod lease:', told = cause);
}
function settle(until) {
  deadline = until;
  Atomics.store(state, 0, BigInt(until));
}
/** Ce pod n’a plus rien : le fil principal l’apprend en lisant l’échéance, avant même ce message. */
function lose() {
  if (pod === undefined) return;
  former = pod;
  pod = undefined;
  settle(0);
  held.clear();
  reader.restart();
  say({ lost: true });
}

async function enroll() {
  if (former !== undefined) { await pulse.query('DELETE FROM cv_pods WHERE number = $1', [former]); former = undefined; }
  const asked = clock();
  const [found] = await pulse.query('SELECT given::text, place FROM cv_enter($1, $2, $3, $4, $5)', [name, address, door, life, most]);
  if (!found) return false;
  if (found.given === null) throw Object.assign(new Error(`${most} pods already use this database: this is the limit that was set (CANEVIF_PODS_MAX). Before raising it, check the PostgreSQL connections.`), { code: 'pods_full' });
  // La première lecture vient avant tout le reste : ce pod ne relit ses droits qu’ensuite, donc aucun changement ne passe entre les deux.
  try { await reader.read((...values) => mail.query(...values), found.given); }
  catch (error) { former = found.given; reader.restart(); throw error; }
  if (clock() >= asked + life) { former = found.given; reader.restart(); return true; }
  pod = found.given;
  Atomics.store(state, 3, BigInt(pod));
  settle(asked + life);
  told = undefined;
  say({ pod, seat: found.place, again: entered });
  entered = true;
  return true;
}

async function renew() {
  const asked = clock();
  renewed = asked;
  const before = changes;
  const mine = pod;
  // Renouveler puis relever, dans cet ordre : deux instructions, donc deux instantanés.
  const [alive] = await pulse.query("UPDATE cv_pods SET expires = clock_timestamp() + $2 * interval '1 millisecond' WHERE number = $1 AND expires > clock_timestamp() RETURNING seat", [mine, life]);
  if (pod !== mine) return;
  if (!alive) return lose();
  settle(asked + life);
  told = undefined;
  const rows = await pulse.query('SELECT subject, number::text FROM cv_leases WHERE pod = $1', [mine]);
  if (pod !== mine) return;
  const real = new Map(rows.map(({ subject, number }) => [subject, number]));
  const settled = subject => !moving.has(subject) && (changed.get(subject) ?? 0) <= before;
  for (const [subject, number] of [...held]) if (settled(subject) && real.get(subject) !== number) { held.delete(subject); say({ subject }); }
  for (const [subject, number] of real) if (settled(subject) && !held.has(subject)) { held.set(subject, number); say({ subject, number, given: true }); }
  for (const [subject, rank] of changed) if (rank <= before) changed.delete(subject);
  if (!held.has(tasks) && !closing && !moving.has(tasks)) { jobs.push({ subject: tasks }); pump(); }
}

let renewed = 0;
let checking;
/** Un doute du fil principal avance le prochain renouvellement, jamais plus de deux fois par seconde : des demandes refusées en série ne chargent rien. */
function check() {
  if (checking || closing) return;
  checking = setTimeout(() => { checking = undefined; if (pod !== undefined && !closing) renew().catch(report); }, Math.max(0, renewed + 500 - clock()));
}

let reading;
/** Une lecture à la fois ; un signal arrivé entre-temps en demande une autre. */
async function readNews() {
  if (reading) { reading.again = true; return; }
  if (pod === undefined || closing) return;
  reading = { again: false };
  try {
    do {
      reading.again = false;
      const { news, missed, more } = await reader.read((...asked) => mail.query(...asked), pod);
      if (missed) say({ missed: true });
      if (news.length) say({ news });
      if (more) reading.again = true;
    } while (reading.again && pod !== undefined);
  } catch (error) { report(error); } finally { reading = undefined; }
}
/** Sur la liaison des annonces, jamais sur celle du bail. */
async function prune() {
  if (!held.has(tasks)) return;
  // Par petits lots : chacun aboutit dans son délai, même après un afflux.
  for (let lots = 0; lots < 200 && !closing; lots++) {
    const [{ gone }] = await mail.query("WITH old AS (DELETE FROM cv_news WHERE rank IN (SELECT rank FROM cv_news WHERE at < now() - $1 * interval '1 millisecond' ORDER BY at LIMIT 2000) RETURNING 1) SELECT count(*)::integer AS gone FROM old", [newsLife]);
    if (gone < 2000) return;
  }
}

/** Prend, ou dit qui tient. `busy` : une écriture ou une panne empêche de le savoir, à redemander. */
async function take(job, work) {
  const { rank, subject } = job;
  job.limit ??= clock() + 2 * life;
  touch(subject);
  for (;;) {
    const mine = pod;
    if (mine === undefined) return say({ rank, subject, busy: true });
    if (held.has(subject)) return say({ rank, subject, number: held.get(subject) });
    try {
      const [found] = await work.query('SELECT holder::text, lease::text, called, host, door FROM cv_take($1, $2)', [subject, mine], 3500);
      touch(subject);
      if (pod !== mine) continue;
      if (!found) return say({ rank, subject, unknown: true });
      if (found.holder !== mine) return say({ rank, subject, owner: { name: found.called, address: found.host, port: found.door } });
      held.set(subject, found.lease);
      return say({ rank, subject, number: found.lease });
    } catch (error) {
      // CV004 : PostgreSQL ne reconnaît plus ce pod ; le prochain battement le constate.
      if (error.code !== '55P03') report(error);
      if (closing || clock() > job.limit || error.code === 'CV004' || error.code === '42883') return say({ rank, subject, busy: true });
      return true; // À redemander : la liaison sert d’abord à d’autres tableaux.
    }
  }
}
async function leave({ rank, subject, heir = null }, work) {
  const mine = pod;
  touch(subject);
  const known = held.delete(subject);
  let done = false;
  // Sans réponse, un nouvel essai ne fait rien de plus : la ligne n’est plus à ce pod.
  for (const limit = clock() + life; known && mine !== undefined && pod === mine && clock() < limit;) {
    try { done = (await work.query('SELECT cv_leave($1, $2, $3) AS done', [subject, mine, heir], 3500))[0].done; break; }
    catch (error) { if (error.code !== '55P03') report(error); await pause(100); }
  }
  // Un relevé parti pendant ce temps ne doit pas rendre ce qui vient d’être quitté.
  touch(subject);
  // Personne n’a pris la suite : le tableau redevient libre.
  if (heir !== null && !done && pod === mine && !closing) { held.set(subject, ''); return leave({ rank, subject }, work); }
  say({ rank, subject, left: true, done: heir !== null && done });
}

const jobs = [];
/** Une demande par liaison, et une seule à la fois pour un même tableau, dans l’ordre reçu : le tableau dont l’écriture dure ne retient pas les autres. */
function pump() {
  while (works.length) {
    const at = jobs.findIndex(({ subject }) => !moving.has(subject));
    if (at < 0) return;
    const [job] = jobs.splice(at, 1);
    const work = works.pop();
    moving.add(job.subject);
    (job.leave ? leave(job, work) : take(job, work)).catch(error => { report(error); say({ rank: job.rank, subject: job.subject, busy: true }); })
      .then(async again => {
        works.push(work);
        if (again === true) { pump(); await pause(100); jobs.push(job); }
        moving.delete(job.subject);
        pump();
      });
  }
}

async function run() {
  let refused = 0;
  let nextNews = 0;
  let nextPrune = clock() + 5000;
  while (!closing) {
    const started = clock();
    if (stuck()) { lose(); await Promise.race([pause(1000), stopped.promise]); continue; }
    try {
      if (pod === undefined) {
        if (await enroll()) refused = 0;
        else if (!refused) refused = started;
        // Le bail d’un ancien porteur de ce nom finit en `life` : au-delà, il vit.
        else if (started - refused > 3 * life) throw Object.assign(new Error(`Another running pod already has the name ${name}.`), { code: 'pod_name_taken' });
      } else await renew();
      if (pod !== undefined && started >= nextNews) { nextNews = started + newsRelay - 100; void readNews(); }
      if (started >= nextPrune) { nextPrune = started + 60_000; prune().catch(report); }
    } catch (error) {
      if (['42883', '42P01', 'pods_full', 'pod_name_taken'].includes(error.code)) { say({ failed: { code: error.code, message: error.message } }); if (!entered) return; }
      report(error);
      if (pod !== undefined && clock() < deadline) { await pause(100); continue; }
    }
    if (pod !== undefined && clock() >= deadline) lose();
    if (closing) return;
    await Promise.race([pause(pod === undefined ? 250 : Math.max(50, beat - (clock() - started))), stopped.promise]);
  }
}
const stopped = Promise.withResolvers();
/** L’échéance passe même si une demande attend encore sa réponse. */
const watch = setInterval(() => { if (pod !== undefined && clock() >= deadline) lose(); }, 100);

port.on('message', async message => {
  if (message.close) {
    closing = true;
    stopped.resolve();
    clearInterval(watch);
    clearTimeout(checking);
    // Tout rendre d’un coup : ce pod n’écrit plus, et les verrous de ses dernières écritures protègent encore les suivants.
    if (pod !== undefined) await pulse.query('DELETE FROM cv_pods WHERE number = $1', [pod]).catch(report);
    settle(0);
    await Promise.all([pulse, mail, ...works].map(item => item.close()));
    say({ closed: true });
    port.close();
    return;
  }
  if (message.wake) {
    if (wake) return;
    wake = true;
    setImmediate(() => { wake = false; mail.query("SELECT pg_notify('cv_news', '')").catch(report); });
    return;
  }
  if (message.check) { check(); return; }
  if (message.peers) {
    const mine = pod;
    // Sans numéro, la liste serait vide sans être vraie.
    if (mine === undefined) { say({ rank: message.rank, busy: true }); return; }
    mail.query('SELECT name, address, port FROM cv_pods WHERE number <> $1 AND expires > clock_timestamp()', [mine]).then(peers => say(pod === mine ? { rank: message.rank, peers } : { rank: message.rank, busy: true }), error => { report(error); say({ rank: message.rank, busy: true }); });
    return;
  }
  jobs.push(message);
  pump();
});
void run();

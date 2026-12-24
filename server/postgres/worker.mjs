/** Fil annexe : lui seul parle à PostgreSQL (line.mjs). */
import { hostname } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { workerData } from 'node:worker_threads';
import { Pipeline } from './pipeline.mjs';
import { clientOf } from './session.mjs';
import { linkLost } from './refusals.mjs';

const { port, flag } = workerData;
/** Une instruction ou une transaction oubliée ne tient pas la base ; line.mjs attend un peu plus longtemps. */
const limits = { statement_timeout: '30s', idle_in_transaction_session_timeout: '60s' };
/** Une session coupée d’un seul côté garde le verrou 25 s au plus (session.mjs) : attendre davantage avant de croire à un autre Canevif. */
const succession = 32_000;
const connections = new Map();
const failure = (code, message) => Object.assign(new Error(message), { code });
const lost = reason => failure(linkLost, reason);

async function connect(connection) {
  const client = clientOf(connection.location, limits);
  client.on('error', error => fallen(connection, client, error));
  client.on('end', () => fallen(connection, client, lost('connexion fermée')));
  await client.connect();
  if (connection.settings) await client.query(connection.settings);
  return client;
}

/** Un seul processus sert : le verrou vit et meurt avec la connexion qui écrit, donc sans lui rien ne s’écrit. */
async function claim(client, epoch) {
  const limit = performance.now() + succession;
  for (;;) {
    const { rows: [{ held }] } = await client.query('SELECT pg_try_advisory_lock(2) AS held');
    if (held) return;
    const { rows: [{ holder, since, epoch: current }] } = await client.query('SELECT holder, since, epoch FROM cv_service');
    // Numéro inchangé : le verrou est encore tenu par notre propre session d’avant la coupure.
    if (performance.now() >= limit || epoch !== undefined && current !== epoch) {
      throw failure('postgres_in_use', `Un autre Canevif sert déjà cette base${holder ? ` (${holder}, depuis ${since.toISOString()})` : ''}. Celui-ci refuse de servir : un seul pod écrit à la fois.`);
    }
    await pause(250);
  }
}
/** Le numéro de service avance à chaque prise : le retrouver inchangé prouve que personne n’a servi entre-temps. */
async function serve(connection, client) {
  await claim(client, connection.epoch);
  if (connection.epoch === undefined) {
    const { rows: [{ epoch }] } = await client.query('UPDATE cv_service SET epoch = epoch + 1, holder = $1, since = now() RETURNING epoch', [hostname()]);
    connection.epoch = epoch;
    return;
  }
  const { rows: [{ epoch }] } = await client.query('SELECT epoch FROM cv_service');
  if (epoch !== connection.epoch) throw failure('postgres_in_use', 'Un autre Canevif a servi cette base pendant la coupure : celui-ci s’arrête.');
}

function fallen(connection, client, error) {
  if (connection.client !== client) return;
  connection.client = undefined;
  connection.link++;
  connection.named = new Set();
  for (const reject of connection.waiting) reject(lost(error.code ?? 'connexion coupée')); // Le fil appelant dort : il lui faut une réponse.
  client.end().catch(() => {});
  if (connection.serves && !connection.closing) void recover(connection);
}
async function recover(connection) {
  for (let delay = 100; !connection.closing; delay = Math.min(delay * 2, 2000)) {
    let client;
    try {
      client = await connect(connection);
      await serve(connection, client);
      connection.client = client;
      return;
    } catch (error) {
      client?.end().catch(() => {});
      if (error.code === 'postgres_in_use') { connection.evicted = error; return; }
    }
    await pause(delay);
  }
}

/** `link` nomme la connexion sur laquelle une transaction a commencé : sur une autre, sa suite s’écrirait seule. */
function reach({ id, link }) {
  const connection = connections.get(id);
  if (connection?.evicted) throw connection.evicted;
  if (!connection?.client || link !== undefined && link !== connection.link) throw lost('transaction interrompue');
  return connection;
}
function send(connection, work) {
  // Plusieurs à la fois : une fin de transaction part sans attendre, et ne doit pas effacer la demande suivante.
  let waiting;
  return new Promise((resolve, reject) => {
    waiting = reject;
    connection.waiting.add(reject);
    work(connection.client).then(resolve, error => {
      // « pg » nomme mal une connexion fermée en pleine requête ; seule une réponse de PostgreSQL porte sa gravité.
      // Un arrêt du serveur (57P…) ou une erreur de liaison (08…) en porte une aussi, mais la connexion est finie.
      reject(error.severity && !/^(?:08|57P)/u.test(error.code) ? error : lost(error.code ?? error.message));
    });
  }).finally(() => connection.waiting.delete(waiting));
}

const operations = {
  async open({ id, location }) {
    const connection = { location, serves: false, named: new Set(), waiting: new Set(), link: 1 };
    const client = await connect(connection).catch(error => { throw failure('postgres_unreachable', `PostgreSQL refuse la connexion ou ne répond pas : ${error.code ?? ''} ${error.message}`); });
    connection.client = client;
    connections.set(id, connection);
  },
  /** Prend le verrou d’unique processus qui sert, et le reprendra après une coupure. */
  async serve({ id }) {
    const connection = reach({ id });
    await serve(connection, connection.client);
    connection.serves = true;
  },
  async run({ id, link, steps }) {
    const connection = reach({ id, link });
    const results = await send(connection, client => new Promise((resolve, reject) => {
      client.query(new Pipeline(steps, connection.named, (error, found) => error ? reject(error) : resolve(found)));
    }));
    return { link: connection.link, results };
  },
  async script({ id, link, text }) {
    const connection = reach({ id, link });
    await send(connection, client => client.query(text));
    return { link: connection.link };
  },
  /** Réglages de la session, rejoués après une coupure. */
  async settle({ id, text }) {
    const connection = connections.get(id);
    connection.settings = text;
    await send(reach({ id }), client => client.query(text));
  },
  cut({ id }) { connections.get(id)?.client?.connection.stream.destroy(); },
  async close({ id }) {
    const connection = connections.get(id);
    connections.delete(id);
    if (!connection) return;
    connection.closing = true;
    await connection.client?.end().catch(() => {});
  },
};

// Un fil annexe qui tombe réveille d’abord celui qui l’attend.
process.on('exit', () => { Atomics.store(flag, 0, -1); Atomics.notify(flag, 0); });

port.on('message', async ({ rank, operation, input }) => {
  let reply;
  try { reply = { rank, value: await operations[operation](input) }; }
  catch (error) {
    const { code, message, detail, table, column, constraint, where, rank: at } = error;
    reply = { rank, error: { code, message, detail, table, column, constraint, where, rank: at } };
  }
  if (rank === undefined) return;
  port.postMessage(reply);
  Atomics.store(flag, 0, rank);
  Atomics.notify(flag, 0);
});

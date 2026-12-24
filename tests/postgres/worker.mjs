/** Fil annexe du pont : lui seul parle à PostgreSQL ; le fil appelant dort jusqu’à sa réponse (sqlite.mjs). */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import pg from 'pg';

const { port, flag, host } = workerData;
const library = readFileSync(new URL('../../server/postgres/compatibility.sql', import.meta.url), 'utf8')
  + readFileSync(new URL('./bridge.sql', import.meta.url), 'utf8');
const version = createHash('sha256').update(library).update(readFileSync(new URL('../../server/postgres/dialect.mjs', import.meta.url)))
  .digest('hex').slice(0, 12);
const base = `cvbase_${version}`;
const connections = new Map();
let admin;

const numbers = new Set([20, 21, 23, 700, 701, 1700]);
function decode(value, type) {
  if (value === null) return null;
  if (numbers.has(type)) {
    const number = Number(value);
    return type === 20 && !Number.isSafeInteger(number) ? BigInt(value) : number;
  }
  if (type === 16) return value === 't' ? 1 : 0;
  if (type === 17) return new Uint8Array(Buffer.from(value.slice(2), 'hex'));
  return value;
}

/** Plusieurs instructions en un seul aller-retour. Hors transaction, PostgreSQL les valide ou les annule ensemble. */
class Pipeline {
  constructor(steps, named, done) { this.steps = steps; this.named = named; this.done = done; this.results = []; this.current = { rows: [], count: 0 }; }
  submit(connection) {
    this.fresh = [];
    this.accepted = 0; // Une requête acceptée puis refusée à l’exécution reste préparée.
    this.connection = connection;
    connection.on('parseComplete', this.count_ = () => { this.accepted++; });
    connection.stream.cork();
    for (const { name = '', text, values = [] } of this.steps) {
      if (!name || !this.named.has(name)) { connection.parse({ name, text, types: [] }); this.fresh.push(name); if (name) this.named.add(name); }
      connection.bind({ statement: name, values: values.map(value => value instanceof Uint8Array ? Buffer.from(value) : value), binary: false, valueMapper: value => value });
      connection.describe({ type: 'P', name: '' });
      connection.execute({ portal: '' });
    }
    connection.sync();
    connection.stream.uncork();
  }
  handleRowDescription({ fields }) { this.types = fields.map(field => field.dataTypeID); }
  handleDataRow({ fields }) { this.current.rows.push(fields.map((value, index) => decode(value, this.types[index]))); }
  handleCommandComplete({ text }) {
    this.current.count = Number(/(\d+)$/u.exec(text)?.[1] ?? 0);
    this.results.push(this.current);
    this.current = { rows: [], count: 0 };
  }
  handleEmptyQuery() { this.results.push(this.current); }
  handleError(error) { this.failed = true; this.connection.off('parseComplete', this.count_); for (const name of this.fresh.slice(this.accepted)) this.named.delete(name); this.done(Object.assign(error, { rank: this.results.length })); }
  handleReadyForQuery() { this.connection.off('parseComplete', this.count_); if (!this.failed) this.done(null, this.results); }
}

const pipeline = (connection, steps) => new Promise((resolve, reject) => {
  connection.lost = reject; // Une connexion coupée doit répondre, sinon le fil appelant dormirait.
  connection.client.query(new Pipeline(steps, connection.named, (error, results) => error ? reject(error) : resolve(results)));
});

async function connect(database, settings = '') {
  const client = new pg.Client({ host, user: 'canevif', database, options: `-c client_min_messages=error -c plan_cache_mode=force_generic_plan ${settings}` });
  const connection = { client, named: new Set() };
  client.on('error', error => connection.lost?.(error));
  await client.connect();
  return connection;
}
async function administrator() { return (admin ??= connect('postgres')).then(({ client }) => client); }

/** Un modèle par schéma : le créer prend une demi-seconde, le recopier quelques centièmes. */
async function template(name, source, build) {
  const client = await administrator();
  const known = async () => (await client.query('SELECT 1 FROM pg_database WHERE datname = $1 AND datistemplate', [name])).rowCount;
  if (await known()) return;
  await client.query("SELECT pg_advisory_lock(hashtext('canevif-modele'))");
  try {
    if (await known()) return;
    await client.query(`DROP DATABASE IF EXISTS ${name}`);
    await client.query(`CREATE DATABASE ${name} TEMPLATE ${source}`);
    const { client: writer } = await connect(name);
    try { await build(writer); } finally { await writer.end(); }
    await client.query(`ALTER DATABASE ${name} IS_TEMPLATE true`);
  } finally { await client.query("SELECT pg_advisory_unlock(hashtext('canevif-modele'))"); }
}

const operations = {
  async create({ hash, script, log, path }) {
    const client = await administrator();
    await template(base, 'template0', writer => writer.query(library));
    let source = base;
    if (hash) {
      source = `cvt_${version}_${hash.slice(0, 24)}`;
      await template(source, base, async writer => {
        await writer.query(`BEGIN; ${script}; COMMIT`);
        await writer.query('INSERT INTO cv_log (seq, sql) SELECT ordinality, value FROM json_array_elements_text($1::json) WITH ORDINALITY', [JSON.stringify(log)]);
      });
    }
    const name = `cv_${randomUUID().replaceAll('-', '')}`;
    await client.query(`CREATE DATABASE ${name} TEMPLATE ${source}`);
    await client.query('INSERT INTO canevif_essais (name, path) VALUES ($1, $2)', [name, path]);
    return name;
  },
  async copy({ from, path }) {
    const client = await administrator();
    const name = `cv_${randomUUID().replaceAll('-', '')}`;
    await client.query(`CREATE DATABASE ${name} TEMPLATE ${from}`);
    await client.query('INSERT INTO canevif_essais (name, path) VALUES ($1, $2)', [name, path]);
    return name;
  },
  async open({ id, name, settings }) { connections.set(id, await connect(name, settings)); },
  run: ({ id, steps }) => pipeline(connections.get(id), steps),
  async script({ id, text }) { await connections.get(id).client.query(text); },
  async close({ id }) { const connection = connections.get(id); connections.delete(id); await connection?.client.end(); },
  async drop({ name }) { await (await administrator()).query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); },
};

/** CANEVIF_TEST_DELAY : millisecondes ajoutées à chaque réponse attendue, pour imiter le réseau. */
const delay = Number(process.env.CANEVIF_TEST_DELAY ?? 0);
port.on('message', async ({ operation, silent, ...input }) => {
  let answer;
  if (silent) { operations[operation](input).catch(() => {}); return; }
  const until = performance.now() + delay;
  try { answer = { value: await operations[operation](input) }; }
  catch (error) {
    const { code, message, detail, table, column, constraint, where, rank } = error;
    answer = { error: { code, message, detail, table, column, constraint, where, rank } };
  }
  while (performance.now() < until) await new Promise(setImmediate); // Une minuterie arrondirait à plus d’une milliseconde.
  port.postMessage(answer);
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
});
parentPort.postMessage('ready');

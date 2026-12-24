/**
 * DatabaseSync au-dessus de PostgreSQL, pour jouer la suite du produit sans toucher ni au serveur ni aux essais (lot 44, tranche 2).
 * Jamais en production : chaque requête endort le fil appelant.
 *
 * Une base SQLite vide en mémoire, l’« ombre », reçoit les mêmes CREATE : elle répond sur le schéma (sqlite_schema, PRAGMA table_info…),
 * juge la syntaxe et nomme les colonnes. Toutes les lignes sont dans PostgreSQL, sauf avant la première insertion : une base encore vide
 * n’existe que dans l’ombre, pour que toutes les bases au même schéma se copient d’un modèle.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { Schema, tokenize, translate } from '../../server/postgres/dialect.mjs';
import { Footprints } from '../../server/postgres/footprint.mjs';
import { announced } from '../../server/postgres/foresight.mjs';
import { RoundTrips } from '../../server/postgres/round-trips.mjs';

const native = process.getBuiltinModule('node:sqlite');
export const { constants } = native;
const host = new URL(import.meta.url).search.slice(1);
const shadows = join(host, 'ombres');
const marker = 'canevif-postgres';
const digest = text => createHash('sha256').update(text).digest('hex');

export class SqliteOnly extends Error { constructor(reason) { super(`Propre à SQLite : ${reason}`); this.code = 'CANEVIF_SQLITE_ONLY'; } }

function sqliteError(errcode, message, cause) {
  const primary = { 1: 'SQL logic error', 5: 'database is locked', 8: 'attempt to write a readonly database', 14: 'unable to open database file',
    19: 'constraint failed', 25: 'column index out of range', 26: 'file is not a database' }[errcode & 0xff] ?? 'SQL logic error';
  return Object.assign(new Error(message ?? primary, cause && { cause }), { code: 'ERR_SQLITE_ERROR', errcode, errstr: primary });
}
const closed = message => Object.assign(new Error(message), { code: 'ERR_INVALID_STATE' });

/** Le refus de PostgreSQL, dit comme SQLite le dirait : le serveur lit le code et parfois le message. */
function translated(error, statement) {
  const { code, message, detail = '', table, column, constraint = '', where } = error;
  if (code === 'CV001') return sqliteError(1811, message);
  if (code === '23505') {
    const columns = /^Key \(([^=]*)\)=/u.exec(detail)?.[1];
    const plain = columns && !/[():]/u.test(columns);
    return sqliteError(constraint.endsWith('_pkey') ? 1555 : 2067, `UNIQUE constraint failed: ${plain ? columns.split(', ').map(item => `${table}.${item.replaceAll('"', '')}`).join(', ') : `index '${constraint}'`}`);
  }
  if (code === '23503') return sqliteError(787, 'FOREIGN KEY constraint failed');
  if (code === '23514') return sqliteError(275, `CHECK constraint failed: ${constraint}`);
  if (code === '23502') return sqliteError(1299, `NOT NULL constraint failed: ${table}.${column}`);
  if (code === 'CV002') return sqliteError(3091, message);
  if (code === '55P03') return sqliteError(5);
  if (code === '40001') return sqliteError(517, 'database is locked');
  if (code === '25006') return sqliteError(8);
  const failure = sqliteError(1, `PostgreSQL ${code ?? ''} : ${message}${detail ? ` (${detail})` : ''}\n    ${where ?? ''}\n    ${statement?.slice(0, 1500) ?? ''}`);
  failure.postgres = code ?? 'liaison perdue';
  return failure;
}

let line;
async function openLine() {
  const { port1, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { port: port2, flag, host }, transferList: [port2], execArgv: [], stdout: false });
  worker.unref();
  port1.unref();
  return { port: port1, flag, worker };
}
function call(operation, input, statement) {
  const { port, flag } = line;
  if (process.env.CANEVIF_TRACE) process.stderr.write(`${performance.now().toFixed(0)} ${operation} ${JSON.stringify(input).slice(0, 220)}\n`);
  Atomics.store(flag, 0, 0);
  port.postMessage({ operation, ...input });
  // Le réveil de l’appel précédent peut arriver en retard : seul le drapeau dit que cette réponse est là.
  while (!Atomics.load(flag, 0)) if (Atomics.wait(flag, 0, 0, 120_000) === 'timed-out') throw new Error(`Le pont ne répond plus : ${operation} ${statement ?? ''}`);
  const { value, error } = receiveMessageOnPort(port).message;
  if (error) throw Object.assign(translated(error, statement), { rank: error.rank });
  return value;
}
/** Fait partir une instruction sans attendre sa réponse : la fin d’une transaction qui n’a rien écrit. */
function tell(operation, input) { line.port.postMessage({ operation, ...input, silent: true }); }
line = await openLine();
/** CANEVIF_ONE_BY_ONE=1 rend le pont d’avant : une instruction par aller-retour, pour comparer. */
const grouping = !process.env.CANEVIF_ONE_BY_ONE;

const transactionWords = new Set(['begin', 'commit', 'end', 'rollback', 'savepoint', 'release']);
/** Sépare les instructions, numérote les paramètres comme SQLite et dit de quoi il s’agit. */
function parse(sql) {
  let tokens;
  try { tokens = tokenize(sql); } catch { return [{ sql, type: 'read', tokens: [], names: [], count: 0, refused: true }]; }
  const statements = [];
  let start = 0;
  for (let index = 0; index <= tokens.length; index++) {
    const token = tokens[index];
    if (token && !(token.kind === 'op' && token.text === ';')) continue;
    const part = tokens.slice(start, index);
    const words = part.slice(0, 4).map(item => item.low);
    if (token && words[0] === 'create' && words.includes('trigger') && !(part.at(-1).low === 'end' && part.at(-2)?.text === ';')) continue;
    start = index + 1;
    if (part.length) statements.push(describe(sql.slice(part[0].start, part.at(-1).end), part, words));
  }
  return statements;
}
function describe(sql, tokens, words) {
  const [first] = words;
  let type = 'read';
  if (transactionWords.has(first)) type = 'transaction';
  else if (first === 'pragma') type = 'pragma';
  else if (first === 'explain' || tokens.some(item => item.kind !== 'string' && /^(?:sqlite_(?:temp_)?(?:schema|master)|pragma_(?!data_version)|library_search_fts_)/u.test(item.low ?? item.text))) type = 'schema';
  else if (['create', 'drop', 'alter', 'reindex', 'vacuum', 'analyze'].includes(first)) type = 'ddl';
  else if (['insert', 'update', 'delete', 'replace'].includes(first)) type = 'write';
  else if (first === 'with') {
    let depth = 0;
    if (tokens.some(item => { if (item.text === '(' && item.kind === 'op') depth++; if (item.text === ')' && item.kind === 'op') depth--; return !depth && ['insert', 'update', 'delete'].includes(item.low); })) type = 'write';
  }
  const names = [];
  let count = 0;
  for (const item of tokens) {
    if (item.kind !== 'param') continue;
    if (item.text === '?') item.key = ++count;
    else if (item.text[0] === '?') { item.key = Number(item.text.slice(1)); count = Math.max(count, item.key); }
    else { item.key = item.text.slice(1); if (!names.some(known => known?.key === item.key)) names[count++] = item; }
  }
  return { sql, type, tokens, words, names, count };
}
const parsed = new Map();
function statementsOf(sql) {
  let known = parsed.get(sql);
  if (!known) { known = parse(sql); if (parsed.size > 5000) parsed.clear(); parsed.set(sql, known); }
  return known;
}

const kindOf = value => {
  if (value === null) return 'null';
  if (typeof value === 'string') return 'text';
  if (typeof value === 'bigint') return 'int';
  if (typeof value === 'number') return Number.isSafeInteger(value) ? 'number' : 'real';
  if (ArrayBuffer.isView(value)) return 'blob';
};
function bound(statement, args) {
  const values = new Map();
  const list = [...args];
  if (list.length && list[0] !== null && typeof list[0] === 'object' && !ArrayBuffer.isView(list[0])) {
    const known = new Set(statement.names.filter(Boolean).map(item => item.key));
    for (const [key, value] of Object.entries(list.shift())) {
      const name = known.has(key) ? key : key.slice(1);
      if (!known.has(name)) throw closed(`Unknown named parameter '${key}'`);
      values.set(name, value);
    }
  }
  let position = 1;
  for (const value of list) {
    while (statement.names[position - 1]) position++;
    if (position > statement.count) throw sqliteError(25);
    values.set(position++, value);
  }
  const kinds = {};
  let at = 0;
  for (let index = 1; index <= statement.count; index++) {
    const key = statement.names[index - 1]?.key ?? index;
    const value = values.has(key) ? values.get(key) : null;
    at++;
    const kind = kindOf(value);
    if (!kind) throw Object.assign(new TypeError(`Provided value cannot be bound to SQLite parameter ${at}.`), { code: 'ERR_INVALID_ARG_TYPE' });
    kinds[key] = kind;
    values.set(key, value);
  }
  return { values, kinds };
}

/** Ce qu’un schéma donne à la traduction ; partagé par toutes les bases qui ont reçu les mêmes instructions. */
const states = new Map();
const chain = (hash, sql) => digest(`${hash}\n${sql}`);
const catalog = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'sqlite_sequence' AND name NOT LIKE '%\\_fts\\_%' ESCAPE '\\'";
function stateOf(hash, shadow) {
  let state = states.get(hash);
  if (!state) {
    state = { hash, schema: new Schema(), pending: [], cache: new Map() };
    for (const { sql } of shadow.prepare(`${catalog} AND type = 'table'`).all()) {
      for (const link of translate(sql, { schema: state.schema }).links) state.pending.push(link);
    }
    state.pending = state.pending.filter(link => !shadow.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND lower(name) = lower(?)").get(link.target));
    for (const { sql } of shadow.prepare(`${catalog} AND type = 'view'`).all()) translate(sql, { schema: state.schema });
    states.set(hash, state);
  }
  return state;
}

const footprints = new Map(); // Par schéma, déclencheurs temporaires compris.

const guard = name => `position(${`',${name},'`} in coalesce(current_setting('cv.temps', true), '')) > 0`;
const live = new Set();
function isOpening() {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 60;
  const { stack } = new Error();
  Error.stackTraceLimit = stackTraceLimit;
  return /\b(?:createStore|installSchema)\b.*\bstore\.mjs/u.test(stack);
}
let ids = 0;

export class DatabaseSync {
  #path; #memory; #readOnly; #shadow; #hash = digest(''); #generation; #log = []; #temps = []; #virgin = false; #id; #name; #size = 0;
  #open = false; #transaction = false; #writer = false; #marks = []; #timeout; #foreignKeys; #queryOnly = false; #journal = 'delete';
  #changes = 0; #own = 0; #ownPending = 0; #names = new Map(); #synchronous = 2; #ddl = false;

  constructor(path, { readOnly = false, enableForeignKeyConstraints = true, timeout = 0, open = true } = {}) {
    this.#path = path instanceof URL ? fileURLToPath(path) : String(path);
    if (this.#path.startsWith('file:')) this.#path = fileURLToPath(new URL(this.#path)); // Avec « ?immutable=1 ».
    this.#memory = this.#path === ':memory:';
    if (!this.#memory) this.#path = resolve(this.#path);
    this.#readOnly = readOnly;
    this.#foreignKeys = enableForeignKeyConstraints;
    this.#timeout = timeout;
    if (open) this.open();
  }
  get isOpen() { return this.#open; }
  get isTransaction() { this.#ready(); return this.#transaction; }
  location() { return this.#memory ? null : this.#path; }
  /** Seule l’horloge se remplace : quelques essais la tiennent pour jouer une échéance à la milliseconde. */
  function(name, ...rest) {
    if (name === 'unixepoch') { this.#clock = rest.at(-1); return; }
    throw new SqliteOnly(`fonction JavaScript ${name} dans une requête`);
  }
  aggregate(name) { throw new SqliteOnly(`agrégat JavaScript ${name}`); }

  open() {
    if (this.#open) throw closed('database is already open');
    if (!this.#memory) {
      for (const other of live) if (other.#virgin && other.#path === this.#path) other.#materialize();
      if (this.#readOnly && !existsSync(this.#path)) throw sqliteError(14);
      try { closeSync(openSync(this.#path, this.#readOnly ? 'r' : 'a')); } catch { throw sqliteError(14); }
    }
    const head = this.#memory ? '' : readFileSync(this.#path, 'latin1');
    if (head) {
      const [, name, inode] = new RegExp(`^${marker} (\\w+) (\\d+)\n`, 'u').exec(head) ?? [];
      if (!name) throw sqliteError(26);
      if (Number(inode) !== statSync(this.#path).ino) throw new SqliteOnly('copie du fichier de la base');
      this.#name = name;
      this.#connect();
      this.#load(head.length);
    } else {
      this.#shadow = new native.DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
      this.#virgin = true;
      if (!this.#memory) setImmediate(() => { if (this.#virgin && this.#open && !this.#transaction) this.#materialize(); }).unref();
    }
    this.#open = true;
    live.add(this);
  }
  close() {
    this.#ready();
    if (this.#transaction) this.#control(['rollback']);
    if (this.#virgin && !this.#memory && existsSync(this.#path)) this.#materialize();
    this.#open = false;
    live.delete(this);
    this.#shadow.close();
    if (this.#file) rmSync(this.#file, { force: true });
    if (this.#id) call('close', { id: this.#id });
    if (this.#memory && this.#name) call('drop', { name: this.#name });
  }
  [Symbol.dispose]() { if (this.#open) this.close(); }
  #ready() { if (!this.#open) throw closed('database is not open'); }

  #connect() {
    this.#id = `c${++ids}`;
    this.#names = new Map();
    call('open', { id: this.#id, name: this.#name });
    this.#settings();
  }
  #settings() {
    if (this.#virgin || !this.#id) return;
    const reading = this.#readOnly || this.#queryOnly;
    call('script', { id: this.#id, text: `SET lock_timeout = ${Math.max(1, this.#timeout)}; SET session_replication_role = ${this.#foreignKeys ? 'origin' : 'replica'};
      SET default_transaction_read_only = ${reading ? 'on' : 'off'};${this.#transaction ? `SET transaction_read_only = ${reading ? 'on' : 'off'};` : ''}
      SELECT set_config('cv.temps', '${this.#temps.length ? `,${this.#temps.join(',')},` : ''}', false)` });
  }
  /** Relit le journal du schéma d’une base existante, ou ce qu’une autre connexion vient d’y ajouter. */
  #load(size) {
    const known = this.#log.length;
    const added = call('run', { id: this.#id, steps: [{ text: 'SELECT sql FROM cv_log WHERE seq > $1 ORDER BY seq', values: [String(known)] }] })[0].rows.map(([sql]) => sql);
    let hash = this.#hash;
    for (const sql of added) hash = chain(hash, sql);
    const replayed = added.filter(sql => !/^PRAGMA journal_mode/u.test(sql));
    if (known) for (const sql of replayed) this.#shadow.exec(sql);
    else {
      mkdirSync(shadows, { recursive: true, mode: 0o777 });
      const file = join(shadows, `${hash}.sqlite`);
      const mine = join(shadows, `${process.pid}-${ids}-${Date.now()}.sqlite`);
      if (existsSync(file)) copyFileSync(file, mine);
      this.#shadow = new native.DatabaseSync(mine, { enableForeignKeyConstraints: false });
      this.#shadow.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA locking_mode = EXCLUSIVE');
      if (!existsSync(file)) {
        this.#shadow.exec(`BEGIN; ${replayed.join(';\n')}; COMMIT`);
        copyFileSync(mine, `${mine}.modele`);
        renameSync(`${mine}.modele`, file);
      }
      this.#file = mine; // SQLite refuse d’écrire dans un fichier déjà effacé.
    }
    this.#log.push(...added);
    for (const sql of added) this.#journal = /^PRAGMA journal_mode = (\w+)/u.exec(sql)?.[1] ?? this.#journal;
    this.#hash = hash;
    this.#size = size;
  }
  /** Le fichier témoin gagne un octet par changement de schéma : une autre connexion le voit sans interroger la base. */
  #refresh() {
    if (this.#virgin || this.#memory) return;
    let size;
    try { ({ size } = statSync(this.#path)); } catch { return; }
    if (size !== this.#size) this.#load(size);
  }

  get #state() { return stateOf(this.#hash, this.#shadow); }

  /** Passe de l’ombre à PostgreSQL. */
  #materialize() {
    if (this.#transaction) return this.#materializeInside();
    const script = this.#script();
    const hash = digest(this.#hash + this.#temps.join());
    this.#name = call('create', { hash, script, log: this.#log, path: this.#memory ? '' : this.#path }, script);
    this.#virgin = false;
    if (!this.#memory) {
      const head = `${marker} ${this.#name} ${statSync(this.#path).ino}\n${'.'.repeat(this.#log.length)}`;
      writeFileSync(this.#path, head);
      this.#size = head.length;
    }
    this.#connect();
  }
  #materializeInside() {
    // Une transaction ouverte sur une base encore vide : ce qui la précède vient du modèle, le reste rejoue.
    const marks = this.#marks;
    const rest = this.#log.slice(marks[0].log);
    const temps = this.#temps.slice(marks[0].temps);
    const mode = marks[0].mode;
    if (marks.length > 1) throw new Error('Pont : point de reprise ouvert avant la première insertion');
    this.#control(['rollback']);
    this.#materialize();
    this.#control(['begin', mode]);
    for (const sql of [...rest, ...temps.map(({ sql: text }) => text)]) this.exec(sql);
  }
  #script() {
    const { schema } = this.#state;
    const objects = this.#shadow.prepare(catalog).all();
    const of = type => objects.filter(item => item.type === type);
    const links = [];
    const out = [];
    for (const { sql } of of('table')) { const result = translate(sql, { schema: new Schema(schema) }); out.push(...result.statements); links.push(...result.links); }
    for (const { name } of of('table')) {
      if (/_fts$/u.test(name)) continue;
      for (const row of this.#shadow.prepare(`SELECT * FROM "${name}"`).all()) {
        out.push(translate(`INSERT INTO "${name}" (${Object.keys(row).map(column => `"${column}"`).join(', ')}) VALUES (${Object.values(row).map(value => value === null ? 'NULL' : typeof value === 'number' ? value : `'${String(value).replaceAll("'", "''")}'`).join(', ')})`, { schema }).statements[0]);
      }
    }
    for (const { sql } of of('index')) out.push(...translate(sql, { schema }).statements);
    out.push(...links.filter(({ target }) => schema.tables.has(target.toLowerCase())).map(({ sql }) => sql));
    for (const type of ['view', 'trigger']) for (const { sql } of of(type)) out.push(...translate(sql, { schema: new Schema(schema) }).statements);
    for (const { sql } of this.#temps) out.push(...translate(sql, { schema, temporary: guard }).statements);
    out.push('SELECT cv_always()');
    return out.join(';\n');
  }

  // Transactions, menées de front dans l’ombre, qui rend ainsi son ancien schéma à une annulation.
  #control(words) {
    const [first, second, third] = words;
    if (first === 'begin') {
      if (this.#transaction) throw sqliteError(1, 'cannot start a transaction within a transaction');
      if (!this.#virgin) {
        const immediate = second === 'immediate' || second === 'exclusive';
        try { call('script', { id: this.#id, text: immediate ? 'BEGIN; SELECT pg_advisory_xact_lock(1)' : 'BEGIN ISOLATION LEVEL REPEATABLE READ' }); }
        catch (error) { call('script', { id: this.#id, text: 'ROLLBACK' }); throw error; }
        this.#locked = immediate;
        this.#refresh();
      }
      this.#marks = [this.#mark('', second)];
      this.#transaction = true;
      this.#shadow.exec('BEGIN');
      return;
    }
    if (first === 'savepoint') {
      if (!this.#transaction) { this.#control(['begin']); this.#marks[0].implicit = second; }
      if (!this.#virgin) call('script', { id: this.#id, text: `SAVEPOINT sp_${second}` });
      this.#marks.push(this.#mark(second));
      this.#shadow.exec(`SAVEPOINT ${second}`);
      return;
    }
    const back = first === 'rollback' && words.includes('to');
    if (first === 'release' || back) {
      const name = words.filter(word => !['release', 'rollback', 'to', 'savepoint', 'transaction'].includes(word))[0];
      const at = this.#marks.findLastIndex((mark, index) => index && mark.name === name);
      if (at < 0) throw sqliteError(1, `no such savepoint: ${name}`);
      if (!this.#virgin) call('script', { id: this.#id, text: `${back ? 'ROLLBACK TO' : 'RELEASE'} sp_${name}` });
      this.#shadow.exec(`${back ? 'ROLLBACK TO' : 'RELEASE'} ${name}`);
      if (back) this.#restore(this.#marks[at]);
      this.#marks.length = back ? at + 1 : at;
      if (!back && this.#marks.length === 1 && this.#marks[0].implicit) this.#control(['commit']);
      return;
    }
    if (!this.#transaction) throw sqliteError(1, `cannot ${first === 'rollback' ? 'rollback' : 'commit'} - no transaction is active`);
    const [mark] = this.#marks;
    const undo = first === 'rollback';
    // Un COMMIT refusé annule tout dans PostgreSQL ; dans SQLite, la transaction reste ouverte et attend un ROLLBACK.
    try { if (!this.#virgin && !this.#refused) call('script', { id: this.#id, text: undo ? 'ROLLBACK' : 'COMMIT' }); }
    catch (error) { this.#refused = true; throw error; }
    this.#refused = false;
    this.#transaction = this.#locked = false;
    this.#shadow.exec(undo ? 'ROLLBACK' : 'COMMIT');
    if (undo) this.#restore(mark);
    else { if (this.#writer) this.#own++; this.#announce(mark.log); }
    this.#writer = false;
    this.#marks = [];
  }
  #locked = false; #clock; #file; #refused = false;
  #mark(name, mode) { return { name, mode, hash: this.#hash, log: this.#log.length, temps: this.#temps.length }; }
  #restore(mark) { this.#hash = mark.hash; this.#log.length = mark.log; this.#temps.length = mark.temps; }
  #announce(before) {
    const added = this.#log.length - before;
    if (!added || this.#virgin || this.#memory) return;
    try { appendFileSync(this.#path, '.'.repeat(added)); this.#size += added; } catch { /* Fichier déjà retiré par l’essai. */ }
  }

  /** Joue des étapes ; dans une transaction, un point de reprise tient lieu de l’annulation d’une seule instruction. */
  #steps(steps, write) {
    const text = steps.at(-1).text;
    if (this.#clock && /unixepoch|cv_now/u.test(text) || this.#clock && write) steps = [{ name: 'cv_clock', text: "SELECT set_config('cv.clock', $1, false)", values: [String(this.#clock('subsec'))] }, ...steps];
    const claim = [{ name: 'cv_lock', text: 'SELECT pg_advisory_xact_lock(1)' }, { name: 'cv_write', text: 'UPDATE cv_meta SET writes = writes + 1' }];
    if (!this.#transaction) {
      const results = call('run', { id: this.#id, steps: write ? [...claim, ...steps] : steps }, text);
      if (write) this.#own++;
      return results.at(-1);
    }
    const save = [{ name: 'cv_save', text: 'SAVEPOINT cv_i' }];
    const release = [{ name: 'cv_release', text: 'RELEASE cv_i' }];
    const first = write && !this.#writer && !(this.#readOnly || this.#queryOnly);
    try {
      const results = call('run', { id: this.#id, steps: [...first ? [...save, ...claim, ...release] : [], ...save, ...steps, ...release] }, text);
      if (first) this.#writer = true;
      return results.at(-2);
    } catch (error) {
      if (first && ![5, 517].includes(error.errcode)) this.#writer = true;
      call('script', { id: this.#id, text: 'ROLLBACK TO cv_i; RELEASE cv_i' });
      throw error;
    }
  }

  #define(statement) {
    const { sql, words } = statement;
    if (['vacuum', 'analyze', 'reindex'].includes(words[0])) return;
    if (this.#readOnly || this.#queryOnly && !words.includes('temp')) throw sqliteError(8);
    this.#generation ??= this.#shadow.prepare('PRAGMA schema_version');
    const generation = () => this.#generation.get().schema_version;
    if (words[0] === 'create' && ['temp', 'temporary'].includes(words[1])) {
      if (words[2] !== 'trigger') throw new SqliteOnly('table temporaire');
      const name = statement.tokens[words[3] === 'if' ? 6 : 3].text;
      if (this.#temps.some(item => item.name === name)) return;
      this.#shadow.exec(sql);
      if (!this.#virgin) {
        const present = call('run', { id: this.#id, steps: [{ text: 'SELECT 1 FROM pg_trigger WHERE tgname = $1', values: [`temp_${name}`] }] })[0].rows.length;
        if (!present) call('script', { id: this.#id, text: `${translate(sql, { schema: this.#state.schema, temporary: guard }).statements.join(';\n')}; SELECT cv_always()` }, sql);
      }
      this.#temps.push({ name, sql, toString: () => name });
      this.#settings();
      return;
    }
    const temporary = words[0] === 'drop' && words[1] === 'trigger' ? this.#temps.findIndex(item => item.name === statement.tokens.at(-1).text) : -1;
    if (temporary >= 0) {
      this.#shadow.exec(sql); // Le déclencheur reste dans PostgreSQL, sans effet pour cette connexion.
      this.#temps.splice(temporary, 1);
      this.#settings();
      return;
    }
    const before = generation();
    if (this.#virgin) {
      if (words[0] !== 'pragma' || !/journal_mode/u.test(sql)) this.#shadow.exec(sql);
      if (generation() !== before || words[0] === 'pragma') { this.#log.push(sql); this.#hash = chain(this.#hash, sql); }
      return;
    }
    this.#shadow.exec('SAVEPOINT cv_ddl');
    try {
      if (words[0] !== 'pragma' || !/journal_mode/u.test(sql)) this.#shadow.exec(sql); // L’ombre n’a pas de journal.
      if (generation() !== before || words[0] === 'pragma') this.#apply(sql, words, statement);
    } catch (error) {
      this.#shadow.exec('ROLLBACK TO cv_ddl; RELEASE cv_ddl');
      throw error;
    }
    this.#shadow.exec('RELEASE cv_ddl');
  }
  #apply(sql, words, { tokens }) {
    const hash = chain(this.#hash, sql);
    const previous = this.#state;
    const type = words[0] === 'pragma' ? 'pragma' : words.find(word => ['table', 'index', 'view', 'trigger'].includes(word));
    const state = { hash, schema: new Schema(previous.schema), pending: [...previous.pending], cache: new Map() };
    const statements = [];
    if (words[0] === 'create') {
      const result = translate(sql, { schema: state.schema });
      statements.push(...result.statements);
      state.pending.push(...result.links);
    } else if (type !== 'pragma') {
      const target = words[0] === 'drop' && words[2] === 'if' ? tokens[4] : tokens[2];
      const result = translate(sql, { schema: state.schema });
      statements.push(...result.statements);
      if (type === 'table') {
        // Une table retirée ou renommée laisse ses références écrites : elles se rattachent à la prochaine table de ce nom.
        const all = () => this.#shadow.prepare(`${catalog} AND type = 'table'`).all();
        state.schema.remove(target.text);
        if (words[0] === 'drop') for (const item of all()) for (const link of translate(item.sql, { schema: new Schema() }).links) {
          if (link.target.toLowerCase() === target.text.toLowerCase()) state.pending.push(link);
        }
        for (const item of all()) if (!state.schema.tables.has(item.name.toLowerCase())) translate(item.sql, { schema: state.schema });
        if (words[0] === 'alter') state.pending.push(...result.links);
      }
    }
    const ready = state.pending.filter(link => state.schema.tables.has(link.target.toLowerCase()) && state.schema.tables.has(link.table.toLowerCase()));
    state.pending = state.pending.filter(link => !ready.includes(link));
    statements.push(...ready.map(link => link.sql));
    const sequence = this.#log.length + 1;
    const text = [...statements, ...type === 'trigger' || type === 'table' ? ['SELECT cv_always()'] : [], `INSERT INTO cv_log VALUES (${sequence}, $canevif_log$${sql}$canevif_log$)`].join(';\n');
    if (this.#transaction) {
      try { call('script', { id: this.#id, text: `SAVEPOINT cv_i; ${text}; RELEASE cv_i` }, text); }
      catch (error) { call('script', { id: this.#id, text: 'ROLLBACK TO cv_i; RELEASE cv_i' }); throw error; }
    } else call('script', { id: this.#id, text: `SELECT pg_advisory_xact_lock(1); ${text}` }, text);
    this.#log.push(sql);
    this.#hash = hash;
    if (!states.has(hash)) states.set(hash, state);
    if (!this.#transaction) this.#announce(this.#log.length - 1);
  }

  #pragma(statement) {
    const { sql, tokens } = statement;
    const name = tokens[1].low;
    const argument = tokens[2] && tokens.slice(3).filter(item => item.text !== ')').map(item => item.text).join('');
    const on = /^(?:on|1|true|yes)$/iu.test(argument ?? '');
    const row = value => [Object.assign(Object.create(null), value)];
    switch (name) {
      case 'foreign_keys':
        if (!argument) return row({ foreign_keys: Number(this.#foreignKeys) });
        if (!this.#transaction && this.#foreignKeys !== on) { this.#foreignKeys = on; this.#settings(); }
        return [];
      case 'busy_timeout':
        if (argument) { this.#timeout = Number(argument); this.#settings(); }
        return row({ timeout: this.#timeout });
      case 'query_only':
        if (!argument) return row({ query_only: Number(this.#queryOnly) });
        this.#queryOnly = on; this.#settings();
        return [];
      case 'journal_mode':
        if (argument && argument.toLowerCase() !== this.#journal && !this.#memory && !this.#readOnly) {
          this.#journal = argument.toLowerCase();
          this.#define({ ...statement, sql: `PRAGMA journal_mode = ${this.#journal}` });
        }
        return row({ journal_mode: this.#memory ? 'memory' : this.#journal });
      case 'synchronous':
        if (argument) { this.#synchronous = { off: 0, normal: 1, full: 2, extra: 3 }[argument.toLowerCase()] ?? Number(argument); return []; }
        return row({ synchronous: this.#synchronous });
      case 'integrity_check': case 'quick_check': return row({ [name]: 'ok' });
      case 'wal_checkpoint': return row({ busy: 0, log: 0, checkpointed: 0 });
      case 'wal_autocheckpoint': case 'trusted_schema': case 'cache_size': return [];
      case 'data_version': return row({ data_version: this.#others() });
      case 'database_list': return row({ seq: 0, name: 'main', file: this.#memory ? '' : this.#path });
      case 'foreign_key_check': return this.#orphans(argument?.replaceAll(/^['"]|['"]$/gu, ''));
      case 'user_version':
        if (argument) { this.#define(statement); return []; }
        return this.#shadow.prepare(sql).all();
      case 'schema_version':
        if (argument) throw new SqliteOnly('écriture de schema_version');
        return this.#shadow.prepare(sql).all();
      case 'table_info': case 'table_xinfo': case 'table_list': case 'index_list': case 'index_info': case 'index_xinfo': case 'foreign_key_list':
        return this.#shadow.prepare(sql).all();
      default: throw new SqliteOnly(`PRAGMA ${name}`);
    }
  }
  #others() {
    if (this.#virgin) return 1;
    const [{ rows: [[writes]] }] = call('run', { id: this.#id, steps: [{ name: 'cv_writes', text: 'SELECT writes FROM cv_meta' }] });
    return 1 + writes - this.#own - Number(this.#writer);
  }
  #orphans(only) {
    if (this.#virgin) return [];
    const quote = text => `"${text}"`;
    const parts = [];
    for (const { name } of this.#shadow.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql IS NOT NULL").all()) {
      if (only && name !== only) continue;
      const keys = Map.groupBy(this.#shadow.prepare('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq').all(name), key => key.id);
      for (const [id, columns] of keys) {
        const parent = columns[0].table;
        const primary = this.#shadow.prepare('SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk').all(parent);
        if (!primary.length) continue;
        parts.push(`SELECT '${name}', '${parent}', ${id} FROM ${quote(name)} c WHERE ${columns.map(key => `c.${quote(key.from)} IS NOT NULL`).join(' AND ')}
          AND NOT EXISTS (SELECT 1 FROM ${quote(parent)} p WHERE ${columns.map((key, index) => `p.${quote(key.to ?? primary[index].name)} = c.${quote(key.from)}`).join(' AND ')})`);
      }
    }
    if (!parts.length) return [];
    return this.#steps([{ text: parts.join('\nUNION ALL ') }], false).rows.map(([table, parent, fkid]) => Object.assign(Object.create(null), { table, rowid: null, parent, fkid }));
  }

  /** Une instruction, quelle qu’elle soit ; rend les lignes en tableaux, les genres et le nombre de changements. */
  #execute(statement, args = [], later = false) {
    this.#ready();
    const { type, sql } = statement;
    const layer = this.#layer;
    if (layer?.active) {
      if (type === 'transaction') { this.#mark_(statement); return { rows: [], changes: 0 }; }
      const free = type === 'pragma' && ['schema_version', 'user_version', 'table_info', 'foreign_keys', 'query_only'].includes(statement.tokens[1].low) && statement.tokens.length === 2;
      if (free) return { objects: this.#pragma(statement), changes: 0 };
      if (type === 'schema') return { objects: this.#shadow.prepare(sql).all(...args), changes: 0 };
      if (!['read', 'write'].includes(type) || /\btotal_changes\(\)|\bpragma_data_version\b/iu.test(sql)) layer.give();
      if (type === 'write' && (this.#readOnly || this.#queryOnly)) throw sqliteError(8);
      const step = { sql, args, compiled: this.#compile(statement, args) };
      if (type === 'read') return layer.read(step);
      if (!later) return layer.writeAndRead(step);
      const result = layer.write(step);
      return { rows: [], get changes() { return result().changes; } };
    }
    if (layer?.reading && ['transaction', 'ddl'].includes(type)) layer.written();
    if (type === 'transaction') { this.#control(statement.words.map(word => word?.replace(/^"|"$/gu, ''))); return { rows: [], changes: 0 }; }
    if (!this.#transaction) this.#refresh();
    if (type === 'pragma') return { objects: this.#pragma(statement), changes: 0 };
    if (statement.words[0] === 'vacuum' && /\binto\b/iu.test(sql)) { DatabaseSync.copy(this, resolve(String(args[0] ?? statement.tokens.at(-1).text))); return { rows: [], changes: 0 }; }
    if (type === 'ddl') { this.#define(statement); return { rows: [], changes: 0 }; }
    if (type === 'schema') return { objects: this.#shadow.prepare(sql).all(...args), changes: 0 };
    if (/\btotal_changes\(\)|\bpragma_data_version\b/iu.test(sql)) {
      const text = sql.replaceAll(/total_changes\(\)/giu, this.#changes).replaceAll(/pragma_data_version/giu, () => `(SELECT ${this.#others()} AS data_version)`);
      return { objects: this.#shadow.prepare(text).all(...args), changes: 0 };
    }
    if (this.#virgin) {
      // Seule la création d’un magasin neuf, toujours la même, se joue sur l’ombre ; tout le reste interroge PostgreSQL.
      const opening = isOpening();
      if (type === 'read' && opening) return { objects: this.#shadow.prepare(sql).all(...args), changes: 0 };
      if (type === 'write' && this.#queryOnly) throw sqliteError(8);
      const changes = type === 'write' && opening ? this.#rehearse(statement, args) : undefined;
      if (changes !== undefined) return { rows: [], changes };
      this.#materialize();
    }
    if (type === 'write' && (this.#readOnly || this.#queryOnly)) throw sqliteError(8);
    const compiled = this.#compile(statement, args);
    if (layer?.reading && type === 'read') return layer.read({ sql, args, compiled });
    if (type === 'write' && layer?.reading) layer.written();
    const { rows, count } = this.#steps([compiled], type === 'write');
    if (type === 'write') this.#changes += count;
    return { rows, columns: compiled.columns, changes: type === 'write' ? count : 0 };
  }
  #compile(statement, args) {
    const { sql } = statement;
    const { values, kinds } = bound(statement, args);
    const key = `${sql}\0${JSON.stringify(kinds)}`;
    let translation = this.#state.cache.get(key);
    if (!translation) {
      const { statements: [text], parameters, columns } = translate(sql, { schema: this.#state.schema, parameterKinds: item => kinds[item], keys: statement.tokens });
      translation = { text, parameters, columns };
      this.#state.cache.set(key, translation);
    }
    const { text, parameters, columns } = translation;
    if (!this.#names.has(text)) this.#names.set(text, `s${this.#names.size}`);
    const sent = parameters.map(item => { const value = values.get(item); return ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : String(value); });
    return { name: this.#names.get(text), text, values: sent, columns, write: statement.type === 'write' };
  }

  // Allers-retours groupés (server/postgres/round-trips.mjs) : le même fil, les mêmes requêtes, plusieurs par envoi.
  #layer = grouping ? new RoundTrips({
    exclusive: true, // pg_advisory_xact_lock(1) part avec BEGIN ; une transaction de lecture garde son instantané.
    ending: ({ rank, last }) => rank !== undefined && rank === last,
    refused: ({ code, postgres = '42000' }) => code === 'ERR_SQLITE_ERROR' && /^(?!08|57|58|XX)(?=.*\d)[0-9A-Z]{5}$/u.test(postgres),
    send: (steps, about) => this.#sendTogether(steps, about),
    leave: steps => { if (this.#begun) tell('script', { id: this.#id, text: steps.map(step => step.text).join(';') }); this.#begun = false; },
    ended: done => {
      this.#shadow.exec(done ? 'COMMIT' : 'ROLLBACK');
      if (!done) this.#restore(this.#marks[0]);
      else if (this.#writer) this.#own++;
      this.#transaction = this.#locked = this.#writer = false;
      this.#marks = [];
    },
    size: ({ rows }) => rows.length,
    rows: ({ sql }, { rows, columns }, limit) => {
      const names = this.#columnNames(sql);
      return rows.slice(0, limit).map(row => Object.fromEntries(names.map((name, index) => [name, columns?.[index]?.kind === 'json' ? decodeJson(row[index]) : row[index]])));
    },
    step: (sql, args) => { const [statement] = statementsOf(sql); return { sql, args, compiled: this.#compile(statement, args) }; },
    footprints: () => {
      const key = this.#hash + this.#temps.join();
      if (!footprints.has(key)) footprints.set(key, new Footprints([...this.#shadow.prepare(catalog).all(), ...this.#temps.map(({ name, sql }) => ({ type: 'trigger', name, tbl_name: /\bON\s+(?:main\.)?(\w+)/iu.exec(sql)[1], sql }))]));
      return footprints.get(key);
    },
  }) : undefined;
  #begun = false;
  #columnNames(sql) {
    const { cache } = this.#state;
    const key = `noms\0${sql}`;
    if (!cache.has(key)) cache.set(key, this.#shadow.prepare(sql).columns().map(column => column.name));
    return cache.get(key);
  }
  #sendTogether(steps, about) {
    const alone = about.alone && Boolean(steps.at(-1).compiled) && this.#transaction;
    const sent = [];
    const places = steps.map(step => {
      if (step.kind === 'open') { sent.push({ text: step.text }); if (step.locks) sent.push({ name: 'cv_lock', text: 'SELECT pg_advisory_xact_lock(1)' }); this.#begun = true; }
      else if (step.text) sent.push({ text: step.text });
      else {
        if (this.#clock && !sent.some(item => item.name === 'cv_clock')) sent.push({ name: 'cv_clock', text: "SELECT set_config('cv.clock', $1, false)", values: [String(this.#clock('subsec'))] });
        if (step.compiled.write && !this.#writer) { sent.push({ name: 'cv_lock', text: 'SELECT pg_advisory_xact_lock(1)' }, { name: 'cv_write', text: 'UPDATE cv_meta SET writes = writes + 1' }); this.#writer = true; }
        // Seule une instruction partie sans autre peut être refusée sans perdre la transaction.
        if (alone) sent.push({ name: 'cv_save', text: 'SAVEPOINT cv_i' });
        sent.push(step.compiled);
      }
      return sent.length - 1;
    });
    if (alone) sent.push({ name: 'cv_release', text: 'RELEASE cv_i' });
    let results;
    try { results = call('run', { id: this.#id, steps: sent.map(({ name, text, values }) => ({ name, text, values })) }, steps.at(-1).sql); }
    catch (error) {
      if (steps.at(-1).kind === 'close') error.last = sent.length - 1;
      if (alone) try { call('script', { id: this.#id, text: 'ROLLBACK TO cv_i; RELEASE cv_i' }); } catch { /* BEGIN ou le verrou a été refusé : il ne reste qu’à annuler. */ }
      throw error;
    }
    if (steps.at(-1).kind === 'close') this.#begun = false;
    return steps.map((step, index) => {
      const { rows, count } = results[places[index]];
      const write = step.compiled?.write;
      if (write) this.#changes += count;
      return { rows, columns: step.compiled?.columns, changes: write ? count : 0 };
    });
  }
  /** Points de reprise d’une transaction groupée ; l’ombre les suit aussitôt. */
  #mark_({ words }) {
    const [first] = words;
    const back = first === 'rollback' && words.includes('to');
    if (first !== 'savepoint' && first !== 'release' && !back) this.#layer.give();
    const name = words.filter(word => word && !['release', 'rollback', 'to', 'savepoint', 'transaction'].includes(word))[0];
    if (first === 'savepoint') {
      this.#shadow.exec(`SAVEPOINT ${name}`);
      this.#marks.push(this.#mark(name));
      this.#layer.savepoint(name, { kind: 'mark', text: `SAVEPOINT sp_${name}` });
      return;
    }
    const at = this.#marks.findLastIndex((mark, index) => index && mark.name === name);
    if (at < 0) throw sqliteError(1, `no such savepoint: ${name}`);
    this.#shadow.exec(`${back ? 'ROLLBACK TO' : 'RELEASE'} ${name}`);
    this.#marks.length = back ? at + 1 : at;
    if (back) this.#layer.rollbackTo(name, { kind: 'mark', text: `ROLLBACK TO sp_${name}` });
    else this.#layer.release(name, { kind: 'mark', text: `RELEASE sp_${name}` });
  }
  transact(work, mode, plain) {
    this.#ready();
    if (!this.#layer || this.#virgin || this.#transaction) return plain();
    this.#refresh();
    const locks = /^(?:immediate|exclusive)$/iu.test(mode);
    this.#marks = [this.#mark('', mode.toLowerCase())];
    this.#transaction = true;
    this.#locked = locks;
    this.#begun = false;
    this.#shadow.exec('BEGIN');
    return this.#layer.transact(work, {
      begin: { kind: 'open', locks, text: locks ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ' }, commit: { text: 'COMMIT' }, rollback: { text: 'ROLLBACK' }, plain,
    });
  }
  announced(api) { return this.#layer ? announced(api, (name, args, work) => this.#virgin || !this.#open ? work() : this.#layer.call(name, args, work)) : api; }

  /** Base encore vide : une écriture sans effet s’oublie, une écriture toujours identique entre dans le modèle, toute autre passe à PostgreSQL. */
  #rehearse({ sql, tokens, count }, args) {
    const steady = args.length === count && args.every(value => Number.isSafeInteger(value) || typeof value === 'string' && /_migrations\b/u.test(sql))
      && !tokens.some(item => /^(?:random|randomblob|unixepoch|strftime|returning)$/u.test(item.low) || item.kind === 'param' && item.text !== '?');
    this.#shadow.exec('SAVEPOINT cv_try');
    let changes;
    try { ({ changes } = this.#shadow.prepare(sql).run(...args)); } catch { changes = -1; }
    const kept = !changes || changes > 0 && steady;
    this.#shadow.exec(kept ? 'RELEASE cv_try' : 'ROLLBACK TO cv_try; RELEASE cv_try');
    if (!kept) return undefined;
    if (changes) {
      let at = 0;
      const text = count ? sql.replaceAll('?', () => typeof args[at] === 'string' ? `'${args[at++]}'` : args[at++]) : sql;
      this.#hash = chain(this.#hash, text);
      this.#log.push(text);
    }
    return changes;
  }

  exec(sql) {
    this.#ready();
    const statements = statementsOf(String(sql));
    if (statements[0]?.refused) this.#shadow.exec(sql);
    if (this.#virgin && statements.length > 1 && statements.every(item => item.type === 'ddl' && item.words[0] === 'create' && !item.words.includes('temp'))) return this.#define({ sql: String(sql), words: ['create'] });
    for (const statement of statements) {
      if (['read', 'write'].includes(statement.type) && !/^(?:insert into library_search_fts)/iu.test(statement.sql)) this.#check(statement.sql);
      this.#execute(statement, [], true);
    }
  }
  #check(sql) {
    try { return this.#shadow.prepare(sql); }
    catch (error) {
      if (this.#transaction) throw error;
      const before = this.#size;
      this.#refresh();
      if (this.#size === before) throw error;
      return this.#shadow.prepare(sql);
    }
  }
  prepare(sql) {
    this.#ready();
    const checked = this.#check(sql);
    const [statement] = statementsOf(sql);
    const execute = (args, later) => this.#execute(statement, args, later);
    return new StatementSync(checked.columns().map(column => column.name), execute, sql, checked);
  }

  /** Copie exacte : PostgreSQL recopie une base que personne n’utilise, donc ce processus lâche ses connexions un instant. */
  static copy(source, path) {
    source.#ready();
    if (source.#virgin) source.#materialize();
    const users = [...live].filter(item => item.#name === source.#name && item.#id);
    if (users.some(item => item.#transaction)) throw sqliteError(5);
    for (const item of users) { call('close', { id: item.#id }); item.#id = undefined; }
    try {
      const name = call('copy', { from: source.#name, path });
      writeFileSync(path, '');
      writeFileSync(path, `${marker} ${name} ${statSync(path).ino}\n${'.'.repeat(source.#log.length)}`);
    } finally { for (const item of users) item.#connect(); }
    return 1;
  }
}

class StatementSync {
  #names; #execute; #arrays = false; #big = false; #checked;
  constructor(names, execute, sql, checked) { this.#names = names; this.#execute = execute; this.sourceSQL = sql; this.#checked = checked; }
  #rows(args) {
    const { objects, rows, columns } = this.#execute(args);
    if (objects) return this.#arrays ? objects.map(row => Object.values(row)) : objects;
    return rows.map(values => {
      let read = values.map((value, index) => columns?.[index]?.kind === 'json' ? decodeJson(value) : value);
      if (this.#big) read = read.map(value => Number.isSafeInteger(value) ? BigInt(value) : value);
      if (this.#arrays) return read;
      const row = Object.create(null);
      for (let index = 0; index < read.length; index++) row[this.#names[index]] = read[index];
      return row;
    });
  }
  get(...args) { return this.#rows(args)[0]; }
  all(...args) { return this.#rows(args); }
  iterate(...args) { return this.#rows(args).values(); }
  run(...args) {
    const result = this.#execute(args, true);
    return { lastInsertRowid: 0, get changes() { return result.changes; } };
  }
  columns() { return this.#checked.columns(); }
  setReturnArrays(value) { this.#arrays = value; }
  setAllowBareNamedParameters() {}
  setAllowUnknownNamedParameters() {}
  setReadBigInts(value) { this.#big = value; this.#checked.setReadBigInts(value); }
}
/** Une valeur sortie d’un JSON arrive écrite en JSON : 12 et "12" restent distincts, comme dans SQLite. */
const decodeJson = value => typeof value !== 'string' ? value : value[0] === '"' ? JSON.parse(value) : /^[[{]/u.test(value) ? value : Number(value);
export { StatementSync };

export const backup = async (source, path) => DatabaseSync.copy(source, path instanceof URL ? fileURLToPath(path) : String(path));
export default { DatabaseSync, StatementSync, backup, constants };

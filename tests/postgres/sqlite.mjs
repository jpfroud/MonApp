/**
 * DatabaseSync au-dessus de PostgreSQL, pour jouer la suite du produit sans toucher ni au serveur ni aux essais (lot 44, tranche 2).
 *
 * Les requêtes, les transactions et leur groupement sont ceux du service (server/postgres/connection.mjs). Le pont ajoute ce que les essais
 * demandent en plus : créer, copier et migrer des bases, changer le schéma, régler l’horloge. L’« ombre » est ici propre à chaque base :
 * elle reçoit les mêmes CREATE. Toutes les lignes sont dans PostgreSQL, sauf avant la première insertion : une base encore vide n’existe
 * que dans l’ombre, pour que toutes les bases au même schéma se copient d’un modèle.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { PostgresDatabase } from '../../server/postgres/connection.mjs';
import { Schema, translate } from '../../server/postgres/dialect.mjs';
import { catalogSql as catalog, footprintsOf, step, temporaryGuard as guard } from '../../server/postgres/frozen.mjs';
import { invalidState as closed, sqliteError, translated } from '../../server/postgres/refusals.mjs';
import { scriptOf } from '../../server/postgres/script.mjs';
import { StatementSync } from '../../server/postgres/statements.mjs';

const native = process.getBuiltinModule('node:sqlite');
export const { constants } = native;
const host = new URL(import.meta.url).search.slice(1);
const shadows = join(host, 'ombres');
const marker = 'canevif-postgres';
const digest = text => createHash('sha256').update(text).digest('hex');

export class SqliteOnly extends Error { constructor(reason) { super(`Propre à SQLite : ${reason}`); this.code = 'CANEVIF_SQLITE_ONLY'; } }

let line;
function openLine() {
  const { port1, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { port: port2, flag, host }, transferList: [port2], execArgv: [], stdout: false });
  worker.unref();
  port1.unref();
  return { port: port1, flag, worker };
}
/** tests/product/database-calls.mjs compte ici les vrais allers-retours : ceux dont le serveur attend la réponse. */
let observer;
export const watchCalls = watch => { observer = watch; };
/** Reçoit chaque requête qui oblige un geste à quitter son tableau : il se rejoue alors sous le verrou commun, une requête à la fois. */
let leaving;
export const watchLeaving = watch => { leaving = watch; };
function call(operation, input, statement) {
  const { port, flag } = line;
  if (observer && ['run', 'script'].includes(operation)) observer(input.steps?.map(({ sql, text }) => ({ sql: sql ?? text })) ?? [{ sql: input.text }]);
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
line = openLine(); // Sans await de premier niveau : V8 tombe si un fil annexe est arrêté pendant qu’il charge un tel module.
/** CANEVIF_ONE_BY_ONE=1 rend le pont d’avant : une instruction par aller-retour, pour comparer. */
const grouping = !process.env.CANEVIF_ONE_BY_ONE;
/** CANEVIF_ROUND_TRIPS=replay refuse chaque transaction groupée au moment d’enregistrer : tout travail qui écrit se joue deux fois. */
const replaying = process.env.CANEVIF_ROUND_TRIPS === 'replay';

/** Ce qu’un schéma donne à la traduction ; partagé par toutes les bases qui ont reçu les mêmes instructions. */
const states = new Map();
const chain = (hash, sql) => digest(`${hash}\n${sql}`);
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

const live = new Set();
function isOpening() {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 60;
  const { stack } = new Error();
  Error.stackTraceLimit = stackTraceLimit;
  return /\b(?:createStore|installSchema)\b.*\bstore\.mjs/u.test(stack);
}
let ids = 0;

export class DatabaseSync extends PostgresDatabase {
  _path; _memory; _hash = digest(''); _generation; _log = []; _virgin = false; _name; _size = 0; _clock; _file;

  constructor(path, { readOnly = false, enableForeignKeyConstraints = true, timeout = 0, open = true } = {}) {
    super();
    this._journal = 'delete';
    this._path = path instanceof URL ? fileURLToPath(path) : String(path);
    if (this._path.startsWith('file:')) this._path = fileURLToPath(new URL(this._path)); // Avec « ?immutable=1 ».
    this._memory = this._path === ':memory:';
    if (!this._memory) this._path = resolve(this._path);
    this._readOnly = readOnly;
    this._foreignKeys = enableForeignKeyConstraints;
    this._timeout = timeout;
    if (open) this.open();
  }
  location() { return this._memory ? null : this._path; }
  /** Comme ServedDatabase : chaque contrat finit par un objet qui n’appartient qu’à lui. */
  installs(contract) {
    const sql = step(contract).statements.at(-1);
    return Boolean(this.prepare('SELECT 1 FROM sqlite_schema WHERE sql = ?').get(sql));
  }
  triggersOf(table) { return this.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = ?").all(table).map(({ name }) => name); }
  /** Seule l’horloge se remplace : quelques essais la tiennent pour jouer une échéance à la milliseconde. */
  function(name, ...rest) {
    if (name === 'unixepoch') { this._clock = rest.at(-1); return; }
    throw new SqliteOnly(`fonction JavaScript ${name} dans une requête`);
  }
  aggregate(name) { throw new SqliteOnly(`agrégat JavaScript ${name}`); }

  open() {
    if (this._open) throw closed('database is already open');
    if (!this._memory) {
      for (const other of live) if (other._virgin && other._path === this._path) other._materialize();
      if (this._readOnly && !existsSync(this._path)) throw sqliteError(14);
      try { closeSync(openSync(this._path, this._readOnly ? 'r' : 'a')); } catch { throw sqliteError(14); }
    }
    const head = this._memory ? '' : readFileSync(this._path, 'latin1');
    if (head) {
      const [, name, inode] = new RegExp(`^${marker} (\\w+) (\\d+)\n`, 'u').exec(head) ?? [];
      if (!name) throw sqliteError(26);
      if (Number(inode) !== statSync(this._path).ino) throw new SqliteOnly('copie du fichier de la base');
      this._name = name;
      this._connect();
      this._load(head.length);
    } else {
      this._shadow = new native.DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
      this._virgin = true;
      if (!this._memory) setImmediate(() => { if (this._virgin && this._open && !this._transaction) this._materialize(); }).unref();
    }
    this._open = true;
    live.add(this);
  }
  close() {
    this._ready();
    if (this._transaction) this._control(['rollback']);
    if (this._virgin && !this._memory && existsSync(this._path)) this._materialize();
    this._open = false;
    live.delete(this);
    this._shadow.close();
    if (this._file) rmSync(this._file, { force: true });
    if (this._id) call('close', { id: this._id });
    if (this._memory && this._name) call('drop', { name: this._name });
  }
  _connect() {
    this._id = `c${++ids}`;
    this._names = new Map();
    call('open', { id: this._id, name: this._name });
    this._settle();
  }
  _settle() { if (!this._virgin && this._id) super._settle(); }
  _settings(reading) {
    return `${super._settings(reading)}; SET session_replication_role = ${this._foreignKeys ? 'origin' : 'replica'};${this._transaction ? `SET transaction_read_only = ${reading ? 'on' : 'off'};` : ''}`;
  }
  /** Relit le journal du schéma d’une base existante, ou ce qu’une autre connexion vient d’y ajouter. */
  _load(size) {
    const known = this._log.length;
    const added = call('run', { id: this._id, steps: [{ text: 'SELECT sql FROM cv_log WHERE seq > $1 ORDER BY seq', values: [String(known)] }] }).results[0].rows.map(([sql]) => sql);
    let hash = this._hash;
    for (const sql of added) hash = chain(hash, sql);
    const replayed = added.filter(sql => !/^PRAGMA journal_mode/u.test(sql));
    if (known) for (const sql of replayed) this._shadow.exec(sql);
    else {
      mkdirSync(shadows, { recursive: true, mode: 0o777 });
      const file = join(shadows, `${hash}.sqlite`);
      const mine = join(shadows, `${process.pid}-${ids}-${Date.now()}.sqlite`);
      if (existsSync(file)) copyFileSync(file, mine);
      this._shadow = new native.DatabaseSync(mine, { enableForeignKeyConstraints: false });
      this._shadow.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA locking_mode = EXCLUSIVE');
      if (!existsSync(file)) {
        this._shadow.exec(`BEGIN; ${replayed.join(';\n')}; COMMIT`);
        copyFileSync(mine, `${mine}.modele`);
        renameSync(`${mine}.modele`, file);
      }
      this._file = mine; // SQLite refuse d’écrire dans un fichier déjà effacé.
    }
    this._log.push(...added);
    for (const sql of added) this._journal = /^PRAGMA journal_mode = (\w+)/u.exec(sql)?.[1] ?? this._journal;
    this._hash = hash;
    this._size = size;
  }
  /** Le fichier témoin gagne un octet par changement de schéma : une autre connexion le voit sans interroger la base. */
  _refresh() {
    if (this._virgin || this._memory) return;
    let size;
    try { ({ size } = statSync(this._path)); } catch { return; }
    if (size !== this._size) this._load(size);
  }

  get _state() { return stateOf(this._hash, this._shadow); }

  /** Passe de l’ombre à PostgreSQL. */
  _materialize() {
    if (this._transaction) return this._materializeInside();
    const script = this._model();
    const hash = digest(this._hash + this._temps.join());
    this._name = call('create', { hash, script, log: this._log, path: this._memory ? '' : this._path }, script);
    this._virgin = false;
    if (!this._memory) {
      const head = `${marker} ${this._name} ${statSync(this._path).ino}\n${'.'.repeat(this._log.length)}`;
      writeFileSync(this._path, head);
      this._size = head.length;
    }
    this._connect();
  }
  _materializeInside() {
    // Une transaction ouverte sur une base encore vide : ce qui la précède vient du modèle, le reste rejoue.
    const marks = this._marks;
    const rest = this._log.slice(marks[0].log);
    const temps = this._temps.slice(marks[0].temps);
    const mode = marks[0].mode;
    if (marks.length > 1) throw new Error('Pont : point de reprise ouvert avant la première insertion');
    this._control(['rollback']);
    this._materialize();
    this._control(['begin', mode]);
    for (const sql of [...rest, ...temps.map(({ sql: text }) => text)]) this.exec(sql);
  }
  _model() { return [...scriptOf(this._shadow, this._state.schema, this._temps), 'SELECT cv_always()'].join(';\n'); }

  // Ce que le service laisse à une base d’essai.
  _grouping() { return grouping; }
  _call(operation, input, statement) {
    if (!replaying || operation !== 'run' || input.steps.at(-1).text !== 'COMMIT') return call(operation, input, statement);
    call(operation, { ...input, steps: input.steps.with(-1, { text: 'ROLLBACK' }) }, statement);
    throw Object.assign(translated({ code: '40001', message: 'Conflit simulé' }, statement), { rank: -1 }); // Un refus qui ne vient pas de COMMIT : seul celui-là se rejoue.
  }
  _tell(operation, input) { tell(operation, input); }
  _escaped(sql) { leaving?.(sql); }
  /**
   * Un essai ouvre souvent sa propre connexion, qui n’attend rien. Après un refus, le serveur envoie son ROLLBACK sans en attendre la réponse :
   * sur une machine chargée, le verrou se rend quelques millisecondes plus tard. Un verrou vraiment tenu se refuse toujours, un peu après.
   */
  _leastWait() { return 250; }
  _footprints() {
    const key = this._hash + this._temps.join();
    if (!footprints.has(key)) footprints.set(key, footprintsOf(this._shadow, this._temps));
    return footprints.get(key);
  }
  _script(text, statement, fresh) { if (!this._virgin) super._script(text, statement, fresh); }
  _shadowed(sql) { this._shadow.exec(sql); }
  _prelude(text, write) {
    return this._clock && (write || /unixepoch|cv_now/u.test(text)) ? [{ name: 'cv_clock', text: "SELECT set_config('cv.clock', $1, false)", values: [String(this._clock('subsec'))] }] : [];
  }
  _committed(mark) { this._announce(mark.log); }
  _groups() { return !this._virgin && super._groups(); }
  _announces() { return !this._virgin; }
  _others() { return this._virgin ? 1 : super._others(); }
  _orphans(only) { return this._virgin ? [] : super._orphans(only); }
  _copyInto(path) { DatabaseSync.copy(this, resolve(path)); }
  _mark(name, mode) { return { name, mode, hash: this._hash, log: this._log.length, temps: this._temps.length }; }
  _restore(mark) { this._hash = mark.hash; this._log.length = mark.log; this._temps.length = mark.temps; }
  _announce(before) {
    const added = this._log.length - before;
    if (!added || this._virgin || this._memory) return;
    try { appendFileSync(this._path, '.'.repeat(added)); this._size += added; } catch { /* Fichier déjà retiré par l’essai. */ }
  }

  _define(statement) {
    const { sql, words } = statement;
    if (['vacuum', 'analyze', 'reindex'].includes(words[0])) return;
    if (this._readOnly || this._queryOnly && !words.includes('temp')) throw sqliteError(8);
    this._generation ??= this._shadow.prepare('PRAGMA schema_version');
    const generation = () => this._generation.get().schema_version;
    if (words[0] === 'create' && ['temp', 'temporary'].includes(words[1])) {
      if (words[2] !== 'trigger') throw new SqliteOnly('table temporaire');
      const name = statement.tokens[words[3] === 'if' ? 6 : 3].text;
      if (this._temps.some(item => item.name === name)) return;
      this._shadow.exec(sql);
      if (!this._virgin) {
        const present = call('run', { id: this._id, steps: [{ text: 'SELECT 1 FROM pg_trigger WHERE tgname = $1', values: [`temp_${name}`] }] }).results[0].rows.length;
        if (!present) call('script', { id: this._id, text: `${translate(sql, { schema: this._state.schema, temporary: guard }).statements.join(';\n')}; SELECT cv_always()` }, sql);
      }
      this._temps.push({ name, sql, toString: () => name });
      this._settle();
      return;
    }
    const temporary = words[0] === 'drop' && words[1] === 'trigger' ? this._temps.findIndex(item => item.name === statement.tokens.at(-1).text) : -1;
    if (temporary >= 0) {
      this._shadow.exec(sql); // Le déclencheur reste dans PostgreSQL, sans effet pour cette connexion.
      this._temps.splice(temporary, 1);
      this._settle();
      return;
    }
    const before = generation();
    if (this._virgin) {
      if (words[0] !== 'pragma' || !/journal_mode/u.test(sql)) this._shadow.exec(sql);
      if (generation() !== before || words[0] === 'pragma') { this._log.push(sql); this._hash = chain(this._hash, sql); }
      return;
    }
    this._shadow.exec('SAVEPOINT cv_ddl');
    try {
      if (words[0] !== 'pragma' || !/journal_mode/u.test(sql)) this._shadow.exec(sql); // L’ombre n’a pas de journal.
      if (generation() !== before || words[0] === 'pragma') this._apply(sql, words, statement);
    } catch (error) {
      this._shadow.exec('ROLLBACK TO cv_ddl; RELEASE cv_ddl');
      throw error;
    }
    this._shadow.exec('RELEASE cv_ddl');
  }
  _apply(sql, words, { tokens }) {
    const hash = chain(this._hash, sql);
    const previous = this._state;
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
        const all = () => this._shadow.prepare(`${catalog} AND type = 'table'`).all();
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
    const sequence = this._log.length + 1;
    const text = [...statements, ...type === 'trigger' || type === 'table' ? ['SELECT cv_always()'] : [], `INSERT INTO cv_log VALUES (${sequence}, $canevif_log$${sql}$canevif_log$)`].join(';\n');
    if (this._transaction) {
      try { call('script', { id: this._id, text: `SAVEPOINT cv_i; ${text}; RELEASE cv_i` }, text); }
      catch (error) { call('script', { id: this._id, text: 'ROLLBACK TO cv_i; RELEASE cv_i' }); throw error; }
    } else call('script', { id: this._id, text: `SELECT pg_advisory_xact_lock(1); ${text}` }, text);
    this._log.push(sql);
    this._hash = hash;
    if (!states.has(hash)) states.set(hash, state);
    if (!this._transaction) this._announce(this._log.length - 1);
  }

  _pragma(statement) {
    const { sql, tokens } = statement;
    const name = tokens[1].low;
    const argument = tokens[2] && tokens.slice(3).filter(item => item.text !== ')').map(item => item.text).join('');
    const row = value => [Object.assign(Object.create(null), value)];
    if (name === 'foreign_keys') {
      if (!argument) return row({ foreign_keys: Number(this._foreignKeys) });
      const on = /^(?:on|1|true|yes)$/iu.test(argument);
      if (!this._transaction && this._foreignKeys !== on) { this._foreignKeys = on; this._settle(); }
      return [];
    }
    if (name === 'journal_mode') {
      if (argument && argument.toLowerCase() !== this._journal && !this._memory && !this._readOnly) {
        this._journal = argument.toLowerCase();
        this._define({ ...statement, sql: `PRAGMA journal_mode = ${this._journal}` });
      }
      return row({ journal_mode: this._memory ? 'memory' : this._journal });
    }
    if (name === 'database_list') return row({ seq: 0, name: 'main', file: this._memory ? '' : this._path });
    if (name === 'user_version' && argument) { this._define(statement); return []; }
    try { return super._pragma(statement); }
    catch (error) { if (/^Propre à SQLite : (.*)/u.test(error.message)) throw new SqliteOnly(error.message.slice(18)); throw error; }
  }

  /** Seule la création d’un magasin neuf, toujours la même, se joue sur l’ombre ; tout le reste interroge PostgreSQL. */
  _early(statement, args) {
    if (!this._virgin) return undefined;
    const { type, sql } = statement;
    const opening = isOpening();
    if (type === 'read' && opening) return { objects: this._shadow.prepare(sql).all(...args), changes: 0 };
    if (type === 'write' && this._queryOnly) throw sqliteError(8);
    const changes = type === 'write' && opening ? this._rehearse(statement, args) : undefined;
    if (changes !== undefined) return { rows: [], changes };
    this._materialize();
    return undefined;
  }
  /** Base encore vide : une écriture sans effet s’oublie, une écriture toujours identique entre dans le modèle, toute autre passe à PostgreSQL. */
  _rehearse({ sql, tokens, count }, args) {
    const steady = args.length === count && args.every(value => Number.isSafeInteger(value) || typeof value === 'string' && /_migrations\b/u.test(sql))
      && !tokens.some(item => /^(?:random|randomblob|unixepoch|strftime|returning)$/u.test(item.low) || item.kind === 'param' && item.text !== '?');
    this._shadow.exec('SAVEPOINT cv_try');
    let changes;
    try { ({ changes } = this._shadow.prepare(sql).run(...args)); } catch { changes = -1; }
    const kept = !changes || changes > 0 && steady;
    this._shadow.exec(kept ? 'RELEASE cv_try' : 'ROLLBACK TO cv_try; RELEASE cv_try');
    if (!kept) return undefined;
    if (changes) {
      let at = 0;
      const text = count ? sql.replaceAll('?', () => typeof args[at] === 'string' ? `'${args[at++]}'` : args[at++]) : sql;
      this._hash = chain(this._hash, text);
      this._log.push(text);
    }
    return changes;
  }

  _defineAll(sql, statements) {
    if (!this._virgin || statements.length < 2 || !statements.every(item => item.type === 'ddl' && item.words[0] === 'create' && !item.words.includes('temp'))) return false;
    this._define({ sql, words: ['create'] });
    return true;
  }
  _check(sql) {
    try { return this._shadow.prepare(sql); }
    catch (error) {
      if (this._transaction) throw error;
      const before = this._size;
      this._refresh();
      if (this._size === before) throw error;
      return this._shadow.prepare(sql);
    }
  }
  /** Copie exacte : PostgreSQL recopie une base que personne n’utilise, donc ce processus lâche ses connexions un instant. */
  static copy(source, path) {
    source._ready();
    if (source._virgin) source._materialize();
    const users = [...live].filter(item => item._name === source._name && item._id);
    if (users.some(item => item._transaction)) throw sqliteError(5);
    for (const item of users) { call('close', { id: item._id }); item._id = undefined; }
    try {
      const name = call('copy', { from: source._name, path });
      writeFileSync(path, '');
      writeFileSync(path, `${marker} ${name} ${statSync(path).ino}\n${'.'.repeat(source._log.length)}`);
    } finally { for (const item of users) item._connect(); }
    return 1;
  }
}

export { StatementSync };

export const backup = async (source, path) => DatabaseSync.copy(source, path instanceof URL ? fileURLToPath(path) : String(path));
export default { DatabaseSync, StatementSync, backup, constants };

/**
 * Une base PostgreSQL, choisie par CANEVIF_DB=postgres://…, qui répond au stockage comme la connexion SQLite de Node.
 *
 * Toutes les lignes sont dans PostgreSQL. Une base SQLite vide, le témoin (frozen.mjs), répond sur le schéma et nomme les colonnes.
 * Les transactions du stockage passent par round-trips.mjs. Le pont des essais (tests/postgres/sqlite.mjs) hérite de cette classe :
 * la suite du produit éprouve donc ce fichier. Les membres précédés de « _ » lui sont réservés.
 */
import { randomUUID } from 'node:crypto';
import { askerGone } from '../asker.mjs';
import { databaseTaken, isLeaseLost } from './codes.mjs';
import { requireWhole, shapeSql } from './shape.mjs';
import { translate } from './dialect.mjs';
import { announced } from './foresight.mjs';
import { footprintsOf, inOrder, installedSql, requireInstalled, witness } from './frozen.mjs';
import { call, tell } from './line.mjs';
import { postgresLocation } from './location.mjs';
import { certainRefusal, invalidState, leaseLost, linkLost, sqliteError } from './refusals.mjs';
import { RoundTrips } from './round-trips.mjs';
import { bound, decodeJson, StatementSync, statementsOf } from './statements.mjs';

/** Au-delà, une requête part sans être gardée par PostgreSQL : chaque plan y tient de la mémoire. */
const keptPlans = 4000;
const writerLock = { name: 'cv_lock', text: 'SELECT pg_advisory_xact_lock(1)' };
/** Un tableau écrit avec les autres, mais jamais avec ce qui n’est pas un tableau : droits, comptes et sessions restent immobiles tant qu’il écrit. */
const sharedLock = { name: 'cv_share', text: 'SELECT pg_advisory_xact_lock_shared(1)' };
const boardLock = boardId => ({ name: 'cv_board', text: 'SELECT pg_advisory_xact_lock(4, hashtext($1))', values: [boardId] });
/**
 * Chaque écriture compte une fois dans cv_meta. Tant qu’une sauvegarde lit la base, PostgreSQL garde toutes les versions de cette ligne, et la clé les
 * montre toutes : chaque écriture ralentirait à mesure que la sauvegarde dure. L’adresse de la dernière version (ctid) y mène d’un coup.
 */
const countStep = 'cv_write';
const countText = `UPDATE cv_meta SET writes = writes + 1 WHERE slot = $1 AND ctid = coalesce((SELECT c.ctid FROM cv_meta c WHERE c.ctid = $2::tid AND c.slot = $1),
  (SELECT c.ctid FROM cv_meta c WHERE c.slot = $1)) RETURNING ctid::text`;
const refusedByBase = ({ postgres }) => postgres === undefined || certainRefusal(postgres);
const newsStep = ([pod, kind, subject, detail]) => ({ name: 'cv_news', text: 'INSERT INTO cv_news (pod, kind, subject, detail) VALUES ($1, $2, $3, $4)', values: [String(pod), kind, subject, detail] });
/** Millisecondes ; moins que les délais du fil annexe (worker.mjs, line.mjs), pour qu’un refus reste un refus. */
const deskPatience = 20_000;
/** Une session fermée ou un compte arrêté l’est pour toute la transaction, comme un bail perdu : rien ne se rejoue. */
const isFinal = error => isLeaseLost(error) || error.settled === true;
const plainRow = value => Object.assign(Object.create(null), value);
const rightsNews = 'rights';
let ids = 0;

/** Les requêtes d’une base ouverte, sans dire d’où vient son schéma ni comment elle s’ouvre. */
export class PostgresDatabase {
  _open = false; _id; _shadow; _temps = [];
  _readOnly = false; _queryOnly = false; _foreignKeys = true; _timeout = 0; _synchronous = 2; _journal = 'wal';
  _transaction = false; _writer = false; _marks = []; _refused = false; _begun = false;
  _changes = 0; _own = 0; _names = new Map(); _link;
  _slot = 0; _desk = false; _board; _news = [];
  _layer = this._grouping() ? new RoundTrips(this._engine()) : undefined;

  /** Appelé avant toute écriture qui prend le verrou unique (board-desks.mjs). */
  beforeWrite;
  /** Les transactions de `work` n’écrivent que dans ce tableau ; celle qui en sort se rejoue sous le verrou unique. */
  withinBoard(boardId, work) {
    this._board = boardId;
    try { return work(); } finally { this._board = undefined; }
  }
  /**
   * Plusieurs pods (pods.mjs) : { pod(), lease(boardId), board() }. Toute transaction qui écrit fait vérifier par PostgreSQL, juste après ses
   * verrous et sans aller-retour de plus, que ce pod vit et, si un tableau est nommé, qu’il lui appartient encore. Sans `fence`, rien ne part.
   */
  fence;
  _fence() { return [...this._leased(), ...this._present()]; }
  _leased() {
    const { fence } = this;
    if (!fence) return [];
    const pod = fence.pod();
    if (pod === undefined) throw leaseLost(true);
    const board = this._board ?? fence.board?.();
    const lease = board === undefined ? null : fence.lease(board);
    if (lease === undefined) throw leaseLost(false);
    return [{ name: 'cv_fence', text: 'SELECT cv_fenced($1, $2, $3)', values: [String(pod), board ?? null, lease === null ? null : String(lease)] }];
  }
  /** Le même contrôle, dans un texte envoyé d’un bloc. */
  _fenceText() {
    const plain = value => value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`;
    return this._fence().map(({ text, values }) => `; ${text.replaceAll(/\$(\d)/gu, (_, rank) => plain(values[rank - 1]))}`).join('');
  }
  /**
   * `{ now(), gone() }` (asker.mjs) : la personne pour qui l’on écrit. PostgreSQL relit sa session et son compte sous les verrous de la
   * transaction, que prennent aussi une déconnexion et une suspension. `gone` fait l’erreur à rendre s’ils ne valent plus.
   */
  asker;
  #suspends;
  _present() {
    const member = this.asker?.now();
    if (!member) return [];
    this.#suspends ??= Boolean(this._shadow.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'application_account_suspensions'").get());
    return [{ name: `cv_present${this.#suspends ? '_rules' : ''}`, values: [member.sessionHash, member.userId, String(Date.now())], text: `SELECT cv_raise('${askerGone}')
      WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = $1::text AND s.user_id = $2::text AND s.expires_at > $3::bigint)
      OR EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = $2::text AND d.active = 0)${this.#suspends ? `
      OR EXISTS (SELECT 1 FROM application_account_suspensions a WHERE a.user_id = $2::text)` : ''}` }];
  }
  /**
   * À plusieurs pods, une écriture qui touche aux droits s’annonce d’elle-même, dans sa transaction : aucune route ne peut l’oublier. Un retrait
   * porte un numéro, que chaque pod confirme (pod-rights.mjs) ; un droit donné n’en a pas besoin.
   */
  _announceRights(sql, args) {
    if (!this.fence) return;
    const { change, board, born } = this._footprints().rights(sql);
    if (born !== undefined && this._transaction) this.#born.add(args[born]);
    if (!change || board !== undefined && this.#born.has(args[board])) return;
    const said = this._news.find(([, kind]) => kind === rightsNews);
    const detail = said?.[3] ?? (change === 'taken' ? randomUUID() : null);
    const subject = board === undefined ? null : args[board]; // La salle de ce tableau relit sa liste de personnes.
    if (said) { said[3] = detail; if (said[2] !== subject) said[2] = null; }
    else this._news.push([this.fence.pod(), rightsNews, subject, detail]); // Hors transaction, l’écriture qui suit l’emporte avec elle.
  }
  #born = new Set(); // Tableaux créés par la transaction en cours.
  /** Appelé avec le numéro d’un retrait, une fois celui-ci enregistré. */
  onRights;
  #told(news) {
    if (!news.length) return;
    this.onNews?.();
    for (const [, kind, , detail] of news) if (kind === rightsNews && detail !== null) this.onRights?.(detail);
  }
  /** Les autres pods en vie, par numéro. Un quart de seconde de plus que leur bail : le temps qu’ils voient eux-mêmes sa fin et coupent leurs envois. */
  otherPods() {
    return this._run([{ name: 'cv_others', text: 'SELECT number::text FROM cv_pods WHERE number <> $1 AND expires > clock_timestamp() - interval \'250 milliseconds\'', values: [String(this.fence.pod() ?? 0)] }], undefined, true)[0].rows.map(([number]) => number);
  }
  /**
   * Une annonce aux autres pods, enregistrée avec la transaction en cours, ou seule hors transaction : elle existe si et seulement si le
   * changement existe. Un pod seul n’annonce rien.
   */
  tellPods(kind, subject = null, detail = null) {
    const pod = this.fence?.pod();
    if (!this.fence) return;
    if (pod === undefined) throw leaseLost(true);
    if (kind.length > 40 || subject?.length > 200 || detail?.length > 1000) throw new RangeError(`Notice too long: ${kind.slice(0, 40)}`);
    this._news.push([pod, kind, subject, detail]);
    if (!this._transaction) this._spread();
  }
  /** Appelé une fois les annonces enregistrées : les autres pods les liront sans attendre leur prochaine relecture. */
  onNews;
  _spread() {
    const news = this._news;
    this._news = [];
    if (news.length) { this._run(news.map(newsStep), undefined, true); this.#told(news); }
  }
  /** Le verrou unique, ou la part de verrou d’un seul tableau. Un rejeu simple prend toujours le premier (_control). */
  _locks() { return this._board === undefined ? [writerLock] : [sharedLock, boardLock(this._board)]; }
  /** cv_meta : seize compteurs par pod. Un pod revenu d’une coupure a pu changer de siège. */
  get _counted() { return { name: countStep, text: countText, values: [String(16 * (this.fence?.seat ?? 0) + this._slot), this.#counter] }; }
  /** Où est la ligne de ce compteur depuis la dernière écriture ; une place périmée se retrouve par la clé. */
  #counter = null;

  get isOpen() { return this._open; }
  get isTransaction() { this._ready(); return this._transaction; }
  _ready() { if (!this._open) throw invalidState('database is not open'); }
  [Symbol.dispose]() { if (this._open) this.close(); }

  // Ce que le pont des essais remplace.
  /** PostgreSQL lit zéro comme « attendre sans fin ». */
  _leastWait() { return 1; }
  _grouping() { return true; }
  _call(operation, input, statement) { return call(operation, input, statement); }
  _tell(operation, input) { tell(operation, input); }
  /** { schema, cache } : de quoi traduire. */
  get _state() { throw new Error('Schema not loaded'); }
  _footprints() { return this._state.footprints ??= footprintsOf(this._shadow, this._state.temporary ?? []); }
  _define() { throw new Error('Schema frozen'); }
  _refresh() {}
  _early() {}
  _prelude() { return []; }
  _shadowed() {}
  _restore() {}
  _committed() {}
  _mark(name, mode) { return { name, mode }; }

  /** Joue des étapes sur la connexion où la transaction a commencé, ou sur la connexion en place. */
  _run(steps, statement, fresh = !this._transaction) {
    const { link, results } = this._exchange('run', { steps }, statement, fresh);
    const counted = steps.findLastIndex(({ name }) => name === countStep);
    if (counted >= 0) this.#counter = results[counted].rows[0]?.[0] ?? null;
    if (this._transaction) this._link = link;
    return results;
  }
  _script(text, statement, fresh = !this._transaction) {
    const { link } = this._exchange('script', { text }, statement, fresh);
    this._link = link;
  }
  _exchange(operation, input, statement, fresh) {
    try {
      const reply = this._call(operation, { id: this._id, link: fresh ? undefined : this._link, ...input }, statement);
      this._reached();
      return reply;
    } catch (error) {
      if (error.code === linkLost || error.code === databaseTaken) this._lost(error);
      throw error.errcode === 1811 && error.message === askerGone ? this.asker.gone() : error;
    }
  }
  _lost() {}
  _reached() {}

  _settle() {
    const reading = this._readOnly || this._queryOnly;
    this._call('settle', { id: this._id, text: this._settings(reading) });
  }
  _settings(reading) {
    // Un poste attend les autres postes du même processus, jamais une personne : il peut attendre plus longtemps que le fil principal.
    return `SET lock_timeout = ${this._desk ? deskPatience : Math.max(this._leastWait(), this._timeout)}; SET default_transaction_read_only = ${reading ? 'on' : 'off'};
      SELECT set_config('cv.temps', '${this._temps.length ? `,${this._temps.join(',')},` : ''}', false)`;
  }

  // Transactions ouvertes hors du groupement.
  _control(words) {
    const [first, second] = words;
    if (first === 'begin') {
      if (this._transaction) throw sqliteError(1, 'cannot start a transaction within a transaction');
      const immediate = second === 'immediate' || second === 'exclusive';
      if (immediate) this.beforeWrite?.();
      const fence = immediate ? this._fenceText() : '';
      try { this._script(immediate ? `BEGIN; ${writerLock.text}${fence}` : 'BEGIN ISOLATION LEVEL REPEATABLE READ', undefined, true); }
      catch (error) { if (error.code !== linkLost) this._script('ROLLBACK'); throw error; }
      this._refresh();
      this._marks = [this._mark('', second)];
      this._transaction = true;
      this._shadowed('BEGIN');
      return;
    }
    if (first === 'savepoint') {
      if (!this._transaction) { this._control(['begin']); this._marks[0].implicit = second; }
      this._script(`SAVEPOINT sp_${second}`);
      this._marks.push(Object.assign(this._mark(second), { news: this._news.length }));
      this._shadowed(`SAVEPOINT ${second}`);
      return;
    }
    const back = first === 'rollback' && words.includes('to');
    if (first === 'release' || back) {
      const { name, at } = this._marked(words);
      this._script(`${back ? 'ROLLBACK TO' : 'RELEASE'} sp_${name}`);
      this._shadowed(`${back ? 'ROLLBACK TO' : 'RELEASE'} ${name}`);
      if (back) { this._restore(this._marks[at]); this._unlocked(at); }
      this._marks.length = back ? at + 1 : at;
      if (!back && this._marks.length === 1 && this._marks[0].implicit) this._control(['commit']);
      return;
    }
    if (!this._transaction) throw sqliteError(1, `cannot ${first === 'rollback' ? 'rollback' : 'commit'} - no transaction is active`);
    const undo = first === 'rollback';
    // Un COMMIT refusé annule tout dans PostgreSQL ; dans SQLite, la transaction reste ouverte et attend un ROLLBACK.
    if (!undo && !this._refused && this._news.length) this._run(this._news.map(newsStep));
    try {
      if (!this._refused) this._script(undo ? 'ROLLBACK' : 'COMMIT');
      if (!undo) this._newsSent = this._news.length > 0;
    }
    catch (error) {
      if (!undo) { this._refused = true; throw error; }
      if (error.code !== linkLost) throw error; // Une connexion perdue a déjà tout annulé.
    }
    this._ended(!undo);
  }
  _marked(words) {
    const name = words.find(word => word && !['release', 'rollback', 'to', 'savepoint', 'transaction'].includes(word));
    const at = this._marks.findLastIndex((mark, index) => index && mark.name === name);
    if (at < 0) throw sqliteError(1, `no such savepoint: ${name}`);
    return { name, at };
  }
  _ended(done) {
    const [mark] = this._marks;
    this._shadowed(done ? 'COMMIT' : 'ROLLBACK');
    if (!done) this._restore(mark);
    else { if (this._writer) this._own++; this._committed(mark); }
    this._transaction = this._writer = this._refused = this._fenced = false;
    this._link = undefined;
    this._marks = [];
    const sent = this._newsSent;
    this._newsSent = false;
    this.#born.clear();
    if (done && !sent) return this._spread(); // Une transaction qui n’a rien écrit ne les a pas portées.
    const news = this._news;
    this._news = [];
    if (done) this.#told(news);
  }
  _newsSent = false;
  /** Le bail a été vérifié sous les verrous de cette transaction, qu’elle garde jusqu’à sa fin. */
  _fenced = false;

  /** Joue des étapes ; dans une transaction, un point de reprise tient lieu de l’annulation d’une seule instruction. */
  _steps(steps, write) {
    const { text } = steps.at(-1);
    steps = [...this._prelude(text, write), ...steps];
    if (!this._transaction) {
      // L’annonce ne quitte pas son écriture : ce que joue `beforeWrite` ne l’emporte pas, et s’il échoue elle n’existe plus.
      const news = write ? this._news : [];
      if (write) { this._news = []; this.beforeWrite?.(); }
      const results = this._run(write ? [writerLock, ...this._fence(), this._counted, ...steps, ...news.map(newsStep)] : steps, text);
      if (write) { this._own++; this.#told(news); }
      return results.at(-1 - news.length);
    }
    const save = { name: 'cv_save', text: 'SAVEPOINT cv_i' };
    const release = { name: 'cv_release', text: 'RELEASE cv_i' };
    const first = write && !this._writer && !(this._readOnly || this._queryOnly);
    try {
      const results = this._run([...first ? [save, writerLock, ...this._fence(), this._counted, release] : [], save, ...steps, release], text);
      if (first) this._writer = true;
      return results.at(-2);
    } catch (error) {
      if (error.code === linkLost) throw error;
      if (first && !isFinal(error) && ![5, 517].includes(error.errcode)) this._writer = true;
      this._script('ROLLBACK TO cv_i; RELEASE cv_i');
      throw error;
    }
  }

  _pragma(statement) {
    const { sql, tokens } = statement;
    const name = tokens[1].low;
    const argument = tokens[2] && tokens.slice(3).filter(item => item.text !== ')').map(item => item.text).join('');
    const on = /^(?:on|1|true|yes)$/iu.test(argument ?? '');
    const row = value => [plainRow(value)];
    switch (name) {
      case 'foreign_keys':
        if (argument && !on) throw new Error('PostgreSQL always checks foreign keys.');
        return argument ? [] : row({ foreign_keys: 1 });
      case 'busy_timeout':
        if (argument && Number(argument) !== this._timeout) { this._timeout = Number(argument); this._settle(); }
        return row({ timeout: this._timeout });
      case 'query_only':
        if (!argument) return row({ query_only: Number(this._queryOnly) });
        if (this._queryOnly !== on) { this._queryOnly = on; this._settle(); }
        return [];
      case 'journal_mode': return row({ journal_mode: this._journal });
      case 'synchronous':
        if (argument) { this._synchronous = { off: 0, normal: 1, full: 2, extra: 3 }[argument.toLowerCase()] ?? Number(argument); return []; }
        return row({ synchronous: this._synchronous });
      case 'integrity_check': case 'quick_check': return row({ [name]: 'ok' }); // Affaire de PostgreSQL et de sa sauvegarde.
      case 'wal_checkpoint': return row({ busy: 0, log: 0, checkpointed: 0 });
      case 'wal_autocheckpoint': case 'trusted_schema': case 'cache_size': return [];
      case 'data_version': return row({ data_version: this._others() });
      case 'foreign_key_check': return this._orphans(argument?.replaceAll(/^['"]|['"]$/gu, ''));
      case 'user_version': case 'schema_version':
        if (argument) throw new Error(`SQLite only: writing ${name}`);
        return this._shadow.prepare(sql).all();
      case 'table_info': case 'table_xinfo': case 'table_list': case 'index_list': case 'index_info': case 'index_xinfo': case 'foreign_key_list':
        return this._shadow.prepare(sql).all();
      default: throw new Error(`SQLite only: PRAGMA ${name}`);
    }
  }
  /** Date où une étape de la base a été posée, en ISO ; undefined si elle ne l’est pas. */
  installedAt(name) {
    const [{ rows: [row] }] = this._run([{ text: `SELECT to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM cv_steps WHERE name = $1`, values: [name] }]);
    return row?.[0];
  }
  /** Écritures d’une autre connexion, comme data_version. */
  _others() {
    const [{ rows: [[writes]] }] = this._run([{ name: 'cv_writes', text: 'SELECT sum(writes)::bigint FROM cv_meta' }]);
    return 1 + writes - this._own - Number(this._writer);
  }
  _orphans(only) {
    const quote = text => `"${text}"`;
    const parts = [];
    for (const { name } of this._shadow.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql IS NOT NULL").all()) {
      if (only && name !== only) continue;
      const keys = Map.groupBy(this._shadow.prepare('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq').all(name), key => key.id);
      for (const [id, columns] of keys) {
        const parent = columns[0].table;
        const primary = this._shadow.prepare('SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk').all(parent);
        if (!primary.length) continue;
        parts.push(`SELECT '${name}', '${parent}', ${id} FROM ${quote(name)} c WHERE ${columns.map(key => `c.${quote(key.from)} IS NOT NULL`).join(' AND ')}
          AND NOT EXISTS (SELECT 1 FROM ${quote(parent)} p WHERE ${columns.map((key, index) => `p.${quote(key.to ?? primary[index].name)} = c.${quote(key.from)}`).join(' AND ')})`);
      }
    }
    if (!parts.length) return [];
    return this._steps([{ text: parts.join('\nUNION ALL ') }], false).rows.map(([table, parent, fkid]) => plainRow({ table, rowid: null, parent, fkid }));
  }

  /** Une instruction, quelle qu’elle soit ; rend les lignes en tableaux, les genres et le nombre de changements. */
  _execute(statement, args = [], later = false) {
    this._ready();
    const { type, sql } = statement;
    const layer = this._layer;
    if (layer?.active) {
      if (type === 'transaction') { this._checkpoint(statement); return { rows: [], changes: 0 }; }
      const free = type === 'pragma' && ['schema_version', 'user_version', 'table_info', 'foreign_keys', 'query_only'].includes(statement.tokens[1].low) && statement.tokens.length === 2;
      if (free) return { objects: this._pragma(statement), changes: 0 };
      if (type === 'schema') return { objects: this._shadow.prepare(sql).all(...args), changes: 0 };
      if (!['read', 'write'].includes(type) || /\btotal_changes\(\)|\bpragma_data_version\b/iu.test(sql)) layer.give();
      if (type === 'write' && (this._readOnly || this._queryOnly)) throw sqliteError(8);
      if (this._board !== undefined && !this._footprints().within(sql, args, this._board, type === 'write')) { this._escaped?.(sql); layer.give(); }
      const step = { sql, args, compiled: this._compile(statement, args) };
      if (type === 'read') return layer.read(step);
      if (type === 'write') this._announceRights(sql, args);
      if (!later) return layer.writeAndRead(step);
      const result = layer.write(step);
      return { rows: [], get changes() { return result().changes; } };
    }
    if (layer?.reading && ['transaction', 'ddl'].includes(type)) layer.written();
    if (type === 'transaction') { this._control(statement.words.map(word => word?.replace(/^"|"$/gu, ''))); return { rows: [], changes: 0 }; }
    if (!this._transaction) this._refresh();
    if (type === 'pragma') return { objects: this._pragma(statement), changes: 0 };
    if (statement.words[0] === 'vacuum' && /\binto\b/iu.test(sql)) { this._copyInto(String(args[0] ?? statement.tokens.at(-1).text)); return { rows: [], changes: 0 }; }
    if (type === 'ddl') { this._define(statement); return { rows: [], changes: 0 }; }
    if (type === 'schema') return { objects: this._shadow.prepare(sql).all(...args), changes: 0 };
    if (/\btotal_changes\(\)|\bpragma_data_version\b/iu.test(sql)) {
      const text = sql.replaceAll(/total_changes\(\)/giu, this._changes).replaceAll(/pragma_data_version/giu, () => `(SELECT ${this._others()} AS data_version)`);
      return { objects: this._shadow.prepare(text).all(...args), changes: 0 };
    }
    const early = this._early(statement, args);
    if (early) return early;
    if (type === 'write' && (this._readOnly || this._queryOnly)) throw sqliteError(8);
    const compiled = this._compile(statement, args);
    if (layer?.reading && type === 'read') return layer.read({ sql, args, compiled });
    if (type === 'write' && layer?.reading) layer.written();
    if (type === 'write') this._announceRights(sql, args);
    const { rows, count } = this._steps([compiled], type === 'write');
    if (type === 'write') this._changes += count;
    return { rows, columns: compiled.columns, changes: type === 'write' ? count : 0 };
  }
  _copyInto() { throw new Error('A PostgreSQL database is backed up with pg_dump (docs/operations/postgresql.md).'); }
  _compile(statement, args) {
    const { sql } = statement;
    const { values, kinds } = bound(statement, args);
    const { cache, schema } = this._state;
    const key = `${sql}\0${JSON.stringify(kinds)}`;
    let translation = cache.get(key);
    if (!translation) {
      const { statements: [text], parameters, columns } = translate(sql, { schema, parameterKinds: item => kinds[item], keys: statement.tokens });
      translation = { text, parameters, columns };
      if (cache.size > 2 * keptPlans) cache.clear();
      cache.set(key, translation);
    }
    const { text, parameters, columns } = translation;
    if (!this._names.has(text) && this._names.size < keptPlans) this._names.set(text, `s${this._names.size}`);
    // PostgreSQL refuse un caractère nul dans un texte : écrit ainsi, comme `cv_document` le lit dans un JSON, il ne fait plus échouer la demande.
    const sent = parameters.map(item => { const value = values.get(item); return ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : value === null ? null : String(value).replaceAll('\0', '\ufffd'); });
    return { name: this._names.get(text), text, values: sent, columns, write: statement.type === 'write' };
  }

  // Allers-retours groupés (round-trips.mjs) : le même fil, les mêmes requêtes, plusieurs par envoi.
  _engine() {
    return {
      // Les verrous partent avec BEGIN : le verrou unique, ou ceux d’un tableau dont `within` interdit de sortir. Une transaction de lecture garde son instantané.
      exclusive: true,
      ending: ({ rank, last }) => rank !== undefined && rank === last,
      // Une erreur sans code PostgreSQL vient d’ici, avant tout envoi.
      // Un bail perdu l’est pour toute la transaction : aucun rejeu, et rien de ce qui suit ne part.
      refused: error => error.code !== linkLost && !isFinal(error) && refusedByBase(error),
      send: (steps, about) => this._sendTogether(steps, about),
      leave: steps => { if (this._begun) this._tell('script', { id: this._id, link: this._link, text: steps.map(step => step.text).join(';') }); this._begun = false; },
      ended: done => this._ended(done),
      size: ({ rows }) => rows.length,
      rows: ({ sql }, { rows, columns }, limit) => {
        const names = this._columnNames(sql);
        return rows.slice(0, limit).map(row => Object.fromEntries(names.map((name, index) => [name, columns?.[index]?.kind === 'json' ? decodeJson(row[index]) : row[index]])));
      },
      step: (sql, args) => { const [statement] = statementsOf(sql); return { sql, args, compiled: this._compile(statement, args) }; },
      footprints: () => this._footprints(),
    };
  }
  _columnNames(sql) {
    const { cache } = this._state;
    const key = `noms\0${sql}`;
    if (!cache.has(key)) cache.set(key, this._shadow.prepare(sql).columns().map(column => column.name));
    return cache.get(key);
  }
  _sendTogether(steps, about) {
    const alone = about.alone && Boolean(steps.at(-1).compiled) && this._transaction;
    const fresh = !this._transaction || steps[0].kind === 'open';
    const sent = [];
    let set = false;
    let fenced = this._fenced;
    const locks = () => { const taken = [...this._locks(), ...fenced ? [] : this._fence()]; fenced = true; return taken; };
    const places = steps.map(step => {
      if (step.kind === 'open') { sent.push({ text: step.text }); if (step.locks) sent.push(...locks()); this._begun = true; }
      else if (step.kind === 'close') {
        if (step.text === 'COMMIT') { sent.push(...this._news.map(newsStep)); this._newsSent = this._news.length > 0; }
        sent.push({ text: step.text });
      }
      else if (step.text) sent.push({ text: step.text });
      else {
        if (!set) { sent.push(...this._prelude(step.compiled.text, true)); set = true; }
        if (step.compiled.write && !this._writer) { sent.push(...locks(), this._counted); this._writer = true; }
        // Seule une instruction partie sans autre peut être refusée sans perdre la transaction.
        if (alone) sent.push({ name: 'cv_save', text: 'SAVEPOINT cv_i' });
        sent.push(step.compiled);
      }
      return sent.length - 1;
    });
    if (alone) sent.push({ name: 'cv_release', text: 'RELEASE cv_i' });
    let results;
    try { results = this._run(sent.map(({ name, text, values }) => ({ name, text, values })), steps.at(-1).sql, fresh); }
    catch (error) {
      if (steps.at(-1).kind === 'close') error.last = sent.length - 1;
      if (error.code === linkLost) this._begun = false;
      else if (alone) try { this._script('ROLLBACK TO cv_i; RELEASE cv_i'); } catch { /* BEGIN ou le verrou a été refusé : il ne reste qu’à annuler. */ }
      throw error;
    }
    if (steps.at(-1).kind === 'close') this._begun = false;
    this._fenced = fenced;
    return steps.map((step, index) => {
      const { rows, count } = results[places[index]];
      const write = step.compiled?.write;
      if (write) this._changes += count;
      return { rows, columns: step.compiled?.columns, changes: write ? count : 0 };
    });
  }
  /** Revenir à un point de reprise rend les verrous pris après lui et oublie ses annonces : entre pods, la prochaine écriture reprend les verrous et revérifie son bail. */
  _unlocked(at) {
    if (!this.fence) return;
    this._writer = this._fenced = false;
    this._news.length = this._marks[at].news;
  }
  /** Points de reprise d’une transaction groupée ; le témoin les suit aussitôt. */
  _checkpoint({ words }) {
    const [first] = words;
    const back = first === 'rollback' && words.includes('to');
    if (first !== 'savepoint' && first !== 'release' && !back) this._layer.give();
    if (first === 'savepoint') {
      const name = words[1];
      this._shadowed(`SAVEPOINT ${name}`);
      this._marks.push(Object.assign(this._mark(name), { news: this._news.length }));
      this._layer.savepoint(name, { kind: 'mark', text: `SAVEPOINT sp_${name}` });
      return;
    }
    const { name, at } = this._marked(words);
    this._shadowed(`${back ? 'ROLLBACK TO' : 'RELEASE'} ${name}`);
    this._marks.length = back ? at + 1 : at;
    // D’abord le retour, qui peut envoyer ce qui attendait encore : les verrous pris à ce moment-là se perdent avec lui.
    if (back) { this._layer.rollbackTo(name, { kind: 'mark', text: `ROLLBACK TO sp_${name}` }); this._unlocked(at); }
    else this._layer.release(name, { kind: 'mark', text: `RELEASE sp_${name}` });
  }
  /** Le pont des essais joue sans groupement une base encore vide. */
  _groups() { return Boolean(this._layer) && !this._transaction; }
  transact(work, mode, plain) {
    this._ready();
    if (!this._groups()) return plain();
    this._refresh();
    const locks = /^(?:immediate|exclusive)$/iu.test(mode);
    if (locks && this._board === undefined) this.beforeWrite?.();
    this._marks = [this._mark('', mode.toLowerCase())];
    this._transaction = true;
    this._begun = false;
    this._shadowed('BEGIN');
    return this._layer.transact(work, {
      begin: { kind: 'open', locks, text: locks ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ' }, commit: { text: 'COMMIT' }, rollback: { text: 'ROLLBACK' }, plain,
    });
  }
  announced(api) { return this._layer ? announced(api, (name, args, work) => this._open && this._announces() ? this._layer.call(name, args, work) : work()) : api; }
  _announces() { return true; }

  exec(sql) {
    this._ready();
    const statements = statementsOf(String(sql));
    if (statements[0]?.refused) this._shadow.exec(sql);
    if (this._defineAll(String(sql), statements)) return;
    for (const statement of statements) {
      if (['read', 'write'].includes(statement.type) && !/^(?:insert into library_search_fts)/iu.test(statement.sql)) this._check(statement.sql);
      this._execute(statement, [], true);
    }
  }
  _defineAll() { return false; }
  _check(sql) { return this._shadow.prepare(sql); }
  prepare(sql) {
    this._ready();
    const checked = this._check(sql);
    const [statement] = statementsOf(sql);
    const execute = (args, later) => this._execute(statement, args, later);
    return new StatementSync(checked.columns().map(column => column.name), execute, sql, checked);
  }
}

/**
 * Une base de service, au schéma figé. `serves` : prendre le verrou d’unique processus qui sert, ou `{ epoch, slot }` pour une connexion
 * de plus du processus qui le tient (desk-worker.mjs). Avec `fence`, ce verrou se partage entre pods, et chaque écriture vérifie son bail.
 */
export class ServedDatabase extends PostgresDatabase {
  #witness; #location; #installed;
  constructor(address, { readOnly = false, serves = false, fence } = {}) {
    super();
    this.#location = postgresLocation(address);
    this._readOnly = readOnly;
    this._id = `c${++ids}`;
    this._call('open', { id: this._id, location: this.#location, pods: Boolean(fence) });
    this.fence = fence;
    try {
      this._open = true;
      this.#requireModestAccount();
      this.#installed = this.#knownSteps();
      this.#witness = witness(this.#installed);
      this._shadow = this.#witness.shadow;
      if (serves) {
        this.epoch = this._call('serve', { id: this._id, epoch: serves.epoch });
        // Une maintenance a pu passer avant que ce verrou soit accordé : le schéma lu plus haut ne serait plus celui de la base.
        if (this.#knownSteps().join() !== this.#installed.join()) throw Object.assign(new Error('The database schema changed during this startup. Start Canevif again.'), { code: 'postgres_schema_incompatible' });
      }
      this._desk = Boolean(serves.slot);
      this._slot = serves.slot ?? 0;
      if (!readOnly) requireWhole(this.#installed, this._run([{ text: shapeSql }])[0].rows);
      this._settle();
    } catch (error) {
      this._open = false;
      this._call('close', { id: this._id });
      throw error.postgres === '42P01' ? Object.assign(new Error('This PostgreSQL database does not have the Canevif schema yet. First run: node server/postgres/manage.mjs migrate.', { cause: error }), { code: 'postgres_schema_incompatible' }) : error;
    }
  }
  #knownSteps() {
    const steps = [{ text: installedSql.kept }];
    if (this._run([{ text: installedSql.hasLater }])[0].rows[0][0]) steps.push({ text: installedSql.later });
    const found = this._run(steps).flatMap(({ rows }) => rows.map(([name, digest, needs]) => ({ name, digest, needs })));
    return requireInstalled(inOrder(found)).map(({ name }) => name);
  }
  /** Le compte de l’application lit et écrit des lignes, rien d’autre : une faille du serveur ne change ni le schéma, ni les comptes. */
  #requireModestAccount() {
    const [{ rows: [[powerful]] }] = this._run([{ text: `SELECT r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
      OR has_schema_privilege('public', 'CREATE') OR has_database_privilege(current_database(), 'CREATE')
      OR EXISTS (SELECT 1 FROM pg_roles p WHERE (p.rolsuper OR p.rolcreaterole OR p.rolcreatedb OR p.rolreplication OR p.rolbypassrls
        -- Un rôle fourni par PostgreSQL est refusé, sauf ceux qui ne donnent que des mesures.
        OR p.rolname LIKE 'pg\\_%' AND p.rolname NOT IN ('pg_monitor', 'pg_read_all_settings', 'pg_read_all_stats', 'pg_stat_scan_tables', 'pg_use_reserved_connections'))
        AND pg_has_role(p.oid, 'MEMBER'))
      OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND (has_table_privilege(c.oid, 'TRUNCATE, TRIGGER')
        OR c.relname IN ('cv_schema', 'cv_steps') AND has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE')))
      OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(c.oid, 'UPDATE') END)
      OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND pg_has_role(c.relowner, 'MEMBER'))
      FROM pg_roles r WHERE r.rolname = current_user` }]);
    if (powerful) throw Object.assign(new Error('The PostgreSQL account of the application has administration rights. Use the account reserved for the service (docs/operations/postgresql.md).'), { code: 'postgres_account_too_powerful' });
  }
  get _state() { return this.#witness; }
  location() { return null; }
  /** Vrai si la base porte ce contrat facultatif. */
  installs(contract) { return this.#installed.includes(contract); }
  /** Les déclencheurs réellement posés sur une table : le témoin ne connaît que ceux du schéma. */
  triggersOf(table) {
    return this._run([{ text: 'SELECT tgname::text FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal', values: [`public.${table}`] }])[0].rows.map(([name]) => name);
  }
  close() {
    this._ready();
    if (this._transaction) this._control(['rollback']);
    this._open = false;
    this._call('close', { id: this._id });
  }
  /** Prévenu une fois par coupure : ce que le processus gardait en mémoire peut différer de ce qui s’est enregistré. */
  onLost;
  #cut = false;
  _lost(error) {
    if (this.#cut && error.code !== databaseTaken) return;
    this.#cut = true;
    const { onLost } = this;
    if (onLost) setImmediate(() => onLost(error));
  }
  _reached() { this.#cut = false; }

  /** Le démarrage redit tout son schéma : ce qui est déjà en place ne fait rien, tout le reste est refusé. */
  _define(statement) {
    const { sql, words } = statement;
    if (['analyze', 'reindex', 'vacuum'].includes(words[0])) return;
    if (words[0] === 'create' && ['temp', 'temporary'].includes(words[1])) {
      const name = statement.tokens[words[3] === 'if' ? 6 : 3].text;
      if (this._temps.includes(name)) return;
      const known = this.#witness.temporary.find(item => item.name === name);
      if (!known || known.sql !== sql) throw this.#frozen(sql);
      this._temps.push(name);
      this._settle();
      return;
    }
    const generation = () => this._shadow.prepare('PRAGMA schema_version').get().schema_version;
    const before = generation();
    this._shadow.exec('SAVEPOINT cv_ddl');
    let changed;
    try { this._shadow.exec(sql); changed = generation() !== before; }
    finally { this._shadow.exec('ROLLBACK TO cv_ddl; RELEASE cv_ddl'); }
    if (changed) throw this.#frozen(sql);
  }
  #frozen(sql) {
    return Object.assign(new Error(`The PostgreSQL schema is frozen and does not contain: ${sql.slice(0, 160)}. Add a step (scripts/postgres-schema.mjs) or install the contract you need.`), { code: 'postgres_schema_incompatible' });
  }
}

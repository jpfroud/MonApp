/**
 * Compte les allers-retours du serveur vers sa base. Sur PostgreSQL (tests/postgres/run.sh), ce sont les vrais, relevés par le pont.
 * Sur SQLite, il joue ceux que le serveur aurait vers PostgreSQL (server/postgres/round-trips.mjs).
 * Un appel est un aller-retour dont le serveur attend la réponse. À importer avant le serveur, dans un essai seulement.
 * CANEVIF_ROUND_TRIPS=replay refuse chaque fin de transaction une fois : tout travail qui écrit se joue deux fois.
 * CANEVIF_ROUND_TRIPS=verify exécute chaque écriture aussitôt et compare toute lecture resservie à une lecture fraîche.
 */
import assert from 'node:assert/strict';
import * as base from 'node:sqlite';
import { Footprints } from '../../server/postgres/footprint.mjs';
import { announced } from '../../server/postgres/foresight.mjs';
import { RoundTrips } from '../../server/postgres/round-trips.mjs';

const { DatabaseSync, StatementSync } = base;
const replaying = process.env.CANEVIF_ROUND_TRIPS === 'replay';
const verifying = process.env.CANEVIF_ROUND_TRIPS === 'verify';
const native = Object.fromEntries(['get', 'all', 'iterate', 'run'].map(name => [name, StatementSync.prototype[name]]));
const { exec, prepare } = DatabaseSync.prototype;
const places = new WeakMap(); // Requête → connexion.
const layers = new WeakMap();
let journal;

const place = () => {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 40;
  const { stack } = new Error();
  Error.stackTraceLimit = stackTraceLimit;
  return stack.split('\n').filter(line => /\/server\/(?!postgres|database)/u.test(line)).slice(0, 5).map(line => /at (?:.*\.)?([\w#<>]+)[^/]*.*\/server\/(.*?):(\d+):\d+/u.exec(line)?.slice(1).join(' ')).join(' < ');
};
const short = sql => sql.replace(/\s+/gu, ' ').trim();
const note = steps => journal?.push({ steps: steps.map(({ sql }) => short(sql)), at: journal.places ? place() : undefined });

const catalogs = new Map();
function layerOf(db) {
  let layer = layers.get(db);
  if (layer) return layer;
  let known;
  const prepared = new Map();
  const generation = ['main', 'temp'].map(name => prepare.call(db, `PRAGMA ${name}.schema_version`));
  const run = step => step.play();
  const wrapped = new RoundTrips({
    send(steps) {
      note(steps);
      return steps.map(step => {
        try { return run(step); } catch (error) { throw step.kind === 'close' && !replaying ? Object.assign(error, { ending: true }) : error; }
      });
    },
    ending: error => error.ending === true,
    leave(steps) { for (const step of steps) (step.end ?? step.play)(); },
    exclusive: true, refused: ({ code }) => code !== 'LIAISON_PERDUE',
    ended() {},
    size: rows => rows.length,
    rows: (step, rows, limit) => rows.slice(0, limit),
    step(sql, args) {
      if (!prepared.has(sql)) prepared.set(sql, prepare.call(db, sql));
      return stepOf(prepared.get(sql), args);
    },
    footprints() {
      const version = generation.map(pragma => native.get.call(pragma).schema_version).join();
      if (known?.version === version) return known.footprints;
      const objects = native.all.call(prepare.call(db, `SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL
        UNION ALL SELECT type, name, tbl_name, sql FROM sqlite_temp_schema WHERE sql IS NOT NULL`));
      const key = JSON.stringify(objects);
      if (!catalogs.has(key)) catalogs.set(key, new Footprints(objects));
      known = { version, footprints: catalogs.get(key) };
      return known.footprints;
    },
    ...(verifying && { reused: (step, rows) => assert.deepEqual(rows, step.play(), `Lecture resservie périmée : ${short(step.sql)}`) }),
  });
  layers.set(db, layer = wrapped);
  return layer;
}

const stepOf = (statement, args) => ({ sql: statement.sourceSQL, args, play: () => native.all.apply(statement, args) });

function simulate() {
  DatabaseSync.prototype.prepare = function (sql) {
    const statement = prepare.call(this, sql);
    places.set(statement, this);
    return statement;
  };

  const control = (db, sql, kind) => ({ sql, args: [], kind, play: () => { exec.call(db, sql); } });
  const refuse = () => { throw Object.assign(new Error('Conflit simulé'), { code: 'ERR_SQLITE_ERROR' }); };
  DatabaseSync.prototype.transact = function (work, mode, plain) {
    const layer = layerOf(this);
    if (layer.active || this.isTransaction) return plain();
    // SQLite l’ouvre aussitôt, pour que isTransaction réponde ; elle compte avec le premier appel, comme dans PostgreSQL.
    exec.call(this, `BEGIN ${mode}`);
    return layer.transact(work, {
      begin: { ...control(this, 'BEGIN', 'open'), play() {} }, commit: { ...control(this, 'COMMIT'), ...(replaying && { play: refuse, end: () => exec.call(this, 'COMMIT') }) }, plain,
      rollback: { ...control(this, 'ROLLBACK'), play: () => { if (this.isTransaction) exec.call(this, 'ROLLBACK'); } },
    });
  };
  DatabaseSync.prototype.announced = function (api) {
    const layer = layerOf(this);
    return announced(api, (name, args, work) => !this.isOpen ? work() : layer.call(name, args, work));
  };

  /** Un point de reprise attend lui aussi ; vrai si l’instruction en était un. */
  function mark(layer, db, sql) {
    const [, word, name] = /^(SAVEPOINT|RELEASE|ROLLBACK TO) (\w+)$/iu.exec(short(sql)) ?? [];
    if (word) layer[{ savepoint: 'savepoint', release: 'release', 'rollback to': 'rollbackTo' }[word.toLowerCase()]](name, control(db, sql));
    return Boolean(word);
  }
  DatabaseSync.prototype.exec = function (sql) {
    const layer = layers.get(this);
    if (!layer?.active) { if (!/^\s*BEGIN/iu.test(sql)) note([{ sql }]); return exec.call(this, sql); }
    for (const part of sql.split(';').map(short).filter(Boolean)) {
      if (mark(layer, this, part)) continue;
      if (/^(?:INSERT|UPDATE|DELETE)\b/iu.test(part) && sql.split(';').filter(item => item.trim()).length === 1) layer.write(control(this, part));
      else layer.give();
    }
  };

  const copy = row => row && typeof row === 'object' && !Array.isArray(row) ? Object.assign(Object.create(null), row) : row;
  for (const name of ['get', 'all', 'iterate', 'run']) {
    StatementSync.prototype[name] = function (...args) {
      const layer = layers.get(places.get(this));
      const { sourceSQL: sql } = this;
      const writes = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/iu.test(sql) || name === 'run' && /^\s*WITH\b/iu.test(sql);
      if (!layer?.reading || writes && !layer.active) {
        note([{ sql }]);
        if (writes && layer?.reading) layer.written();
        return native[name].apply(this, args);
      }
      if (mark(layer, places.get(this), sql)) return { changes: 0 };
      if (!writes) {
        const rows = layer.read(stepOf(this, args));
        return name === 'get' ? copy(rows[0]) : name === 'iterate' ? rows.map(copy).values() : rows.map(copy);
      }
      if (name !== 'run') {
        const rows = layer.writeAndRead(stepOf(this, args));
        return name === 'get' ? rows[0] : name === 'iterate' ? rows.values() : rows;
      }
      const result = layer.write({ sql, args, play: () => native.run.apply(this, args) });
      if (verifying) result();
      return { get changes() { return result().changes; }, get lastInsertRowid() { return result().lastInsertRowid; } };
    };
  }
}
if (base.watchCalls) base.watchCalls(note);
else simulate();

/** Les appels faits pendant `work`, promesse comprise. */
export async function callsDuring(work, { places: withPlaces = false } = {}) {
  journal = Object.assign([], { places: withPlaces });
  const mine = journal;
  try { await work(); } finally { journal = undefined; }
  return mine;
}
/** Un seul appel synchrone du stockage. */
export function callsOf(work) {
  const kept = journal;
  journal = Object.assign([], { places: kept?.places ?? true });
  const mine = journal;
  try { return { result: work(), calls: mine }; } finally { journal = kept; kept?.push(...mine); }
}

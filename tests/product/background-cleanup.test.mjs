/** Le ménage de fond : il suit une grande installation, ne fige rien, et se tait quand l’heure du serveur est fausse. */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createClockWatch } from '../../server/clock-watch.mjs';
import { expiredSessionBatch, pacedCleanup } from '../../server/paced-cleanup.mjs';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from './support.mjs';

test('un lot plein en appelle un autre, sans jamais dépasser sa part ni son arrêt', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let left = 5;
  let asked = 0;
  const cleanup = pacedCleanup(() => { asked++; return --left > 0; }, { parts: 50, pause: 250, report: assert.fail });
  cleanup.run();
  assert.equal(asked, 1, 'le premier lot seulement : le fil principal est rendu entre deux');
  for (let turn = 0; turn < 20; turn++) t.mock.timers.tick(250);
  assert.equal(asked, 5);
  left = Infinity;
  asked = 0;
  const bounded = pacedCleanup(() => { asked++; return true; }, { parts: 3, pause: 250, report: assert.fail });
  bounded.run();
  for (let turn = 0; turn < 20; turn++) t.mock.timers.tick(250);
  assert.equal(asked, 3);
  bounded.run();
  bounded.stop();
  t.mock.timers.tick(1000);
  assert.equal(asked, 4);
});

test('un lot refusé se dit et n’en appelle pas d’autre ; un service qui s’arrête non plus', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const told = [];
  let allowed = true;
  let asked = 0;
  const cleanup = pacedCleanup(() => { if (++asked === 2) throw new Error('coupée'); return true; }, { pause: 250, allowed: () => allowed, report: error => told.push(error.message) });
  cleanup.run();
  t.mock.timers.tick(250);
  t.mock.timers.tick(1000);
  assert.deepEqual([asked, told], [2, ['coupée']]);
  allowed = false;
  cleanup.run();
  assert.equal(asked, 2);
});

test('des sessions échues en nombre partent par lots, les autres restent', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const store = createStore(database.path);
  t.after(() => store.close());
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  const total = expiredSessionBatch + 5;
  db.exec(`INSERT INTO users (id, name, email, password_hash) VALUES ('u', 'Ana', 'ana@example.test', 'x');
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${total})
    INSERT INTO sessions (token_hash, user_id, expires_at) SELECT 'vieille-' || i, 'u', i FROM n;
    INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('bonne', 'u', ${Date.now() + 3_600_000});`);
  const left = () => db.prepare('SELECT count(*) AS total FROM sessions').get().total;
  assert.equal(store.deleteExpiredSessions().changes, expiredSessionBatch);
  assert.equal(left(), 6);
  assert.equal(store.deleteExpiredSessions().changes, 5);
  assert.equal(db.prepare('SELECT token_hash FROM sessions').get().token_hash, 'bonne');
  assert.equal(store.deleteExpiredSessions(), undefined);
});

test('une horloge fausse arrête le ménage, le dit une fois, puis il reprend', () => {
  const day = 86_400_000;
  const told = [];
  let time = 0;
  let gap = 0;
  const agrees = createClockWatch(() => { if (gap === undefined) throw new Error('base muette'); return gap; }, { now: () => time, report: line => told.push(line) });
  const later = value => { gap = value; time += 60_000; return agrees(); };
  assert.equal(agrees(), true);
  gap = 40 * day;
  assert.equal(agrees(), true, 'la base n’est lue qu’une fois par minute');
  assert.equal(later(40 * day), false);
  assert.equal(later(40 * day), false);
  assert.equal(later(undefined), false, 'une base muette ne rend pas l’heure juste');
  assert.equal(told.length, 1);
  assert.match(told[0], /40 days ahead of the database/u);
  assert.equal(later(-2000), true);
  assert.equal(told.length, 2);
  assert.equal(later(-3 * 3_600_000), false);
  assert.match(told[2], /3 hours behind the database/u);
});

test('l’écart se mesure sur la vraie base', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const store = createStore(database.path);
  t.after(() => store.close());
  assert.ok(Math.abs(store.clockGap()) < 2000);
  const clock = t.mock.method(Date, 'now', () => performance.timeOrigin + performance.now() + 40 * 86_400_000);
  assert.ok(store.clockGap() > 39 * 86_400_000);
  clock.mock.restore();
});

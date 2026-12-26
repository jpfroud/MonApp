import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardClassificationSchema } from '../../server/board-classification.mjs';
import { createOrganizationDiscoverySchedule, organizationDiscoveryScheduleSchema } from '../../server/organization-discovery-schedule.mjs';
import { organizationDiscoverySchema } from '../../server/organization-discovery.mjs';
import { organizationSchema } from '../../server/organizations.mjs';

const start = Date.UTC(2026, 10, 29);
const interval = 45 * 60_000;
const lease = 15_000;
const disabled = { version: 0, enabled: false, intervalMinutes: 45 };
const enabled = { version: 1, enabled: true, intervalMinutes: 45 };

function fixture(t, { persistent = false, archiveSecond = false } = {}) {
  const parent = realpathSync(tmpdir());
  const directory = persistent ? realpathSync(mkdtempSync(join(parent, 'canevif-discovery-schedule-'))) : null;
  const path = directory ? join(directory, 'schedule.sqlite') : ':memory:';
  const connections = [];
  let time = start;
  t.after(() => {
    for (const db of connections) if (db.isOpen) db.close();
    if (!directory) return;
    assert.equal(dirname(directory), parent);
    for (const suffix of ['', '-journal', '-wal', '-shm']) if (existsSync(`${path}${suffix}`)) unlinkSync(`${path}${suffix}`);
    rmdirSync(directory);
  });
  function connect() {
    const db = new DatabaseSync(path);
    connections.push(db);
    db.exec('PRAGMA foreign_keys = ON');
    function transaction(action, mode = 'IMMEDIATE') {
      db.exec(`BEGIN ${mode}`);
      try {
        const result = action();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return { db, transaction };
  }
  function service({ db, transaction }) {
    return createOrganizationDiscoverySchedule(db, { transaction, now: () => time });
  }
  const connection = connect();
  const { db, transaction } = connection;
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, archived INTEGER NOT NULL) STRICT;
    ${organizationSchema}
    ${organizationDiscoverySchema}
    ${boardClassificationSchema}
    ${organizationDiscoveryScheduleSchema}
    INSERT INTO organizations VALUES ('org-a', 'Organisation A'), ('org-b', 'Organisation B');
    INSERT INTO boards VALUES ('board-a', 7, 0), ('board-b', 12, ${Number(archiveSecond)}), ('archive', 4, 1), ('foreign', 2, 0), ('personal', 8, 0);
    INSERT INTO organization_boards (organization_id, board_id) VALUES
      ('org-a', 'board-a'), ('org-a', 'board-b'), ('org-a', 'archive'), ('org-b', 'foreign');
  `);
  const queue = service(connection);
  return { db, queue, transaction, at: value => { time = value; },
    peer() { const peer = connect(); return { db: peer.db, queue: service(peer) }; },
    save: (expectedVersion, value = true, organization = 'org-a') => transaction(() => queue.save(organization, { expectedVersion, enabled: value })),
    jobs: () => db.prepare('SELECT board_id, available_at, lease_token FROM board_discovery_jobs ORDER BY board_id').all(),
  };
}

function scan({ discoveryVersion = 0, catalogVersion = 0, classificationVersion = 0 } = {}, boardRevision = 7) {
  const matched = discoveryVersion > 0;
  return { result: { version: discoveryVersion, matchedRules: matched ? 1 : 0, matchedObjects: matched ? 4 : 0 },
    snapshot: { boardRevision, catalogVersion, classificationVersion } };
}

test('enabling enqueues only active scoped boards in the caller transaction and disabling clears their results and leases', t => {
  const f = fixture(t);
  assert.deepEqual(f.queue.read('org-a'), disabled);
  assert.deepEqual(f.save(0, false), { schedule: disabled, changed: false });
  assert.equal(f.queue.claim(), null);
  assert.throws(() => f.queue.save('org-a', { expectedVersion: 0, enabled: true }), /transaction SQLite/u);
  assert.throws(() => f.queue.enqueue('board-a', 'org-a'), /transaction SQLite/u);
  assert.throws(() => f.queue.refresh('org-a'), /transaction SQLite/u);
  assert.throws(() => f.transaction(() => f.queue.save('org-a', { expectedVersion: 0, enabled: true, scope: 'org-b' })),
    { status: 400, code: 'invalid_request' });
  assert.throws(() => f.transaction(() => {
    f.queue.save('org-a', { expectedVersion: 0, enabled: true });
    throw new Error('Rollback fixture.');
  }), /Rollback fixture/u);
  assert.deepEqual(f.queue.read('org-a'), disabled);
  assert.deepEqual(f.jobs(), []);

  assert.deepEqual(f.save(0), { schedule: enabled, changed: true });
  assert.deepEqual(f.save(1), { schedule: enabled, changed: false });
  assert.throws(() => f.save(0), { status: 409, code: 'discovery_schedule_changed' });
  assert.deepEqual(f.jobs().map(row => row.board_id), ['board-a', 'board-b']);
  f.at(start + 100);
  f.transaction(() => {
    f.queue.enqueue('board-a', 'org-a');
    f.queue.enqueue('foreign', 'org-a');
    f.queue.enqueue('personal', 'org-a');
    f.queue.enqueue('archive', 'org-a');
  });
  assert.deepEqual(f.jobs().map(({ board_id, available_at }) => [board_id, available_at]), [['board-a', start], ['board-b', start]]);
  const observation = f.queue.claim();
  assert.equal(observation.boardId, 'board-a');
  assert.equal(f.queue.finish(observation, scan(observation)), true);
  assert.ok(f.queue.latest('board-a', 'org-a'));
  assert.equal(f.queue.latest('board-a', 'org-b'), null);
  const pending = f.queue.claim();
  assert.equal(pending.boardId, 'board-b');
  assert.deepEqual(f.save(1, false), { schedule: { ...disabled, version: 2 }, changed: true });
  assert.equal(f.queue.latest('board-a', 'org-a'), null);
  assert.equal(f.queue.claim(), null);
  assert.deepEqual(f.jobs(), []);
  assert.equal(f.queue.finish(pending, scan(pending, 12)), false);

  assert.deepEqual(f.save(2), { schedule: { ...enabled, version: 3 }, changed: true });
  const renewed = f.queue.claim();
  assert.equal(renewed.policyVersion, 3);
  assert.notEqual(renewed.token, observation.token);
  assert.equal(f.queue.fail(observation), false);
  assert.equal(f.queue.finish(renewed, scan(renewed)), true);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('an orphaned lease survives restart, can be reserved once at expiry, and rejects every stale completion', t => {
  const f = fixture(t, { persistent: true, archiveSecond: true });
  const competing = f.peer();
  f.db.exec('BEGIN IMMEDIATE');
  try { assert.equal(competing.queue.claim(), null); }
  finally { f.db.exec('ROLLBACK'); }
  f.save(0);
  const original = f.queue.claim();
  assert.deepEqual({ ...original, token: '' }, { token: '', boardId: 'board-a', organizationId: 'org-a',
    policyVersion: 1, discoveryVersion: 0, catalogVersion: 0 });
  assert.match(original.token, /^[a-f0-9-]{36}$/u);
  assert.equal(competing.queue.claim(), null);
  f.db.close();

  f.at(start + lease - 1);
  assert.equal(competing.queue.claim(), null);
  f.at(start + lease);
  assert.equal(competing.queue.finish(original, scan(original)), false);
  const reclaimed = competing.queue.claim();
  const other = f.peer();
  assert.equal(other.queue.claim(), null);
  assert.notEqual(reclaimed.token, original.token);
  assert.equal(other.queue.finish(original, scan(original)), false);
  assert.equal(other.queue.fail(original), false);
  assert.equal(competing.queue.finish(reclaimed, scan(reclaimed)), true);
  assert.equal(competing.queue.finish(reclaimed, scan(reclaimed)), false);
  competing.db.close();

  const latest = { checkedAt: new Date(start + lease).toISOString(), boardRevision: 7, catalogVersion: 0, current: true,
    result: scan(reclaimed).result };
  assert.deepEqual(other.queue.latest('board-a', 'org-a'), latest);
  f.at(start + lease + interval - 1);
  assert.equal(other.queue.claim(), null);
  f.at(start + lease + interval);
  assert.equal(other.queue.claim().boardId, 'board-a');
  assert.deepEqual(other.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('configuration refresh keeps running leases; stale versions are requeued while a dated board revision is retained', t => {
  const f = fixture(t, { archiveSecond: true });
  f.save(0);
  const first = f.queue.claim();
  f.transaction(() => {
    const rules = [{ id: 'signal', name: 'Règle de recette', phrases: ['Exemple synthétique'], objectTypes: ['sticky'] }];
    f.db.prepare('INSERT INTO organization_discovery VALUES (?, ?, ?)').run('org-a', 1, JSON.stringify(rules));
    f.queue.refresh('org-a');
  });
  assert.equal(f.jobs()[0].lease_token, first.token);
  assert.equal(f.queue.claim(), null);
  assert.equal(f.queue.finish(first, scan(first)), false);
  assert.equal(f.queue.latest('board-a', 'org-a'), null);
  const second = f.queue.claim();
  assert.equal(second.discoveryVersion, 1);
  assert.equal(f.queue.finish(second, scan({ discoveryVersion: 0 })), false);
  const third = f.queue.claim();
  f.transaction(() => {
    f.db.exec("INSERT INTO organization_classifications VALUES ('org-a', 2, 1, '{}', NULL)");
    f.queue.refresh('org-a');
  });
  assert.equal(f.queue.finish(third, scan(third)), false);
  const fresh = f.queue.claim();
  assert.equal(fresh.catalogVersion, 1);

  f.db.exec("UPDATE boards SET revision = 8 WHERE id = 'board-a'");
  const observed = scan(fresh);
  observed.result.rulePhrase = 'Phrase synthétique réservée au fichier de test';
  const suggestion = { id: 'secret', name: 'Restreint', color: 'red', rank: 2, currentRank: 1, catalogVersion: 1, boardRevision: 7 };
  observed.result.suggestion = { ...suggestion, matchedPhrases: ['Texte synthétique'] };
  assert.equal(f.queue.finish(fresh, observed), true);
  assert.deepEqual(f.queue.latest('board-a', 'org-a'), { checkedAt: new Date(start).toISOString(), boardRevision: 7,
    catalogVersion: 1, current: false, result: { ...scan(fresh).result, suggestion } });
  assert.equal(f.queue.claim(), null);

  f.transaction(() => f.queue.refresh('org-a'));
  const upToDate = f.queue.claim();
  assert.equal(f.queue.finish(upToDate, scan(upToDate, 8)), true);
  assert.equal(f.queue.latest('board-a', 'org-a').current, true);
  f.db.exec("UPDATE organization_classifications SET version = 3, published_version = 2 WHERE organization_id = 'org-a'");
  assert.equal(f.queue.latest('board-a', 'org-a').current, false);
});

test('manual label changes stale a prior result even when its board revision stays unchanged', t => {
  const f = fixture(t, { archiveSecond: true });
  f.save(0);
  const running = f.queue.claim();
  f.db.exec("INSERT INTO board_classifications (organization_id, board_id, version, label_id) VALUES ('org-a', 'board-a', 1, 'internal')");
  assert.equal(f.queue.finish(running, scan(running)), true);
  const dated = f.queue.latest('board-a', 'org-a');
  assert.equal(dated.boardRevision, 7);
  assert.equal(dated.current, false);
  assert.equal(dated.classificationVersion, undefined);
  f.transaction(() => f.queue.refresh('org-a'));
  const fresh = f.queue.claim();
  assert.equal(f.queue.finish(fresh, scan({ ...fresh, classificationVersion: 1 })), true);
  assert.equal(f.queue.latest('board-a', 'org-a').current, true);
  f.db.exec("UPDATE board_classifications SET version = 2, label_id = 'restricted' WHERE board_id = 'board-a'");
  assert.equal(f.queue.latest('board-a', 'org-a').current, false);
});

test('retry backoff lets other due work progress and caps delay without publishing malformed outcomes', t => {
  const f = fixture(t);
  f.save(0);
  let failing = f.queue.claim();
  assert.equal(failing.boardId, 'board-a');
  assert.equal(f.queue.fail(failing), true);
  const other = f.queue.claim();
  assert.equal(other.boardId, 'board-b');
  assert.equal(f.queue.finish(other, scan(other, 12)), true);
  assert.equal(f.queue.claim(), null);

  let time = start + 5000;
  for (const delay of [10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000]) {
    f.at(time - 1);
    assert.equal(f.queue.claim(), null);
    f.at(time);
    failing = f.queue.claim();
    assert.equal(failing.boardId, 'board-a');
    assert.equal(f.queue.finish(failing, scan(failing, 200)), false);
    assert.equal(f.queue.latest('board-a', 'org-a'), null);
    time += delay;
  }
  f.at(time - 1);
  assert.equal(f.queue.claim(), null);
  f.at(time);
  failing = f.queue.claim();
  assert.equal(f.queue.finish(failing, scan(failing)), true);
  assert.equal(f.queue.latest('board-a', 'org-a').current, true);
});

test('archive flushes the indexed job, restore starts a new lease, and scope cannot cross organizations', t => {
  const f = fixture(t);
  f.save(0);
  f.save(0, true, 'org-b');
  const before = f.queue.claim();
  assert.equal(before.boardId, 'board-a');
  f.transaction(() => f.db.exec("UPDATE boards SET archived = 1 WHERE id = 'board-a'"));
  assert.deepEqual(f.jobs().map(row => row.board_id), ['board-b', 'foreign']);
  assert.equal(f.queue.fail(before), false);
  assert.equal(f.queue.finish(before, scan(before)), false);
  assert.throws(() => f.transaction(() => f.db.exec("UPDATE board_discovery_jobs SET organization_id = 'org-b' WHERE board_id = 'board-b'")),
    /FOREIGN KEY/u);
  f.transaction(() => {
    f.db.exec("UPDATE boards SET archived = 0 WHERE id = 'board-a'");
    f.queue.enqueue('board-a', 'org-a');
  });
  const after = f.queue.claim();
  assert.equal(after.boardId, 'board-a');
  assert.notEqual(after.token, before.token);
  assert.equal(f.queue.finish({ ...after, organizationId: 'org-b' }, scan(after)), false);
  assert.equal(f.queue.finish(after, scan(after)), true);
  assert.equal(f.queue.latest('board-a', 'org-b'), null);
});

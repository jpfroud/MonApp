import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activityAction } from '../../server/activities.mjs';
import { createActivityWriteQueue } from '../../server/activity-write-queue.mjs';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from './support.mjs';

async function fixture(t, size) {
  const database = await temporaryDatabase();
  let store;
  t.after(async () => {
    try { store?.close(); } finally { await database.close(); }
  });

  function restart() {
    store?.close();
    store = undefined;
    store = createStore(database.path);
  }

  function inspect(read) {
    const sql = new DatabaseSync(database.path);
    try { return read(sql); } finally { sql.close(); }
  }

  restart();
  const user = name => store.createUser(name, `${randomUUID()}@example.test`, 'unused-fixture');
  const owner = user('Propriétaire');
  const board = store.createBoard(owner.id, 'Recette de la file des réponses');
  const members = Array.from({ length: size }, (_, index) => {
    const member = user(`Membre ${index + 1}`);
    store.grant(board.id, owner.id, member.email, 'viewer');
    return member;
  });
  const id = randomUUID();
  store.activities.change(board.id, owner.id, activityAction({ action: 'start', id, kind: 'scale', prompt: 'Quelle priorité ?',
    settings: { minLabel: 'Faible', maxLabel: 'Forte', steps: 5 } }));

  const rows = () => inspect(sql => sql.prepare(`SELECT user_id, version, value FROM board_activity_responses
    WHERE board_id = ? AND activity_id = ? ORDER BY ordinal`).all(board.id, id).map(row => ({ ...row })));
  const ballot = (value, expectedResponseVersion = 0) => activityAction({ action: 'answer', id, value, expectedResponseVersion });
  const change = (member, command) => store.activities.change(board.id, member.id, command);
  const revoke = member => store.revoke(board.id, owner.id, member.email);
  const own = member => store.activities.read(board.id, member.id).activity.myResponse;
  const queue = commitSizes => createActivityWriteQueue(requests => {
    commitSizes.push(requests.length);
    return store.commitActivityRequests(requests);
  });
  return { members, restart, inspect, rows, ballot, change, revoke, own, queue };
}

const stored = (member, value) => ({ user_id: member.id, version: 1, value: String(value) });

test('120 writes queued in one turn commit in one SQLite transaction', async t => {
  const f = await fixture(t, 120);
  const commitSizes = [];
  const queue = f.queue(commitSizes);
  const values = f.members.map((_, index) => index % 5 + 1);
  const pending = f.members.map((member, index) => {
    const command = f.ballot(values[index]);
    return queue.write(() => f.change(member, command));
  });

  assert.deepEqual(commitSizes, []);
  const committed = await Promise.all(pending);
  assert.deepEqual(commitSizes, [120]);
  assert.deepEqual(committed.map(({ activity }) => activity.myResponse), values.map(value => ({ version: 1, value })));
  assert.deepEqual(f.rows(), f.members.map((member, index) => stored(member, values[index])));
});

test('queued answers recheck access when executed after a revocation', async t => {
  const f = await fixture(t, 2);
  const [revoked, active] = f.members;
  const commitSizes = [];
  const queue = f.queue(commitSizes);
  const denied = assert.rejects(queue.write(() => f.change(revoked, f.ballot(3))), { code: 'board_not_found' });
  const allowed = queue.write(() => f.change(active, f.ballot(4)));
  f.revoke(revoked);
  await Promise.all([denied, allowed]);
  assert.deepEqual(commitSizes, [2]);
  assert.deepEqual(f.rows(), [stored(active, 4)]);
});

test('closing the queue commits admitted requests and rejects writes after the final drain', async t => {
  const f = await fixture(t, 2);
  const [admitted, late] = f.members;
  const commitSizes = [];
  const queue = f.queue(commitSizes);
  const accepted = queue.write(() => f.change(admitted, f.ballot(2)));
  queue.close();
  await accepted;
  await assert.rejects(queue.write(() => f.change(late, f.ballot(3))), /Activity write queue is closed/u);
  assert.deepEqual(commitSizes, [1]);
  assert.deepEqual(f.rows(), [stored(admitted, 2)]);
});

test('a SQL ABORT rolls back partial work in only the failed queued request', async t => {
  const f = await fixture(t, 3);
  const [first, failing, last] = f.members;
  f.inspect(sql => sql.exec(`CREATE TRIGGER test_activity_answer_abort BEFORE UPDATE OF value ON board_activity_responses
    WHEN NEW.value = '5' BEGIN SELECT RAISE(ABORT, 'Synthetic activity answer abort'); END;`));
  const commitSizes = [];
  const queue = f.queue(commitSizes);
  const outcomes = await Promise.allSettled([
    queue.write(() => f.change(first, f.ballot(1))),
    queue.write(() => {
      f.change(failing, f.ballot(2));
      return f.change(failing, f.ballot(5, 1));
    }),
    queue.write(() => f.change(last, f.ballot(3))),
  ]);

  assert.deepEqual(commitSizes, [3]);
  assert.deepEqual(outcomes.map(outcome => outcome.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.match(outcomes[1].reason.message, /Synthetic activity answer abort/u);
  assert.deepEqual(outcomes[0].value.activity.myResponse, { version: 1, value: 1 });
  assert.deepEqual(outcomes[2].value.activity.myResponse, { version: 1, value: 3 });
  assert.equal(f.own(failing), null);
  assert.deepEqual(f.rows(), [stored(first, 1), stored(last, 3)]);
});

test('a deferred foreign-key COMMIT failure rejects the entire queue and permits durable exact retry', async t => {
  const f = await fixture(t, 3);
  f.inspect(sql => sql.exec(`CREATE TABLE test_activity_commit_parent (id INTEGER PRIMARY KEY) STRICT;
    CREATE TABLE test_activity_commit_child (
      parent_id INTEGER NOT NULL REFERENCES test_activity_commit_parent(id) DEFERRABLE INITIALLY DEFERRED
    ) STRICT;
    CREATE TRIGGER test_activity_commit_failure AFTER INSERT ON board_activity_responses
      WHEN NEW.value = '2' BEGIN INSERT INTO test_activity_commit_child VALUES (1); END;`));

  const expected = f.members.map((member, index) => stored(member, index + 1));
  const commands = f.members.map((_, index) => f.ballot(index + 1));
  const commitSizes = [];
  const queue = f.queue(commitSizes);
  const completed = [];
  const failures = await Promise.allSettled(f.members.map((member, index) => queue.write(() => {
    const committed = f.change(member, commands[index]);
    completed.push(committed.activity.myResponse);
    return committed;
  })));

  const ballots = [1, 2, 3].map(value => ({ version: 1, value }));
  assert.deepEqual(completed, ballots);
  assert.deepEqual(commitSizes, [3]);
  assert.ok(failures.every(outcome => outcome.status === 'rejected'));
  assert.match(failures[0].reason.message, /FOREIGN KEY constraint failed/u);
  assert.ok(failures.every(outcome => outcome.reason === failures[0].reason));
  assert.deepEqual(f.rows(), []);
  f.inspect(sql => {
    assert.equal(sql.prepare('SELECT count(*) AS total FROM test_activity_commit_child').get().total, 0);
    sql.exec('DROP TRIGGER test_activity_commit_failure');
  });

  const submit = async () => {
    const retryQueue = f.queue(commitSizes);
    const responses = await Promise.all(f.members.map((member, index) => retryQueue.write(() => f.change(member, commands[index]))));
    assert.deepEqual(responses.map(({ activity }) => activity.myResponse), ballots);
  };
  f.restart();
  await submit();
  assert.deepEqual(f.rows(), expected);
  f.restart();
  assert.deepEqual(f.members.map(f.own), ballots);
  await submit();
  assert.deepEqual(commitSizes, [3, 3, 3]);
  assert.deepEqual(f.rows(), expected);
});

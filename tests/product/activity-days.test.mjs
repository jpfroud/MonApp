import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityAction, activityDays } from '../../src/activity-log/activity-days.ts';

const now = new Date(2027, 2, 10, 15, 0);
const at = (day, hour, minute) => new Date(2027, 2, day, hour, minute).toISOString();
const entry = (revision, kind, createdAt, extra = {}) => ({ revision, kind, objectId: 'a', authorName: 'Ana', userId: 'ana', createdAt, ...extra });

test('the log is grouped by day, and successive changes to one object by one person make one line', () => {
  const days = activityDays([
    entry(9, 'update', at(10, 14, 20)),
    entry(8, 'update', at(10, 14, 15)),
    entry(7, 'update', at(10, 14, 2), { objectId: 'b' }),
    entry(6, 'update', at(10, 14, 1)),
    entry(5, 'update', at(10, 13, 30)),
    entry(4, 'update', at(10, 13, 29), { userId: 'lou', authorName: 'Lou' }),
    entry(3, 'create', at(9, 23, 59)),
    entry(2, 'delete', at(8, 9, 0)),
  ], now);
  assert.deepEqual(days.map(({ label }) => label), ['Aujourd’hui', 'Hier', 'lundi 8 mars']);
  assert.deepEqual(days[0].rows.map(({ revision, changes }) => [revision, changes]), [[9, 2], [7, 1], [6, 1], [5, 1], [4, 1]]);
  assert.deepEqual(days[1].rows.map(({ revision }) => revision), [3]);
});

test('a chain of close changes stays one line, but never across a visitor undo, a deletion or midnight', () => {
  const chain = Array.from({ length: 6 }, (_, index) => entry(20 - index, 'update', at(10, 14, 50 - index * 8)));
  assert.deepEqual(activityDays(chain, now)[0].rows.map(({ revision, changes }) => [revision, changes]), [[20, 6]]);
  const cut = activityDays([
    entry(8, 'update', at(10, 0, 1)),
    entry(7, 'update', at(9, 23, 59)),
    entry(6, 'update', at(9, 23, 58), { visitorHistoryAction: 'undo' }),
    entry(5, 'update', at(9, 23, 57)),
    entry(4, 'delete', at(9, 23, 56)),
    entry(3, 'update', at(9, 23, 55)),
  ], now);
  assert.deepEqual(cut.map(day => day.rows.map(({ revision, changes }) => [revision, changes])), [[[8, 1]], [[7, 1], [6, 1], [5, 1], [4, 1], [3, 1]]]);
});

test('a recovered deletion says so, and each action has its own sentence', () => {
  const [{ rows }] = activityDays([
    entry(4, 'create', at(10, 10, 3), { restoredFromRevision: 2 }),
    entry(3, 'delete', at(10, 10, 2), { objectId: 'b' }),
    entry(2, 'delete', at(10, 10, 1)),
    entry(1, 'create', at(10, 10, 0)),
  ], now);
  assert.deepEqual(rows.map(({ recovered }) => recovered), [false, false, true, false]);
  assert.deepEqual(rows.map(activityAction), ['a récupéré un objet', 'a supprimé un objet', 'a supprimé un objet', 'a ajouté un objet']);
  assert.equal(activityAction(entry(5, 'update', at(10, 10, 4), { visitorHistoryAction: 'redo' })), 'a rétabli une contribution');
});

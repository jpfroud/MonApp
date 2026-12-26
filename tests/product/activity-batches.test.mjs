import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityBatches, activityDays, batchAction } from '../../src/activity-log/activity-days.ts';

const start = Date.parse('2026-12-23T10:00:00Z');
/** Du plus récent au plus ancien, comme le serveur : `ago` en millisecondes avant le début. */
const entry = (revision, ago, extra = {}) => ({ revision, kind: 'create', objectId: `objet-${revision}`, authorName: 'Lou', userId: 'lou',
  createdAt: new Date(start - ago).toISOString(), ...extra });
const lines = entries => activityBatches(activityDays(entries, new Date(start)).flatMap(day => day.rows))
  .map(line => 'batch' in line ? line.batch.map(({ revision }) => revision) : line.revision);

test('additions that follow each other without a pause make one line', () => {
  assert.deepEqual(lines([entry(9, 0), entry(8, 400), entry(7, 900), entry(6, 60_000)]), [[9, 8, 7], 6]);
  assert.deepEqual(lines([entry(9, 0), entry(8, 400)]), [9, 8], 'deux objets gardent chacun leur ligne');
  assert.deepEqual(lines([entry(9, 0), entry(8, 1500), entry(7, 3000)]), [[9, 8, 7]], 'une seconde et demie reste une suite');
  assert.deepEqual(lines([entry(9, 0), entry(8, 1501), entry(7, 3002)]), [9, 8, 7], 'au-delà, une pause');
});

test('a batch never mixes people, additions with deletions, or recovered objects', () => {
  for (const other of [{ userId: 'jo', authorName: 'Jo' }, { kind: 'delete' }, { restoredFromRevision: 2 }, { kind: 'update' }, { visitorHistoryAction: 'undo' }]) {
    assert.deepEqual(lines([entry(9, 0), entry(8, 100, other), entry(7, 200), entry(6, 300)]), [9, 8, 7, 6], JSON.stringify(other));
  }
  const deleted = [3, 2, 1].map(revision => entry(revision, 0, { kind: 'delete' }));
  const [{ batch }] = activityBatches(activityDays(deleted, new Date(start))[0].rows);
  assert.equal(batchAction(batch, 3), 'a supprimé 3 objets');
});

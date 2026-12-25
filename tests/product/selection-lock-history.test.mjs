import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SelectionLockHistory } from '../../src/selection-lock-history.ts';

const target = (objectId, locked = true) => ({ objectId, locked, expectedLocked: false });
const initial = [target('a'), target('b')];

test('the lock guard advances across intersecting receipts only after observing each relevant revision', () => {
  const history = new SelectionLockHistory();
  history.observe(3, 'a');
  history.observe(4, 'c');
  assert.equal(history.guard(2, initial), 2);
  history.confirm({ firstRevision: 3, lastRevision: 4 }, [target('b', false), target('a'), target('c')]);
  assert.equal(history.guard(2, initial), 3);
  history.confirm({ firstRevision: 5, lastRevision: 6 }, [target('c'), target('b')]);
  assert.equal(history.guard(2, initial), undefined);
  history.observe(5, 'c');
  history.observe(6, 'b');
  assert.equal(history.guard(2, initial), 6);
  history.observe(7, 'c');
  assert.equal(history.guard(2, initial), 6);
  history.observe(8, 'a');
  history.observe(9, 'a');
  history.observe(10, 'b');
  history.confirm({ firstRevision: 10, lastRevision: 10 }, [target('a', false), target('b')]);
  assert.equal(history.guard(2, initial), 2);
  assert.equal(history.guard(9, initial), 10);
});

test('a confirmed recreation advances only the replacement target and never hides another lock change', () => {
  const recreated = [target('paragraph'), target('replacement')];
  for (const concurrent of [false, true]) {
    const history = new SelectionLockHistory();
    history.observe(7, 'connector');
    history.observe(8, 'original');
    if (concurrent) {
      history.observe(9, 'paragraph');
      history.observe(10, 'paragraph');
    }
    history.observe(11, 'replacement');
    history.observe(12, 'new-connector');
    assert.equal(history.guard(6, recreated), 6);
    history.confirmRecreation(11, 'replacement');
    assert.equal(history.guard(6, recreated), concurrent ? 6 : 11);
    history.observe(13, 'replacement');
    assert.equal(history.guard(6, recreated), 6);
  }
});

test('content brought back in one request advances the guard, unless someone else changed it since', () => {
  const history = new SelectionLockHistory();
  history.observe(3, 'a');
  history.confirm({ firstRevision: 3, lastRevision: 3 }, [target('a')]);
  // The page removed the content (4, 5), then brought it back (6, 7) before an unrelated change (8).
  for (const [revision, id] of [[4, 'a'], [5, 'b'], [6, 'b'], [7, 'a'], [8, 'c']]) history.observe(revision, id);
  assert.equal(history.guard(3, initial), 3);
  assert.deepEqual([...history.confirmReturn(6, 7)], [['b', 6], ['a', 7]]);
  assert.equal(history.guard(3, initial), 7);
  // Other objects keep every change that is not this page's own.
  assert.equal(history.guard(3, [...initial, target('c')]), 3);
  history.observe(9, 'b');
  assert.equal(history.guard(3, initial), 3);
  // A gap hides the creations: nothing is confirmed, and the server decides.
  history.reset(12);
  assert.deepEqual([...history.confirmReturn(10, 11)], []);
});

test('gaps, contradictions and evicted observations never authorize skipping a competing change', () => {
  const history = new SelectionLockHistory();
  history.reset(4);
  history.observe(5, 'a');
  history.confirm({ firstRevision: 5, lastRevision: 5 }, [target('a'), target('b', false)]);
  assert.equal(history.guard(3, initial), 3);
  assert.equal(history.guard(4, initial), 5);
  history.observe(6, 'c');
  history.confirm({ firstRevision: 6, lastRevision: 6 }, [target('a'), target('b', false)]);
  history.observe(7, 'a');
  history.confirm({ firstRevision: 7, lastRevision: 7 }, [target('a'), target('b', false)]);
  assert.equal(history.guard(4, initial), 4);
  history.observe(8, 'b');
  for (let revision = 9; revision < 4000; revision++) history.observe(revision, 'c');
  history.observe(4000, 'a');
  history.confirm({ firstRevision: 4000, lastRevision: 4000 }, [target('a'), target('b', false)]);
  assert.equal(history.guard(7, initial), 7);
  assert.equal(history.guard(3999, initial), 4000);
});

test('a receipt ahead of the live message is known until that revision arrives, and a resync forgets it', () => {
  const history = new SelectionLockHistory();
  assert.equal(history.ahead(2), false);
  history.confirm({ firstRevision: 3, lastRevision: 4 }, initial);
  assert.equal(history.ahead(2), true);
  assert.equal(history.ahead(3), true);
  assert.equal(history.ahead(4), false);
  history.promise(9);
  assert.equal(history.ahead(8), true);
  history.reset(8);
  assert.equal(history.ahead(8), false);
});

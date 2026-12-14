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

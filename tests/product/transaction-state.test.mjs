import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openScratchDatabase, runTransaction, transactionState } from '../../server/database.mjs';

test('what a write holds in memory belongs to its transaction', () => {
  const db = openScratchDatabase();
  const held = transactionState(db, () => []);
  assert.equal(held(), undefined, 'nothing outside a transaction');
  runTransaction(db, () => { held().push('a'); held().push('b'); assert.deepEqual(held(), ['a', 'b']); });
  assert.equal(held(), undefined);
  runTransaction(db, () => assert.deepEqual(held(), [], 'the next one starts empty'));
  assert.throws(() => runTransaction(db, () => { held().push('c'); throw new Error('annulée'); }), /annulée/u);
  runTransaction(db, () => assert.deepEqual(held(), [], 'a refused one leaves nothing'));
});

test('two connections and two holders never share it', () => {
  const [one, two] = [openScratchDatabase(), openScratchDatabase()];
  const first = transactionState(one, () => []);
  const other = transactionState(one, () => []);
  const elsewhere = transactionState(two, () => []);
  runTransaction(one, () => {
    first().push(1);
    assert.deepEqual(other(), []);
    assert.equal(elsewhere(), undefined);
    runTransaction(two, () => { elsewhere().push(2); assert.deepEqual(first(), [1]); });
    assert.deepEqual(first(), [1]);
  });
});

test('a transaction played twice by a remote database starts again from nothing', () => {
  const seen = [];
  const db = { transact: work => { work(); return work(); } };
  const held = transactionState(db, () => []);
  runTransaction(db, () => { held().push('x'); seen.push(held().length); });
  assert.deepEqual(seen, [1, 1]);
});

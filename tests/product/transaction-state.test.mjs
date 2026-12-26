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

test('aucun module du serveur que la page importe n’entraîne la base', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const root = new URL('../../', import.meta.url);
  const imports = async url => [...(await readFile(url, 'utf8')).matchAll(/^(?:import|export)\b(?! type)[^;]*?from '([^']+)'/gmu)].map(([, name]) => name);
  const queue = [];
  for (const file of await readdir(new URL('src/', root), { recursive: true })) {
    if (!/\.tsx?$/u.test(file)) continue;
    const url = new URL(file.replaceAll('\\', '/'), new URL('src/', root));
    for (const name of await imports(url)) if (/server\/.*\.mjs$/u.test(name)) queue.push([file, new URL(name, url).href]);
  }
  assert.ok(queue.length > 20);
  const seen = new Set();
  for (const [from, href] of queue) {
    if (seen.has(href)) continue;
    seen.add(href);
    for (const name of await imports(new URL(href))) {
      assert.ok(!name.endsWith('/database.mjs'), `${from} → ${href} → ${name}`);
      if (name.startsWith('.') && name.endsWith('.mjs')) queue.push([from, new URL(name, href).href]);
    }
  }
});

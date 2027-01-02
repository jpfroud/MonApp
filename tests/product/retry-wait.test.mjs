/** Les pages d’un serveur qui revient ne se présentent pas toutes dans la même seconde. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { retryWait } from '../../src/retry-wait.ts';

test('mille pages parties ensemble se répartissent, autour de l’attente prévue', () => {
  const waits = Array.from({ length: 1000 }, () => retryWait(8000));
  assert.ok(Math.min(...waits) >= 6000 && Math.max(...waits) <= 10_000);
  const busiest = Math.max(...Object.values(Object.groupBy(waits, wait => Math.floor(wait / 1000))).map(list => list.length));
  assert.ok(busiest < 400, `${busiest} pages dans la même seconde`);
});

test('membre, visiteur et page de connexion passent par cette attente', async () => {
  for (const [file, uses] of [['App.tsx', 2], ['use-visitor-live.ts', 1]]) {
    assert.equal((await readFile(new URL(`../../src/${file}`, import.meta.url), 'utf8')).match(/retryWait\(delay\)/gu)?.length, uses, file);
  }
});

/**
 * Calculs du tableau sur des valeurs quelconques : places fractionnaires, tailles minuscules ou immenses, textes de toute écriture.
 * `CANEVIF_GRAINES=1-20000 node --test tests/product/random-values.test.mjs` en joue davantage.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';

const [first, last = first] = (process.env.CANEVIF_GRAINES ?? '1-150').split('-').map(Number);

test('les calculs du tableau finissent et restent justes sur des valeurs quelconques', async () => {
  const worker = new Worker(new URL('./random-values.mjs', import.meta.url), { workerData: { seeds: [first, last] } });
  const failures = [];
  let last_ = {}, heard = performance.now();
  const outcome = await new Promise((resolve, reject) => {
    // Un calcul sans fin ne rend jamais la main : seul un autre fil peut le dire.
    const watch = setInterval(() => { if (last_.name && performance.now() - heard > 20_000) resolve(`sans fin : ${last_.name}, graine ${last_.seed}`); }, 500);
    worker.on('message', message => { heard = performance.now(); last_ = message; if (message.failed) failures.push(`${message.name}, graine ${message.seed} : ${message.failed}`); });
    worker.on('error', reject);
    worker.on('exit', () => { clearInterval(watch); resolve('fini'); });
  });
  await worker.terminate();
  assert.equal(outcome, 'fini');
  assert.deepEqual(failures, []);
});

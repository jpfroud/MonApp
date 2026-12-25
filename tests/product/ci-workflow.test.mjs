import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const workflow = await readFile(new URL('../../.github/workflows/product.yml', import.meta.url), 'utf8');

test('la CI joue toutes les parties des parcours, sous les trois moteurs', () => {
  const [, browsers] = workflow.match(/^ +browser: \[(.+)\]$/mu);
  const [, shards] = workflow.match(/^ +shard: \[(.+)\]$/mu);
  const [, total] = workflow.match(/CANEVIF_BROWSER_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/mu);
  assert.equal(browsers, 'chromium, firefox, webkit');
  // Une partie oubliée retirerait ses parcours de la CI sans qu’aucun contrôle n’échoue.
  assert.deepEqual(shards.split(', ').map(Number), Array.from({ length: Number(total) }, (_, index) => index + 1));
  const [, weights] = workflow.match(/^ +PWTEST_SHARD_WEIGHTS: '([\d:]+)'$/mu);
  assert.equal(weights.split(':').filter(weight => Number(weight) > 0).length, Number(total), 'chaque partie a son poids');
});

test('les passes d’une même PR partagent une file, et aucune n’annule celle en cours', () => {
  const [, group, cancel] = workflow.match(/^concurrency:\r?\n {2}group: (.+)\r?\n {2}cancel-in-progress: (.+)$/mu);
  assert.equal(group, 'product-${{ github.event.pull_request.number || github.run_id }}');
  assert.equal(cancel, 'false');
});

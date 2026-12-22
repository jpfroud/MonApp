import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const workflow = await readFile(new URL('../../.github/workflows/product.yml', import.meta.url), 'utf8');

test('la CI joue toutes les parties des parcours, sous les trois moteurs', () => {
  const [, browsers] = workflow.match(/^ +browser: \[(.+)\]$/mu);
  const [, shards] = workflow.match(/^ +shard: \[(.+)\]$/mu);
  const [, total] = workflow.match(/MONAPP_BROWSER_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/mu);
  assert.equal(browsers, 'chromium, firefox, webkit');
  // Une partie oubliée retirerait ses parcours de la CI sans qu’aucun contrôle n’échoue.
  assert.deepEqual(shards.split(', ').map(Number), Array.from({ length: Number(total) }, (_, index) => index + 1));
});

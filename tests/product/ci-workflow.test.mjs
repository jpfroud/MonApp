import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const workflow = await readFile(new URL('../../.github/workflows/product.yml', import.meta.url), 'utf8');

test('la CI joue toutes les parties des parcours, sous les trois moteurs', () => {
  const [, browsers] = workflow.match(/^ +browser: \[(.+)\]$/mu);
  // Les essais du serveur ont leurs propres parties, plus haut dans le fichier.
  const [, shards] = workflow.slice(workflow.indexOf('\n  e2e:')).match(/^ +shard: \[(.+)\]$/mu);
  const [, total] = workflow.match(/CANEVIF_BROWSER_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/mu);
  assert.equal(browsers, 'chromium, firefox, webkit');
  // Une partie oubliée retirerait ses parcours de la CI sans qu’aucun contrôle n’échoue.
  assert.deepEqual(shards.split(', ').map(Number), Array.from({ length: Number(total) }, (_, index) => index + 1));
  const [, unit, unitTotal] = workflow.match(/^ +shard: \[(.+)\]$[\s\S]*?^ +SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/mu);
  assert.deepEqual(unit.split(', ').map(Number), Array.from({ length: Number(unitTotal) }, (_, index) => index + 1));
  const [, weights] = workflow.match(/^ +PWTEST_SHARD_WEIGHTS: '([\d:]+)'$/mu);
  assert.equal(weights.split(':').filter(weight => Number(weight) > 0).length, Number(total), 'chaque partie a son poids');
});

test('les passes d’une même PR partagent une file, celles de Dependabot une autre, et aucune n’annule celle en cours', () => {
  const [, group, cancel, queue] = workflow.match(/^concurrency:\r?\n {2}group: (.+)\r?\n {2}cancel-in-progress: (.+)\r?\n {2}queue: (.+)$/mu);
  assert.equal(group, "product-${{ github.event.pull_request.user.login == 'dependabot[bot]' && 'dependabot' || github.event.pull_request.number || github.run_id }}");
  assert.equal(cancel, 'false');
  // L’auteur, et non le nom de la branche : n’importe quel dépôt copié peut appeler la sienne « dependabot/ ».
  // « single » ne garde qu’une passe en attente : dans la file commune, les autres PR de Dependabot perdraient la leur.
  assert.equal(queue, "${{ github.event.pull_request.user.login == 'dependabot[bot]' && 'max' || 'single' }}");
  assert.match(workflow, /^ +max-parallel: \$\{\{ github\.event\.pull_request\.user\.login == 'dependabot\[bot\]' && 9 \|\| 18 \}\}\n +matrix:\n +browser:/mu, 'sa passe laisse des places à la surveillance');
});

import { expect, test } from '@playwright/test';
import AxeBuilder from './axe.mjs';

test('the accessibility check runs after a search by label, and still finds each kind of naming fault', async ({ page }) => {
  await page.setContent(`<!doctype html><html lang="fr"><title>Essai</title><main>
    <section aria-labelledby="titre"><h1 id="titre">Réglages</h1><button aria-labelledby="absent"></button></section>
    <div role="dialog" aria-labelledby="titre" aria-checked="true">Texte</div>
    <button aria-labelledby="titre absent"></button></main></html>`);
  // Cette recherche puis axe faisaient tomber Firefox : elles lisaient le même libellé depuis deux mondes.
  await expect(page.getByLabel('Réglages')).toHaveCount(3);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.length]).sort()).toEqual([['aria-allowed-attr', 1], ['button-name', 1]]);
  await expect(page.getByRole('region', { name: 'Réglages', exact: true })).toBeVisible();
});

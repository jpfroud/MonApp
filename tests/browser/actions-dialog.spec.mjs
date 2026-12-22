import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { shortcutsPanel } from './shortcuts-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('les actions et les raccourcis se lisent par catégorie, dans l’ordre des flèches', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Actions', objects: [] } })).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.keyboard.press('Control+/');
  const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
  const categories = ['Outils', 'Ajouter', 'Organiser', 'Tableau', 'Affichage', 'Collaborer', 'Exporter'];
  await expect(actions.getByRole('heading', { level: 3 }).first()).toBeVisible();
  // `allTextContents` suivi d’une attente fait planter le Firefox de Playwright dans cette fenêtre : les titres se lisent dans la page.
  const shown = await page.evaluate(() => [...document.querySelectorAll('dialog[open] h3')].map(title => title.textContent));
  expect(shown.filter(name => categories.includes(name))).toEqual(categories);
  expect(new Set(shown).size).toBe(shown.length);
  await page.screenshot({ path: test.info().outputPath('actions.png') });

  const search = actions.getByRole('searchbox', { name: 'Rechercher une action', exact: true });
  await search.fill('apparence');
  await expect(actions.getByRole('heading', { level: 3 })).toHaveText(['Tableau']);
  await search.press('Enter');
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Apparence du tableau', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier',
    'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  await page.screenshot({ path: test.info().outputPath('raccourcis.png') });
});

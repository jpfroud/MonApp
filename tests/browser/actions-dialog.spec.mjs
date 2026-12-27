import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { announcedKeys, shortcutsPanel } from './shortcuts-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('les actions et les raccourcis se lisent par catégorie, dans l’ordre des flèches', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Actions', objects: [] } })).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.keyboard.press('Control+/');
  const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
  const categories = ['Fréquentes', 'Créer', 'Ranger', 'Animer', 'Ouvrir', 'Exporter', 'Apprendre'];
  // Lu dans la page : `allTextContents` garde ces titres, et Firefox piloté par Playwright s’arrête quand la recherche les retire.
  const shown = await actions.evaluate(dialog => [...dialog.querySelectorAll('h3')].map(title => title.textContent));
  expect(shown).toEqual(categories);
  await page.screenshot({ path: test.info().outputPath('actions.png') });

  const search = actions.getByRole('searchbox', { name: 'Rechercher une action', exact: true });
  await search.fill('apparence');
  await expect(actions.getByRole('heading', { level: 3 })).toHaveText(['Ouvrir']);
  await search.press('Enter');
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Apparence du tableau', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier',
    'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  await page.screenshot({ path: test.info().outputPath('raccourcis.png') });

  // C a deux usages : tenue, elle relie ; un simple appui passe au mode commentaire.
  await expect(await announcedKeys(page, 'Commentaire')).toHaveText('C');
  await expect(await announcedKeys(page, 'Relier plusieurs objets à la suite')).toHaveText('Maintenir C et glisser');
  await shortcutsPanel(page).getByRole('button', { name: 'Fermer le volet', exact: true }).click();
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await page.keyboard.press('Control+/');
  await search.fill('commentaire');
  await actions.getByRole('button', { name: 'Commentaire', exact: true }).click();
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Commentaire (C)', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // L’outil armé survit à une fenêtre, comme les autres.
  await page.keyboard.press('Control+/');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Commentaire (C)', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

for (const height of [900, 420]) test(`la fenêtre Actions s’arrête sous sa liste, qui défile dedans, sur ${height} px de haut`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height });
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Actions', objects: [] } })).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.keyboard.press('Control+/');
  const list = page.locator('.command-list');
  await expect(list).toBeVisible();
  const { below, window: bottom, room, rows } = await list.evaluate(element => {
    const dialog = element.closest('dialog').getBoundingClientRect(), box = element.getBoundingClientRect();
    return { below: dialog.bottom - box.bottom, window: innerHeight - dialog.bottom, room: element.clientHeight, rows: element.scrollHeight };
  });
  expect(below).toBeGreaterThanOrEqual(0);
  expect(below).toBeLessThan(40);
  expect(bottom).toBeGreaterThanOrEqual(0);
  expect(room).toBeGreaterThan(120);
  expect(rows).toBeGreaterThan(room);
});

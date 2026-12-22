import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const name = 'Options du tableau';
const back = 'Retour aux options du tableau';
const button = (view, label) => view.getByRole('button', { name: label, exact: true });
const menu = page => page.locator('#board-options-panel');

async function openBoard(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

for (const width of [390, 1440]) {
  test(`board options contain one compact keyboard page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await registerByApi(page, 'Camille Navigation');
    const id = await createBoardByApi(page, 'Options de la recette');
    await openBoard(page, id);
    const trigger = button(page, name);
    await trigger.press('Enter');

    const panel = menu(page);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('button')).toHaveText([
      'Navigation du canevas', 'Palette de commandes', 'Historique', 'Gérer le tableau', 'Affichage',
      'Insérer et importer', 'Vues et présentation', 'Accès et collaboration', 'Exporter', 'Se déconnecter',
    ]);
    await expect(button(panel, 'Navigation du canevas')).toBeFocused();
    await page.keyboard.press('n');
    await expect(button(page, 'Post-it (N)')).toHaveAttribute('aria-pressed', 'false');
    const bounds = await panel.boundingBox();
    expect(bounds).toBeTruthy();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);

    await showBoardOptionsGroup(page, 'Gérer le tableau', 'keyboard');
    await expect(button(panel, back)).toBeFocused();
    await expect(button(panel, 'Renommer')).toBeVisible();
    await expect(button(panel, 'Exporter')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveAttribute('aria-label', name);
    await expect(button(panel, 'Gérer le tableau')).toBeFocused();

    await showBoardOptionsGroup(page, 'Affichage', 'keyboard');
    await page.keyboard.press('Tab');
    await expect(button(panel, 'Apparence du tableau')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button(panel, 'Affichage')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('n');
    await expect(button(page, 'Post-it (N)')).toHaveAttribute('aria-pressed', 'true');
  });
}

test('a reader can open the groups while owner and editor actions remain absent', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lou Recette');
    await registerByApi(page, 'Camille Navigation');
    const id = await createBoardByApi(page, 'Accès de la recette');
    await grantByApi(page, id, email, 'viewer');
    await openBoard(reader, id);

    await button(reader, name).click();
    const panel = await showBoardOptionsGroup(reader, 'Gérer le tableau');
    await expect(button(panel, 'Renommer')).toHaveCount(0);
    await expect(button(panel, 'Archiver')).toHaveCount(0);
    await showBoardOptionsGroup(reader, 'Insérer et importer');
    await expect(button(panel, 'Importer un CSV')).toHaveCount(0);
    await expect(button(panel, 'Fichiers du tableau')).toBeEnabled();
    await button(panel, 'Fichiers du tableau').click();
    const dialog = reader.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
    await expect(dialog).toBeVisible();
    await button(dialog, 'Fermer').click();
    await expect(menu(reader)).toHaveCount(0);
    await expect(button(reader, name)).toBeFocused();
  } finally {
    await context.close();
  }
});

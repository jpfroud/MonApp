import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const name = 'Options du tableau';
const back = 'Retour aux options du tableau';
const button = (view, label) => view.getByRole('button', { name: label, exact: true });
const menu = page => page.locator('#board-options-panel');
/** Au téléphone, le bouton pose la note au lieu d’ouvrir ce panneau. La touche N l’ouvre partout. */
const palette = page => page.getByRole('group', { name: 'Créer un post-it', exact: true });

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
      'Rechercher dans le tableauCtrl+F', 'Nouveau tableau', 'Ajouter aux favoris', 'Dupliquer', 'ExporterCtrl+E', 'Insérer et importer', 'Informations du tableau', 'Affichage',
      'Navigation', 'Vues et présentation', 'Accès et collaboration', 'Discussion du tableau', 'Historique des versions',
      'Journal d’activité', 'Renommer', 'Déplacer vers un salon', 'Archiver',
    ]);
    await expect(button(panel, 'Rechercher dans le tableau')).toBeFocused();
    await page.keyboard.press('n');
    await expect(palette(page)).toHaveCount(0);
    const bounds = await panel.boundingBox();
    expect(bounds).toBeTruthy();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);

    await showBoardOptionsGroup(page, 'Insérer et importer', 'keyboard');
    await expect(button(panel, 'Fichiers du tableau')).toBeFocused();
    await expect(button(panel, 'Importer un CSV')).toBeVisible();
    await expect(button(panel, 'Exporter')).toBeVisible({ visible: width !== 390 });
    const flyout = await panel.locator('.board-menu__flyout').boundingBox();
    expect(flyout.x).toBeGreaterThanOrEqual(0);
    expect(flyout.x + flyout.width).toBeLessThanOrEqual(width);
    expect(flyout.y + flyout.height).toBeLessThanOrEqual(844);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveAttribute('aria-label', name);
    await expect(button(panel, 'Insérer et importer')).toBeFocused();

    await showBoardOptionsGroup(page, 'Affichage', 'keyboard');
    await expect(button(panel, 'Apparence du tableau')).toBeFocused();
    if (width === 390) {
      await page.keyboard.press('Shift+Tab');
      await expect(button(panel, back)).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(button(panel, 'Affichage')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('n');
    await expect(palette(page)).toBeVisible();

    const account = width === 390 ? 'Plus de commandes' : 'Mon compte';
    await button(page, account).press('Enter');
    await expect(page.getByRole('menu', { name: account, exact: true }).getByRole('menuitem', { name: 'Se déconnecter', exact: true })).toBeVisible();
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
    await expect(button(panel, 'Informations du tableau')).toBeVisible();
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

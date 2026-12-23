import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardSettings, registerByApi, showBoardOptionsGroup } from './support.mjs';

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
    await page.setViewportSize({ width, height: 768 });
    await registerByApi(page, 'Camille Navigation');
    const id = await createBoardByApi(page, 'Options de la recette');
    await openBoard(page, id);
    const trigger = button(page, name);
    await trigger.press('Enter');

    const panel = menu(page);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('button')).toHaveText([
      'Rechercher dans le tableauCtrl+F', 'Nouveau tableau', 'Dupliquer', 'Publier comme modèle', 'Ajouter aux favoris', 'ExporterCtrl+E',
      'Informations', 'Options', 'Navigation', 'Discussion du tableau', 'Journal d’activité', 'Historique des versions', 'Neige', 'Archiver',
    ]);
    await expect(button(panel, 'Rechercher dans le tableau')).toBeFocused();
    await page.keyboard.press('n');
    await expect(palette(page)).toHaveCount(0);
    const bounds = await panel.boundingBox();
    expect(bounds).toBeTruthy();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(768);
    expect(await panel.locator('.board-menu__card').first().evaluate(card => card.scrollHeight - card.clientHeight), 'le menu tient sans défiler').toBe(0);

    await showBoardOptionsGroup(page, 'Informations', 'keyboard');
    await expect(button(panel, 'Informations du tableau')).toBeFocused();
    await expect(panel.locator('dl')).toContainText('Camille Navigation');
    await expect(panel.locator('dl')).toContainText('Tableau personnel');
    await expect(button(panel, 'Exporter')).toBeVisible({ visible: width !== 390 });
    const flyout = await panel.locator('.board-menu__flyout').boundingBox();
    expect(flyout.x).toBeGreaterThanOrEqual(0);
    expect(flyout.x + flyout.width).toBeLessThanOrEqual(width);
    expect(flyout.y + flyout.height).toBeLessThanOrEqual(768);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveAttribute('aria-label', name);
    await expect(button(panel, 'Informations')).toBeFocused();

    await showBoardOptionsGroup(page, 'Options', 'keyboard');
    await expect(button(panel, 'Réglages du tableau')).toBeFocused();
    await expect(button(panel, 'Gérer les personnes')).toBeVisible();
    if (width === 390) {
      await page.keyboard.press('Shift+Tab');
      await expect(button(panel, back)).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(button(panel, 'Options')).toBeFocused();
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
    await expect(button(menu(reader), 'Quitter le tableau')).toBeVisible();
    for (const owned of ['Dupliquer', 'Archiver', 'Historique des versions']) await expect(button(menu(reader), owned)).toHaveCount(0);
    const files = await openBoardSettings(reader, 'Insérer et importer');
    const tabs = reader.getByRole('navigation', { name: 'Rubriques des réglages', exact: true });
    await expect(tabs.getByRole('button')).toHaveText(['Affichage', 'Vues et présentation', 'Insérer et importer', 'Accès et collaboration', 'Atelier']);
    await expect(button(files, 'Importer un CSV')).toHaveCount(0);
    await expect(button(files, 'Fichiers du tableau')).toBeEnabled();
    await button(files, 'Fichiers du tableau').click();
    const dialog = reader.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
    await expect(dialog).toBeVisible();
    await button(dialog, 'Fermer').click();
    await expect(menu(reader)).toHaveCount(0);
    await expect(button(reader, name)).toBeFocused();
  } finally {
    await context.close();
  }
});

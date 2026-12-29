// Petites finitions : légende directe au clic droit, ancien nom choisi, Exporter et la palette depuis un volet, nom du dernier éditeur aligné.
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { registerByApi, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });
const at = async (page, x, y) => { const box = await canvas(page).boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('la légende d’une image est au premier niveau du clic droit', async ({ page }) => {
  await areaBoard(page, { objects: [item('image', '', -100, -100, 200, 200, { url: pixel })] });
  await page.mouse.click(...await at(page, 0, 0), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await menu.locator(':scope > button, :scope > div > button, :scope > [role=group] > button').filter({ hasText: 'Ajouter une légende' }).click();
  await expect(page.getByRole('textbox', { name: /[Ll]égende/u }).first()).toBeVisible();
});

test('renommer depuis une tuile choisit l’ancien nom', async ({ page }) => {
  await registerByApi(page, 'Alix Nom');
  expect((await page.request.post('/api/boards', { data: { name: 'Ancien nom' } })).status()).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name: /^(?:Actions|Options|Plus d’actions).*Ancien nom/u }).first().click();
  await page.getByRole('menuitem', { name: 'Renommer', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Nom du tableau', exact: true })).toBeFocused();
  await page.keyboard.type('Nouveau');
  await button(page, 'Enregistrer').click();
  await expect(page.getByText('Nouveau', { exact: true }).first()).toBeVisible();
});

for (const panel of ['Plan de présentation', 'Formes']) test(`Ctrl+E et Ctrl+/ répondent dès l’ouverture du volet ${panel}`, async ({ page }) => {
  await areaBoard(page, { objects: [item('sticky', 'a', 0, 0, 100, 100)] });
  await page.getByRole('button', { name: new RegExp(`^${panel}`, 'u') }).first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+/');
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  if (!await page.locator('.side-panel, .tool-panel').count()) await page.getByRole('button', { name: new RegExp(`^${panel}`, 'u') }).first().click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+e');
  await expect(page.locator('dialog[open]')).toContainText('Exporter');
});

// Pendant une saisie : le bouton du milieu déplace la vue, et la barre de l’objet ne couvre jamais le champ.
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const field = page => page.locator('.canevif-canvas__editor:not([tabindex="-1"])');
const at = async (page, x, y) => { const box = await canvas(page).boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };

test('le bouton du milieu déplace la vue depuis un texte en saisie, sans la fermer', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Bonjour', -100, -60, 200, 200)] });
  await page.mouse.dblclick(...await at(page, 0, 40));
  await expect(field(page)).toBeFocused();
  const before = await field(page).boundingBox();
  await page.mouse.move(...await at(page, 0, 40));
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(...await at(page, 120, 90), { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await expect.poll(async () => Math.round((await field(page).boundingBox()).x - before.x)).toBe(120);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' à tous');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await board.archive()).objects[0].text).toBe('Bonjour à tous');
});

test('sur un écran bas, la barre ne couvre pas le titre d’une zone qu’on vient de poser', async ({ page }) => {
  await areaBoard(page, { objects: [] });
  await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: /Tableaux et zones/u }).click();
  await page.getByRole('button', { name: 'Zone', exact: true }).click();
  await expect(field(page)).toBeFocused();
  const bar = page.locator('.canevif-canvas__selection-toolbar[data-positioned]');
  await expect(bar).toBeVisible();
  await expect.poll(async () => {
    const [title, tools] = [await field(page).boundingBox(), await bar.boundingBox()];
    return title.y + title.height <= tools.y || tools.y + tools.height <= title.y;
  }).toBe(true);
});

import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const zoom = page => page.locator('.zoom-percent');
const palette = page => page.getByRole('group', { name: 'Créer un post-it', exact: true });
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function open(page) {
  await registerByApi(page, 'Anne Mobile');
  const id = await createBoardByApi(page, 'Idées en route');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  return async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
}

test('toucher « Post-it » ajoute la note, s’en approche et reçoit aussitôt la frappe', async ({ page }) => {
  const objects = await open(page);
  await expect(zoom(page)).toHaveText('100%');
  await button(toolbar(page), 'Post-it (N)').tap();
  // Le curseur est pris pendant le toucher : sans cela, un téléphone n’ouvre pas son clavier.
  expect(await editor(page).evaluate(field => field === document.activeElement)).toBe(true);
  await expect(palette(page)).toHaveCount(0);
  await expect(zoom(page)).toHaveText('200%');
  const box = await editor(page).boundingBox();
  expect(box.width).toBeCloseTo(320, 0);
  // Entre la barre du haut et le clavier.
  expect(box.y).toBeGreaterThan(54);
  expect(box.y + box.height).toBeLessThan(844 * .55);
  await page.keyboard.type('Première');
  await expect.poll(async () => (await objects()).length).toBe(1);

  // Une autre note, sans détour : la vue d’avant sert de repère, la précédente n’est pas recouverte.
  await button(toolbar(page), 'Post-it (N)').tap();
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Deuxième');
  await page.touchscreen.tap(195, 660);
  await expect(editor(page)).toHaveCount(0);
  await expect(zoom(page)).toHaveText('100%');
  await expect.poll(async () => (await objects()).map(({ text }) => text)).toEqual(['Première', 'Deuxième']);
  const [first, second] = await objects();
  // À côté de la première, au plus près.
  expect([Math.abs(second.x - first.x), Math.abs(second.y - first.y)].sort((a, b) => a - b)).toEqual([0, 184]);
  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').tap();
  await expect.poll(async () => (await objects()).map(({ text }) => text ?? '')).toEqual(['Première', '']);
});

test('au doigt, les barres offrent 44 px de haut et le point de connexion reste entier', async ({ page }) => {
  await open(page);
  const heights = await page.locator('.bar-button:visible, .zoom-percent:visible').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(5);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  const status = page.locator('#connection-status');
  const [area, dot] = [await status.boundingBox(), await status.locator('span').boundingBox()];
  expect(dot.width).toBeGreaterThanOrEqual(6);
  expect(area.x + area.width).toBeGreaterThanOrEqual(dot.x + dot.width - .5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('la vue choisie pendant la saisie est gardée', async ({ page }) => {
  await open(page);
  await button(toolbar(page), 'Post-it (N)').tap();
  await expect(zoom(page)).toHaveText('200%');
  const before = await editor(page).boundingBox();
  await page.mouse.move(195, 660);
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => Math.round((await editor(page).boundingBox()).y)).not.toBe(Math.round(before.y));
  // La molette déplace ou zoome selon le moteur : dans les deux cas, ce n’est plus la vue proposée.
  const chosen = await zoom(page).textContent();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('.object-bar')).toBeVisible();
  await expect(zoom(page)).toHaveText(chosen);
  expect(chosen).not.toBe('100%');
});

test('un appui long ou « Plus d’outils » ouvre les couleurs, reprises par la note suivante', async ({ page }) => {
  const objects = await open(page);
  const fills = async () => (await objects()).map(({ color, fill }) => fill ?? color);
  const box = await button(toolbar(page), 'Post-it (N)').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(palette(page)).toBeVisible();
  await page.mouse.up();
  await expect(palette(page)).toBeVisible();
  await button(palette(page), 'Post-it Bleu').tap();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await fills()).length).toBe(1);
  const [blue] = await fills();
  await button(toolbar(page), 'Post-it (N)').tap();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect.poll(fills).toEqual([blue, blue]);

  await button(toolbar(page), 'Plus d’outils').tap();
  await button(page, 'Post-it : couleurs et formats').tap();
  await expect(palette(page)).toBeVisible();
  // Le bouton referme le panneau au lieu d’ajouter une note derrière lui.
  await button(toolbar(page), 'Post-it (N)').tap();
  await expect(palette(page)).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
  expect(await objects()).toHaveLength(2);
});

for (const width of [320, 390, 430]) {
  test(`à ${width} px, écrire, dessiner et ajouter une photo sont à portée directe`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const objects = await open(page);
    const bar = await toolbar(page).boundingBox();
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(width);
    for (const name of ['Post-it (N)', 'Dessiner (D)', 'Photo', 'Plus d’outils']) {
      const box = await button(toolbar(page), name).boundingBox();
      expect([name, box.width, box.height]).toEqual([name, 44, 44]);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await button(toolbar(page), 'Dessiner (D)').tap();
    await expect(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true })).toBeVisible();
    await page.mouse.move(80, 200);
    await page.mouse.down();
    await page.mouse.move(180, 260, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['pen']);
    await button(page, 'Terminer le dessin').tap();
    await expect(toolbar(page)).toBeVisible();

    const chooser = page.waitForEvent('filechooser');
    await button(toolbar(page), 'Photo').tap();
    await page.getByRole('menuitem', { name: 'Choisir des photos', exact: true }).tap();
    await (await chooser).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: pixel });
    await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['pen', 'image']);
  });
}

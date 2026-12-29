import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, openBoardSettings, registerByApi } from './support.mjs';

test.use({ actionTimeout: 10_000, reducedMotion: 'reduce' });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
async function board(page, objects = []) {
  await registerByApi(page, 'Anne Petit écran');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Petit écran', objects } })).json();
  await openAtStartView(page, id);
  return id;
}

test.describe('téléphone couché', () => {
  test.use({ viewport: { width: 740, height: 300 }, hasTouch: true });
  test('la barre d’outils, les icônes et les réglages restent accessibles', async ({ page }) => {
    await board(page);
    const icons = button(page, 'Icônes');
    await expect(icons).toBeInViewport({ ratio: 1 });
    await icons.click();
    const tile = page.locator('.icons-panel__grid button').first();
    await tile.scrollIntoViewIfNeeded();
    await expect(tile).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await openBoardSettings(page);
    const name = page.getByRole('dialog').getByLabel('Nom du tableau', { exact: true });
    await name.scrollIntoViewIfNeeded();
    await expect(name).toBeInViewport({ ratio: 1 });
    expect(await name.evaluate(field => Number.parseFloat(getComputedStyle(field).fontSize))).toBeGreaterThanOrEqual(12);
  });
});

test('la consigne d’un outil armé se voit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await board(page);
  await button(page, 'Carte mentale').click();
  await expect(page.getByText('Cliquez sur le tableau · Échap pour annuler')).toBeInViewport({ ratio: 1 });
});

for (const type of ['paume, puis stylet', 'bouton du stylet']) test(type, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const note = { id: randomUUID(), type: 'rect', x: -80, y: -60, w: 160, h: 120, text: '' };
  const id = await board(page, [note]);
  const place = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].x;
  const send = (kind, init) => page.getByTestId('board-canvas').evaluate((canvas, { kind, init }) => {
    const box = canvas.getBoundingClientRect();
    canvas.setPointerCapture = () => {}; canvas.hasPointerCapture = () => false; canvas.releasePointerCapture = () => {};
    canvas.dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, isPrimary: true, button: kind === 'pointermove' ? -1 : 0, buttons: kind === 'pointerup' ? 0 : 1,
      ...init, clientX: box.x + box.width / 2 + init.x, clientY: box.y + box.height / 2 + init.y }));
  }, { kind, init });
  if (type.startsWith('bouton')) {
    for (const [kind, buttons] of [['pointerdown', 2], ['pointerup', 0]]) await send(kind, { pointerType: 'pen', pointerId: 60, button: 2, buttons, x: 0, y: 0 });
    await expect(page.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
    return;
  }
  await send('pointerdown', { pointerType: 'touch', pointerId: 71, x: 250, y: 200 });
  await send('pointerdown', { pointerType: 'pen', pointerId: 60, x: 0, y: 0 });
  for (const x of [20, 60, 100]) await send('pointermove', { pointerType: 'pen', pointerId: 60, x, y: 0 });
  await send('pointerup', { pointerType: 'pen', pointerId: 60, x: 100, y: 0 });
  await expect.poll(place).toBeGreaterThan(-20);
});

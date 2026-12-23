import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseExport, createBoardByApi, openAtStartView, openExport, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const radio = (scope, name) => scope.getByRole('radio', { name });
const windowOf = page => page.getByRole('dialog', { name: 'Exporter', exact: true });
const note = (x, y, fields = {}) => ({ id: randomUUID(), type: 'sticky', text: '', x, y, w: 160, h: 100, color: '#d03a54', ...fields });

async function open(page, name, objects, board = {}) {
  await registerByApi(page, 'Aline Export');
  const response = await page.request.post('/api/boards/import', { data: { format: 'monapp-board', version: 1, name, objects, ...board } });
  expect(response.ok()).toBe(true);
  const { board: { id } } = await response.json();
  await openAtStartView(page, id);
  return id;
}

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Dimensions d’un PNG, et couleur de son premier et de son point central. */
const picture = (page, bytes) => page.evaluate(async source => {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const at = (x, y) => {
    context.clearRect(0, 0, 1, 1);
    context.drawImage(image, -x, -y);
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  return { size: [image.naturalWidth, image.naturalHeight], corner: at(2, 2), middle: at(image.naturalWidth >> 1, image.naturalHeight >> 1) };
}, `data:image/png;base64,${bytes.toString('base64')}`);

const announced = async label => [...(await label.innerText()).replace(/[\s\u202f\u00a0]/gu, '').matchAll(/(\d+)×(\d+)/gu)][0].slice(1).map(Number);

test('a high-size image has the announced size, keeps a transparent background, and its choice returns', async ({ page }) => {
  await open(page, 'Image haute', [note(-80, -50)]);
  const dialog = await openExport(page, 'Exporter en PNG');
  await radio(dialog, /^Haute/u).check();
  await radio(dialog, 'Transparent').check();
  const size = await announced(dialog.locator('label', { has: radio(page, /^Haute/u) }));
  const normal = await announced(dialog.locator('label', { has: radio(page, /^Normale/u) }));
  expect(size[0]).toBeGreaterThan(normal[0] * 1.9);
  const { bytes } = await download(page, button(dialog, 'Exporter en PNG'));
  await expect(dialog).toHaveCount(0);
  const image = await picture(page, bytes);
  expect(image.size).toEqual(size);
  expect(image.corner[3]).toBe(0);
  expect(image.middle).toEqual([208, 58, 84, 255]);

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').press('Control+KeyE');
  await expect(radio(windowOf(page), 'PNG')).toBeFocused();
  await expect(radio(windowOf(page), /^Haute/u)).toBeChecked();
  await expect(radio(windowOf(page), 'Transparent')).toBeChecked();
  // Le fond transparent n’existe pas en PDF : le blanc le remplace.
  await radio(windowOf(page), 'PDF').check();
  await expect(radio(windowOf(page), 'Blanc')).toBeChecked();
  await expect(radio(windowOf(page), 'Transparent')).toHaveCount(0);
});

test('a framed part and a selection leave the rest of the board out', async ({ page }) => {
  await open(page, 'Partie', [note(-80, -50), note(1200, 0, { color: '#2255cc' })]);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];

  await page.mouse.click(...at(0, 0), { button: 'right' });
  const actions = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await actions.getByRole('menuitem', { name: 'Télécharger', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Autres formats', exact: true }).click();
  const dialog = windowOf(page);
  await expect(radio(dialog, 'La sélection (1 objet)')).toBeChecked();
  await chooseExport(dialog, 'Exporter la sélection en PNG');
  const selection = await picture(page, (await download(page, button(dialog, 'Exporter la sélection en PNG'))).bytes);
  expect(selection.size[0]).toBeLessThan(700);

  await page.keyboard.press('Escape');
  await openExport(page, 'Exporter en PNG');
  await radio(dialog, 'Une partie à cadrer').check();
  await button(dialog, 'Cadrer la partie').click();
  const frame = page.getByRole('group', { name: 'Cadre de la partie à exporter', exact: true });
  await expect(frame).toBeFocused();
  await page.mouse.move(...at(-60, -40));
  await page.mouse.down();
  await page.mouse.move(...at(60, 40), { steps: 4 });
  await page.mouse.up();
  await button(page, 'Garder ce cadre').click();
  await expect(radio(dialog, 'La partie cadrée')).toBeChecked();
  const part = await download(page, button(dialog, 'Exporter cette partie en PNG'));
  expect(part.name).toMatch(/partie/u);
  const image = await picture(page, part.bytes);
  expect(image.size).toEqual([240, 160]);
  expect(image.corner).toEqual([208, 58, 84, 255]);
});

test('a long export shows its progress and can be given up, then started again', async ({ page }) => {
  await open(page, 'Export long', [note(-80, -50)]);
  const files = [];
  page.on('download', file => files.push(file.suggestedFilename()));
  // Le navigateur garde l’image en suspens : l’abandon arrive pendant le travail.
  await page.evaluate(() => {
    const { prototype } = HTMLCanvasElement;
    const encode = prototype.toBlob;
    prototype.toBlob = function (callback, type, quality) {
      if (type !== 'image/jpeg') return encode.call(this, callback, type, quality);
      prototype.toBlob = encode;
      window.releaseExport = () => encode.call(this, callback, type, quality);
    };
  });
  const dialog = await openExport(page, 'Exporter en PDF');
  await button(dialog, 'Exporter en PDF').click();
  await expect(dialog).toHaveCount(0);
  await page.waitForFunction(() => typeof window.releaseExport === 'function');
  await button(page, 'Annuler l’export').click();
  await expect(page.getByText('Export abandonné.', { exact: true })).toBeVisible();
  await page.evaluate(() => window.releaseExport());
  await openExport(page, 'Exporter en PDF');
  const { bytes } = await download(page, button(dialog, 'Exporter en PDF'));
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(files).toHaveLength(1);
});

test('the window fits a phone and works from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Aline Téléphone');
  await openAtStartView(page, await createBoardByApi(page, 'Export au téléphone'));
  const dialog = await openExport(page, 'Exporter en PNG', 'keyboard');
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  await radio(dialog, 'PNG').focus();
  await page.keyboard.press('ArrowRight');
  await expect(radio(dialog, 'PDF')).toBeChecked();
  await expect(button(dialog, 'Exporter en PDF')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

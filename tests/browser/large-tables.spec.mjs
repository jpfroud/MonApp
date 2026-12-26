import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { registerByApi, showObjectProperties, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const grid = (rows, columns) => Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => row ? `V${row}.${column}` : `Colonne ${column}`));
const read = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(({ type }) => type === 'table');
const rows = async (page, id) => parseTableText((await read(page, id)).text);

async function open(page, table, view) {
  await registerByApi(page, 'Anne Grand');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Grand', objects: [{ id: randomUUID(), type: 'table', x: 0, y: 0, stroke: '#c9ccd8', strokeWidth: 1, ...table }] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { zoom: 1, ...view } })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(500);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id, at: (x, y) => [box.x + box.width / 2 + x - view.x, box.y + box.height / 2 + y - view.y] };
}

test('la dernière cellule d’un tableau de cent lignes et vingt-six colonnes s’écrit et s’annule', async ({ page }) => {
  const full = grid(100, 26), text = serializeTableText(full);
  const { id, at } = await open(page, { w: 26 * 120, h: 100 * 48, text }, { x: 2900, y: 4600 });
  const last = at(25.5 * 120, 99.5 * 48);
  await page.mouse.dblclick(...last);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Dernière');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await rows(page, id))[99][25]).toBe('Dernière');
  expect((await rows(page, id)).slice(0, 99)).toEqual(full.slice(0, 99));
  await page.keyboard.press('Escape');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await read(page, id)).text).toBe(text);
});

test('coller soixante lignes agrandit le tableau, et la fenêtre de données l’ouvre en entier', async ({ page }) => {
  const { id, at } = await open(page, { w: 480, h: 144, text: serializeTableText(grid(3, 2)) }, { x: 300, y: 200 });
  await page.mouse.dblclick(...at(120, 72));
  const editor = page.locator('textarea:focus');
  await expect(editor).toBeVisible();
  const block = Array.from({ length: 60 }, (_, index) => `Ligne ${index + 1}\tÀ faire`).join('\n');
  await editor.evaluate((field, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox ignore les données données à la création de l’événement.
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    field.dispatchEvent(event);
  }, block);
  await expect.poll(async () => (await rows(page, id)).length).toBe(61);
  expect((await rows(page, id))[60]).toEqual(['Ligne 60', 'À faire']);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await rows(page, id)).length).toBe(3);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await rows(page, id)).length).toBe(61);
  await page.goto(`/?board=${id}#object=${(await read(page, id)).id}`);
  await showObjectProperties(page);
  await button(page, 'Agrandir la grille').click();
  const window = page.getByRole('dialog', { name: 'Grille du tableau', exact: true });
  await window.getByRole('textbox', { name: 'Cellule B61', exact: true }).fill('Terminé');
  await window.getByRole('button', { name: 'Enregistrer les cellules', exact: true }).click();
  await expect.poll(async () => (await rows(page, id))[60]).toEqual(['Ligne 60', 'Terminé']);
});

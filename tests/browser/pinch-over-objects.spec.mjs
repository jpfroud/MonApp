import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, openAtStartView, openFacilitation, registerByApi } from './support.mjs';
import { fingers } from './touch-support.mjs';

test.use({ viewport: { width: 1024, height: 900 }, hasTouch: true, actionTimeout: 10_000, reducedMotion: 'reduce' });

const at = (address, y) => ({ x: address * 256 + 1, y });
const letters = name => { const bytes = Buffer.from(name); return Array.from({ length: Math.ceil(bytes.length / 3) }, (_, index) => at(9600 + index, (bytes[index * 3] << 16) + ((bytes[index * 3 + 1] ?? 0) << 8) + (bytes[index * 3 + 2] ?? 0))); };
const lanes = { id: randomUUID(), type: 'table', x: -330, y: -150, w: 660, h: 240, stroke: '#c9ccd8', strokeWidth: 1,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'État', 'Qui', 'Vu'], ['Alpha', 'À faire', '', ''], ['Beta', 'Fait', '', '']])}`, points: [at(9500, 5), at(9511, 17), at(9512, 4), at(9513, 2), ...letters('Équipe')] };
const cells = { id: randomUUID(), type: 'table', x: -200, y: -100, w: 400, h: 200, text: 'canevif/table\n[["a","b"],["c","d"]]' };
const picture = { id: randomUUID(), type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', x: -150, y: -100, w: 300, h: 200 };

async function board(page, objects) {
  await acknowledgePrivateMode(page.context());
  await registerByApi(page, 'Anne Pincement');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Pincement', objects } })).json();
  await openAtStartView(page, id);
  const read = async () => (await page.request.get(`/api/boards/${id}`)).json();
  return { id, read };
}
const middle = async target => { const box = await target.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

/** Un doigt tire `from`, le second se pose plus loin, puis tous deux s’écartent : la vue grandit, l’objet ne bouge pas. */
async function pinch(page, from, second = { x: from.x + 120, y: from.y + 150 }) {
  const zoom = () => page.locator('.zoom-percent').textContent().then(Number.parseFloat);
  const before = await zoom();
  const touch = await fingers(page);
  await touch.down(from);
  await touch.move({ x: from.x + 30, y: from.y + 8 });
  await touch.down({ x: from.x + 30, y: from.y + 8 }, second);
  for (const step of [20, 60, 100]) await touch.move({ x: from.x + 30 - step, y: from.y + 8 - step }, { x: second.x + step, y: second.y + step });
  await touch.up();
  await expect.poll(zoom).toBeGreaterThan(before * 1.2);
}

test('une carte de la vue Colonnes', async ({ page }) => {
  const { read } = await board(page, [lanes]);
  await page.getByRole('tab', { name: 'Colonnes' }).click();
  const card = page.getByTestId('table-lanes').getByRole('group', { name: /^Alpha/u });
  const { revision } = await read();
  // Tirée jusqu’à l’autre colonne avant le second doigt : c’est là qu’elle changeait d’état.
  const from = await middle(card), to = await middle(page.getByTestId('table-lanes').getByRole('group', { name: /^Beta/u }));
  await pinch(page, from, { x: to.x, y: to.y + 40 });
  await page.waitForTimeout(400);
  const after = await read();
  expect(after.objects[0].text).toBe(lanes.text);
  expect(after.revision).toBe(revision);
});

test('une note privée', async ({ page }) => {
  await board(page, []);
  await openFacilitation(page, 'Mode privé');
  await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('n');
  await page.mouse.click(420, 400);
  await page.keyboard.type('À moi');
  await page.keyboard.press('Escape');
  const note = page.locator('.private-note');
  await expect(note).toHaveCount(1);
  const place = () => note.evaluate(({ style }) => [style.left, style.top, style.width, style.height].join());
  const before = await place();
  await pinch(page, await middle(note), { x: 700, y: 650 });
  expect(await place()).toBe(before);
  // En pleine saisie, pincer ne ferme pas le texte.
  await note.dblclick();
  const text = page.getByRole('textbox', { name: 'Texte du post-it privé', exact: true });
  await expect(text).toBeFocused();
  await pinch(page, await middle(note), { x: 760, y: 700 });
  await expect(text).toBeVisible();
});

test('le bord d’une colonne', async ({ page }) => {
  const { read } = await board(page, [cells]);
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
  await page.mouse.click(centre.x - 100, centre.y - 50);
  await expect(page.getByTestId('table-tools')).toBeVisible();
  const before = (await read()).objects[0];
  await pinch(page, { x: centre.x, y: centre.y - 50 });
  await page.waitForTimeout(400);
  expect((await read()).objects[0]).toEqual(before);
});

test('une pastille de commentaire', async ({ page }) => {
  const { id, read } = await board(page, []);
  expect((await page.request.post(`/api/boards/${id}/comments`, { data: { text: 'Ici', position: { x: 0, y: 0 } } })).status()).toBe(201);
  const pin = page.getByTestId('canvas-comment-pin');
  await expect(pin).toBeVisible();
  const [before] = (await read()).comments;
  const from = await middle(pin);
  const touch = await fingers(page);
  await touch.down(from);
  // Appui maintenu : la pastille est en main.
  await page.waitForTimeout(700);
  await touch.move({ x: from.x + 40, y: from.y });
  await touch.down({ x: from.x + 40, y: from.y }, { x: from.x + 160, y: from.y + 150 });
  for (const step of [20, 60, 100]) await touch.move({ x: from.x + 40 - step, y: from.y - step }, { x: from.x + 160 + step, y: from.y + 150 + step });
  await touch.up();
  await expect.poll(() => page.locator('.zoom-percent').textContent().then(Number.parseFloat)).toBeGreaterThan(120);
  await page.waitForTimeout(400);
  expect((await read()).comments[0]).toEqual(before);
});

test('un recadrage', async ({ page }) => {
  await board(page, [picture]);
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.getByRole('button', { name: 'Recadrer l’image', exact: true }).click();
  const cropper = page.getByTestId('image-cropper');
  await expect(cropper).toBeVisible();
  const box = await cropper.boundingBox();
  const kept = () => cropper.locator('.image-cropper__kept').getAttribute('aria-description');
  const before = await kept();
  // Un doigt sur un bord, le second hors de l’image : ni recadrage changé, ni recadrage validé.
  await pinch(page, { x: box.x + 2, y: box.y + box.height / 2 }, { x: box.x + box.width + 60, y: box.y + box.height + 60 });
  await expect(cropper).toBeVisible();
  expect(await kept()).toBe(before);
});

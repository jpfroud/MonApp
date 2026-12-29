import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { writeTableExtras } from '../../server/table-extras.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { textHash, writeStyledWords } from '../../src/table-cells/table-words.ts';
import { openBoardMenu, openExport, registerByApi, withoutGuides } from './support.mjs';
import { areaBoard, item } from './area-board-support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const sentence = 'Voir le guide ce soir', red = { start: 8, end: 21, color: '#b3261e', bold: true };
const marker = { x: 9500 * 256 + 1, y: 1 };
const table = (words = true) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 640, h: 224, stroke: '#c9ccd8', strokeWidth: 1, fontSize: 24,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'Note'], [sentence, ''], ['Affiche', '']])}`,
  points: [marker, ...words ? writeTableExtras({ w: writeStyledWords(new Map([['1:0', { hash: textHash(sentence), runs: [red] }]])) }) : []] });

/** Pixels franchement rouges : le JPEG d’un PDF ou d’un PowerPoint adoucit les bords des lettres. */
const reds = (page, bytes, type = 'image/png') => page.evaluate(async source => {
  const picture = new Image();
  picture.src = source;
  await picture.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [picture.naturalWidth, picture.naturalHeight];
  const context = canvas.getContext('2d');
  context.drawImage(picture, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let index = 0; index < data.length; index += 4) if (data[index] > 130 && data[index + 1] < 110 && data[index + 2] < 110) count++;
  return count;
}, `data:${type};base64,${Buffer.from(bytes).toString('base64')}`);

async function openBoard(page, object) {
  await registerByApi(page, 'Anne Fichiers');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Fichiers', objects: [object] } })).json();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByTestId('dynamic-table')).toBeVisible();
  return id;
}
async function download(page, name) {
  await button(page, 'Options du tableau').click();
  const dialog = await openExport(page, name);
  const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, name).click()]);
  const bytes = await readFile(await file.path());
  await page.keyboard.press('Escape');
  return bytes;
}

test('PNG, SVG, PDF et PowerPoint montrent les mots mis en forme d’une cellule', async ({ page }) => {
  await openBoard(page, table());
  const svg = (await download(page, 'Exporter en SVG')).toString();
  expect(svg).toMatch(/#b3261e[^>]*>[^<]*guide/u);
  expect(await reds(page, await download(page, 'Exporter en PNG'))).toBeGreaterThan(60);
  const pdf = await download(page, 'Exporter en PDF'), image = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(pdf.toString('latin1'));
  const start = image.index + image[0].length;
  expect(await reds(page, pdf.subarray(start, start + Number(/\/Length\s+(\d+)/u.exec(image[1])[1])), 'image/jpeg')).toBeGreaterThan(60);
  const deck = unzipSync(await download(page, 'Exporter en PowerPoint'));
  expect(await reds(page, deck['ppt/media/slide1.jpg'], 'image/jpeg')).toBeGreaterThan(60);
});

test('une version passée montre les mots de son jour, pas ceux d’aujourd’hui', async ({ page }) => {
  const id = await openBoard(page, table(false));
  const me = (await (await page.request.get('/api/auth/me')).json()).user;
  expect((await page.request.post(`/api/boards/${id}/versions`, { headers: { 'X-Canevif-Account': me.id }, data: { name: 'Sans couleur' } })).status()).toBe(201);
  const box = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.dblclick(box.x + box.width * 0.2, box.y + box.height * 0.45);
  await page.getByTestId('table-cell-editor').focus();
  await page.keyboard.press('Home');
  for (let at = 0; at < 4; at++) await page.keyboard.press('Shift+ArrowRight');
  await button(page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' }), 'Couleur des mots').click();
  await button(page, 'Rouge').click();
  await page.keyboard.press('Escape');
  const canvas = page.getByTestId('board-canvas');
  await expect.poll(async () => reds(page, await canvas.screenshot())).toBeGreaterThan(15);
  await (await openBoardMenu(page)).getByRole('button', { name: 'Historique des versions', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Historique des versions', exact: true }), slider = history.getByRole('slider', { name: 'Version affichée' });
  await expect(slider).toBeVisible();
  // La plus ancienne version, une fois la frise chargée.
  await expect(async () => { await slider.press('Home'); expect(await slider.inputValue()).toBe(await slider.getAttribute('min')); }).toPass({ timeout: 10_000 });
  await expect.poll(async () => reds(page, await history.locator('canvas').first().screenshot())).toBe(0);
});

test.describe('visiteur', () => {
  test.skip(!visitorCertificates, 'Certificats de test absents');
  test('un visiteur voit les mots mis en forme et écrit encore dans le tableau', async ({ browser }) => {
    const board = await visitorBoard(browser, { objects: [table()] });
    try {
      const { address } = await board.link(), guest = await board.open();
      await enterVisit(guest, address, { name: 'Ana' });
      await canvasStage(guest);
      await expect.poll(async () => reds(guest, await guest.getByTestId('board-canvas').screenshot())).toBeGreaterThan(15);
      const box = await guest.getByTestId('dynamic-table').boundingBox();
      await guest.mouse.dblclick(box.x + box.width * 0.7, box.y + box.height * 0.8);
      await expect(guest.getByTestId('table-cell-editor')).toBeVisible();
      await guest.keyboard.type('Vu par Ana');
      await guest.keyboard.press('Escape');
      await expect.poll(async () => JSON.parse((await board.scene()).objects[0].text.slice(14))[2][1]).toBe('Vu par Ana');
      await expect.poll(async () => reds(guest, await guest.getByTestId('board-canvas').screenshot())).toBeGreaterThan(15);
    } finally { await board.close(); }
  });
});

test('aux colonnes typées, SVG, PNG et PDF montrent aussi les mots mis en forme', async ({ page }) => {
  const fields = ['text', 'date'].map(kind => ({ id: randomUUID(), kind })), rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
  const object = item('table', serializeTableText([['Tâche', 'Échéance'], [sentence, '2027-01-04'], ['Affiche', '']]), -320, -112, 640, 224);
  await areaBoard(page, { objects: [object], tables: [{ object, fields, rowLayout, format: { version: 1, cells: [
    { rowId: rowLayout.ids[0], columnId: fields[0].id, format: { basis: sentence, runs: [red] } }] } }] }, { x: 0, y: 0, zoom: 1 });
  expect((await download(page, 'Exporter en SVG')).toString()).toMatch(/#b3261e[^>]*>[^<]*guide/u);
  expect(await reds(page, await download(page, 'Exporter en PNG'))).toBeGreaterThan(60);
  const pdf = await download(page, 'Exporter en PDF'), image = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(pdf.toString('latin1'));
  const start = image.index + image[0].length;
  expect(await reds(page, pdf.subarray(start, start + Number(/\/Length\s+(\d+)/u.exec(image[1])[1])), 'image/jpeg')).toBeGreaterThan(60);
});

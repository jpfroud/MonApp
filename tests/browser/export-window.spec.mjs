import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { continueAsEditor, planBoard } from './planned-board.mjs';
import { chooseExport, createBoardByApi, openAtStartView, openExport, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const radio = (scope, name) => scope.getByRole('radio', { name });
const windowOf = page => page.getByRole('dialog', { name: 'Exporter', exact: true });
const note = (x, y, fields = {}) => ({ id: randomUUID(), type: 'sticky', text: '', x, y, w: 160, h: 100, color: '#d03a54', ...fields });

/** Le menu contextuel d’un objet mène à la fenêtre, sur la sélection. */
async function openFromSelection(page) {
  await page.getByRole('menu', { name: 'Actions de la sélection', exact: true }).getByRole('menuitem', { name: 'Télécharger', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Autres formats', exact: true }).click();
  await expect(windowOf(page)).toBeVisible();
}

/** Retient la prochaine image de ce type : l’export reste en cours. */
const holdImage = (page, mime) => page.evaluate(wanted => {
  const { prototype } = HTMLCanvasElement;
  const encode = prototype.toBlob;
  prototype.toBlob = function (callback, type, quality) {
    if (type !== wanted) return encode.call(this, callback, type, quality);
    prototype.toBlob = encode;
    window.releaseExport = () => encode.call(this, callback, type, quality);
  };
}, mime);

async function open(page, name, objects, board = {}) {
  await registerByApi(page, 'Aline Export');
  const response = await page.request.post('/api/boards/import', { data: { format: 'canevif-board', version: 1, name, objects, ...board } });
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
  await openFromSelection(page);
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
  await holdImage(page, 'image/jpeg');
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

test('an SVG of a framed part carries nothing from outside the frame', async ({ page }) => {
  const [near, far] = [note(-80, -50, { text: 'Visible ici' }), note(1200, 0, { text: 'Salaires confidentiels' })];
  const step = note(-300, -50, { w: 180, text: 'Réponse masquée' });
  const under = note(-290, -40, { w: 60, h: 40, text: 'Sous le rideau' });
  const id = await open(page, 'Partie en SVG', [near, far, step, under]);
  await (await planBoard(page, id, [step])).cover('hide', step);
  await continueAsEditor(page, id);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
  const dialog = await openExport(page, 'Exporter en SVG');
  await radio(dialog, 'Une partie à cadrer').check();
  await button(dialog, 'Cadrer la partie').click();
  const box = await page.getByRole('group', { name: 'Cadre de la partie à exporter', exact: true }).boundingBox();
  await page.mouse.move(box.x + box.width / 2 - 320, box.y + box.height / 2 - 70);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 70, { steps: 4 });
  await page.mouse.up();
  await button(page, 'Garder ce cadre').click();
  await expect(dialog.getByText('Un objet coupé par le cadre garde tout son contenu dans le fichier SVG.', { exact: true })).toBeVisible();
  const text = (await download(page, button(dialog, 'Exporter cette partie en SVG'))).bytes.toString('utf8');
  expect(text).toContain('Visible');
  for (const word of ['Salaires', 'confidentiels', 'Réponse', 'rideau']) expect(text).not.toContain(word);
});

test('a PDF of a selected frame leaves out the content of a hidden step', async ({ page }) => {
  const outer = { id: randomUUID(), type: 'frame', text: 'Question', x: -300, y: -200, w: 600, h: 400 };
  const answer = note(40, -40, { frameParentId: outer.id });
  const shown = note(-260, -40, { frameParentId: outer.id, color: '#2255cc' });
  const id = await open(page, 'Zone et solution', [outer, answer, shown]);
  await (await planBoard(page, id, [answer])).cover('hide', answer);
  await continueAsEditor(page, id);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 290, box.y + box.height / 2 - 210, { button: 'right' });
  await openFromSelection(page);
  await chooseExport(windowOf(page), 'Exporter les zones sélectionnées en PDF');
  const { bytes } = await download(page, button(windowOf(page), 'Exporter les zones sélectionnées en PDF'));
  const jpeg = bytes.subarray(bytes.indexOf(Buffer.from('ffd8ff', 'hex')), bytes.lastIndexOf(Buffer.from('ffd9', 'hex')) + 2);
  const [red, blue] = await page.evaluate(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return [[208, 58, 84], [34, 85, 204]].map(ink => {
      let count = 0;
      for (let at = 0; at < data.length; at += 4) if (ink.every((value, index) => Math.abs(value - data[at + index]) < 14)) count++;
      return count;
    });
  }, `data:image/jpeg;base64,${jpeg.toString('base64')}`);
  expect(blue).toBeGreaterThan(5000);
  expect(red).toBe(0);
});

test('a selection stays the content whatever the last format was, and one that goes away is never widened', async ({ page }) => {
  const [first, other] = [note(-80, -50), note(300, 0)];
  const id = await open(page, 'Sélection perdue', [first, other]);
  await page.evaluate(() => localStorage.setItem('canevif-export', JSON.stringify({ format: 'json', content: 'board', size: 'normal', fill: 'white' })));
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await openFromSelection(page);
  const dialog = windowOf(page);
  await expect(radio(dialog, 'PNG')).toBeChecked();
  await expect(radio(dialog, 'La sélection (1 objet)')).toBeChecked();
  await radio(dialog, 'JSON').check();
  await radio(dialog, 'SVG').check();
  await expect(radio(dialog, 'La sélection (1 objet)')).toBeChecked();

  const elsewhere = await page.context().newPage();
  await openAtStartView(elsewhere, id);
  await elsewhere.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await elsewhere.keyboard.press('Delete');
  await expect(dialog.getByText('La sélection n’existe plus. Choisissez ce qu’il faut exporter.', { exact: true })).toBeVisible();
  await expect(dialog.locator('.button-primary')).toBeDisabled();
  await radio(dialog, 'Tout le tableau').check();
  await expect(button(dialog, 'Exporter en SVG')).toBeEnabled();
});

test('a wide board exports a picture of 14,000 pixels a side when the browser reports enough memory', async ({ page }) => {
  await open(page, 'Grande image', [note(-80, -50), note(5_000, 1_500)]);
  const dialog = await openExport(page, 'Exporter en PNG');
  await radio(dialog, /^Haute/u).check();
  const size = await announced(dialog.locator('label', { has: radio(page, /^Haute/u) }));
  // Firefox et Safari ne disent pas la mémoire de l’ordinateur : ils gardent la taille sûre.
  expect(size[0]).toBe(await page.evaluate(() => (navigator.deviceMemory ?? 0) >= 8) ? 14_000 : 8_192);
  const { bytes } = await download(page, button(dialog, 'Exporter en PNG'));
  // Lues dans l’en-tête : ouvrir une telle image demanderait encore des centaines de mégaoctets.
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual(size);
  await expect(page.getByText(/manque de mémoire/u)).toHaveCount(0);
});

test('a high-size image waits for the export already running', async ({ page }) => {
  await open(page, 'Deux exports', [note(-80, -50)]);
  await holdImage(page, 'image/jpeg');
  const dialog = await openExport(page, 'Exporter en PDF');
  const arrival = page.waitForEvent('download');
  await button(dialog, 'Exporter en PDF').click();
  await page.waitForFunction(() => typeof window.releaseExport === 'function');
  await openExport(page, 'Exporter en PNG');
  await radio(dialog, /^Haute/u).check();
  await expect(dialog.getByText('Un export est déjà en cours.', { exact: true })).toBeVisible();
  await expect(button(dialog, 'Exporter en PNG')).toBeDisabled();
  await page.evaluate(() => window.releaseExport());
  expect((await arrival).suggestedFilename()).toMatch(/\.pdf$/u);
  await expect(button(dialog, 'Exporter en PNG')).toBeEnabled();
});

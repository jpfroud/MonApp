import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { copyText, grantByApi, openAtStartView, openBoardMenu, openExport, redoReady, registerByApi, undoReady } from './support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const [yellow, green, blue, dark] = ['#ffe45c', '#a8ec9c', '#9fd8ff', '#33404b'];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const label = (basis, ...runs) => ({ version: 1, label: { basis, runs } });
const note = (text, more) => ({ id: randomUUID(), type: 'sticky', text, x: -80, y: -80, w: 160, h: 160, fill: '#fff1a5', fontSize: 24, ...more });

/** Pixels proches de cette couleur dans une image. */
async function pixels(page, bytes, color, type = 'image/png') {
  return page.evaluate(async ({ source, color }) => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [picture.naturalWidth, picture.naturalHeight];
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const goal = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
    let count = 0;
    for (let index = 0; index < data.length; index += 4) if (data[index + 3] > 200 && goal.every((value, channel) => Math.abs(data[index + channel] - value) < 12)) count++;
    return count;
  }, { source: `data:${type};base64,${bytes.toString('base64')}`, color });
}
const onBoard = async (page, color) => pixels(page, await page.getByTestId('board-canvas').screenshot(), color);

async function board(page, objects, textFormats = []) {
  await registerByApi(page, 'Camille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const imported = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Surlignage', scene: { objects, textFormats } } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { id } = (await imported.json()).board;
  const read = async () => {
    const response = await page.request.get(`/api/boards/${id}/native-archive`, { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '2',
      'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Text-Highlights': '1' } });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const runs = async objectId => (await read()).textFormats.find(entry => entry.objectId === objectId)?.format.label.runs ?? [];
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  return { id, headers, read, runs, at };
}
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const row = page => bar(page).getByRole('group', { name: 'Surligner', exact: true });
async function openRow(page) {
  if (!await row(page).isVisible()) await button(bar(page), 'Format du texte').click();
  await expect(row(page)).toBeVisible();
}
/** Ouvre le champ et choisit ces caractères au clavier. */
async function choose(page, at, start, end) {
  if (!await editor(page).isVisible()) await page.mouse.dblclick(...at(0, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+Home');
  // Au retour à la ligne automatique, Firefox demande une touche de plus : avancer jusqu’au caractère voulu.
  const caret = edge => editor(page).evaluate((field, name) => field[name], edge);
  for (let tries = 0; tries < 30 && await caret('selectionEnd') < start; tries++) await page.keyboard.press('ArrowRight');
  for (let tries = 0; tries < 30 && await caret('selectionEnd') < end; tries++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => editor(page).evaluate(field => [field.selectionStart, field.selectionEnd])).toEqual([start, end]);
}

test('un passage se surligne à la barre et au clavier, en plusieurs couleurs, puis s’annule geste par geste', async ({ page }) => {
  const object = note('un deux trois');
  const { runs, at } = await board(page, [object]);
  await choose(page, at, 3, 7);
  await openRow(page);
  await expect(button(row(page), 'Sans surlignage')).toHaveAttribute('aria-pressed', 'true');
  await button(row(page), 'Surligner en vert').click();
  await expect(button(row(page), 'Surligner en vert')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('barre-1440.png') });
  // Le raccourci reprend la dernière couleur, puis la retire.
  await choose(page, at, 8, 13);
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await choose(page, at, 0, 2);
  await openRow(page);
  await button(row(page), 'Surligner en bleu').click();
  await editor(page).press('Control+Enter');
  const all = [{ start: 0, end: 2, highlight: blue }, { start: 3, end: 7, highlight: green }, { start: 8, end: 13, highlight: green }];
  await expect.poll(() => runs(object.id)).toEqual(all);
  await expect.poll(() => onBoard(page, green)).toBeGreaterThan(400);
  await expect.poll(() => onBoard(page, blue)).toBeGreaterThan(150);

  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => runs(object.id)).toEqual([]);
  await expect.poll(() => onBoard(page, green)).toBe(0);
  await redoReady(page);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(() => runs(object.id)).toEqual(all);
  // Le serveur le sait avant la page : ouvert trop tôt, le texte montrerait encore l’état annulé, et l’envoi serait refusé avec un message.
  await expect.poll(() => onBoard(page, green)).toBeGreaterThan(400);

  await choose(page, at, 3, 7);
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await choose(page, at, 8, 13);
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await editor(page).press('Control+Enter');
  // Le raccourci retire la couleur d’un passage déjà surligné, puis pose la dernière choisie : le bleu.
  await expect.poll(() => runs(object.id)).toEqual([{ start: 0, end: 2, highlight: blue }]);
  await expect.poll(() => onBoard(page, green)).toBe(0);
  await choose(page, at, 8, 13);
  await page.keyboard.press('ControlOrMeta+Shift+h');
  await editor(page).press('Control+Enter');
  await expect.poll(() => runs(object.id)).toEqual([{ start: 0, end: 2, highlight: blue }, { start: 8, end: 13, highlight: blue }]);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => onBoard(page, blue)).toBeGreaterThan(400);
});

test('le texte entier d’un objet choisi se surligne, et l’encre automatique reste lisible sur un papier foncé', async ({ page }) => {
  const object = note('MMMM MMMM', { fill: dark });
  const { runs, at } = await board(page, [object]);
  await expect.poll(() => onBoard(page, '#ffffff')).toBeGreaterThan(100);
  await page.mouse.click(...at(0, 40));
  await openRow(page);
  await button(row(page), 'Surligner en jaune').click();
  await expect.poll(() => runs(object.id)).toEqual([{ start: 0, end: 9, highlight: yellow }]);
  await expect(button(row(page), 'Surligner en jaune')).toHaveAttribute('aria-pressed', 'true');
  // L’encre passe du blanc au foncé sur le jaune.
  await page.keyboard.press('Escape');
  await expect(row(page)).toBeHidden();
  const area = async color => pixels(page, await page.screenshot({ clip: { x: at(-70, 0)[0], y: at(0, -70)[1], width: 140, height: 140 } }), color);
  await expect.poll(() => area('#29263d')).toBeGreaterThan(100);
  expect(await area('#ffffff')).toBeLessThan(20);
  await page.screenshot({ path: test.info().outputPath('papier-fonce.png') });
  await openRow(page);
  await button(row(page), 'Sans surlignage').click();
  await expect.poll(() => runs(object.id)).toEqual([]);
});

test('deux personnes voient le même surlignage ; ce que l’une écrit garde celui de l’autre', async ({ page, browser, baseURL }) => {
  const object = note('un deux trois');
  const { id, runs, at } = await board(page, [object]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await registerByApi(other, 'Noa');
    const { user } = await (await other.request.get('/api/auth/me')).json();
    await grantByApi(page, id, user.email, 'editor');
    await openAtStartView(other, id, undefined, page);
    await choose(page, at, 3, 7);
    await openRow(page);
    await button(row(page), 'Surligner en jaune').click();
    await editor(page).press('Control+Enter');
    await expect.poll(() => onBoard(other, yellow)).toBeGreaterThan(200);
    await other.mouse.dblclick(...at(0, 0));
    await expect(editor(other)).toBeFocused();
    await other.keyboard.press('ControlOrMeta+Home');
    await editor(other).evaluate(field => field.setSelectionRange(0, 0));
    await other.keyboard.type('et ');
    await editor(other).press('Control+Enter');
    await expect.poll(() => runs(object.id)).toEqual([{ start: 6, end: 10, highlight: yellow }]);
    await expect.poll(() => onBoard(page, yellow)).toBeGreaterThan(200);
  } finally { await context.close(); }
});

test('un objet copié puis collé garde son surlignage, et une version l’affiche', async ({ page }) => {
  const object = note('un deux trois');
  const { id, headers, read, at } = await board(page, [object], [{ objectId: object.id, format: label(object.text, { start: 3, end: 7, highlight: yellow }) }]);
  await copyText(page, 'avant');
  await page.mouse.click(...at(0, 40));
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await read()).textFormats.map(({ format }) => format)).toEqual([0, 1].map(() => label(object.text, { start: 3, end: 7, highlight: yellow })));
  const saved = await page.request.post(`/api/boards/${id}/versions`, { headers, data: { name: 'Surlignée' } });
  expect(saved.status()).toBe(201);
  await (await openBoardMenu(page)).getByRole('button', { name: 'Historique des versions', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Historique des versions', exact: true });
  await expect(history.getByRole('slider', { name: 'Version affichée' })).toBeVisible();
  await expect.poll(async () => pixels(page, await history.screenshot(), yellow)).toBeGreaterThan(100);
});

test('PNG, SVG et PDF portent le surlignage', async ({ page }) => {
  const object = note('un deux trois');
  await board(page, [object], [{ objectId: object.id, format: label(object.text, { start: 0, end: 2, highlight: blue }, { start: 3, end: 7, highlight: green }) }]);
  const download = async name => {
    await button(page, 'Options du tableau').click();
    const dialog = await openExport(page, name);
    const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, name).click()]);
    const bytes = await readFile(await file.path());
    await page.keyboard.press('Escape');
    return bytes;
  };
  const svg = await download('Exporter en SVG');
  for (const color of [blue, green]) expect(svg.toString('utf8')).toContain(`fill="${color}"`);
  const png = await download('Exporter en PNG');
  for (const color of [blue, green]) expect(await pixels(page, png, color)).toBeGreaterThan(100);
  const pdf = await download('Exporter en PDF');
  const source = pdf.toString('latin1');
  const image = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(source);
  const start = image.index + image[0].length;
  const jpeg = pdf.subarray(start, start + Number(/\/Length\s+(\d+)/u.exec(image[1])[1]));
  for (const color of [blue, green]) expect(await pixels(page, jpeg, color, 'image/jpeg')).toBeGreaterThan(100);
});

test('à 390 px, la ligne du surligneur tient dans l’écran et se touche', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const object = note('un deux trois');
  const { runs, at } = await board(page, [object]);
  await page.mouse.click(...at(0, 40));
  await openRow(page);
  const { x, width } = await row(page).boundingBox();
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x + width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('barre-390.png') });
  await button(row(page), 'Surligner en rose').click();
  await expect.poll(() => runs(object.id)).toEqual([{ start: 0, end: 13, highlight: '#ffb0d2' }]);
});

test('un visiteur voit le surlignage, écrit dedans sans le perdre, et n’a pas le surligneur', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const object = note('un deux trois');
  const place = await visitorBoard(browser, { objects: [object], textFormats: [{ objectId: object.id, format: label(object.text, { start: 3, end: 7, highlight: yellow }) }] });
  try {
    const { address } = await place.link();
    const guest = await place.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const shown = async () => pixels(guest, await stage.canvas.screenshot(), yellow);
    await expect.poll(shown).toBeGreaterThan(200);
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await editor(guest).evaluate(field => field.setSelectionRange(0, 0));
    await guest.keyboard.type('et ');
    await expect(row(guest)).toHaveCount(0);
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await place.scene()).objects[0].text).toBe('et un deux trois');
    await expect.poll(shown).toBeGreaterThan(200);
    await guest.screenshot({ path: test.info().outputPath('visiteur.png') });
  } finally { await place.close(); }
});

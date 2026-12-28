// Ce qui sort du tableau, y entre ou se récupère lui est fidèle.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { openAtStartView, openExport, registerByApi, showVersion } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const canvasOf = page => page.getByTestId('board-canvas');
const mint = '#bde9e1';

async function open(page, objects = []) {
  await registerByApi(page, 'Anne Fidèle');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Fidèle', objects } })).json();
  await openAtStartView(page, board.id);
  return board.id;
}
const objectsOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
const addImages = (page, ...files) => page.locator('input[type="file"][accept*="svg"]').first().setInputFiles(files);
const paste = (page, text, html = '') => canvasOf(page).evaluate((element, [plain, rich]) => {
  const clipboardData = new DataTransfer();
  if (plain) clipboardData.setData('text/plain', plain);
  if (rich) clipboardData.setData('text/html', rich);
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
  // Firefox recopie le presse-papiers donné, sans son contenu.
  if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  element.dispatchEvent(event);
}, [text, html]);
async function exported(page, command) {
  const dialog = await openExport(page, command);
  const [download] = await Promise.all([page.waitForEvent('download'), button(dialog, command).click()]);
  return readFile(await download.path());
}

test('le fond d’un texte et du tableau suivent l’archive JSON, la version et ce qu’on y récupère', async ({ page }) => {
  const text = { id: randomUUID(), type: 'text', x: -130, y: -40, w: 260, h: 60, text: 'Titre coloré' };
  const id = await open(page, [text]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  expect((await page.request.patch(`/api/boards/${id}/appearance`, { headers, data: { background: 'night', draftScope } })).status()).toBe(200);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2 - 20);
  await button(page, 'Arrière-plan du texte').click();
  await page.getByRole('group', { name: 'Arrière-plan du texte', exact: true }).getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true }).click();
  const backgrounds = async board => (await (await page.request.get(`/api/boards/${board}/native-archive`, { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '3' } })).json()).textBackgrounds ?? [];
  await expect.poll(async () => (await backgrounds(id)).map(({ color }) => color)).toEqual([mint]);

  const archive = JSON.parse(await exported(page, 'Exporter le tableau (JSON)'));
  expect(archive.scene.textBackgrounds).toEqual([{ objectId: text.id, color: mint }]);

  expect((await page.request.post(`/api/boards/${id}/versions`, { headers, data: { name: 'Avec fonds' } })).status()).toBe(201);
  const history = await showVersion(page, 'Avec fonds');
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await expect(frozen.locator('.canevif-canvas')).toHaveCSS('background-color', /rgb\((?:[0-9]|[1-6][0-9]), /u);
  await frozen.getByTestId('board-canvas').press('Control+a');
  await button(history, 'Récupérer').click();
  await button(page, 'Placer au centre').click();
  await expect.poll(async () => (await backgrounds(id)).map(({ color }) => color)).toEqual([mint, mint]);

  await page.goto('/');
  const { board } = await (await page.request.post('/api/boards/import', { headers, data: archive })).json();
  expect((await backgrounds(board.id)).map(({ color }) => color)).toEqual([mint]);
});

test('le PDF par zone suit le plan, post-it isolé compris, sans oublier une zone', async ({ page }) => {
  const zone = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 300, h: 200 });
  const [first, second, aside] = [zone('Un', 0), zone('Deux', 400), zone('Trois', 800)];
  const note = { id: randomUUID(), type: 'sticky', x: 0, y: 500, w: 150, h: 150, text: 'Seul' };
  const id = await open(page, [first, second, aside, note]);
  await planBoard(page, id, [second, { ...note, type: 'sticky' }, first]);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const pdf = (await exported(page, 'Exporter les zones en PDF')).toString('latin1');
  const sizes = [...pdf.matchAll(/\/MediaBox\s*\[([^\]]+)\]/gu)].map(([, box]) => box.trim().split(/\s+/u).map(Number)).map(([x, y, right, top]) => Math.round(100 * (right - x) / (top - y)));
  expect(sizes).toEqual([150, 100, 150, 150]);
});

test('un choix de collage survit à une coupure et colle au retour', async ({ page }) => {
  let cut = false;
  let live;
  await page.routeWebSocket(/\/live(?:\?|$)/u, socket => {
    if (cut) { void socket.close(); return; }
    live = socket;
    socket.connectToServer();
  });
  const id = await open(page);
  await canvasOf(page).focus();
  await paste(page, 'Première\nDeuxième\nTroisième');
  const chooser = page.getByRole('dialog', { name: 'Options de collage', exact: true });
  await expect(chooser).toBeVisible();
  cut = true;
  await live.close();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  cut = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
  await expect(chooser).toBeVisible();
  await button(chooser, 'Coller en post-it').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
});

test('images reçues : taille d’un SVG, fichier coupé, image portée par du HTML', async ({ page }) => {
  const id = await open(page);
  const rect = '<rect width="100%" height="100%" fill="red"/>';
  await addImages(page, { name: 'dessin.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" style="width:800px;height:200px">${rect}</svg>`) });
  await expect.poll(async () => (await objectsOf(page, id)).map(({ w, h }) => Math.round(w / h))).toEqual([4]);
  const png = Buffer.from(await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 60; const context = canvas.getContext('2d');
    for (let x = 0; x < 60; x += 1) for (let y = 0; y < 60; y += 1) { context.fillStyle = `rgb(${x * 4},${y * 4},${x * y % 255})`; context.fillRect(x, y, 1, 1); }
    return canvas.toDataURL('image/png').split(',')[1]; }), 'base64');
  await addImages(page, { name: 'coupee.png', mimeType: 'image/png', buffer: png.subarray(0, png.length >> 1) });
  await expect(page.getByText('Cette image est illisible. Le fichier est peut-être abîmé ou incomplet.')).toBeVisible();
  expect(await objectsOf(page, id)).toHaveLength(1);
  await canvasOf(page).focus();
  await paste(page, '', `<p><img src="data:image/png;base64,${png.toString('base64')}"></p>`);
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  await paste(page, '', '<img src="https://images.example.test/a.png">');
  await expect(page.getByText(/Cette image n’est qu’un lien/u)).toBeVisible();
});

test('une photo JPEG entière sans sa marque de fin s’ajoute ; coupée, même de peu, elle se refuse', async ({ page }) => {
  // 96 × 72 points, en plusieurs passes, puis avec des reprises.
  const photos = [
    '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',
  ].map(photo => Buffer.from(photo, 'base64'));
  const id = await open(page);
  const refused = page.getByText('Cette image est illisible. Le fichier est peut-être abîmé ou incomplet.');
  const add = buffer => addImages(page, { name: 'photo.jpg', mimeType: 'image/jpeg', buffer });
  for (const [rank, photo] of photos.entries()) {
    for (const length of [photo.length - 12, photo.length >> 1]) {
      await add(photo.subarray(0, length));
      await expect(refused).toBeVisible();
      await expect(refused).toHaveCount(0);
    }
    expect(await objectsOf(page, id)).toHaveLength(rank);
    await add(photo.subarray(0, -2));
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(rank + 1);
    await expect(refused).toHaveCount(0);
  }
});

test('à l’impression, le tableau garde ses proportions, sans l’interface', async ({ page }) => {
  await open(page, [{ id: randomUUID(), type: 'sticky', x: -75, y: -75, w: 150, h: 150, text: 'Carré' }]);
  await page.emulateMedia({ media: 'print' });
  const surface = canvasOf(page);
  const { shown, drawn, hidden } = await surface.evaluate(canvas => ({ shown: canvas.clientWidth / canvas.clientHeight, drawn: canvas.width / canvas.height,
    hidden: getComputedStyle(document.querySelector('.board-toolbar')).visibility }));
  expect(Math.abs(shown - drawn)).toBeLessThan(0.05);
  expect(hidden).toBe('hidden');
});

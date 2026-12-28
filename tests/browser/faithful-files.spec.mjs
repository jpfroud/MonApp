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

test('à l’impression, le tableau garde ses proportions, sans l’interface', async ({ page }) => {
  await open(page, [{ id: randomUUID(), type: 'sticky', x: -75, y: -75, w: 150, h: 150, text: 'Carré' }]);
  await page.emulateMedia({ media: 'print' });
  const surface = canvasOf(page);
  const { shown, drawn, hidden } = await surface.evaluate(canvas => ({ shown: canvas.clientWidth / canvas.clientHeight, drawn: canvas.width / canvas.height,
    hidden: getComputedStyle(document.querySelector('.board-toolbar')).visibility }));
  expect(Math.abs(shown - drawn)).toBeLessThan(0.05);
  expect(hidden).toBe('hidden');
});

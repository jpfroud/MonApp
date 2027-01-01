import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

// Sans service worker, l’ancien serveur peut être imité par une réponse remplacée.
test.use({ serviceWorkers: 'block' });

const palette = { fond: '#ffffff', zone: '#ffd6d6', note: '#2f6fed', image: '#1f9d55', lien: '#d9413b', tracé: '#6b21a8', carton: '#f59e0b' };
const content = { w: 4000, h: 2000 };
const tile = (page, name) => page.locator('.board-card').filter({ has: page.getByText(name, { exact: true }) }).locator('[data-preview]');

const object = (type, values) => ({ id: randomUUID(), type, x: 0, y: 0, w: 100, h: 100, ...values });
const image = object('image', { x: 3000, w: 1000, h: 700 });
const link = [object('rect', { x: 2700, y: 1300, w: 200, h: 200, fill: palette.fond, strokeWidth: 0 }), object('rect', { x: 3800, y: 1300, w: 200, h: 200, fill: palette.fond, strokeWidth: 0 })];
const loaded = [
  object('frame', { w: 2600, h: 2000, text: 'Zone chargée', frameTitleHidden: true, fill: palette.zone }),
  ...Array.from({ length: 1300 }, (_, i) => object('sticky', { x: 300 + i % 40 * 55, y: 200 + Math.floor(i / 40) * 52, w: 55, h: 52, color: palette.note, text: '' })),
  image, ...link,
  object('connector', { x: 2900, y: 1400, w: 900, h: 0, fromId: link[0].id, toId: link[1].id, stroke: palette.lien, strokeWidth: 32 }),
  object('pen', { x: 2700, y: 1800, w: 1200, h: 0, points: Array.from({ length: 200 }, (_, i) => ({ x: i * 1200 / 199, y: 0 })), stroke: palette.tracé, strokeWidth: 32 }),
];
const places = { zone: [150, 1000], note: [1400, 1000], image: [3500, 350], lien: [3350, 1400], tracé: [3300, 1800], fond: [3350, 1000] };

/** Ce que la miniature montre à chaque endroit du tableau : la couleur posée la plus proche de celle du pixel. */
const seen = target => target.locator('img').evaluate(async (picture, { palette, places, content }) => {
  // Firefox refuse de décoder une image paresseuse qui n’a pas commencé à se charger.
  if (!picture.complete) await new Promise((resolve, reject) => { picture.onload = resolve; picture.onerror = reject; });
  await picture.decode();
  const canvas = document.createElement('canvas');
  const { naturalWidth: width, naturalHeight: height } = picture;
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d');
  context.drawImage(picture, 0, 0);
  const [w, h] = [content.w + 64, content.h + 64];
  const scale = Math.min((width - 28) / w, (height - 28) / h);
  const channels = hex => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16));
  return Object.fromEntries(Object.entries(places).map(([name, [x, y]]) => {
    const pixel = context.getImageData((width - w * scale) / 2 + (x + 32) * scale, (height - h * scale) / 2 + (y + 32) * scale, 1, 1).data;
    const distance = hex => Math.hypot(...channels(hex).map((value, index) => value - pixel[index]));
    return [name, Object.keys(palette).toSorted((a, b) => distance(palette[a]) - distance(palette[b]))[0]];
  }));
}, { palette, places, content });

test('a loaded board shows its zones, images, links and strokes, then its changes', async ({ page, baseURL }) => {
  await registerByApi(page, 'Camille Miniature');
  await page.goto('/');
  const url = await page.evaluate(color => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [300, 210];
    const context = canvas.getContext('2d');
    context.fillStyle = color;
    context.fillRect(0, 0, 300, 210);
    return canvas.toDataURL('image/png');
  }, palette.image);
  const response = await page.request.post('/api/boards/import', { data: { name: 'Atelier chargé', comments: [],
    objects: loaded.map(entry => entry === image ? { ...image, url } : entry) } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.reload();
  await expect(tile(page, 'Atelier chargé')).toHaveAttribute('data-preview', 'content');
  // L’image intégrée au dessin peut se décoder après lui.
  await expect.poll(() => seen(tile(page, 'Atelier chargé'))).toEqual({ zone: 'zone', note: 'note', image: 'image', lien: 'lien', tracé: 'tracé', fond: 'fond' });

  // Une autre personne remplace l’image ; au retour sur l’onglet, la tuile suit.
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  const writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
  try {
    await writer.open;
    const { draftScope } = await writer.next(entry => entry.type === 'snapshot');
    const change = object('rect', { x: 3000, w: 1000, h: 700, fill: palette.carton, strokeWidth: 0 });
    for (const op of [{ id: randomUUID(), kind: 'delete', objectId: image.id }, { id: randomUUID(), kind: 'create', object: change }]) {
      writer.send({ type: 'op', draftScope, op });
      await writer.next(entry => entry.type === 'op' && entry.op.id === op.id);
    }
  } finally {
    await writer.close();
  }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await seen(tile(page, 'Atelier chargé'))).image).toBe('carton');
});

test('an older server still gives the picture of an ordinary board', async ({ page }) => {
  await registerByApi(page, 'Noé Miniature');
  const create = (name, objects) => page.request.post('/api/boards/import', { data: { name, objects, comments: [] } });
  expect((await create('Tableau courant', [object('sticky', { w: 200, h: 200, text: 'Idée' })])).status()).toBe(201);
  expect((await create('Tableau trop chargé', loaded.filter(entry => entry !== image))).status()).toBe(201);
  await page.route('**/api/boards/*/preview', route => route.fulfill({ status: 404, json: { code: 'not_found', message: 'Page introuvable.' } }));
  await page.goto('/');
  await expect(tile(page, 'Tableau courant')).toHaveAttribute('data-preview', 'content');
  await expect(tile(page, 'Tableau trop chargé')).toHaveAttribute('data-preview', 'empty');
});

test('a picture that never ends decoding gives its place to the next boards', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  for (const name of ['Démesuré', 'Démesuré aussi', 'Ordinaire']) {
    const response = await page.request.post('/api/boards/import', { data: { name, objects: [object('sticky', { text: name })], comments: [] } });
    expect(response.status()).toBe(201);
  }
  // Les deux places de dessin sont prises par des images qui ne répondent pas.
  await page.addInitScript(() => {
    const { decode } = HTMLImageElement.prototype;
    window.held = 0;
    HTMLImageElement.prototype.decode = function () {
      if (!this.src.startsWith('blob:') || window.held >= 2) return decode.call(this);
      window.held++;
      return new Promise(() => {});
    };
  });
  await page.clock.install();
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.held)).toBe(2);
  await expect(page.locator('.board-card [data-preview="content"]')).toHaveCount(0);
  await page.clock.fastForward(6_000);
  await expect(page.locator('.board-card [data-preview="content"]')).toHaveCount(1);
  await expect(page.locator('.board-card [data-preview="empty"]')).toHaveCount(2);

  // Un onglet caché ne décode rien : au retour, chaque miniature abandonnée est reprise.
  await page.evaluate(() => { window.held = Infinity; window.dispatchEvent(new Event('focus')); });
  await expect(page.locator('.board-card [data-preview="content"]')).toHaveCount(3);
});

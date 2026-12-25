import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

/** Garde, image par image, les lignes peintes des post-it : leur texte et la taille de leur lettre à l’écran. */
const watchText = page => page.addInitScript(() => {
  const prototype = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText } = prototype;
  window.__frames = [];
  window.__words = /repère|voisin|bande|garde|toujours|lignes|pendant|geste/u;
  prototype.clearRect = function (...args) {
    clearRect.apply(this, args);
    if (this.canvas.dataset?.testid === 'board-canvas') window.__frames.push([]);
  };
  prototype.fillText = function (text, x, y, ...args) {
    fillText.call(this, text, x, y, ...args);
    if (this.canvas.dataset?.testid !== 'board-canvas' || !window.__words.test(text)) return;
    const { a, d, e, f } = this.getTransform();
    const ratio = this.canvas.width / this.canvas.getBoundingClientRect().width;
    window.__camera = { zoom: a / ratio, x: e / ratio, y: f / ratio };
    window.__frames.at(-1)?.push({ text, size: Number(/([\d.]+)px/u.exec(this.font)[1]) * a / ratio, y: (d * y + f) / ratio });
  };
});
const frames = page => page.evaluate(() => window.__frames.filter(frame => frame.length));
const lastFrame = async page => (await frames(page)).at(-1) ?? [];
const forget = page => page.evaluate(() => { window.__frames = [[]]; });
const sizeOf = (frame, word) => frame.find(({ text }) => text.includes(word))?.size;

const note = (text, x, y, w, h, settings) => ({ id: randomUUID(), type: 'sticky', text, x, y, w, h, ...settings });

async function open(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Texte et contenant', objects } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).board.id;
}
async function show(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(async () => (await lastFrame(page)).length).toBeGreaterThan(0);
  const surface = await page.getByTestId('board-canvas').boundingBox();
  const { zoom, x, y } = await page.evaluate(() => window.__camera);
  expect(zoom).toBe(1);
  return (at, to) => ({ x: surface.x + x + at, y: surface.y + y + to });
}

/** Toutes les images d’un geste montrent les mêmes lignes, à une taille qui avance sans palier. */
function expectSteady(shown, word, lines) {
  const sizes = shown.map(frame => sizeOf(frame, word)).filter(Boolean);
  expect(new Set(shown.map(frame => frame.filter(({ text }) => lines.includes(text)).length)), 'mêmes lignes à chaque image').toEqual(new Set([lines.length]));
  expect(sizes.length).toBeGreaterThan(5);
  for (const [index, size] of sizes.slice(1).entries()) expect(size / sizes[index]).toBeGreaterThan(0.999);
  expect(new Set(sizes.map(size => size.toFixed(2))).size, 'la lettre suit le pointeur').toBeGreaterThan(5);
}

test('un post-it tiré par son coin garde ses lignes, et sa lettre grandit avec lui, chez soi et chez les autres', async ({ page, browser, baseURL }) => {
  await Promise.all([watchText(page), registerByApi(page, 'Anne Échelle')]);
  const long = note('Le texte repère garde toujours ses lignes pendant le geste', -300, -200, 160, 160);
  const board = await open(page, [long]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const peer = await context.newPage();
    await watchText(peer);
    await grantByApi(page, board, await registerByApi(peer, 'Benoît Échelle'), 'viewer');
    const at = await show(page, board);
    await show(peer, board);
    const lines = (await lastFrame(page)).map(({ text }) => text);
    expect(lines.length).toBeGreaterThan(0);
    const start = sizeOf(await lastFrame(page), 'repère');

    const inside = at(-220, -120), corner = at(-135, -35);
    await page.mouse.click(inside.x, inside.y);
    // Au milieu d’un côté, rien n’étire le post-it.
    for (const side of [at(-135, -120), at(-220, -35), at(-305, -120), at(-220, -205)]) {
      await page.mouse.move(side.x, side.y);
      await expect(page.getByTestId('board-canvas')).not.toHaveCSS('cursor', /-resize/u);
    }
    await page.mouse.move(corner.x, corner.y);
    await expect(page.getByTestId('board-canvas')).toHaveCSS('cursor', 'nwse-resize');
    await forget(page);
    await forget(peer);
    await page.mouse.down();
    for (let step = 1; step <= 24; step += 1) {
      await page.mouse.move(corner.x + step * 10, corner.y + step * 10);
      await page.waitForTimeout(25);
    }
    // Avant de relâcher, l’autre personne voit déjà la lettre à sa taille.
    await expect.poll(async () => sizeOf(await lastFrame(peer), 'repère') / start).toBeCloseTo(2.5, 2);
    await page.screenshot({ path: test.info().outputPath('geste.png') });
    await page.mouse.up();
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects[0]).toMatchObject({ w: 400, h: 400 });
    expect((await (await page.request.get(`/api/boards/${board}`)).json()).objects[0].fontSize).toBeUndefined();
    for (const view of [page, peer]) {
      await expect.poll(async () => sizeOf(await lastFrame(view), 'repère') / start).toBeCloseTo(2.5, 6);
      expectSteady(await frames(view), 'repère', lines);
    }
    expect(sizeOf(await lastFrame(peer), 'repère')).toBeCloseTo(sizeOf(await lastFrame(page), 'repère'), 6);
  } finally {
    await context.close();
  }
});

test('un post-it en bande remplit sa hauteur, garde ses proportions, et s’écrit à la taille où il se peint', async ({ page }) => {
  await Promise.all([watchText(page), registerByApi(page, 'Camille Bande')]);
  const strip = note('Une bande lisible', -350, -200, 700, 84);
  const neighbours = ['voisin', 'Un voisin'].map((text, index) => note(text, -300 + index * 200, 0, 160, 160));
  const board = await open(page, [strip, ...neighbours]);
  const at = await show(page, board);
  const first = await lastFrame(page);
  expect(sizeOf(first, 'bande')).toBeGreaterThan(38);
  const alike = first.filter(({ text }) => /voisin/u.test(text)).map(({ size }) => size);
  expect(alike).toEqual([alike[0], alike[0]]);

  const inside = at(0, -158);
  await page.mouse.dblclick(inside.x, inside.y);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  expect(parseFloat(await editor.evaluate(field => getComputedStyle(field).fontSize))).toBeCloseTo(sizeOf(first, 'bande'), 1);
  await page.keyboard.press('Escape');

  await page.mouse.click(inside.x, inside.y);
  const corner = at(355, -111);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x - 350, corner.y - 42, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.find(({ id }) => id === strip.id)).toMatchObject({ w: 350, h: 42 });
  await expect.poll(async () => sizeOf(await lastFrame(page), 'bande') / sizeOf(first, 'bande')).toBeCloseTo(0.5, 4);
});

test('un nœud de carte mentale tiré plus petit s’arrête à son texte', async ({ page }) => {
  await Promise.all([watchText(page), registerByApi(page, 'Denis Nœud')]);
  const node = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', mindMapParentId: null, text: 'Une idée repère assez longue à lire', x: -120, y: -60, w: 240, h: 120 };
  const board = await open(page, [node]);
  const at = await show(page, board);
  const saved = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects[0];
  const inside = at(0, 0), corner = at(125, 65), end = at(20, -50);
  await page.mouse.click(inside.x, inside.y);
  await page.mouse.move(corner.x, corner.y);
  await expect(page.getByTestId('board-canvas')).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await saved()).w).toBeLessThan(200);
  const { x, y, h } = await saved();
  expect({ x, y }).toEqual({ x: node.x, y: node.y });
  expect(h, 'trois lignes et leurs marges').toBeGreaterThan(60);
  await expect.poll(async () => sizeOf(await lastFrame(page), 'repère')).toBe(17);
});

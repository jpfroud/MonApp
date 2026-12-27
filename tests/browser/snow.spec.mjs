import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openAtStartView, openBoardMenu, openExport, registerByApi } from './support.mjs';

const screen = { width: 1920, height: 910 };

/** Relève chaque image de neige telle qu’elle est posée à l’écran : place, dessin et taille de chaque flocon. */
const watchSnow = page => page.addInitScript(() => {
  const seen = window.snowSeen = { frames: 0, flakes: [] };
  let drawing = [];
  const { clearRect, drawImage } = CanvasRenderingContext2D.prototype;
  const snowy = context => context.canvas.classList.contains('snow');
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (snowy(this)) {
      // Lue seulement une fois l’image finie.
      const flakes = drawing = [];
      seen.frames++;
      queueMicrotask(() => { if (flakes === drawing) seen.flakes = flakes; });
    }
    return Reflect.apply(clearRect, this, args);
  };
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (snowy(this)) {
      const { a, b, e, f } = this.getTransform();
      const ratio = this.canvas.width / this.canvas.clientWidth;
      const [sheet, left, top] = args;
      const step = Math.floor(left / sheet.width * 9);
      // Neuf tailles dessinées, de 5 à 30 px, avec un quart de marge.
      drawing.push({ x: e / ratio, y: f / ratio, size: Math.hypot(a, b) * (5 + 25 * step / 8) * 1.25, step, shape: Math.floor(top / sheet.height * 6), opacity: this.globalAlpha });
    }
    return Reflect.apply(drawImage, this, args);
  };
});
const snowNow = page => page.evaluate(() => ({ at: performance.now(), flakes: window.snowSeen.flakes }));
const visible = flakes => flakes.filter(({ x, y }) => x >= 0 && x < screen.width && y >= 0 && y < screen.height);
const middle = values => values.sort((a, b) => a - b)[values.length >> 1];
const snowLine = async page => (await openBoardMenu(page)).getByRole('button', { name: 'Neige', exact: true });

async function snowyBoard(page, objects = []) {
  await page.setViewportSize(screen);
  await watchSnow(page);
  await registerByApi(page, 'Lou Flocon');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier d’hiver', objects } });
  const boardId = (await imported.json()).board.id;
  const views = await openAtStartView(page, boardId);
  await (await snowLine(page)).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('snow')).toBeVisible();
  await expect.poll(async () => (await snowNow(page)).flakes.length).toBeGreaterThan(150);
  await page.mouse.move(960, 500);
  return views;
}

function expectSpread(flakes) {
  const parts = Array(8).fill(0);
  for (const { x, y } of visible(flakes)) parts[Math.floor(x / screen.width * 4) + 4 * Math.floor(y / screen.height * 2)]++;
  expect(visible(flakes).length).toBeGreaterThan(150);
  expect(visible(flakes).length).toBeLessThan(260);
  expect(Math.min(...parts), String(parts)).toBeGreaterThan(7);
}

test('la neige suit le tableau quand on le déplace, et le couvre encore après un long trajet', async ({ page }) => {
  const views = await snowyBoard(page);
  const start = await snowNow(page);
  expectSpread(start.flakes);
  expect(new Set(start.flakes.map(({ shape }) => shape)).size).toBeGreaterThanOrEqual(5);
  expect(new Set(start.flakes.map(({ step }) => step)).size).toBeGreaterThanOrEqual(5);

  // Au repos : une chute lente.
  await page.waitForTimeout(1000);
  const rest = await snowNow(page);
  const drift = (from, to, axis) => middle(to.flakes.map((flake, index) => flake[axis] - from.flakes[index][axis]));
  const fall = drift(start, rest, 'y') / (rest.at - start.at);
  expect(fall * 1000).toBeGreaterThan(20);
  expect(fall * 1000).toBeLessThan(45);

  // Le tableau monte de 300 px et part à gauche de 200 : la neige aussi, à sa chute près.
  const from = views.at(-1);
  await page.mouse.wheel(200, 300);
  await expect.poll(() => views.at(-1)).toMatchObject({ x: from.x + 200, y: from.y + 300 });
  const moved = await snowNow(page);
  expect(moved.flakes).toHaveLength(rest.flakes.length);
  expect(Math.abs(drift(rest, moved, 'x') + 200)).toBeLessThan(6);
  expect(Math.abs(drift(rest, moved, 'y') + 300 - fall * (moved.at - rest.at))).toBeLessThan(10);

  for (let turn = 0; turn < 12; turn++) await page.mouse.wheel(1700, -1300);
  await expect.poll(() => views.at(-1).x).toBeGreaterThan(from.x + 20_000);
  expectSpread((await snowNow(page)).flakes);
});

test('la neige garde sa place dans le tableau quand on zoome, sans géant ni vide', async ({ page }) => {
  const views = await snowyBoard(page);
  const zoomBy = async (label, times) => {
    for (let time = 0; time < times; time++) await page.getByRole('button', { name: label, exact: true }).click();
    await page.waitForTimeout(400);
  };
  const before = await snowNow(page);
  await zoomBy('Augmenter le zoom', 1);
  const after = await snowNow(page);
  const { zoom } = views.at(-1);
  expect(zoom).toBeGreaterThan(1);
  // Le milieu de l’écran ne bouge pas : chaque flocon gardé s’en écarte dans le rapport du zoom.
  const stretched = (value, half) => half + (value - half) * zoom;
  const inPlace = after.flakes.filter(({ x, y, shape, step }, index) => {
    const old = before.flakes[index];
    const fallen = y - stretched(old.y, screen.height / 2);
    return shape === old.shape && step === old.step && Math.abs(x - stretched(old.x, screen.width / 2)) < 40 && fallen > -20 && fallen < 150;
  });
  expect(inPlace.length).toBeGreaterThan(before.flakes.length / zoom ** 2 * .8);

  for (const [label, times] of [['Augmenter le zoom', 9], ['Réduire le zoom', 20]]) {
    await zoomBy(label, times);
    await page.waitForTimeout(600);
    const { flakes } = await snowNow(page);
    expectSpread(flakes);
    expect(Math.max(...flakes.map(({ size }) => size))).toBeLessThan(40);
    expect(Math.min(...flakes.map(({ size }) => size))).toBeGreaterThan(3);
  }
});

test('la neige bouge dans la même image que les objets, peinte une seule fois, sous la barre de l’objet choisi', async ({ page }) => {
  await snowyBoard(page, [{ id: crypto.randomUUID(), type: 'sticky', text: '', x: -200, y: -200, w: 400, h: 400, color: '#ff4f9a' }]);
  const watched = page.evaluate(() => new Promise(resolve => {
    const board = document.querySelector('[data-testid="board-canvas"]'), snow = document.querySelector('.snow');
    const images = [];
    let paints = 0, turns = 0;
    const { clearRect } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas === snow) paints++;
      return Reflect.apply(clearRect, this, args);
    };
    /** Bord gauche de l’objet, lu dans les pixels du tableau. */
    const edge = () => {
      const ratio = board.width / board.clientWidth;
      const { data } = board.getContext('2d').getImageData(0, Math.floor(board.height / 2), board.width, 1);
      for (let at = 0; at < data.length; at += 4) if (data[at] > 230 && data[at + 1] < 140) return at / 4 / ratio;
      return NaN;
    };
    const { port1, port2 } = new MessageChannel();
    // Le message arrive une fois tous les dessins de l’image finis.
    port1.onmessage = () => {
      images.push({ paints, turns, edge: edge(), flakes: window.snowSeen.flakes.map(({ x }) => x) });
      paints = turns = 0;
    };
    const turn = () => {
      turns++;
      port2.postMessage(0);
      if (window.snowWatched) resolve(images);
      else requestAnimationFrame(turn);
    };
    requestAnimationFrame(turn);
  }));
  for (let move = 0; move < 40; move++) {
    await page.mouse.wheel(move % 20 < 10 ? 23 : -23, 0);
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => { window.snowWatched = true; });
  const measured = await watched;
  const steps = measured.slice(2).map((image, index) => {
    const last = measured[index + 1];
    return { extra: image.paints > image.turns, board: image.edge - last.edge, snow: middle(image.flakes.map((x, at) => x - last.flakes[at])) };
  });
  expect(steps.filter(({ board }) => Math.abs(board) > 5).length).toBeGreaterThan(10);
  for (const step of steps) expect(Math.abs(step.board - step.snow), JSON.stringify(step)).toBeLessThan(2.5);
  // Deux peintures dans une même image doivent rester l’exception.
  expect(steps.filter(({ extra }) => extra).length).toBeLessThan(steps.length * .15);

  // Autant d’allers que de retours : l’objet est de nouveau au milieu.
  await page.mouse.click(960, 455);
  const bar = page.locator('.canevif-canvas__selection-toolbar button').first();
  await expect(bar).toBeVisible();
  await page.addStyleTag({ content: '.snow { pointer-events: auto !important; }' });
  const { x, y, width, height } = await bar.boundingBox();
  expect(await page.evaluate(([left, top]) => Boolean(document.elementFromPoint(left, top).closest('.canevif-canvas__selection-toolbar')), [x + width / 2, y + height / 2])).toBe(true);
});

test('éteinte ou sans animations, la neige ne dessine plus rien ; elle ne s’imprime pas', async ({ page }) => {
  await snowyBoard(page);
  const snow = page.getByTestId('snow');
  const frames = () => page.evaluate(() => window.snowSeen.frames);
  const stopped = async () => {
    const before = await frames();
    await page.mouse.wheel(60, 60);
    await page.waitForTimeout(500);
    expect(await frames()).toBe(before);
  };
  await page.emulateMedia({ media: 'print' });
  await expect(snow).toBeHidden();
  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  await expect(snow).toBeHidden();
  await stopped();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(snow).toBeVisible();
  const paused = await frames();
  await expect.poll(frames).toBeGreaterThan(paused + 5);
  await (await snowLine(page)).click();
  await page.keyboard.press('Escape');
  await expect(snow).toHaveCount(0);
  await stopped();
});

/** Opacité de la neige, de 0 à 255, le long d’une ligne de l’écran ; la part de points presque blancs dit s’il y a une couche. Des flocons passent devant : plus de la moitié suffit. */
const coveredAt = (page, left, top, width) => page.getByTestId('snow').evaluate((canvas, [left, top, width]) => {
  const ratio = canvas.width / canvas.clientWidth;
  const { data } = canvas.getContext('2d').getImageData(left * ratio, Math.round(top * ratio), width * ratio, 1);
  let covered = 0;
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 230 && data[at] > 240) covered++;
  return covered / (data.length / 4);
}, [left, top, width]);

test('la neige se pose sur un post-it, tombe quand on le prend et ne change rien au tableau', async ({ page }) => {
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => { sent.push(JSON.parse(String(payload)).type); }));
  const note = (text, x) => ({ id: crypto.randomUUID(), type: 'sticky', text, x, y: -100, w: 240, h: 240, color: '#fff1a5' });
  await snowyBoard(page, [note('Gauche', -400), note('Droite', 100)]);
  const boardId = new URL(page.url()).searchParams.get('board');
  const saved = async () => { const { objects, revision } = await (await page.request.get(`/api/boards/${boardId}`)).json(); return { objects, revision }; };
  const before = await saved();
  // Bord haut des post-it à 355 px ; la couche se lit deux pixels plus haut.
  const left = () => coveredAt(page, 600, 353, 160), right = () => coveredAt(page, 1100, 353, 160);
  expect(await left()).toBeLessThan(.2);
  await expect.poll(async () => Math.min(await left(), await right()), { timeout: 30_000 }).toBeGreaterThan(.5);
  // Elle suit le tableau.
  await page.mouse.wheel(40, 80);
  await expect.poll(() => coveredAt(page, 560, 273, 160)).toBeGreaterThan(.5);
  await page.mouse.wheel(-40, -80);
  await expect.poll(left).toBeGreaterThan(.5);
  expect(await saved()).toEqual(before);
  expect(sent.filter(type => /^op/u.test(type))).toEqual([]);

  // Glissé au-dessus de l’autre, le post-it perd sa neige puis fait tomber celle qu’il couvre.
  await page.mouse.move(680, 480);
  await page.mouse.down();
  await expect.poll(left).toBeLessThan(.2);
  expect(await right()).toBeGreaterThan(.5);
  await page.mouse.move(1180, 330, { steps: 12 });
  await expect.poll(right).toBeLessThan(.2);
  await page.mouse.up();
});

test('la neige ne se charge qu’allumée, n’entre pas dans un export et s’arrête avec les images du navigateur', async ({ page }) => {
  await page.addInitScript(() => {
    // Onglet caché : le navigateur garde les images demandées et ne les joue qu’au retour.
    const native = window.requestAnimationFrame.bind(window);
    const waiting = [];
    const cancel = window.cancelAnimationFrame.bind(window);
    const due = window.framesDue = new Set();
    const play = callback => {
      const id = native(time => { due.delete(id); callback(time); });
      due.add(id);
      return id;
    };
    window.cancelAnimationFrame = id => { due.delete(id); cancel(id); };
    window.requestAnimationFrame = callback => window.tabHidden ? -waiting.push(callback) : play(callback);
    window.showTab = () => { window.tabHidden = false; waiting.splice(0).forEach(play); };
  });
  const loaded = [];
  page.on('request', request => { if (/\/Snow-[^/]+\.js$/u.test(request.url())) loaded.push(request.url()); });
  let early;
  page.on('websocket', () => { early ??= loaded.length; });
  await snowyBoard(page, [{ id: crypto.randomUUID(), type: 'sticky', text: 'Exporté', x: -100, y: -100, w: 240, h: 240, color: '#fff1a5' }]);
  await expect.poll(() => coveredAt(page, 900, 353, 160), { timeout: 30_000 }).toBeGreaterThan(.5);
  expect([early, loaded.length]).toEqual([0, 1]);
  const picture = async () => {
    const dialog = await openExport(page, 'Exporter en PNG');
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Exporter en PNG', exact: true }).click()]);
    const bytes = await readFile(await file.path());
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return bytes;
  };
  const snowing = await picture();
  const frames = () => page.evaluate(() => window.snowSeen.frames);
  await page.evaluate(() => { window.tabHidden = true; });
  // Les images déjà demandées se jouent encore, plus ou moins vite selon la machine.
  await expect.poll(() => page.evaluate(() => window.framesDue.size)).toBe(0);
  const hidden = await frames();
  await page.waitForTimeout(500);
  expect(await frames()).toBe(hidden);
  await page.evaluate(() => window.showTab());
  await expect.poll(frames).toBeGreaterThan(hidden + 5);

  await (await snowLine(page)).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('snow')).toHaveCount(0);
  expect((await picture()).equals(snowing)).toBe(true);
});

test('une neige qui n’a pas pu se charger arrive au retour du réseau, sans recharger la page', async ({ browser }) => {
  // Le travailleur de service irait chercher le fichier lui-même, hors de portée de l’essai.
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', viewport: screen, locale: 'fr-FR' });
  const page = await context.newPage();
  let refused = 0;
  let down = true;
  await page.route(/\/Snow-[^/]+\.js/u, route => { if (!down) return route.continue(); refused++; return route.abort('failed'); });
  await registerByApi(page, 'Lou Flocon');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Neige en retard', objects: [] } });
  await openAtStartView(page, (await imported.json()).board.id);
  await (await snowLine(page)).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(page.getByTestId('snow')).toHaveCount(0);
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('snow')).toBeVisible();
  await context.close();
});

test('le réseau revient pendant que la neige échoue encore à se charger : elle se redemande aussitôt', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', viewport: screen, locale: 'fr-FR' });
  const page = await context.newPage();
  let fail;
  const held = new Promise(resolve => { fail = resolve; });
  let asked = 0;
  await page.route(/\/Snow-[^/]+\.js/u, async route => { if (asked++) return route.continue(); await held; return route.abort('failed'); });
  await registerByApi(page, 'Lou Retour');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Neige au vol', objects: [] } });
  await openAtStartView(page, (await imported.json()).board.id);
  await (await snowLine(page)).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => asked).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  fail();
  await expect(page.getByTestId('snow')).toBeVisible();
  await context.close();
});

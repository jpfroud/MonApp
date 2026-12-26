import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, facilitateByApi, grantByApi, register, registerByApi, share } from './support.mjs';
import { announcedKeys, shortcutsPanel } from './shortcuts-support.mjs';

function pointRange(points) {
  return {
    count: points.length,
    x: [Math.min(...points.map(point => point.x)), Math.max(...points.map(point => point.x))],
    y: [Math.min(...points.map(point => point.y)), Math.max(...points.map(point => point.y))],
  };
}

function traceLaser(view, path, event, record) {
  view.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path) return;
    socket.on(event, ({ payload }) => {
      const text = payload.toString();
      if (!text.startsWith('{"type":"laser')) return;
      let message;
      try { message = JSON.parse(text); } catch { return; }
      if (message.type === 'laser') {
        const batches = Array.isArray(message.trails) ? message.trails.map(trail => trail.points) : [message.points];
        record({ type: 'laser', batches: batches.filter(points => Array.isArray(points) && points.length).map(pointRange) });
      } else if (message.type === 'laser-clear') {
        record({ type: 'laser-clear', count: message.ids?.length ?? null });
      }
    });
  });
}

test('the presenter points on the shared canvas and the reader sees only temporary ink', async ({ page, browser, baseURL }, testInfo) => {
  const viewport = { width: 1280, height: 760 };
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const diagnostic = { viewport, stages: { sender: null, reader: null }, probe: null, overlay: null, phases: [], frames: [], samples: [] };
  let phase = 'setup';
  function mark(next) {
    phase = next;
    diagnostic.phases.push({ phase, atMs: elapsed() });
  }
  function recordFrame(direction, message) {
    if (diagnostic.frames.length < 192) diagnostic.frames.push({ direction, phase, atMs: elapsed(), ...message });
  }
  const receiverContext = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const receiver = await receiverContext.newPage();
    const email = await register(receiver, 'Luc Martin');
    await register(page, 'Inès Dubois');
    const data = await page.request.post('/api/boards/import', { data: {
      name: 'Revue du projet', objects: [{ id: randomUUID(), type: 'frame', x: 0, y: 0, w: 520, h: 330, text: 'Décisions' }],
    } });
    expect(data.status()).toBe(201);
    const { board } = await data.json();
    const url = `/?board=${board.id}`;
    const livePath = `/api/boards/${board.id}/live`;
    traceLaser(page, livePath, 'framesent', message => recordFrame('sender-out', message));
    traceLaser(receiver, livePath, 'framereceived', message => recordFrame('reader-in', message));
    await page.goto(url);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await receiver.goto(url);
    await expect(receiver.locator('#connection-status')).toContainText('En direct');
    const snapshot = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).revision;
    const revision = await snapshot();

    for (const view of [page, receiver]) {
      await view.getByRole('button', { name: 'Présenter', exact: true }).click();
      await expect(view.getByRole('region', { name: 'Commandes de présentation' })).toBeVisible();
    }
    const pointer = page.getByRole('button', { name: 'Pointeur laser', exact: true });
    await expect(receiver.getByRole('button', { name: 'Pointeur laser', exact: true })).toHaveCount(0);
    await pointer.click();
    await expect(pointer).toHaveAttribute('aria-pressed', 'true');
    const stage = await page.getByTestId('board-canvas').boundingBox();
    expect(stage).toBeTruthy();
    const localX = Math.round(stage.width * .5);
    const localY = Math.round(stage.height * .39);
    const y = stage.y + localY;
    diagnostic.stages.sender = stage;
    diagnostic.probe = { x: localX, y: localY, strokeFrom: stage.x + localX - 90, strokeTo: stage.x + localX + 90, strokeY: y };
    const overlays = receiver.locator('canvas.canevif-canvas__surface[aria-hidden="true"]');
    const painted = async () => {
      const atMs = elapsed();
      const sample = await overlays.evaluate((canvas, { x, y, captureStage }) => {
        // Le calque ne couvre que ce qu’il montre, et disparaît quand il est vide : les places se comptent depuis tout le tableau.
        const { clientWidth, clientHeight } = canvas.parentElement;
        const main = canvas.parentElement.querySelector('[data-testid="board-canvas"]');
        const ratio = main.width / main.clientWidth;
        const [pixelWidth, pixelHeight] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)];
        const context = canvas.getContext('2d');
        const centerX = Math.round(x * ratio);
        const centerY = Math.round(y * ratio);
        const left = Math.max(0, centerX - Math.ceil(140 * ratio));
        const top = Math.max(0, centerY - Math.ceil(24 * ratio));
        const width = Math.min(pixelWidth - left, centerX + Math.ceil(140 * ratio) + 1 - left);
        const height = Math.min(pixelHeight - top, centerY + Math.ceil(24 * ratio) + 1 - top);
        const { data } = canvas.hidden ? new ImageData(width, height)
          : context.getImageData(left - Math.round(canvas.offsetLeft * ratio), top - Math.round(canvas.offsetTop * ratio), width, height);
        let center = false;
        let count = 0;
        let minX = width, minY = height, maxX = 0, maxY = 0;
        for (let row = 0; row < height; row++) {
          for (let column = 0; column < width; column++) {
            if (data[(row * width + column) * 4 + 3] <= 20) continue;
            count++;
            minX = Math.min(minX, column);
            minY = Math.min(minY, row);
            maxX = Math.max(maxX, column);
            maxY = Math.max(maxY, row);
            if (Math.abs(left + column - centerX) <= 3 && Math.abs(top + row - centerY) <= 3) center = true;
          }
        }
        return {
          center,
          ink: count ? { count, bounds: [left + minX, top + minY, left + maxX, top + maxY] } : null,
          stripe: [left, top, width, height],
          overlay: { pixelWidth: canvas.width, pixelHeight: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight, ratio },
          readerStage: captureStage ? canvas.parentElement?.querySelector('[data-testid="board-canvas"]')?.getBoundingClientRect().toJSON() : null,
        };
      }, { x: localX, y: localY, captureStage: diagnostic.stages.reader === null });
      const { overlay, readerStage, ...observation } = sample;
      diagnostic.overlay = overlay;
      if (readerStage) diagnostic.stages.reader = readerStage;
      if (diagnostic.samples.length < 256) diagnostic.samples.push({ phase, atMs, endMs: elapsed(), ...observation });
      return sample.center;
    };
    expect(await painted()).toBeFalsy();
    const point = async () => {
      await page.mouse.move(stage.x + localX - 90, y);
      await page.mouse.down();
      await page.mouse.move(stage.x + localX + 90, y, { steps: 10 });
      await page.mouse.up();
    };
    const observeInk = () => expect.poll(painted, { intervals: [30, 60, 100] }).toBe(true);
    mark('first-stroke');
    await Promise.all([observeInk(), point()]);
    mark('first-expiry');
    await expect.poll(painted).toBe(false);
    mark('second-stroke');
    await Promise.all([observeInk(), point()]);
    mark('explicit-clear');
    await pointer.click();
    await expect(pointer).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(painted).toBe(false);
    mark('keyboard-hover');
    await page.getByRole('region', { name: 'Commandes de présentation' }).focus();
    await page.mouse.move(stage.x + localX - 90, y);
    await page.keyboard.down('h');
    await expect(pointer).toHaveAttribute('aria-pressed', 'true');
    await Promise.all([observeInk(), page.mouse.move(stage.x + localX + 90, y, { steps: 12 })]);
    mark('keyboard-clear');
    await page.keyboard.up('h');
    await expect(pointer).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(painted).toBe(false);
    await page.keyboard.down('h');
    await expect(pointer).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.keyboard.up('h');
    await expect(pointer).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('board-canvas')).toHaveCSS('cursor', 'grab');
    expect(await snapshot()).toBe(revision);
  } finally {
    try {
      await testInfo.attach('laser-diagnostics', { body: JSON.stringify(diagnostic), contentType: 'application/json' });
    } finally { await receiverContext.close(); }
  }
});

test('holding H temporarily replaces the current tool and cancels without changing the board', async ({ page }) => {
  await registerByApi(page, 'Anne Pointeur');
  const id = await createBoardByApi(page, 'Laser et raccourcis');
  const sent = [];
  traceLaser(page, `/api/boards/${id}/live`, 'framesent', message => sent.push(message.type));
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const help = page.getByRole('button', { name: 'Aide', exact: true });
  await help.click();
  await page.getByRole('menu', { name: 'Aide', exact: true }).getByRole('menuitem', { name: 'Raccourcis clavier', exact: true }).click();
  await expect(await announcedKeys(page, 'Pointer au laser')).toHaveText('Maintenir H et survoler');
  await canvas.press('?');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await canvas.press('h');
  await expect(canvas).toHaveCSS('cursor', 'grab');
  await canvas.press('Alt+KeyM');
  await expect(canvas).toHaveCSS('cursor', 'default');
  await canvas.press('t');
  await expect(canvas).toHaveCSS('cursor', 'text');
  await canvas.focus();
  await expect(canvas).toBeFocused();
  await canvas.dispatchEvent('keydown', { key: 'h', code: 'KeyH', isComposing: true });
  await canvas.dispatchEvent('keyup', { key: 'h', code: 'KeyH', isComposing: true });
  await expect(canvas).toHaveCSS('cursor', 'text');
  const box = await canvas.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  expect(sent).toEqual([]);
  await page.keyboard.down('h');
  await page.mouse.down();
  await page.mouse.move(x + 85, y);
  await expect(canvas).toHaveCSS('cursor', 'crosshair');
  await expect.poll(() => sent).toEqual(['laser', 'laser']);
  await page.keyboard.up('h');
  await page.mouse.up();
  await expect(canvas).toHaveCSS('cursor', 'text');
  await expect.poll(() => sent.at(-1)).toBe('laser-clear');

  for (const interrupt of [
    () => page.keyboard.press('Escape'),
    () => help.focus(),
    () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))),
    () => canvas.dispatchEvent('pointercancel'),
  ]) {
    await canvas.focus();
    await page.keyboard.down('h');
    await expect(canvas).toHaveCSS('cursor', 'crosshair');
    await interrupt();
    await expect(canvas).toHaveCSS('cursor', 'text');
    await page.keyboard.down('h');
    await page.keyboard.up('h');
    await expect(canvas).toHaveCSS('cursor', 'text');
  }
  await canvas.focus();
  await page.keyboard.down('h');
  await help.focus();
  await page.keyboard.up('h');
  await expect(canvas).toHaveCSS('cursor', 'text');
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).revision).toBe(0);
});

for (const held of [false, true]) {
  test(`H ${held ? 'maintenu active le laser' : 'bref active la main'} pendant le maintien de C`, async ({ page }) => {
    await registerByApi(page, 'Anne Pointeur');
    const id = await createBoardByApi(page, 'Connecteur et pointeur');
    const sent = [];
    traceLaser(page, `/api/boards/${id}/live`, 'framesent', message => sent.push(message.type));
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const connector = page.getByRole('button', { name: 'Formes et connecteurs', exact: true });
    await canvas.focus();
    await canvas.hover();
    await page.keyboard.down('c');
    await expect(connector).toHaveAttribute('aria-pressed', 'true');
    if (held) {
      await page.keyboard.down('h');
      await expect(connector).toBeVisible();
      await expect(connector).not.toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => sent.at(-1)).toBe('laser');
      await page.keyboard.up('c');
      await expect(canvas).toHaveCSS('cursor', 'crosshair');
      await page.keyboard.up('h');
      await expect.poll(() => sent.at(-1)).toBe('laser-clear');
      await expect(canvas).toHaveCSS('cursor', 'default');
    } else {
      await page.keyboard.press('h');
      await page.keyboard.up('c');
      await expect(canvas).toHaveCSS('cursor', 'grab');
      expect(sent).toEqual([]);
    }
    expect((await (await page.request.get(`/api/boards/${id}`)).json()).revision).toBe(0);
  });
}

test('a double click containing a temporary laser click cannot create or edit a note', async ({ page }) => {
  await registerByApi(page, 'Anne Double clic');
  const id = await createBoardByApi(page, 'Laser et double clic');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const editor = page.getByTestId('canvas-text-editor');
  const box = await canvas.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const laserClick = async clickCount => {
    await page.keyboard.down('h');
    await page.mouse.down({ clickCount });
    await page.keyboard.up('h');
    await page.mouse.up({ clickCount });
  };
  await page.mouse.click(x, y);
  await laserClick(2);
  await expect(editor).toHaveCount(0);
  await page.mouse.dblclick(x, y);
  await expect(editor).toBeFocused();
  await editor.fill('Note intacte');
  await editor.press('Control+Enter');
  await expect(editor).toHaveCount(0);
  await canvas.focus();
  await page.mouse.move(x + 25, y + 25);
  await laserClick(1);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(editor).toHaveCount(0);
  await page.mouse.dblclick(x + 25, y + 25);
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Note intacte');
});

test('a touch stroke under H shares movement and ignores a second contact', async ({ page }) => {
  await registerByApi(page, 'Anne Tactile');
  const id = await createBoardByApi(page, 'Laser et toucher');
  const sent = [];
  traceLaser(page, `/api/boards/${id}/live`, 'framesent', message => sent.push(message));
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.focus();
  const box = await canvas.boundingBox();
  const touch = (type, pointerId, dx) => canvas.dispatchEvent(type, {
    pointerType: 'touch', pointerId, isPrimary: pointerId === 7, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    clientX: box.x + box.width / 2 + dx, clientY: box.y + box.height / 2,
  });
  await page.keyboard.down('h');
  await touch('pointerdown', 7, 0);
  await touch('pointermove', 7, 75);
  await expect.poll(() => sent.at(-1)?.batches?.[0]?.count).toBeGreaterThan(1);
  await touch('pointerdown', 8, 200);
  await touch('pointermove', 8, 220);
  await touch('pointerup', 8, 220);
  await touch('pointerout', 8, 220);
  await touch('pointerup', 7, 90);
  await touch('pointerout', 7, 90);
  await page.keyboard.up('h');
  await expect.poll(() => sent.at(-1)?.type).toBe('laser-clear');
  expect(sent.filter(message => message.type === 'laser-clear')).toHaveLength(1);
  const xs = sent.flatMap(message => message.batches ?? []).flatMap(batch => batch.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(90);
  await expect(canvas).toHaveCSS('cursor', 'default');
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).revision).toBe(0);
});

test('a facilitator loses the temporary laser when access is reduced to reading', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Sacha Tableau'), registerByApi(editor, 'Lou Laser')]);
    const id = await createBoardByApi(page, 'Laser et droits');
    await grantByApi(page, id, email, 'editor');
    await facilitateByApi(page, id, editor);
    const sent = [];
    traceLaser(editor, `/api/boards/${id}/live`, 'framesent', message => sent.push(message.type));
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const canvas = editor.getByTestId('board-canvas');
    await canvas.focus();
    await canvas.hover();
    await editor.keyboard.down('h');
    await expect.poll(() => sent).toContain('laser');
    await grantByApi(page, id, email, 'viewer');
    await expect(editor.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(canvas).toHaveCSS('cursor', 'default');
    await editor.keyboard.up('h');
    const count = sent.length;
    await canvas.focus();
    await editor.keyboard.down('h');
    await expect(canvas).toHaveCSS('cursor', 'grab');
    await canvas.hover({ position: { x: 200, y: 180 } });
    await editor.keyboard.up('h');
    await editor.getByRole('button', { name: 'Aide', exact: true }).click();
    await editor.getByRole('menu', { name: 'Aide', exact: true }).getByRole('menuitem', { name: 'Raccourcis clavier', exact: true }).click();
    await expect(await announcedKeys(editor, 'Passer de la flèche à la main, et retour')).toBeVisible();
    await expect(await announcedKeys(editor, 'Pointer au laser')).toHaveCount(0);
    expect(sent.slice(count)).not.toContain('laser');
    expect((await (await page.request.get(`/api/boards/${id}`)).json()).revision).toBe(0);
  } finally { await context.close(); }
});

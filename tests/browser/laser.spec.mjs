import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, share } from './support.mjs';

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
    const overlays = receiver.locator('canvas.monapp-canvas__surface[aria-hidden="true"]');
    const painted = async () => {
      const atMs = elapsed();
      const sample = await overlays.evaluate((canvas, { x, y, captureStage }) => {
        const ratio = canvas.width / canvas.clientWidth;
        const context = canvas.getContext('2d');
        const centerX = Math.round(x * ratio);
        const centerY = Math.round(y * ratio);
        const left = Math.max(0, centerX - Math.ceil(140 * ratio));
        const top = Math.max(0, centerY - Math.ceil(24 * ratio));
        const width = Math.min(canvas.width - left, centerX + Math.ceil(140 * ratio) + 1 - left);
        const height = Math.min(canvas.height - top, centerY + Math.ceil(24 * ratio) + 1 - top);
        const { data } = context.getImageData(left, top, width, height);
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
    expect(await snapshot()).toBe(revision);
  } finally {
    try {
      await testInfo.attach('laser-diagnostics', { body: JSON.stringify(diagnostic), contentType: 'application/json' });
    } finally { await receiverContext.close(); }
  }
});

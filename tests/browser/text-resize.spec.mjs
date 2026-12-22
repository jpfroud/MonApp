import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';
import { rotateShapePoint } from '../../server/shape-rotation.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const paint = page => page.evaluate(() => window.__textPaint);

async function watchText(page) {
  await page.addInitScript(() => {
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.dataset.testid === 'board-canvas' && (text.startsWith('Atelier') || text === 'A')) {
        const { a, b, c, d, e, f } = this.getTransform();
        const ratio = this.canvas.getBoundingClientRect().width / this.canvas.width;
        const size = Number(this.font.match(/([\d.]+)px/)?.[1]);
        window.__textPaint = { a, b, c, d, e, f, ratio, size };
      } else if (this.canvas.dataset.testid === 'board-canvas' && text === 'B' && window.__textPaint) {
        window.__textPaint.secondLine = true;
      }
      return fillText.call(this, text, ...args);
    };
  });
}

async function project(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  const { a, b, c, d, e, f, ratio } = await paint(page);
  return (x, y) => [box.x + (a * x + c * y + e) * ratio, box.y + (b * x + d * y + f) * ratio];
}

async function setup(page, { title = false, multiline = false } = {}) {
  await registerByApi(page, 'Anne Poignées');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const object = { id: randomUUID(), type: 'text', text: multiline ? 'A\nB' : 'Atelier A', x: -120, y: -50, w: 240, h: multiline ? (title ? 86 : 67) : 100,
    ...(title && { fontWeight: 'bold', fontSize: 30 }) };
  const textFormats = [{ objectId: object.id, format: { version: 1, label: { basis: object.text,
    runs: [{ start: 0, end: multiline ? 1 : 7, family: 'mono', underline: true }] } } }];
  const headers = { 'X-MonApp-Account': user.id };
  const response = await page.request.post('/api/boards/import', { headers,
    data: { name: 'Poignées du texte', format: 'canevif-board', version: 2, scene: { objects: [object], textFormats } } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = `/api/boards/${board.id}`;
  const archive = async () => (await page.request.get(`${path}/native-archive`, {
    headers: { ...headers, 'X-MonApp-Native-Archive-Version': '2' },
  })).json();
  const url = `/?board=${board.id}#object=${object.id}`;
  await watchText(page);
  await page.goto(url);
  const surface = page.getByTestId('board-canvas');
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  await expect.poll(async () => (await paint(page))?.size).toBe(title ? 30 : 23);
  return { object, textFormats, archive, url, surface, board };
}

test('paragraph sides keep the font and a corner scales the rich preview with exact undo and redo', async ({ page }) => {
  const { object, textFormats, archive, surface } = await setup(page);
  const before = await archive();
  const screen = await project(page);
  await page.mouse.click(...screen(120, 0));
  await surface.evaluate(canvas => canvas.addEventListener('pointerdown', event => {
    canvas.dataset.dragPointer = String(event.pointerId);
  }, { once: true }));
  await page.mouse.move(...screen(120, 50));
  await page.mouse.down();
  try {
    await page.mouse.move(...screen(180, 75), { steps: 4 });
    await expect.poll(async () => (await paint(page)).size).toBeCloseTo(28.75, 0);
    await surface.evaluate(canvas => canvas.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true, pointerId: Number(canvas.dataset.dragPointer), pointerType: 'mouse',
    })));
  } finally { await page.mouse.up(); }
  await expect.poll(async () => (await paint(page)).size).toBe(23);
  expect((await archive()).revision).toBe(before.revision);

  await page.mouse.move(...screen(-120, 0));
  await expect(surface).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(-170, 20), { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await archive()).revision).toBe(before.revision + 1);
  const wider = (await archive()).objects[0];
  expect(wider.w).toBeCloseTo(290, 0);
  expect(wider.x + wider.w).toBe(120);
  // Tirer un côté remet le texte à la hauteur de sa ligne.
  expect(wider.h).toBe(36);
  expect(wider.y).toBe(object.y);
  expect(wider.fontSize).toBeUndefined();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [object], textFormats, revision: before.revision + 2 });
  await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();
  const properties = await showObjectProperties(page, 'Disposition et position');
  await expect(properties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue(String(object.w));

  await page.mouse.move(...screen(120, 50));
  await expect(surface).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(240, 100), { steps: 5 });
  await expect.poll(async () => (await paint(page)).size).toBeCloseTo(34.5, 0);
  expect((await archive()).revision).toBe(before.revision + 2);
  const preview = (await paint(page)).size;
  await page.mouse.up();
  await expect.poll(async () => (await archive()).revision).toBe(before.revision + 3);
  const changed = await archive();
  const larger = changed.objects[0];
  expect(larger.fontSize).toBeCloseTo(preview, 2);
  expect(larger.w / object.w).toBeCloseTo(larger.fontSize / 23, 6);
  expect(larger.h / object.h).toBeCloseTo(larger.fontSize / 23, 6);
  expect(larger).toMatchObject({ x: object.x, y: object.y, text: object.text });
  expect(changed.textFormats).toEqual(textFormats);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [object], textFormats, revision: before.revision + 4 });
  await expect.poll(async () => (await paint(page)).size).toBe(23);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [larger], textFormats, revision: before.revision + 5 });
});

test('rotated heading keeps the corner its text starts from, cancels and stops on loss of edit access', async ({ page, browser, baseURL }) => {
  const { object, textFormats, archive, surface, board, url } = await setup(page, { title: true });
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Rotation du texte');
  const angle = page.getByRole('dialog', { name: 'Rotation du texte' }).getByLabel('Angle en degrés');
  await angle.fill('60');
  await angle.press('Enter');
  await expect.poll(async () => (await paint(page)).b).toBeGreaterThan(0.35);
  const rotated = { ...object, rotation: 60, rotationActive: true };
  await expect.poll(archive).toMatchObject({ objects: [rotated], textFormats });
  const screen = await project(page);
  await page.mouse.move(...screen(120, 0));
  await expect(surface).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(170, 10), { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await archive()).objects[0].w).toBeGreaterThan(285);
  const wider = (await archive()).objects[0];
  expect(wider).toMatchObject({ rotation: 60, h: 45, fontSize: 30, fontWeight: 'bold' });
  // La hauteur suit le texte : le coin d’où il part reste fixe, plutôt que le milieu du bord opposé.
  const corner = o => rotateShapePoint(o, { x: o.x, y: o.y });
  expect(corner(wider).x).toBeCloseTo(corner(rotated).x, 5);
  expect(corner(wider).y).toBeCloseTo(corner(rotated).y, 5);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [rotated], textFormats });

  await expect.poll(async () => (await project(page))(120, 50)[0]).toBeCloseTo(screen(120, 50)[0], 0);
  await page.mouse.move(...screen(120, 50));
  await expect(surface).toHaveCSS('cursor', 'ns-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(60, 25), { steps: 4 });
  await expect.poll(async () => (await paint(page)).size).toBeCloseTo(22.5, 0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(async () => (await paint(page)).size).toBe(30);
  const before = await archive();
  expect(before.objects).toEqual([rotated]);

  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const email = await registerByApi(editor, 'Jo Édition');
    await grantByApi(page, board.id, email, 'editor');
    await watchText(editor);
    await editor.goto(url);
    await expect(editor.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
    const toScreen = await project(editor);
    const target = editor.getByTestId('board-canvas');
    await editor.mouse.move(...toScreen(120, 50));
    await expect(target).toHaveCSS('cursor', 'ns-resize');
    await editor.mouse.down();
    await editor.mouse.move(...toScreen(60, 25), { steps: 4 });
    await expect.poll(async () => (await paint(editor)).size).toBeCloseTo(22.5, 0);
    await grantByApi(page, board.id, email, 'viewer');
    await expect.poll(async () => (await paint(editor)).size).toBe(30);
    await editor.mouse.up();
    await editor.mouse.move(...toScreen(120, 50));
    await expect(target).not.toHaveCSS('cursor', 'ns-resize');
    expect((await archive()).revision).toBe(before.revision);
  } finally { await context.close(); }
});

test('a concurrent resize cancels an active drag and retires an obsolete undo without a write', async ({ page, browser, baseURL }) => {
  const { board, archive, url, surface, textFormats } = await setup(page);
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const email = await registerByApi(peer, 'Luc Édition');
    await grantByApi(page, board.id, email, 'editor');
    await watchText(peer);
    await peer.goto(url);
    await expect(peer.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
    await expect.poll(async () => (await paint(peer))?.size).toBe(23);

    const screen = await project(page);
    await page.mouse.move(...screen(120, 50));
    await expect(surface).toHaveCSS('cursor', 'nwse-resize');
    await page.mouse.down();
    await page.mouse.move(...screen(180, 75), { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await paint(peer)).size).toBeCloseTo(28.75, 0);
    const larger = (await archive()).objects[0];
    const x = larger.x + larger.w, y = larger.y + larger.h;
    await page.mouse.move(...screen(x, y));
    await page.mouse.down();
    await page.mouse.move(...screen(x + 60, y + 25), { steps: 4 });
    await expect.poll(async () => (await paint(page)).size).toBeGreaterThan(33);

    const otherScreen = await project(peer);
    await peer.mouse.move(...otherScreen(x, y));
    await expect(peer.getByTestId('board-canvas')).toHaveCSS('cursor', 'nwse-resize');
    await peer.mouse.down();
    await peer.mouse.move(...otherScreen(x - 100, y - 40), { steps: 4 });
    await peer.mouse.up();
    await expect.poll(async () => (await paint(page)).size).toBeLessThan(21);
    await page.mouse.up();
    const latest = await archive();
    expect(latest.textFormats).toEqual(textFormats);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(page.getByText('Le texte a changé. La dernière version confirmée reste en place.')).toBeVisible();
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await expect(archive()).resolves.toMatchObject({ revision: latest.revision, objects: latest.objects, textFormats });
  } finally { await context.close(); }
});

test('a delayed receipt blocks the next text gesture until the server confirms the width', async ({ page }) => {
  const writes = [];
  let release;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    socket.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op' && message.op.kind === 'update') writes.push(message.op);
      server.send(wire);
    });
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (!release && writes.length && message.op?.id === writes[0].id) release = () => socket.send(wire);
      else socket.send(wire);
    });
  });
  const { surface, archive } = await setup(page);
  const screen = await project(page);
  await page.mouse.move(...screen(120, 0));
  await page.mouse.down();
  await page.mouse.move(...screen(180, 0), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => Boolean(release)).toBe(true);
  const toolbarSize = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
    .getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await expect(toolbarSize).toHaveValue('23');
  const properties = await showObjectProperties(page, 'Apparence et format du texte');
  const size = properties.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await size.fill('30');
  await size.blur();
  expect(await size.inputValue()).toBe('23');
  await expect(page.getByText('Attendez la confirmation avant de modifier la taille du texte.')).toBeVisible();
  expect((await archive()).objects[0].fontSize).toBeUndefined();
  await page.mouse.move(...screen(180, -14));
  await expect(surface).toHaveCSS('cursor', 'wait');
  await page.mouse.down();
  await page.mouse.move(...screen(240, 6), { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText('Attendez la confirmation avant de redimensionner ce texte.')).toBeVisible();
  expect((await paint(page)).size).toBe(23);
  expect(writes).toHaveLength(1);
  release();
  await page.mouse.move(...screen(180, -14));
  await expect(surface).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(240, 6), { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await archive()).objects[0].fontSize).toBeCloseTo(27.6, 0);
  expect(writes).toHaveLength(2);
  expect(writes[1].expectedFrameLayout.textResize.w).toBeCloseTo(300, 0);
});

const barSize = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
  .getByRole('spinbutton', { name: 'Taille du texte', exact: true });
for (const [way, size, ask] of [
  ['bar button', 24, page => button(page, 'Augmenter la taille du texte').click()],
  ['bar field', 30, async page => { await barSize(page).fill('30'); await barSize(page).press('Enter'); }],
]) {
  test(`a size asked from the ${way} during a delayed receipt waits for its turn and undoes separately`, async ({ page }) => {
    const writes = [];
    let release;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      socket.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'op' && message.op.kind === 'update') writes.push(message.op);
        server.send(wire);
      });
      server.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (!release && writes.length && message.op?.id === writes[0].id) release = () => socket.send(wire);
        else socket.send(wire);
      });
    });
    const { archive } = await setup(page);
    const screen = await project(page);
    await page.mouse.move(...screen(120, 0));
    await page.mouse.down();
    await page.mouse.move(...screen(180, 0), { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => Boolean(release)).toBe(true);
    const wider = (await archive()).objects[0];
    await ask(page);
    const sent = await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))).then(() => writes.length);
    expect(sent).toBe(1);
    release();
    await expect.poll(async () => (await archive()).objects[0].fontSize).toBe(size);
    expect(writes.filter(({ patch }) => patch.fontSize !== undefined).map(({ patch }) => patch.fontSize)).toEqual([size]);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await archive()).objects[0]).toEqual(wider);
  });
}

test('a size asked from the bar is dropped aloud when the earlier receipt never comes', async ({ page }) => {
  const writes = [];
  let release;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    socket.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op' && message.op.kind === 'update') writes.push(message.op);
      server.send(wire);
    });
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (!release && writes.length && message.op?.id === writes[0].id) release = () => socket.send(wire);
      else socket.send(wire);
    });
  });
  const { archive } = await setup(page);
  const screen = await project(page);
  await page.mouse.move(...screen(120, 0));
  await page.mouse.down();
  await page.mouse.move(...screen(180, 0), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => Boolean(release)).toBe(true);
  const dropped = page.getByText('Commande non appliquée : un texte ou un enregistrement précédent reste à terminer. Réessayez ensuite.', { exact: true });
  await page.clock.install();
  await button(page, 'Augmenter la taille du texte').click();
  await page.clock.runFor(7000);
  await expect(dropped).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(dropped).toBeVisible();
  release();
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await page.clock.runFor(1000);
  expect(writes).toHaveLength(1);
  expect((await archive()).objects[0].fontSize).toBeUndefined();
  // La commande suivante passe normalement.
  await button(page, 'Augmenter la taille du texte').click();
  await expect.poll(async () => (await archive()).objects[0].fontSize).toBe(24);
});

test('undoing a manual font size preserves the earlier width history and implicit size', async ({ page }) => {
  const receipts = new Set();
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.endsWith('/live')) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type === 'ack') receipts.add(message.revision);
      if (message.type === 'ops') message.operations.forEach(entry => receipts.add(entry.revision));
    });
  });
  const { object, archive, textFormats } = await setup(page);
  const before = await archive();
  const screen = await project(page);
  await page.mouse.move(...screen(120, 0));
  await page.mouse.down();
  await page.mouse.move(...screen(180, 0), { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await archive()).revision).toBe(before.revision + 1);
  const wider = (await archive()).objects[0];
  await expect.poll(() => receipts.has(before.revision + 1)).toBe(true);
  const properties = await showObjectProperties(page, 'Disposition et position');
  await expect(properties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue(String(Math.round(wider.w * 10) / 10));
  await showObjectProperties(page, 'Apparence et format du texte');
  const size = properties.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await size.fill('30');
  await size.blur();
  // La hauteur suit la nouvelle taille : deux écritures, reprises par un seul « Annuler ».
  await expect.poll(async () => (await archive()).revision).toBe(before.revision + 3);
  const [larger] = (await archive()).objects;
  expect(larger).toEqual({ ...wider, fontSize: 30, h: 45 });
  expect(larger.h).toBeGreaterThan(wider.h);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive()).revision).toBe(before.revision + 5);
  const prior = (await archive()).objects[0];
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [object], textFormats, revision: before.revision + 6 });
  expect(prior).toEqual(wider);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [wider], textFormats, revision: before.revision + 7 });
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(archive).toMatchObject({ objects: [larger], textFormats, revision: before.revision + 9 });
});

for (const title of [false, true]) test(`scaling a two-line rich ${title ? 'heading' : 'paragraph'} preserves both lines in preview, editor and SVG`, async ({ page }) => {
  const { surface, archive, textFormats, object } = await setup(page, { multiline: true, title });
  const originalSize = title ? 30 : 23;
  const screen = await project(page);
  expect((await paint(page)).secondLine).toBe(true);
  await page.mouse.move(...screen(120, object.y + object.h));
  await expect(surface).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(...screen(0, object.y + object.h / 2), { steps: 4 });
  await expect.poll(async () => (await paint(page)).size).toBeCloseTo(originalSize / 2, 0);
  expect((await paint(page)).secondLine).toBe(true);
  await page.mouse.up();
  await expect.poll(async () => (await archive()).objects[0].fontSize).toBeCloseTo(originalSize / 2, 0);
  const updated = await archive();
  expect(updated.textFormats).toEqual(textFormats);
  await page.reload();
  await expect.poll(async () => (await paint(page))?.secondLine).toBe(true);
  await surface.press('Enter');
  const input = page.getByTestId('canvas-text-editor');
  await expect(input).toHaveValue('A\nB');
  const layout = await input.evaluate(node => {
    const style = getComputedStyle(node);
    return { padding: parseFloat(style.paddingTop), lineHeight: parseFloat(style.lineHeight), height: parseFloat(style.height) };
  });
  expect(layout.padding).toBeCloseTo(updated.objects[0].fontSize * 2 / originalSize, 1);
  expect(layout.lineHeight * 2 + layout.padding * 2).toBeLessThanOrEqual(layout.height);
  await input.press('Escape');
  await button(page, 'Options du tableau').click();
  const exports = await showBoardOptionsGroup(page, 'Exporter');
  const [file] = await Promise.all([page.waitForEvent('download'), button(exports, 'Exporter en SVG').click()]);
  const svg = await readFile(await file.path(), 'utf8');
  expect(svg).toContain('>A</text>');
  expect(svg).toContain('>B</text>');
});

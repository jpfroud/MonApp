import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const viewer = page => page.getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screen = page => viewer(page).locator('.prototype-player__screen');
const firstFrame = () => ({ id: randomUUID(), type: 'frame', x: 0, y: 0, w: 360, h: 250, text: 'Départ' });
const firstControl = frame => ({ id: randomUUID(), type: 'rect', x: 54, y: 46, w: 180, h: 92,
  text: 'Choisir', prototypeControl: 'checkbox', frameParentId: frame.id, layer: 0 });

async function shareScenario(owner, reader, objects) {
  const [, email] = await Promise.all([registerByApi(owner, 'Éditeur recette'), registerByApi(reader, 'Lecteur recette')]);
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Rendu concurrent', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await grantByApi(owner, board.id, email, 'viewer');
  return board.id;
}

async function openOwnerPeer(view, origin, boardId) {
  const session = (await view.context().cookies(origin)).find(cookie => cookie.name === 'canevif_session');
  expect(Boolean(session)).toBe(true);
  const peer = connectBoard(origin, boardId, `canevif_session=${session.value}`);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    return {
      close: () => peer.close(),
      async write(body) {
        const op = { id: randomUUID(), ...body };
        peer.send({ type: 'op', op, draftScope });
        const result = await peer.next(event => event.op?.id === op.id || event.opId === op.id);
        expect(result).toMatchObject({ type: 'op' });
        return op.id;
      },
    };
  } catch (error) {
    await peer.close();
    throw error;
  }
}

function holdRasters(context, count) {
  return context.addInitScript(amount => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    const callbacks = [];
    let remaining = amount;
    window.prototypeRasters = {
      waiting: () => callbacks.length,
      release: () => callbacks.shift()?.(),
    };
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      if (type !== 'image/jpeg' || !remaining) return encode.call(this, callback, type, quality);
      remaining--;
      encode.call(this, blob => callbacks.push(() => callback(blob)), type, quality);
    };
  }, count);
}

test('rapid off-frame edits let the first raster appear and keep the focused checkbox mounted', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let peer;
  let writing;
  let running = true;
  try {
    await holdRasters(context, 1);
    const reader = await context.newPage();
    const frame = firstFrame();
    const control = firstControl(frame);
    const distant = { id: randomUUID(), type: 'rect', x: 900, y: 900, w: 50, h: 50, text: 'Hors champ' };
    const boardId = await shareScenario(page, reader, [frame, control, distant]);
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    peer = connectBoard(baseURL, boardId, `canevif_session=${session.value}`);
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    await expect.poll(() => reader.evaluate(() => window.prototypeRasters.waiting())).toBe(1);

    let edits = 0;
    writing = (async () => {
      while (running && edits < 220) {
        const op = { id: randomUUID(), kind: 'update', objectId: distant.id, patch: { x: 900 + edits % 2 } };
        peer.send({ type: 'op', op, draftScope });
        expect(await peer.next(event => event.op?.id === op.id || event.opId === op.id)).toMatchObject({ type: 'op' });
        edits++;
        await pause(9);
      }
    })();
    await expect.poll(() => edits).toBeGreaterThan(8);
    await reader.evaluate(() => window.prototypeRasters.release());
    const checkbox = screen(reader).getByRole('checkbox', { name: control.text, exact: true });
    await expect(checkbox).toBeVisible({ timeout: 1_500 });
    await checkbox.press('Space');
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeFocused();
    const image = viewer(reader).getByRole('img', { name: 'Aperçu de l’écran Départ', exact: true });
    const raster = await image.getAttribute('src');
    const editCount = edits;
    await expect.poll(() => edits).toBeGreaterThan(editCount + 20);
    await expect(image).toHaveAttribute('src', raster);
    await expect(checkbox).toBeFocused();
    await expect(checkbox).toBeChecked();
  } finally {
    running = false;
    try { await writing; } finally { await peer?.close(); await context.close(); }
  }
});

test('a raster retained across navigation is never displayed for the next screen', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    await holdRasters(context, 2);
    const reader = await context.newPage();
    const frame = firstFrame();
    const end = { ...frame, id: randomUUID(), x: 480, w: 280, h: 180, text: 'Destination' };
    const boardId = await shareScenario(page, reader, [frame, end, firstControl(frame)]);
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    const waiting = () => reader.evaluate(() => window.prototypeRasters.waiting());
    const release = () => reader.evaluate(() => window.prototypeRasters.release());
    await expect.poll(waiting).toBe(1);
    await viewer(reader).getByRole('combobox', { name: 'Écran du prototype', exact: true }).selectOption(end.id);
    await expect(viewer(reader).getByRole('heading', { name: end.text, exact: true })).toBeVisible();
    await release();
    await expect.poll(waiting).toBe(1);
    await expect(viewer(reader).getByRole('img')).toHaveCount(0);
    await expect(screen(reader).getByRole('checkbox')).toHaveCount(0);
    await release();
    const image = viewer(reader).getByRole('img', { name: 'Aperçu de l’écran Destination', exact: true });
    await expect.poll(() => image.evaluate(value => [value.naturalWidth, value.naturalHeight])).toEqual([560, 360]);
  } finally { await context.close(); }
});

test('keyboard focus does not move a lower checkbox above the overlapping link', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const frame = firstFrame();
    const end = { ...frame, id: randomUUID(), x: 480, text: 'Destination' };
    const control = firstControl(frame);
    const link = { id: randomUUID(), type: 'rect', x: 84, y: 69, w: 140, h: 60, text: 'Ouvrir', layer: 2,
      prototypeTargetId: end.id, frameParentId: frame.id };
    const boardId = await shareScenario(page, reader, [frame, end, control, link]);
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    const checkbox = screen(reader).getByRole('checkbox', { name: control.text, exact: true });
    const destination = screen(reader).getByRole('button', { name: link.text, exact: true });
    await expect(checkbox).toBeVisible();
    await reader.keyboard.press('Tab');
    await checkbox.focus();
    expect(await checkbox.evaluate(input => input.matches(':focus-visible'))).toBe(true);
    const area = await destination.boundingBox();
    expect(area).not.toBeNull();
    await reader.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    await expect(viewer(reader).getByRole('heading', { name: end.text, exact: true })).toBeVisible({ timeout: 1_500 });
  } finally { await context.close(); }
});

test('a confirmed move makes the old hotspot inert even while the canvas animation frame is held', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let peer;
  try {
    await context.addInitScript(() => {
      const callbacks = [];
      const requestFrame = window.requestAnimationFrame;
      let held = false;
      window.requestAnimationFrame = callback => requestFrame.call(window, time => {
        if (held) callbacks.push(() => callback(time));
        else callback(time);
      });
      window.testCanvasFrame = {
        hold: () => { held = true; },
        waiting: () => callbacks.length,
        release: () => { held = false; callbacks.splice(0).forEach(callback => callback()); },
      };
    });
    const reader = await context.newPage();
    const frame = firstFrame();
    const control = { ...firstControl(frame), w: 80 };
    const boardId = await shareScenario(page, reader, [frame, control]);
    peer = await openOwnerPeer(page, baseURL, boardId);
    const delivered = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(String(payload));
        if (event.type === 'op') delivered.push(event.op.id);
      });
    });
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    const checkbox = screen(reader).getByRole('checkbox', { name: control.text, exact: true });
    await expect(checkbox).toBeVisible();
    const before = await checkbox.boundingBox();
    expect(before).not.toBeNull();
    await reader.evaluate(() => window.testCanvasFrame.hold());
    const update = await peer.write({ kind: 'update', objectId: control.id, patch: { x: 224 } });
    await expect.poll(() => delivered).toContain(update);
    await expect.poll(() => reader.evaluate(() => window.testCanvasFrame.waiting())).toBeGreaterThan(0);
    await reader.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
    await reader.evaluate(() => window.testCanvasFrame.release());
    await expect.poll(async () => (await checkbox.boundingBox())?.x ?? 0).toBeGreaterThan(before.x + before.width);
    await expect(checkbox).not.toBeChecked();
    await checkbox.focus();
    await expect(checkbox).toBeFocused();
    const removal = await peer.write({ kind: 'delete', objectId: control.id });
    await expect.poll(() => delivered).toContain(removal);
    await expect(checkbox).toHaveCount(0);
    await expect(viewer(reader).getByRole('heading', { name: frame.text, exact: true })).toBeFocused();
  } finally { await peer?.close(); await context.close(); }
});

test('new hotspots wait for the displayed image to load and decode', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let peer;
  try {
    await context.addInitScript(() => {
      const setAttribute = Element.prototype.setAttribute;
      const decode = HTMLImageElement.prototype.decode;
      let hold = false;
      let srcReady;
      let pixelsReady;
      const staged = new WeakSet();
      Element.prototype.setAttribute = function (name, value) {
        if (hold && name === 'src' && this instanceof HTMLImageElement && String(value).startsWith('blob:')) {
          hold = false;
          staged.add(this);
          srcReady = () => setAttribute.call(this, name, value);
          return;
        }
        return setAttribute.call(this, name, value);
      };
      HTMLImageElement.prototype.decode = function () {
        if (!staged.has(this)) return decode.call(this);
        staged.delete(this);
        return new Promise((resolve, reject) => {
          pixelsReady = () => decode.call(this).then(resolve, reject);
        });
      };
      window.testPrototypeImages = {
        hold: () => { hold = true; },
        sourceWaiting: () => Boolean(srcReady),
        pixelsWaiting: () => Boolean(pixelsReady),
        load: () => { const callback = srcReady; srcReady = undefined; callback?.(); },
        decode: () => { const callback = pixelsReady; pixelsReady = undefined; callback?.(); },
      };
    });
    const reader = await context.newPage();
    const frame = firstFrame();
    const control = firstControl(frame);
    const boardId = await shareScenario(page, reader, [frame, control]);
    peer = await openOwnerPeer(page, baseURL, boardId);
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    const checkbox = name => screen(reader).getByRole('checkbox', { name, exact: true });
    await expect(checkbox(control.text)).toBeVisible();
    const image = screen(reader).getByRole('img', { name: 'Aperçu de l’écran Départ', exact: true });
    const old = await image.getAttribute('src');
    await reader.evaluate(() => window.testPrototypeImages.hold());
    const next = 'Libellé modifié';
    await peer.write({ kind: 'update', objectId: control.id, patch: { text: next } });
    await expect.poll(() => reader.evaluate(() => window.testPrototypeImages.sourceWaiting())).toBe(true);
    await expect(image).toHaveAttribute('src', old);
    await expect(checkbox(control.text)).toHaveCount(0);
    await expect(checkbox(next)).toHaveCount(0);
    await reader.evaluate(() => window.testPrototypeImages.load());
    await expect.poll(() => reader.evaluate(() => window.testPrototypeImages.pixelsWaiting())).toBe(true);
    await expect(image).toHaveAttribute('src', old);
    await expect(checkbox(next)).toHaveCount(0);
    await reader.evaluate(() => window.testPrototypeImages.decode());
    await expect(image).not.toHaveAttribute('src', old);
    await expect(checkbox(next)).toBeVisible();
  } finally { await peer?.close(); await context.close(); }
});

test('navigation keeps the clipboard action locked until the previous write settles', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    await context.addInitScript(() => {
      const written = [];
      const requests = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: value => new Promise(resolve => requests.push(() => { written.push(value); resolve(); })) },
      });
      window.testPrototypeClipboard = {
        waiting: () => requests.length,
        written: () => written.slice(),
        complete: () => requests.shift()?.(),
      };
    });
    const reader = await context.newPage();
    const frame = firstFrame();
    const end = { ...frame, id: randomUUID(), x: 480, text: 'Destination' };
    const boardId = await shareScenario(page, reader, [frame, end, firstControl(frame)]);
    await reader.goto(`/?board=${boardId}#prototype=${frame.id}`);
    const section = viewer(reader);
    const copy = section.getByRole('button', { name: 'Copier le lien de cet écran', exact: true });
    const clipboard = () => reader.evaluate(() => window.testPrototypeClipboard.waiting());
    await copy.click();
    await expect.poll(clipboard).toBe(1);
    await section.getByRole('combobox', { name: 'Écran du prototype', exact: true }).selectOption(end.id);
    await expect(copy).toBeDisabled({ timeout: 1_500 });
    await reader.evaluate(() => window.testPrototypeClipboard.complete());
    await expect(copy).toBeEnabled();
    await copy.click();
    await expect.poll(clipboard).toBe(1);
    await reader.evaluate(() => window.testPrototypeClipboard.complete());
    await expect.poll(() => reader.evaluate(() => window.testPrototypeClipboard.written()))
      .toEqual([expect.stringContaining(`#prototype=${frame.id}`), expect.stringContaining(`#prototype=${end.id}`)]);
  } finally { await context.close(); }
});

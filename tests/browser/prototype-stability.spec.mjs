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
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    peer = connectBoard(baseURL, boardId, `monapp_session=${session.value}`);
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

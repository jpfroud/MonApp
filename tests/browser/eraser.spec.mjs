import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openBoardSearch, openCommandPalette, register, showObjectProperties } from './support.mjs';

function stroke(y, options = {}) {
  return {
    id: randomUUID(), type: 'pen', x: -120, y, w: 240, h: 0,
    points: [{ x: 0, y: 0 }, { x: 240, y: 0 }], ...options,
  };
}

function byId(objects) {
  return [...objects].sort((a, b) => a.id.localeCompare(b.id));
}

test('eraser removes touched pen and highlighter strokes with one undo and leaves protected content intact', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await register(page, 'Noa Tracé');

  const groupId = randomUUID();
  const dot = stroke(-110, { x: -158, w: 0, points: [{ x: 0, y: 0 }] });
  const pen = stroke(-45);
  const highlight = stroke(0, { strokeWidth: 16, opacity: 0.38, color: '#f5b94a' });
  const locked = stroke(39, { locked: true });
  const grouped = stroke(76, { groupId });
  const groupLock = { id: randomUUID(), type: 'rect', x: 132, y: 60, w: 76, h: 62, groupId, locked: true };
  const rectangle = { id: randomUUID(), type: 'rect', x: -100, y: 106, w: 200, h: 60, text: 'Repère intact' };
  const objects = [dot, pen, highlight, locked, grouped, groupLock, rectangle];
  const fixture = await page.request.post('/api/boards/import', { data: { name: 'Gomme de recette', objects } });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  const boardPath = `/api/boards/${board.id}`;
  const snapshot = async () => {
    const response = await page.request.get(boardPath);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  let camera;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const frame = JSON.parse(String(payload));
    if (frame.type === 'view') camera = frame.view;
  }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: /^Niveau de zoom/ }).click();
  await page.getByRole('menuitemradio', { name: '100 % · Taille réelle', exact: true }).click();
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const original = await snapshot();
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  await expect.poll(() => camera?.zoom).toBe(1);
  // La vue reste fixe après les suppressions.
  const { x: centerX, y: centerY } = camera;
  const move = (x, y) => page.mouse.move(bounds.x + bounds.width / 2 + x - centerX, bounds.y + bounds.height / 2 + y - centerY);
  const dragAcrossStrokes = async () => {
    await move(0, -80);
    await page.mouse.down();
    await move(0, 145);
  };

  await page.getByRole('button', { name: 'Dessiner (P)', exact: true }).click();
  const drawBar = page.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
  const eraser = drawBar.getByRole('button', { name: 'Gomme', exact: true });
  await eraser.click();
  await expect(eraser).toHaveAttribute('aria-pressed', 'true');
  await move(dot.x, dot.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 1);
  const afterDot = original.objects.filter(object => object.id !== dot.id);
  expect(byId((await snapshot()).objects)).toEqual(byId(afterDot));

  await canvas.press('v');
  await expect(drawBar).toHaveCount(0);
  await canvas.press('e');
  await expect(eraser).toHaveAttribute('aria-pressed', 'true');
  await canvas.evaluate(element => {
    element.addEventListener('pointerdown', event => { element.dataset.eraserTestPointer = String(event.pointerId); }, { once: true });
  });
  await dragAcrossStrokes();
  await canvas.evaluate(element => {
    const pointerId = Number(element.dataset.eraserTestPointer);
    if (!Number.isInteger(pointerId)) throw new Error('Le pointeur du geste n’a pas été capturé.');
    element.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId, pointerType: 'mouse' }));
  });
  await page.mouse.up();
  await canvas.press('v');
  const search = await openBoardSearch(page);
  await expect(page.locator('.outline-list').getByRole('button', { name: /^Tracé/ })).toHaveCount(4);
  expect((await snapshot()).revision).toBe(original.revision + 1);
  await search.getByRole('button', { name: 'Fermer le volet', exact: true }).click();
  await expect(search).toHaveCount(0);

  await openCommandPalette(page);
  const palette = page.getByRole('dialog', { name: 'Palette de commandes' });
  await palette.getByRole('searchbox', { name: 'Rechercher une commande' }).fill('gomme');
  await palette.getByRole('button', { name: 'Gomme', exact: true }).click();
  await expect(eraser).toHaveAttribute('aria-pressed', 'true');
  await dragAcrossStrokes();
  await page.mouse.up();
  const kept = afterDot.filter(object => object.id !== pen.id && object.id !== highlight.id);
  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 3);
  expect(byId((await snapshot()).objects)).toEqual(byId(kept));

  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 5);
  expect(byId((await snapshot()).objects)).toEqual(byId(afterDot));
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 7);
  expect(byId((await snapshot()).objects)).toEqual(byId(kept));

  await move(20, 137);
  await page.mouse.down();
  await page.mouse.up();
  await drawBar.getByRole('button', { name: 'Terminer le dessin', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Actions (Ctrl+/)', exact: true })).toBeVisible();
  await showObjectProperties(page);
  await expect(page.locator('.property-object')).toContainText('Rectangle');
  expect((await snapshot()).revision).toBe(original.revision + 7);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(byId((await snapshot()).objects)).toEqual(byId(kept));
});

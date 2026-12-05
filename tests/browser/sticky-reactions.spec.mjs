import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const label = 'Réactions du post-it';

async function openNoteReactions(page, boardId) {
  let publishedStartView = false;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view } = JSON.parse(String(payload));
      if (type === 'view' && view.x === 0 && view.y === 0 && view.zoom === 1) publishedStartView = true;
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => publishedStartView).toBe(true);
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  await canvas.click({ button: 'right', position: { x: bounds.width / 2, y: bounds.height / 2 } });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await menu.getByRole('menuitem', { name: label, exact: true }).click();
  return page.getByRole('dialog', { name: label, exact: true });
}

test('a reader sees the confirmed count as another board member adds and removes a note reaction', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier'), registerByApi(viewer, 'Camille Lecture')]);
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Post-it à réagir', objects: [
      { id: randomUUID(), type: 'sticky', text: 'Préparer la décision', x: -100, y: -70, w: 200, h: 140 },
    ] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const start = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
    expect(start.status()).toBe(200);
    await grantByApi(page, board.id, email, 'viewer');
    const author = await openNoteReactions(page, board.id);
    const reader = await openNoteReactions(viewer, board.id);
    const approve = author.getByRole('button', { name: /^Approuver/u });
    await expect(reader.getByRole('status')).toHaveText('0 réactions');
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await approve.press('Enter');
    await expect(approve).toHaveAttribute('aria-pressed', 'true');
    await expect(reader.getByRole('status')).toHaveText('1 réaction');
    await expect(reader.getByRole('listitem').getByText('Approuver', { exact: true })).toBeVisible();
    await expect(reader.getByRole('button', { name: /^Approuver/u })).toHaveCount(0);
    await approve.click();
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await expect(reader.getByRole('status')).toHaveText('0 réactions');
    await page.keyboard.press('Escape');
    await expect(author).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeFocused();
  } finally { await context.close(); }
});

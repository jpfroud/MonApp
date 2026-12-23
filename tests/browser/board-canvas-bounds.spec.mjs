import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const reveal = 'Voir hors limites';

async function openAppearance(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, 'Apparence du tableau').click();
  return page.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
}

async function closeOptions(page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#board-options-panel')).toHaveCount(0);
}

async function openBoard(page, boardId) {
  let latest;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view } = JSON.parse(String(payload));
      if (type === 'view') latest = view;
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return () => latest;
}

test('a shared canvas is bounded for a reader and its older objects remain reachable', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    page.setDefaultTimeout(7_500);
    viewer.setDefaultTimeout(7_500);
    await viewer.addInitScript(() => {
      const rect = CanvasRenderingContext2D.prototype.strokeRect;
      window.canvasBoundary = undefined;
      CanvasRenderingContext2D.prototype.strokeRect = function(x, y, w, h) {
        if (this.lineWidth === 1.5 && this.strokeStyle === '#546d85') window.canvasBoundary = { x, y, w, h };
        return rect.call(this, x, y, w, h);
      };
    });
    const [, email] = await Promise.all([registerByApi(page, 'Noa Canevas'), registerByApi(viewer, 'Camille Lecture')]);
    const outside = { id: randomUUID(), type: 'sticky', text: 'Post-it distant', x: 1900, y: 1200, w: 200, h: 140 };
    const initial = await page.request.post('/api/boards/import', { data: { name: 'Canevas avec post-it distant', objects: [
      { ...outside, id: randomUUID(), text: 'Post-it central', x: -100, y: -70 }, outside,
    ] } });
    expect(initial.status()).toBe(201);
    const { board } = await initial.json();
    const boardPath = `/api/boards/${board.id}`;
    const startView = await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
    expect(startView.status()).toBe(200);
    await grantByApi(page, board.id, email, 'viewer');
    const [, view] = await Promise.all([openBoard(page, board.id), openBoard(viewer, board.id)]);
    const initialScene = await (await page.request.get(boardPath)).json();
    const display = await showBoardOptionsGroup(viewer, 'Affichage');
    await expect(button(display, 'Afficher la grille')).toBeVisible();
    await expect(button(display, reveal)).toHaveCount(0);

    const modal = await openAppearance(page);
    await modal.getByRole('combobox', { name: 'Mode du canevas', exact: true }).selectOption('bounded');
    await modal.getByRole('spinbutton', { name: 'Largeur du canevas', exact: true }).fill('420');
    await modal.getByRole('spinbutton', { name: 'Hauteur du canevas', exact: true }).fill('360');
    await expect(modal.getByText('Un objet reste hors de ces dimensions.', { exact: false })).toBeVisible();
    await button(modal, 'Enregistrer les dimensions').click();
    await expect(button(display, reveal)).toHaveAttribute('aria-pressed', 'false');
    await button(display, 'Apparence du tableau').click();
    const liveAppearance = viewer.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
    await expect(liveAppearance.getByText('Canevas borné · 420 × 360', { exact: true })).toBeVisible();
    await button(liveAppearance, 'Fermer').click();
    await button(modal, 'Fermer').click();

    await button(viewer, 'Tout afficher (0)').click();
    await expect.poll(() => view()?.x).toBeCloseTo(0, 3);
    await expect.poll(() => viewer.evaluate(() => (window.canvasBoundary?.w ?? 0) / (window.canvasBoundary?.h ?? 1))).toBeCloseTo(420 / 360, 3);
    const canvas = viewer.getByTestId('board-canvas');
    const area = await canvas.boundingBox();
    await viewer.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
    await viewer.mouse.down({ button: 'middle' });
    await viewer.mouse.move(area.x + area.width / 2 - 200, area.y + area.height / 2 - 80, { steps: 4 });
    await viewer.mouse.up({ button: 'middle' });
    await expect.poll(() => view()?.x).toBeCloseTo(0, 3);
    await expect.poll(() => view()?.y).toBeCloseTo(0, 3);

    await showBoardOptionsGroup(viewer, 'Affichage');
    await button(display, reveal).click();
    await expect(button(display, reveal)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => view()?.x).toBeGreaterThan(800);
    await button(display, reveal).click();
    await expect(button(display, reveal)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => view()?.x).toBeCloseTo(0, 3);
    await closeOptions(viewer);
    await openBoardSearch(viewer);
    await viewer.locator('.outline-list').getByRole('button', { name: /^Post-it distant/u }).click();
    await expect.poll(() => view()?.x).toBeGreaterThan(1800);
    const zoomBeforeSelection = view()?.zoom;
    await canvas.press('Alt+Digit2');
    await expect.poll(() => view()?.zoom).toBeGreaterThan(zoomBeforeSelection);
    await expect.poll(() => view()?.x).toBeGreaterThan(1800);
    await showBoardOptionsGroup(viewer, 'Affichage');
    await expect(button(display, reveal)).toHaveAttribute('aria-pressed', 'true');

    const laterScene = await (await page.request.get(boardPath)).json();
    expect(laterScene.revision).toBe(initialScene.revision);
    expect(laterScene.objects).toEqual(initialScene.objects);
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await showBoardOptionsGroup(viewer, 'Affichage');
    await expect(button(display, reveal)).toHaveAttribute('aria-pressed', 'false');
    await closeOptions(viewer);
    const readerAppearance = await openAppearance(viewer);
    await expect(readerAppearance.getByText('Canevas borné · 420 × 360', { exact: true })).toBeVisible();
    await expect(button(readerAppearance, 'Enregistrer les dimensions')).toHaveCount(0);
  } finally { await context.close(); }
});

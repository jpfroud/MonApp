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
  await expect(page.locator('#board-options-panel, .board-settings')).toHaveCount(0);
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

test('un canevas se borne autour du contenu, et un objet sorti du cadre se choisit, se déplace et revient', async ({ page }) => {
  page.setDefaultTimeout(7_500);
  await registerByApi(page, 'Lou Recentrage');
  const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 200, h: 140 });
  const [first, second, stray] = [note('Un', 2700, 900), note('Deux', 2950, 900), note('Sorti', 2700, 1100)];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Contenu loin de l’origine', objects: [first, second, stray] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const boardPath = `/api/boards/${board.id}`;
  const view = await openBoard(page, board.id);

  const modal = await openAppearance(page);
  await modal.getByRole('combobox', { name: 'Mode du canevas', exact: true }).selectOption('bounded');
  await modal.getByRole('spinbutton', { name: 'Largeur du canevas', exact: true }).fill('460');
  await modal.getByRole('spinbutton', { name: 'Hauteur du canevas', exact: true }).fill('320');
  await expect(modal.getByText(/hors\s+de ces dimensions/u)).toHaveCount(0);
  await modal.getByRole('spinbutton', { name: 'Hauteur du canevas', exact: true }).fill('600');
  await button(modal, 'Enregistrer les dimensions').click();
  // Rien n’a bougé depuis : il n’y a plus rien à enregistrer.
  await expect(button(modal, 'Enregistrer les dimensions')).toBeDisabled();
  await button(modal, 'Fermer').click();
  await closeOptions(page);
  await button(page, 'Tout afficher (0)').click();
  await expect.poll(() => view()?.x).toBeCloseTo(2925, 3);
  await expect.poll(() => view()?.y).toBeCloseTo(1070, 3);

  const canvas = page.getByTestId('board-canvas');
  const area = await canvas.boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + (x - view().x) * view().zoom, area.y + area.height / 2 + (y - view().y) * view().zoom];
  const objects = async () => new Map((await (await page.request.get(boardPath)).json()).objects.map(object => [object.id, object]));
  const bar = page.locator('.object-bar');
  const drag = async (from, to) => {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at(...to), { steps: 6 });
    await page.mouse.up();
  };
  const place = async () => (await objects()).get(stray.id)?.x;
  await drag([2740, 1140], [3240, 1140]);
  await expect.poll(place).toBeGreaterThan(3150);
  // Le déplacement se dit après 0,4 s de calme : plus tôt, il remplacerait la description demandée plus bas.
  await expect(page.getByTestId('canvas-object-announcement')).toHaveText(/^Objet déplacé\./u);
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  // Hors du cadre : un clic choisit le post-it, un clic à côté le lâche sans rien créer.
  await page.mouse.click(...at(3300, 1140));
  await expect(bar).toBeVisible();
  await canvas.press('Alt+KeyD');
  await expect(page.getByTestId('canvas-object-announcement')).toHaveText(/^Post-it(?:, couleur [^.]+)?\. Sorti\. .+ Hors du canevas\.$/u);
  await page.mouse.click(...at(3300, 1330));
  await expect(bar).toHaveCount(0);
  await page.mouse.dblclick(...at(3300, 1330));
  expect((await objects()).size).toBe(3);
  // Un cadre de sélection le prend aussi ; on le ramène ensuite en le glissant.
  await drag([3180, 1320], [3440, 1080]);
  await expect(bar).toBeVisible();
  await drag([3300, 1140], [2800, 1140]);
  await expect.poll(place).toBeLessThan(2800);
  await drag([2800, 1140], [3300, 1140]);
  await expect.poll(place).toBeGreaterThan(3150);
  await page.keyboard.press('Delete');
  await expect.poll(place).toBeUndefined();
});

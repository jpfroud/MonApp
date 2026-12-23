import { expect, test } from '@playwright/test';
import { frameBox } from '../../server/frame-appearance.mjs';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const trigger = page => button(page, 'Tableaux et zones');
const palette = page => page.getByRole('group', { name: 'Tableaux et zones', exact: true });
const choice = (page, name) => button(palette(page), name);
const canvas = page => page.getByTestId('board-canvas');
const preview = page => page.getByTestId('placement-preview');

async function createBoard(page, view = { x: 0, y: 0, zoom: 1 }) {
  await registerByApi(page, 'Anne Organisation');
  const boardId = await createBoardByApi(page, 'Organisation du canevas');
  const start = await page.request.put(`/api/boards/${boardId}/start-view`, { data: view });
  expect(start.status()).toBe(200);
  return boardId;
}

async function scene(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.ok()).toBe(true);
  return await response.json();
}

async function setBounds(page, boardId) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await scene(page, boardId);
  const bounds = { width: 1100, height: 600 };
  const update = await page.request.patch(`/api/boards/${boardId}/appearance/canvas-bounds`, {
    headers: { 'X-MonApp-Account': user.id }, data: { expectedVersion: 0, bounds, draftScope },
  });
  expect(update.status()).toBe(200);
}

async function open(page, boardId) {
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)?.zoom).toBeGreaterThan(0);
  return () => views.at(-1);
}

async function drag(page, label, point) {
  const from = await choice(page, label).boundingBox();
  expect(from).toBeTruthy();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 6 });
}

test('la palette Zones crée au centre au clavier et conserve l’outil Zone', async ({ page }) => {
  const boardId = await createBoard(page);
  await open(page, boardId);
  const initial = await scene(page, boardId);

  await trigger(page).press('Enter');
  await expect(choice(page, 'Zone libre')).toBeFocused();
  await expect(choice(page, 'Zone libre')).toHaveAccessibleDescription('Réunissez du contenu et déplacez-le d’un bloc.');
  await page.keyboard.press('Escape');
  await expect(trigger(page)).toBeFocused();
  await expect(palette(page)).toHaveCount(0);
  expect((await scene(page, boardId)).revision).toBe(initial.revision);

  await trigger(page).press('Enter');
  await page.keyboard.press('ArrowRight');
  await expect(choice(page, 'Tableau dynamique')).toBeFocused();
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowRight');
  await expect(choice(page, 'Zone en grille')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(palette(page)).toHaveCount(0);
  await expect.poll(async () => (await scene(page, boardId)).objects).toMatchObject([
    { type: 'frame', x: -210, y: -8, w: 420, h: 80, gridArea: { noteIds: [] } },
  ]);
  // Avec sa bande de titre, elle est bien au centre.
  expect(frameBox((await scene(page, boardId)).objects[0])).toEqual({ x: -210, y: -72, w: 420, h: 144 });

  // La zone créée est sélectionnée : une lettre y écrirait son titre. Échap la quitte, et F redevient l’outil.
  const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await expect(selection).toBeVisible();
  await canvas(page).press('Escape');
  await expect(selection).toHaveCount(0);
  await canvas(page).press('f');
  await expect(button(page, 'Tableaux et zones')).toHaveAttribute('aria-pressed', 'true');
  await expect(palette(page)).toHaveCount(0);
  await canvas(page).click({ position: { x: 170, y: 155 } });
  await expect.poll(async () => (await scene(page, boardId)).objects).toHaveLength(2);
  expect((await scene(page, boardId)).objects.find(object => !object.gridArea)).toMatchObject({ type: 'frame', w: 750, h: 635 });
});

test('les deux zones suivent le pointeur et publient la géométrie de l’aperçu au dépôt', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const boardId = await createBoard(page, { x: 50, y: -20, zoom: 1.25 });
  const confirmedCreations = new Set();
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      const commits = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
      for (const { op } of commits) {
        if (op?.kind === 'create') confirmedCreations.add(op.object.id);
      }
    });
  });
  const view = await open(page, boardId);
  for (const [index, item] of [
    { label: 'Zone libre', w: 750, h: 635, title: 0 }, { label: 'Zone en grille', w: 420, h: 80, title: 64 },
  ].entries()) {
    await trigger(page).click();
    const bounds = await canvas(page).boundingBox();
    expect(bounds).toBeTruthy();
    const camera = view();
    const point = { x: Math.round(bounds.x + bounds.width * .42), y: Math.round(bounds.y + bounds.height * .34) };
    const before = await scene(page, boardId);
    await drag(page, item.label, point);
    await expect(async () => {
      const box = await preview(page).boundingBox();
      expect(box.width).toBeCloseTo(item.w * camera.zoom, 0);
      expect(box.height).toBeCloseTo((item.h + item.title) * camera.zoom, 0);
      expect(box.x + box.width / 2).toBeCloseTo(point.x, 0);
      expect(box.y + box.height / 2).toBeCloseTo(point.y, 0);
    }).toPass({ timeout: 5000 });
    const box = await preview(page).boundingBox();
    expect((await scene(page, boardId)).revision).toBe(before.revision);

    await page.mouse.up();
    await expect(palette(page)).toHaveCount(0);
    await expect(preview(page)).toHaveCount(0);
    await expect.poll(async () => (await scene(page, boardId)).objects).toHaveLength(index + 1);
    const object = (await scene(page, boardId)).objects.find(object => !before.objects.some(old => old.id === object.id));
    expect(object).toMatchObject({ type: 'frame', w: item.w, h: item.h });
    expect(object.x).toBeCloseTo(camera.x + (box.x - bounds.x - bounds.width / 2) / camera.zoom, 0);
    expect(frameBox(object).y).toBeCloseTo(camera.y + (box.y - bounds.y - bounds.height / 2) / camera.zoom, 0);
    // Wait for this editor's confirmation before invoking its undo history.
    await expect.poll(() => confirmedCreations.has(object.id)).toBe(true);
  }
  // A grid also has an HTTP receipt. The history control enables once both channels settle.
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(async () => (await scene(page, boardId)).objects).toMatchObject([{ w: 750, h: 635 }]);
});

test('la sortie du canevas, la perte du droit et Échap annulent un glisser déjà commencé', async ({ page, browser, baseURL }) => {
  const boardId = await createBoard(page);
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const email = await registerByApi(editor, 'Lou Recette');
    await grantByApi(page, boardId, email, 'editor');
    await open(editor, boardId);
    const before = await scene(page, boardId);

    await trigger(editor).click();
    // Hors de la fenêtre, puis sur la barre du haut.
    for (const outside of [{ x: -20, y: 5 }, { x: 100, y: 36 }]) {
      await drag(editor, 'Zone libre', outside);
      await editor.mouse.up();
      await expect(preview(editor)).toHaveCount(0);
    }
    await expect(palette(editor)).toBeVisible();
    await expect(preview(editor)).toHaveCount(0);
    const bounds = await canvas(editor).boundingBox();
    const point = { x: bounds.x + bounds.width * .39, y: bounds.y + bounds.height * .40 };

    await drag(editor, 'Zone libre', point);
    await expect(preview(editor)).toBeVisible();
    await editor.keyboard.press('Escape');
    await editor.mouse.up();
    await expect(preview(editor)).toHaveCount(0);
    await expect(trigger(editor)).toBeFocused();

    await trigger(editor).click();
    await drag(editor, 'Zone en grille', point);
    await expect(preview(editor)).toBeVisible();
    await grantByApi(page, boardId, email, 'viewer');
    await expect(trigger(editor)).toHaveCount(0);
    await expect(palette(editor)).toHaveCount(0);
    await expect(preview(editor)).toHaveCount(0);
    await editor.mouse.up();
    const after = await scene(page, boardId);
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  } finally { await context.close(); }
});

test('la palette Zones reste entièrement accessible au toucher à 390 pixels', async ({ page, browser, baseURL }) => {
  const boardId = await createBoard(page);
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const editor = await context.newPage();
    const email = await registerByApi(editor, 'Lou Tactile');
    await grantByApi(page, boardId, email, 'editor');
    await open(editor, boardId);
    await button(editor, 'Plus d’outils').tap();
    const target = await trigger(editor).boundingBox();
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await trigger(editor).tap();
    const popover = await palette(editor).boundingBox();
    expect(popover.x).toBeGreaterThanOrEqual(0);
    expect(popover.x + popover.width).toBeLessThanOrEqual(390);
    await choice(editor, 'Zone libre').tap();
    await expect.poll(async () => (await scene(page, boardId)).objects).toMatchObject([{ x: -171.5, y: -145, w: 343, h: 290 }]);
    await expect(palette(editor)).toHaveCount(0);
  } finally { await context.close(); }
});

test('un dépôt dont un bord dépasse le canevas est refusé pour les deux types', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const boardId = await createBoard(page);
  await setBounds(page, boardId);
  const view = await open(page, boardId);
  const before = await scene(page, boardId);

  for (const label of ['Zone libre', 'Zone en grille']) {
    await trigger(page).click();
    const bounds = await canvas(page).boundingBox();
    const camera = view();
    const point = {
      x: bounds.x + bounds.width / 2 + (400 - camera.x) * camera.zoom,
      y: bounds.y + bounds.height / 2 + (-100 - camera.y) * camera.zoom,
    };
    await drag(page, label, point);
    await page.mouse.up();
    await expect(page.getByText('Déposez toute la zone à l’intérieur du canevas.', { exact: true })).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
  }
  const after = await scene(page, boardId);
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('les commandes Zones, Zoom et Ajuster restent accessibles à 839 et 701 pixels sur un canevas borné', async ({ page }) => {
  const boardId = await createBoard(page);
  await setBounds(page, boardId);
  await page.setViewportSize({ width: 839, height: 730 });
  await open(page, boardId);
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/u });
  const fit = button(page, 'Tout afficher (0)');

  for (const width of [839, 701]) {
    await page.setViewportSize({ width, height: 730 });
    for (const control of [zoom, fit, trigger(page)]) {
      await expect(control).toBeVisible();
      const bounds = await control.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      await control.click({ trial: true });
    }
    await zoom.click();
    await expect(page.getByRole('menu', { name: 'Niveaux de zoom', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await fit.click();
    await trigger(page).click();
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('la molette annule l’aperçu en cours et laisse le zoom s’appliquer', async ({ page }) => {
  const boardId = await createBoard(page);
  const view = await open(page, boardId);
  const before = await scene(page, boardId);
  const bounds = await canvas(page).boundingBox();
  const point = { x: bounds.x + bounds.width * .42, y: bounds.y + bounds.height * .34 };

  await trigger(page).click();
  await drag(page, 'Zone libre', point);
  await expect(preview(page)).toBeVisible();
  const zoomBefore = view().zoom;
  await page.mouse.wheel(0, -100);
  await expect.poll(() => view().zoom).toBeGreaterThan(zoomBefore);
  await expect(preview(page)).toHaveCount(0);
  await page.mouse.up();
  expect((await scene(page, boardId)).revision).toBe(before.revision);
  await expect(palette(page)).toBeVisible();

  // Un cran de molette pendant un simple appui, sans glisser, laisse le clic poser la zone.
  await choice(page, 'Zone libre').hover();
  await page.mouse.down();
  await page.mouse.wheel(0, 40);
  await page.mouse.up();
  await expect.poll(async () => (await scene(page, boardId)).objects).toHaveLength(1);
});

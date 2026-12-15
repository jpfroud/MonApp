import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const noteHeight = 160;

async function openBoard(page, notePosition) {
  await registerByApi(page, 'Camille Cadrage');
  const note = { id: randomUUID(), type: 'sticky', text: 'Atelier mobile', w: 188, h: noteHeight, ...notePosition };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Barre du post-it', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const boardPath = `/api/boards/${board.id}`;
  const view = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(`${boardPath}/start-view`, { data: view })).status()).toBe(200);
  let startViewPublished = false;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${boardPath}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view: camera } = JSON.parse(String(payload));
      if (type === 'view' && camera.x === view.x && camera.y === view.y && camera.zoom === view.zoom) startViewPublished = true;
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => startViewPublished).toBe(true);
  const close = button(page, 'Fermer le volet');
  if (await close.isVisible()) await close.click();
  const canvas = page.getByTestId('board-canvas');
  const surface = await canvas.boundingBox();
  const position = { x: surface.width / 2 + note.x + note.w / 2, y: surface.height / 2 + note.y + note.h / 2 };
  return { canvas, position };
}

async function expectUnobstructedToolbar(toolbar, search) {
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await expect(search).toBeVisible();
  await expect.poll(async () => {
    const [bar, buttonBounds] = await Promise.all([toolbar.boundingBox(), search.boundingBox()]);
    if (!bar || !buttonBounds) return false;
    return bar.y >= buttonBounds.y + buttonBounds.height || bar.y + bar.height <= buttonBounds.y
      || bar.x >= buttonBounds.x + buttonBounds.width || bar.x + bar.width <= buttonBounds.x;
  }).toBe(true);
}

test.describe('portrait tactile à 390 × 844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('la recherche flottante laisse les commandes d’apparence accessibles au toucher', async ({ page }) => {
    const { canvas, position } = await openBoard(page, { x: -94, y: -166 });
    await canvas.tap({ position });
    const toolbar = page.locator('.monapp-canvas__selection-toolbar');
    const search = button(page.locator('.show-panel'), 'Rechercher');
    await button(toolbar, 'Apparence du post-it').tap();
    await expect(toolbar.getByRole('group', { name: 'Apparence du post-it', exact: true })).toBeVisible();
    await expectUnobstructedToolbar(toolbar, search);
    const border = button(toolbar, 'Bordure du post-it');
    await border.tap();
    await expect(border).toHaveAttribute('aria-pressed', 'true');
    await search.tap();
    await expect(button(page, 'Fermer le volet')).toBeVisible();
  });

  test('le panneau d’apparence dégage le plus possible le texte de la note', async ({ page }) => {
    const { canvas, position } = await openBoard(page, { x: -94, y: -132 });
    const surface = await canvas.boundingBox();
    const noteTop = surface.y + position.y - noteHeight / 2;
    const noteBottom = noteTop + noteHeight;
    await canvas.tap({ position });
    const toolbar = page.locator('.monapp-canvas__selection-toolbar');
    const search = button(page.locator('.show-panel'), 'Rechercher');
    const appearance = button(toolbar, 'Apparence du post-it');
    await expect(toolbar).toBeVisible();
    const collapsed = await toolbar.boundingBox();
    expect(collapsed.y + collapsed.height < noteTop || collapsed.y > noteBottom).toBe(true);

    await appearance.tap();
    const originalSize = button(toolbar, 'Taille par défaut');
    await expect(originalSize).toBeVisible();
    await expectUnobstructedToolbar(toolbar, search);
    const searchBounds = await search.boundingBox();
    const bottomControls = await page.locator('.canvas-bottom').boundingBox();
    const roomAbove = noteTop - (searchBounds.y + searchBounds.height);
    const roomBelow = bottomControls.y - noteBottom;
    expect(roomBelow).toBeGreaterThan(roomAbove);
    await expect.poll(async () => (await toolbar.boundingBox()).height).toBeGreaterThan(roomBelow);
    await expect.poll(async () => (await toolbar.boundingBox()).y).toBeGreaterThan(noteBottom - noteHeight / 4);

    await originalSize.press('Escape');
    await expect(appearance).toBeFocused();
    await expect.poll(async () => (await toolbar.boundingBox()).y).toBe(collapsed.y);
  });
});

test.describe('format du texte en portrait tactile', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

  for (const [width, height] of [[360, 800], [390, 844]]) {
    test(`le format du texte laisse lire le post-it à ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const note = { x: -108, y: -52, w: 216, h: 128, text: 'Atelier de mardi\nValider les décisions', fontSize: 17 };
      const { canvas, position } = await openBoard(page, note);
      const surface = await canvas.boundingBox();
      const textTop = surface.y + position.y - 24;
      const textBottom = textTop + 48;
      await canvas.tap({ position });
      const toolbar = page.locator('.monapp-canvas__selection-toolbar');
      const fontSize = toolbar.getByRole('group', { name: 'Taille du texte', exact: true });
      const move = button(toolbar, 'Déplacer la note');
      await expect.poll(async () => {
        const [size, handle] = await Promise.all([fontSize.boundingBox(), move.boundingBox()]);
        return size && handle && size.y < handle.y + handle.height && handle.y < size.y + size.height;
      }).toBe(true);

      const format = button(toolbar, 'Format du texte');
      await format.tap();
      const search = button(page.locator('.show-panel'), 'Rechercher');
      const panel = toolbar.getByRole('group', { name: 'Mise en forme du texte', exact: true });
      const font = panel.getByRole('combobox', { name: 'Police', exact: true });
      await expect(font).toBeFocused();
      await expect(button(panel, 'Modifier le texte')).toBeInViewport({ ratio: 1 });
      await expectUnobstructedToolbar(toolbar, search);
      await expect.poll(async () => {
        const bar = await toolbar.boundingBox();
        return bar && (bar.y + bar.height <= textTop || bar.y >= textBottom);
      }).toBe(true);
      await font.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(format).toBeFocused();
    });
  }
});

test('en paysage compact, les commandes d’apparence restent visibles et rendent le focus à leur bouton', async ({ page }) => {
  await page.setViewportSize({ width: 810, height: 390 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { canvas, position } = await openBoard(page, { x: 162, y: -42 });
  await canvas.click({ position });
  const toolbar = page.locator('.monapp-canvas__selection-toolbar');
  const search = button(page.locator('.show-panel'), 'Rechercher');
  const appearance = button(toolbar, 'Apparence du post-it');
  await appearance.press('Enter');
  const originalSize = button(toolbar, 'Taille par défaut');
  await expect(originalSize).toBeInViewport({ ratio: 1 });
  await expectUnobstructedToolbar(toolbar, search);
  await originalSize.press('Escape');
  await expect(appearance).toBeFocused();
  await expect(originalSize).toHaveCount(0);
});

test('sur grand écran, la barre située à gauche conserve sa place près du post-it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { canvas, position } = await openBoard(page, { x: -460, y: -235 });
  await canvas.click({ position });
  const toolbar = page.locator('.monapp-canvas__selection-toolbar');
  const search = button(page.locator('.show-panel'), 'Rechercher');
  await button(toolbar, 'Apparence du post-it').press('Enter');
  await expect(toolbar.getByRole('group', { name: 'Apparence du post-it', exact: true })).toBeVisible();
  await expect.poll(async () => {
    const [bar, buttonBounds] = await Promise.all([toolbar.boundingBox(), search.boundingBox()]);
    return !!bar && !!buttonBounds && bar.x + bar.width < buttonBounds.x && bar.y < buttonBounds.y + buttonBounds.height;
  }).toBe(true);
});

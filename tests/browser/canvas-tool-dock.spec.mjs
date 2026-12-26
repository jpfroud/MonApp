import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dock = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });

// La place de la barre ne se règle plus : à gauche sur ordinateur, en bas sur un écran compact.
async function expectNoDockChoice(page) {
  const navigation = await showBoardOptionsGroup(page, 'Navigation');
  await expect(button(navigation, 'Cliquer et glisser pour déplacer la vue')).toBeVisible();
  await expect(navigation.getByRole('combobox')).toHaveCount(0);
  await expect(navigation.getByText(/barre d’outils/iu)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(navigation).toHaveCount(0);
}

test('the creation toolbar stays on the left for every account, board and desktop size, and moves to the bottom on a compact screen', async ({ browser, page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Disposition des outils');
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 820 } });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Disposition indépendante');
    const note = { id: randomUUID(), type: 'sticky', text: 'Repère près des outils', x: -495, y: -70, w: 170, h: 140 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Disposition de recette', objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await grantByApi(page, board.id, email, 'viewer');
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');
    await expect(button(page, 'Fermer le volet')).toHaveCount(0);
    await expectNoDockChoice(page);
    const bounds = await dock(page).boundingBox();
    expect(bounds.height).toBeGreaterThan(bounds.width * 4);
    expect(bounds.x).toBeLessThan(30);

    const select = button(dock(page), 'Sélection (V)');
    const hand = button(dock(page), 'Déplacer la vue (H)');
    await select.focus();
    await select.press('ArrowDown');
    await expect(hand).toBeFocused();
    await hand.press('ArrowUp');
    await expect(select).toBeFocused();
    const canvas = page.getByTestId('board-canvas');
    const surface = await canvas.boundingBox();
    await canvas.click({ position: { x: surface.width / 2 + note.x + note.w / 2, y: surface.height / 2 + note.y + note.h / 2 } });
    const formatting = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(formatting).toBeVisible();
    const formattingBounds = await formatting.boundingBox();
    expect(formattingBounds.x).toBeGreaterThanOrEqual(bounds.x + bounds.width + 2);

    await button(dock(page), 'Post-it (N)').click();
    const palette = page.getByRole('group', { name: 'Créer un post-it', exact: true });
    await expect(palette).toBeVisible();
    const paletteBounds = await palette.boundingBox();
    expect(paletteBounds.x).toBeGreaterThanOrEqual(bounds.x + bounds.width + 2);
    await button(palette, 'Post-it Turquoise').click();
    await page.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => (await (await page.request.get(path)).json()).objects.length).toBe(2);

    await button(dock(page), 'Post-it (N)').click();
    const swatchBounds = await button(palette, 'Post-it Rose').boundingBox();
    await page.mouse.move(swatchBounds.x + swatchBounds.width / 2, swatchBounds.y + swatchBounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(surface.x + surface.width / 2 + 160, surface.y + surface.height / 2 - 50, { steps: 6 });
    await expect(page.locator('.sticky-palette-preview')).toBeVisible();
    await page.mouse.up();
    await page.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => (await (await page.request.get(path)).json()).objects.length).toBe(3);

    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');
    await expect(button(page, 'Fermer le volet')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'horizontal');
    const compact = await dock(page).boundingBox();
    expect(compact.width).toBeGreaterThan(compact.height * 3);
    await page.setViewportSize({ width: 1280, height: 820 });
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');

    await page.setViewportSize({ width: 1280, height: 640 });
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');
    await armTool(page, 'r');
    const lens = page.locator('.board-lens');
    await expect(lens).toBeVisible();
    const lensBounds = await lens.boundingBox();
    const shortDock = await dock(page).boundingBox();
    expect(lensBounds.x).toBeGreaterThanOrEqual(shortDock.x + shortDock.width);
    await button(dock(page), 'Sélection (V)').click();
    await page.setViewportSize({ width: 1280, height: 820 });

    const newBoard = await page.request.post('/api/boards', { data: { name: 'Autre tableau de recette' } });
    expect(newBoard.status()).toBe(201);
    await page.goto(`/?board=${(await newBoard.json()).board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');

    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(dock(reader)).toHaveAttribute('aria-orientation', 'vertical');
    await expectNoDockChoice(reader);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(dock(reader)).toHaveAttribute('aria-orientation', 'vertical');
    await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');
  } finally { await readerContext.close(); }
});

test('a comment pin near the left edge stays available outside the dock', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Commentaires près du dock');
  const created = await page.request.post('/api/boards', { data: { name: 'Mesure du dock' } });
  expect(created.status()).toBe(201);
  await page.goto(`/?board=${(await created.json()).board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(dock(page)).toHaveAttribute('aria-orientation', 'vertical');
  const closePanel = button(page, 'Fermer le volet');
  if (await closePanel.isVisible()) await closePanel.click();

  const surface = await page.getByTestId('board-canvas').boundingBox();
  const tools = await dock(page).boundingBox();
  const note = { id: randomUUID(), type: 'sticky', text: 'Repère', x: -surface.width / 2 + 10,
    y: tools.y + tools.height / 2 - surface.y - surface.height / 2 - 30, w: 60, h: 60 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Commentaire au bord', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  expect((await page.request.post(path + '/comments', { data: { text: 'Fils préservés près des outils', objectId: note.id } })).status()).toBe(201);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (await closePanel.isVisible()) await closePanel.click();
  const pin = page.getByTestId('canvas-comment-pin').and(page.locator(`[data-object-id="${note.id}"]`));
  await expect(pin).toBeVisible();
  const pinBounds = await pin.boundingBox();
  const dockBounds = await dock(page).boundingBox();
  expect(pinBounds.x).toBeGreaterThanOrEqual(dockBounds.x + dockBounds.width);
  await pin.click();
  const card = page.getByRole('dialog', { name: 'Fil de Commentaires près du dock sur « Repère »', exact: true });
  await expect(card).toContainText('Fils préservés près des outils');
  const cardBounds = await card.boundingBox();
  expect(cardBounds.x).toBeGreaterThanOrEqual(pinBounds.x + pinBounds.width);
});

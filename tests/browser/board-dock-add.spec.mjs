import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const add = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true })
  .getByRole('button', { name: 'Ajouter', exact: true });
const menu = page => page.getByRole('menu', { name: 'Ajouter', exact: true });
const item = (page, name) => menu(page).getByRole('menuitem', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function open(page, boardId) {
  const received = [];
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') received.push(frame.view);
      if (frame.type === 'op' || frame.type.startsWith('op-batch')) writes.push(frame.type);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => received.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  return { view: () => received.at(-1), writes };
}

test('Add exposes native object tools alongside the vertical dock, above the compact dock and stays unavailable to a reader', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Création'), registerByApi(reader, 'Camille Lecture')]);
    const boardId = await createBoardByApi(page, 'Ajouter depuis le dock');
    expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, boardId, email, 'viewer');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [owner, invited] = await Promise.all([open(page, boardId), open(reader, boardId)]);

    await add(page).press('Enter');
    await expect(item(page, 'Carte')).toBeFocused();
    await expect(menu(page)).toHaveCSS('transition-property', 'none');
    const trigger = await add(page).boundingBox();
    const popup = await menu(page).boundingBox();
    expect(trigger && popup).toBeTruthy();
    const tools = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
    await expect(tools).toHaveAttribute('aria-orientation', 'vertical');
    const dock = await tools.boundingBox();
    expect(popup.x - dock.x - dock.width).toBeCloseTo(8, 0);
    expect(popup.y).toBeGreaterThanOrEqual(8);
    expect(popup.y + popup.height).toBeLessThanOrEqual(page.viewportSize().height - 8);
    await page.keyboard.press('ArrowDown');
    await expect(item(page, 'Grille')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(add(page)).toBeFocused();
    await expect(add(page)).toHaveAttribute('aria-expanded', 'false');

    await add(page).click();
    await expect(menu(page)).toBeVisible();
    await add(page).click();
    await expect(menu(page)).toHaveCount(0);

    await add(page).click();
    await canvas(page).click({ button: 'right', position: { x: 150, y: 135 } });
    const boardActions = page.getByRole('menu', { name: 'Actions du tableau', exact: true });
    await expect(boardActions).toBeVisible();
    await expect(menu(page)).toHaveCount(0);
    await add(page).click();
    await expect(boardActions).toHaveCount(0);
    await expect(menu(page)).toBeVisible();
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Options du tableau', exact: true })).toBeVisible();
    await expect(menu(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    const points = [
      { label: 'Carte', type: 'card', x: -300, y: -143 },
      { label: 'Grille', type: 'table', x: -300, y: 38 },
      { label: 'Document', type: 'document', x: 145, y: -117 },
    ];
    for (const [index, point] of points.entries()) {
      await add(page).click();
      await item(page, point.label).press('Enter');
      await expect(menu(page)).toHaveCount(0);
      await expect(canvas(page)).toBeFocused();
      const bounds = await canvas(page).boundingBox();
      expect(bounds).toBeTruthy();
      const view = owner.view();
      await canvas(page).click({ position: {
        x: Math.round(bounds.width / 2 + (point.x - view.x) * view.zoom),
        y: Math.round(bounds.height / 2 + (point.y - view.y) * view.zoom),
      } });
      await expect.poll(async () => (await snapshot(reader, boardId)).objects).toHaveLength(index + 1);
      const placed = (await snapshot(reader, boardId)).objects.find(object => object.type === point.type);
      expect(placed).toBeTruthy();
      expect(Math.abs(placed.x - point.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(placed.y - point.y)).toBeLessThanOrEqual(1);
    }
    const document = page.getByRole('dialog', { name: 'Document', exact: true });
    await expect(document).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(document).toHaveCount(0);

    const before = await snapshot(reader, boardId);
    await expect(add(reader)).toHaveCount(0);
    await reader.getByRole('button', { name: 'Palette de commandes (Ctrl+K)', exact: true }).click();
    const palette = reader.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole('button', { name: 'Sélection', exact: true })).toBeVisible();
    for (const { label } of points) await expect(palette.getByRole('button', { name: label, exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await canvas(reader).click({ position: { x: 150, y: 135 } });
    expect(await snapshot(reader, boardId)).toEqual(before);
    expect(invited.writes).toEqual([]);

    await page.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('button', { name: 'Fermer le volet', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 750 });
    await add(page).click({ timeout: 5000 });
    await expect(menu(page)).toBeVisible();
    const compactTrigger = await add(page).boundingBox();
    const compactPopup = await menu(page).boundingBox();
    expect(compactTrigger && compactPopup).toBeTruthy();
    expect(compactPopup.x).toBeGreaterThanOrEqual(8);
    expect(compactPopup.x + compactPopup.width).toBeLessThanOrEqual(382);
    expect(compactPopup.y + compactPopup.height).toBeLessThan(compactTrigger.y);
  } finally { await context.close(); }
});

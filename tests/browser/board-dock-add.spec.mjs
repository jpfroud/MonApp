import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openCommandPalette, registerByApi } from './support.mjs';

const add = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true })
  .getByRole('button', { name: 'Plus d’outils', exact: true });
const menu = page => page.getByRole('group', { name: 'Plus d’outils', exact: true });
const item = (page, name) => menu(page).getByRole('region', { name: 'Contenus', exact: true }).getByRole('button', { name: new RegExp(`^${name}`, 'u') });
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
    await expect.poll(() => menu(page).evaluate(panel => panel.getAnimations().length)).toBe(0);
    const trigger = await add(page).boundingBox();
    const popup = await menu(page).boundingBox();
    expect(trigger && popup).toBeTruthy();
    const tools = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
    await expect(tools).toHaveAttribute('aria-orientation', 'vertical');
    const dock = await tools.boundingBox();
    expect(popup.x - dock.x - dock.width).toBeCloseTo(10, 0);
    expect(popup.y).toBeGreaterThanOrEqual(8);
    expect(popup.y + popup.height).toBeLessThanOrEqual(page.viewportSize().height - 8);
    await page.keyboard.press('Tab');
    await expect(item(page, 'Document')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(add(page)).toBeFocused();
    await expect(add(page)).toHaveAttribute('aria-expanded', 'false');

    await add(page).click();
    await expect(menu(page)).toBeVisible();
    await add(page).click();
    await expect(menu(page)).toHaveCount(0);

    await add(page).click();
    await canvas(page).click({ button: 'right', position: { x: 520, y: 500 } });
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

    const choices = [
      { label: 'Carte', type: 'card', open: () => add(page).click(), choice: () => item(page, 'Carte') },
      { label: 'Tableau', type: 'table', open: () => page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click(),
        choice: () => page.getByRole('button', { name: 'Tableau', exact: true }) },
      { label: 'Document', type: 'document', open: () => add(page).click(), choice: () => item(page, 'Document') },
    ];
    for (const [index, { type, open, choice }] of choices.entries()) {
      await open();
      await choice().press('Enter');
      await expect(choice()).toHaveCount(0);
      await expect(menu(page)).toHaveCount(0);
      if (type === 'card') {
        await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
        await page.keyboard.type('Budget');
        await expect(page.getByTestId('canvas-text-editor')).toHaveValue('Budget');
      }
      if (type === 'table') await expect(page.getByTestId('table-cell-editor')).toBeFocused();
      await expect.poll(async () => (await snapshot(reader, boardId)).objects).toHaveLength(type === 'document' ? 2 : index + 1);
      const placed = (await snapshot(reader, boardId)).objects.find(object => object.type === type);
      expect(placed).toBeTruthy();
      const view = owner.view();
      if (type === 'document') {
        // Créé au centre, donc sur le tableau : il entre dans une cellule, qui s’agrandit autour de lui.
        await expect.poll(async () => {
          const { objects } = await snapshot(reader, boardId);
          const inner = objects.find(object => object.type === 'document'), table = objects.find(object => object.type === 'table');
          return inner.x > table.x && inner.y > table.y && inner.x + inner.w < table.x + table.w && inner.y + inner.h < table.y + table.h;
        }).toBe(true);
        continue;
      }
      expect(Math.abs(placed.x + placed.w / 2 - view.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(placed.y + placed.h / 2 - view.y)).toBeLessThanOrEqual(1);
      // Posé sur ce grand tableau, le document entrerait dans sa cellule : il laisse d’abord la place.
      if (type === 'table') {
        await page.keyboard.press('Escape');
        await page.keyboard.press('Delete');
        await expect.poll(async () => (await snapshot(reader, boardId)).objects).toHaveLength(1);
      }
    }
    const document = page.getByRole('dialog', { name: 'Document', exact: true });
    await expect(document).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(document).toHaveCount(0);

    const ownerPalette = await openCommandPalette(page);
    for (const { label } of choices) await expect(ownerPalette.getByRole('button', { name: label, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ownerPalette).toHaveCount(0);

    const before = await snapshot(reader, boardId);
    await expect(add(reader)).toHaveCount(0);
    await openCommandPalette(reader);
    const palette = reader.getByRole('dialog', { name: 'Actions', exact: true });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole('button', { name: 'Sélection', exact: true })).toBeVisible();
    for (const { label } of choices) await expect(palette.getByRole('button', { name: label, exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await canvas(reader).click({ position: { x: 150, y: 135 } });
    expect(await snapshot(reader, boardId)).toEqual(before);
    expect(invited.writes).toEqual([]);

    await expect(page.getByRole('complementary')).toHaveCount(0);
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

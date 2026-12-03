import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const plan = page => page.getByRole('complementary', { name: 'Plan du tableau', exact: true });
const title = page => plan(page).getByRole('heading', { name: 'Plan du tableau', exact: true });
const boardSearch = page => plan(page).getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
const actions = page => page.locator('.canvas-action-row');
const tools = page => page.locator('.canvas-bottom .tool-dock');
const zoom = page => page.locator('.canvas-bottom .zoom-control');

async function openBoard(page) {
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, 'Plan et navigation');
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

for (const viewport of [{ width: 350, height: 640 }, { width: 390, height: 844 }]) {
  test(`the compact Plan takes keyboard focus and conceals the covered controls at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openBoard(page);
    await expect(actions(page)).toBeVisible();
    await expect(tools(page)).toBeVisible();
    await expect(zoom(page)).toBeVisible();
    await button(page, 'Sélection (V)').focus();
    await page.keyboard.press('Control+k');

    const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    const search = palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true });
    await search.focus();
    await search.fill('Plan du tableau');
    await page.keyboard.press('Enter');

    await expect(palette).toHaveCount(0);
    await expect(title(page)).toBeFocused();
    await expect(actions(page)).toBeHidden();
    await expect(tools(page)).toBeHidden();
    await expect(zoom(page)).toBeHidden();
    await expect(button(page, 'Raccourcis clavier')).toBeVisible();

    const tabs = page.getByRole('group', { name: 'Vues du tableau', exact: true });
    const properties = button(tabs, 'Propriétés');
    await properties.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toBeVisible();
    await expect(properties).toBeFocused();
    await expect(tools(page)).toBeVisible();
    await expect(zoom(page)).toBeVisible();
    await expect(actions(page)).toBeVisible();

    const outline = button(tabs, 'Plan du tableau');
    await outline.focus();
    await page.keyboard.press('Enter');
    await expect(title(page)).toBeVisible();
    await expect(outline).toBeFocused();
    await expect(tools(page)).toBeHidden();

    await properties.press('Enter');
    await page.keyboard.press('Control+f');
    await expect(boardSearch(page)).toBeFocused();
    await button(plan(page), 'Fermer le volet').press('Enter');
    await expect(actions(page)).toBeVisible();
    await expect(tools(page)).toBeVisible();
    await expect(zoom(page)).toBeVisible();
  });
}

test('opening the Plan on desktop focuses its title and leaves the board controls available', async ({ page }) => {
  await page.setViewportSize({ width: 840, height: 800 });
  await openBoard(page);
  await button(plan(page), 'Fermer le volet').press('Enter');
  await button(page, 'Afficher le plan du tableau').press('Enter');
  await expect(title(page)).toBeFocused();
  await expect(actions(page)).toBeVisible();
  await expect(tools(page)).toBeVisible();
  await expect(zoom(page)).toBeVisible();
  await page.setViewportSize({ width: 839, height: 800 });
  await expect(title(page)).toBeFocused();
  await expect(actions(page)).toBeHidden();
  await expect(tools(page)).toBeHidden();
  await expect(zoom(page)).toBeHidden();
});

async function openSearchBoard(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Camille Recherche');
  const marker = { id: randomUUID(), type: 'sticky', text: 'Étape distante', x: 12000, y: 8300, w: 200, h: 130 };
  const other = { ...marker, id: randomUUID(), type: 'rect', text: 'Étape proche', x: 40, y: 60 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Recherche sur le canevas', objects: [marker, other] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { marker, view: () => views.at(-1), id: board.id };
}

test('compact search returns to the targeted canvas and remembers filters when the Plan reopens', async ({ page }) => {
  const { marker, view, id } = await openSearchBoard(page, 390);
  const canvas = page.getByTestId('board-canvas');
  const open = button(page, 'Afficher le plan du tableau');
  await open.click();
  await expect(title(page)).toBeFocused();
  await boardSearch(page).fill('etape');
  await button(plan(page), 'Filtres').click();
  const type = plan(page).getByRole('combobox', { name: 'Type d’objet' });
  await type.selectOption('sticky');
  await expect(plan(page).locator('.outline-list > li')).toHaveCount(1);

  await boardSearch(page).press('Enter');
  await expect(canvas).toBeFocused();
  await expect(plan(page)).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
  await expect(tools(page)).toBeVisible();
  await expect(zoom(page)).toBeVisible();
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2, 1);
  await expect.poll(() => view()?.y).toBeCloseTo(marker.y + marker.h / 2, 1);

  await open.click();
  await expect(boardSearch(page)).toHaveValue('etape');
  await expect(type).toHaveValue('sticky');
  await expect(plan(page).locator('.outline-list > li')).toHaveCount(1);
  await button(plan(page), `Afficher ${marker.text} sur le canevas`).click();
  await expect(canvas).toBeFocused();
  await expect(plan(page)).toHaveCount(0);
  await canvas.press('Control+f');
  await expect(boardSearch(page)).toBeFocused();
  await expect(boardSearch(page)).toHaveValue('etape');
  await expect(type).toHaveValue('sticky');
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2, 1);
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBe(true);
  expect((await response.json()).revision).toBe(0);
});

test('desktop search keeps Properties and its focus when a unique result is activated', async ({ page }) => {
  const { marker, view } = await openSearchBoard(page, 840);
  await page.getByTestId('board-canvas').press('Control+f');
  await expect(boardSearch(page)).toBeFocused();
  await boardSearch(page).fill('etape distante');
  await expect(button(plan(page), `Afficher ${marker.text} sur le canevas`)).toHaveCount(0);
  await boardSearch(page).press('Enter');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties.getByRole('heading', { name: 'Propriétés' })).toBeFocused();
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(marker.text);
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2, 1);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('opening the Plan by touch focuses its title and closing restores the tools', async ({ page }) => {
    await openBoard(page);
    await button(page, 'Afficher le plan du tableau').tap();
    await expect(title(page)).toBeFocused();
    await expect(boardSearch(page)).not.toBeFocused();
    await expect(tools(page)).toBeHidden();
    await button(plan(page), 'Fermer le volet').tap();
    await expect(zoom(page)).toBeVisible();
    const hand = button(tools(page), 'Déplacer la vue (H)');
    await hand.tap();
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
  });
});

import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return page.getByTestId('board-canvas');
}

async function objects(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).objects;
}

test('a double click creates and focuses one sticky, and reopens it without creating a duplicate', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Recette');
  const board = await createBoardByApi(page, 'Double-clic sur le canevas');
  const canvas = await openBoard(page, board);
  const editor = page.getByTestId('canvas-text-editor');
  const position = { x: 265, y: 205 };

  await canvas.dblclick({ position });
  await expect(editor).toBeFocused();
  await editor.fill('Préparer le compte rendu');
  await editor.press('Control+Enter');
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'sticky', text: 'Préparer le compte rendu' }]);

  await canvas.dblclick({ position: { x: position.x + 45, y: position.y + 35 } });
  await expect(editor).toHaveValue('Préparer le compte rendu');
  await editor.fill('Envoyer le compte rendu');
  await editor.press('Control+Enter');
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'sticky', text: 'Envoyer le compte rendu' }]);

  const visitor = await browser.newContext({ baseURL });
  try {
    const viewer = await visitor.newPage();
    const email = await registerByApi(viewer, 'Camille Lecture');
    await grantByApi(page, board, email, 'viewer');
    const viewerCanvas = await openBoard(viewer, board);
    await viewerCanvas.dblclick({ position: { x: 65, y: 85 } });
    await expect(viewer.getByTestId('canvas-text-editor')).toHaveCount(0);
    expect(await objects(viewer, board)).toHaveLength(1);
  } finally {
    await visitor.close();
  }
});

test('a double click with the rectangle tool or on its resize handle never adds a sticky', async ({ page }) => {
  await registerByApi(page, 'Alex Recette');
  const board = await createBoardByApi(page, 'Outil actif sur le canevas');
  const canvas = await openBoard(page, board);
  await page.getByRole('button', { name: 'Rectangle (R)', exact: true }).click();
  const position = { x: 265, y: 205 };
  await canvas.dblclick({ position });
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'rect' }]);
  await page.keyboard.press('Escape');
  await canvas.click({ position: { x: position.x + 30, y: position.y + 35 } });
  await canvas.dblclick({ position: { x: position.x - 8, y: position.y } });
  const editor = page.getByTestId('canvas-text-editor');
  if (await editor.isVisible()) {
    await editor.fill('Titre du rectangle');
    await editor.press('Control+Enter');
    await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'rect', text: 'Titre du rectangle' }]);
  } else {
    expect(await objects(page, board)).toMatchObject([{ type: 'rect' }]);
  }
});

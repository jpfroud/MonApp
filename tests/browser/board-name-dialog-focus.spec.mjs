import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi, openCommandPalette } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const nameField = view => view.getByRole('textbox', { name: 'Nom du tableau', exact: true });

async function connected(page) {
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function expectSavedName(page, boardId, name) {
  expect(boardId).toBeTruthy();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.ok()).toBe(true);
  expect((await response.json()).board.name).toBe(name);
}

test('create at 390px focuses the name and submits from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Navigation');
  await page.goto('/');

  const open = button(page, 'Nouveau tableau');
  await open.press('Enter');
  const view = dialog(page, 'Nouveau tableau');
  const name = nameField(view);
  await expect(view).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('');

  const typed = 'Tableau cree au clavier';
  await page.keyboard.type(typed);
  await expect(name).toHaveValue(typed);
  await page.keyboard.press('Enter');

  await expect(view).toHaveCount(0);
  await connected(page);
  await expectSavedName(page, new URL(page.url()).searchParams.get('board'), typed);
});

async function proveRename(page, width, open) {
  const before = 'Tableau de depart';
  const after = 'Tableau renomme au clavier';
  await page.setViewportSize({ width, height: 844 });
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, before);
  await page.goto(`/?board=${boardId}`);
  await connected(page);
  await open(page);

  const view = dialog(page, 'Renommer le tableau');
  const name = nameField(view);
  await expect(view).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(before);

  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type(after);
  await expect(name).toHaveValue(after);
  await page.keyboard.press('Enter');

  await expect(view).toHaveCount(0);
  await expectSavedName(page, boardId, after);
}

test('rename in place from the desktop title selects the existing name and returns to the title', async ({ page }) => {
  const before = 'Tableau de depart';
  const after = 'Tableau renomme au clavier';
  await page.setViewportSize({ width: 1280, height: 844 });
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, before);
  await page.goto(`/?board=${boardId}`);
  await connected(page);
  await button(page.getByRole('heading', { name: before, exact: true }), before).press('Enter');

  const name = nameField(page);
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(before);
  expect(await name.evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd))).toBe(before);
  await page.keyboard.type(after);
  await expect(name).toHaveValue(after);
  await page.keyboard.press('Enter');

  await expect(name).toHaveCount(0);
  await expectSavedName(page, boardId, after);
  await expect(button(page, after)).toBeFocused();
});

test('rename from the actions window focuses the existing name', async ({ page }) => {
  await proveRename(page, 390, async view => {
    await openCommandPalette(view);
    await view.keyboard.type('Renommer le tableau');
    await view.keyboard.press('Enter');
  });
});

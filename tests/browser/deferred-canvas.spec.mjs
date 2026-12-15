import { expect, test } from '@playwright/test';
import { makeBoard, openBoardHistory, register, showBoardOptionsGroup } from './support.mjs';

test('the library defers canvas assets until a board opens and reuses them within the session', async ({ page }) => {
  const canvasScripts = [];
  page.on('response', response => {
    if (/\/assets\/Canvas-[A-Za-z0-9_-]+\.js$/.test(new URL(response.url()).pathname)) canvasScripts.push(response.status());
  });
  await register(page, 'Ana Moreno');
  expect(canvasScripts).toEqual([]);
  await makeBoard(page, 'Chargement du canevas');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  expect(canvasScripts).toEqual([200]);
  await page.locator('.home-mark').click();
  await page.getByRole('button', { name: /^Chargement du canevas/ }).click();
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  expect(canvasScripts).toEqual([200]);
});

test('spreadsheet import and historical preview only fetch their modules when opened', async ({ page }) => {
  const modules = [];
  page.on('response', response => {
    const feature = /\/assets\/(ExcelGridImport|VersionPreview)-[A-Za-z0-9_-]+\.js$/.exec(new URL(response.url()).pathname)?.[1];
    if (feature) modules.push({ feature, status: response.status() });
  });
  const button = (view, name) => view.getByRole('button', { name, exact: true });
  await register(page, 'Malo Chargements');
  const boardId = await makeBoard(page, 'Chargements à la demande');
  const saved = await page.request.post('/api/boards/' + boardId + '/versions', { data: { name: 'État du tableau' } });
  expect(saved.status()).toBe(201);
  expect(modules).toEqual([]);

  async function openWorkbook() {
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, 'Importer un classeur Excel').click();
    const dialog = page.getByRole('dialog', { name: 'Importer un classeur Excel', exact: true });
    await expect(dialog.getByLabel('Classeur Excel', { exact: true })).toBeVisible();
    await button(dialog, 'Fermer').click();
  }
  await openWorkbook();
  await openWorkbook();
  expect(modules).toEqual([{ feature: 'ExcelGridImport', status: 200 }]);

  await openBoardHistory(page);
  const opener = button(page, 'Aperçu de la version État du tableau');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'État du tableau', exact: true });
  await expect(dialog.getByText(/Révision 0.*Lecture seule/u)).toBeVisible();
  expect(modules).toEqual([{ feature: 'ExcelGridImport', status: 200 }, { feature: 'VersionPreview', status: 200 }]);
});

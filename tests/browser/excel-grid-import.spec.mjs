import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { syntheticXlsx } from './fixtures/xlsx.mjs';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const label = 'Importer un classeur Excel';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const grid = scope => scope.getByRole('table', { name: 'Cellules du tableau', exact: true });
const rememberRows = [
  ['Projet', 'Montant', 'Calcul'],
  ['Projet choisi', '12.5', ''],
];

const workbook = syntheticXlsx({ sheets: [
  { name: 'Exemple', rows: '<row><c t="inlineStr"><is><t>Feuille non importée</t></is></c></row>' },
  { name: 'Atelier', rows: '<row><c t="inlineStr"><is><t>Projet</t></is></c><c t="inlineStr"><is><t>Montant</t></is></c>'
    + '<c t="inlineStr"><is><t>Calcul</t></is></c></row><row><c t="inlineStr"><is><t>Projet choisi</t></is></c>'
    + '<c><f>10+2.5</f><v>12.5</v></c><c><f>AucuneValeur()</f></c></row>' },
] });

test('le classeur reste local jusqu’à l’insertion de la feuille choisie et la grille est collaborative', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Malo Excel'), registerByApi(reader, 'Ana Lecture Excel')]);
    const created = await page.request.post('/api/boards', { data: { name: 'Import du classeur' } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const fetchScene = async () => {
      const response = await reader.request.get('/api/boards/' + board.id);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const broadcasts = [];
    reader.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const event = JSON.parse(String(payload));
      if (event.type === 'op') broadcasts.push(event);
      if (event.type === 'ops') broadcasts.push(...event.operations);
    }));
    for (const actor of [page, reader]) {
      await actor.goto('/?board=' + board.id);
      await expect(actor.locator('#connection-status')).toContainText('En direct');
    }
    const initial = await fetchScene();
    expect(initial.objects).toEqual([]);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Insérer et importer');
    await expect(button(reader, label)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await reader.keyboard.press('Escape');

    async function openImport() {
      const options = button(page, 'Options du tableau');
      await options.focus();
      await page.keyboard.press('Enter');
      await showBoardOptionsGroup(page, 'Insérer et importer', 'keyboard');
      await button(page, label).focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      await expect(dialog).toBeVisible();
      return dialog;
    }
    const sheetPicker = dialog => dialog.getByRole('combobox', { name: 'Feuille de calcul', exact: true });
    const selectFile = dialog => dialog.getByLabel('Classeur Excel', { exact: true }).setInputFiles({
      name: 'atelier.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(workbook),
    });

    let dialog = await openImport();
    await expect(button(dialog, 'Importer la feuille')).toBeDisabled();
    await selectFile(dialog);
    await expect(sheetPicker(dialog)).toHaveValue('1');
    await expect(dialog.getByRole('columnheader', { name: 'Feuille non importée', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button(page, 'Options du tableau')).toBeFocused();
    expect((await fetchScene()).revision).toBe(initial.revision);

    dialog = await openImport();
    await selectFile(dialog);
    const picker = sheetPicker(dialog);
    await expect(picker).toHaveValue('1');
    await picker.focus();
    await page.keyboard.press('ArrowDown');
    await expect(picker).toHaveValue('2');
    await expect(dialog.getByRole('status')).toContainText('Une formule sans valeur enregistrée restera vide.');
    await expect(dialog.getByRole('cell', { name: 'Projet choisi', exact: true })).toBeVisible();
    expect((await fetchScene()).objects).toEqual([]);
    await button(dialog, 'Importer la feuille').focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await fetchScene()).objects.length).toBe(1);
    const imported = (await fetchScene()).objects[0];
    expect(imported.type).toBe('table');
    expect(parseTableText(imported.text)).toEqual(rememberRows);
    await expect.poll(() => broadcasts.some(event => event.op?.object?.id === imported.id)).toBe(true);

    await reader.goto('/?board=' + board.id + '#object=' + imported.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader);
    await expect(grid(reader).getByText('Projet choisi', { exact: true })).toBeVisible();
    await expect(button(reader, 'Enregistrer les cellules')).toHaveCount(0);
    await showObjectProperties(page);
    await grid(page).getByRole('textbox', { name: 'Cellule A2', exact: true }).fill('Projet modifié');
    await button(page, 'Enregistrer les cellules').click();
    await expect(grid(reader).getByText('Projet modifié', { exact: true })).toBeVisible();
    await expect.poll(async () => parseTableText((await fetchScene()).objects[0].text)[1][0]).toBe('Projet modifié');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(grid(reader).getByText('Projet choisi', { exact: true })).toBeVisible();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await fetchScene()).objects.length).toBe(0);
    await expect(grid(reader)).toHaveCount(0);
  } finally {
    await readerContext.close();
  }
});

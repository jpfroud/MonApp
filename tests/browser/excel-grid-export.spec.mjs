import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { applyTableFormulas, parseTableFormula } from '../../server/table-formula.mjs';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const properties = tab => tab.getByRole('region', { name: 'Données du tableau', exact: true });
const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const title = 'Importer un classeur Excel';

async function downloadGrid(tab) {
  const [file] = await Promise.all([
    tab.waitForEvent('download'), button(properties(tab), 'Exporter en Excel').click(),
  ]);
  expect(file.suggestedFilename()).toBe('tableau.xlsx');
  return readFile(await file.path());
}

test('Excel exports the visible account’s full grid and round-trips draft values without executable cells', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Malo Export Excel'), registerByApi(reader, 'Ana Lecture Excel')]);
    const fields = ['text', 'decimal', 'date', 'decimal', 'text'].map(kind => ({ id: randomUUID(), kind }));
    fields[3].formula = parseTableFormula('B * 2', fields, 3);
    const rows = applyTableFormulas([
      ['Projet', 'Prix', 'Échéance', 'Total', 'Texte'],
      ['Nord', '12,5', '2032-04-04', '', ' =1+2 & <f> '],
      ['Sud', '12345678901234567', '1899-12-31', '', '+0012'],
      ['Est', '0,125', '1900-03-01', '', '-007'],
      ['Ouest', '0', '1900-02-28', '', '@client_x000D_x000A_\r\nSuite\u000b🚀'],
    ], fields);
    const object = { id: randomUUID(), type: 'table', x: 30, y: 50, w: 570, h: 320, text: serializeTableText(rows) };
    const response = await page.request.post('/api/boards/import', { data: {
      name: 'Export de la grille', objects: [object], ...portableTableFields([{ objectId: object.id, fields }]),
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const url = '/?board=' + board.id + '#object=' + object.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    for (const actor of [page, reader]) {
      await expect(actor.locator('#connection-status')).toContainText('En direct');
      await showObjectProperties(actor);
      await expect(properties(actor).getByRole('columnheader', { name: /^B\s*Décimal$/u })).toBeVisible();
    }
    const edit = properties(page);
    const cell = address => edit.getByRole('textbox', { name: 'Cellule ' + address, exact: true });
    await cell('B2').fill('15,25');
    await expect(cell('D2')).toHaveValue('30.5');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('Nord');
    await expect(cell('A3')).toHaveCount(0);

    const draft = await downloadGrid(page);
    const published = await downloadGrid(reader);
    const scenePath = '/api/boards/' + board.id;
    async function scene() {
      const current = await reader.request.get(scenePath);
      expect(current.status()).toBe(200);
      return current.json();
    }
    expect(await scene()).toMatchObject({ revision: 0, objects: [object] });
    await expect(button(properties(reader), 'Enregistrer les cellules')).toHaveCount(0);

    const xmlOf = bytes => strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
    expect(xmlOf(draft)).toContain('<c r="D2"><v>30.5</v></c>');
    expect(xmlOf(published)).toContain('<c r="D2"><v>25</v></c>');
    expect(xmlOf(draft)).not.toMatch(/<f(?:\s|>)/u);

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, title).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByLabel('Classeur Excel', { exact: true }).setInputFiles({
      name: 'tableau.xlsx', mimeType: workbookType, buffer: draft,
    });
    const picker = dialog.getByRole('combobox', { name: 'Feuille de calcul', exact: true });
    await expect(picker.locator('option')).toHaveText(['Grille']);
    await expect(dialog.getByRole('cell', { name: '2032-04-04', exact: true })).toBeVisible();
    await expect(dialog.getByRole('cell', { name: '12345678901234567', exact: true })).toBeVisible();
    await expect(dialog.getByRole('status')).toHaveText('5 lignes, 5 colonnes.');
    await button(dialog, 'Importer la feuille').click();
    await expect(dialog).toHaveCount(0);
    // La feuille se pose à côté de la grille, sans entrer dans une cellule ni la changer.
    await expect.poll(async () => (await scene()).objects.length).toBe(2);
    const { objects } = await scene();
    const sheet = objects.find(item => item.id !== object.id);
    expect(sheet.x >= object.x + object.w || sheet.x + sheet.w <= object.x || sheet.y >= object.y + object.h || sheet.y + sheet.h <= object.y).toBe(true);
    expect(objects.find(item => item.id === object.id)).toEqual(object);
    expect(parseTableText(objects.find(item => item.id !== object.id).text)).toEqual([
      rows[0], ['Nord', '15.25', '2032-04-04', '30.5', rows[1][4]],
      rows[2], ['Est', '0.125', '1900-03-01', '0.25', '-007'], rows[4],
    ]);
  } finally { await context.close(); }
});

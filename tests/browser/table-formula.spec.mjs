import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

test('row formulas preview, publish, and recalculate after moving a numeric source', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lou Calcul'), registerByApi(reader, 'Ari Lecture')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300,
      text: serializeTableText([['Quantité', 'Prix', 'Total'], ['2', '1,25', ''], ['3', '2', '']]) };
    const fields = Array.from({ length: 3 }, () => ({ id: randomUUID(), kind: 'decimal' }));
    const response = await page.request.post('/api/boards/import', {
      data: { name: 'Calculs par ligne', objects: [object], tableFields: [{ objectId: object.id, fields }] },
    });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const url = '/?board=' + board.id + '#object=' + object.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await Promise.all([page, reader].map(tab => expect(tab.locator('#connection-status')).toContainText('En direct')));
    await Promise.all([page, reader].map(tab => showObjectProperties(tab)));
    const properties = tab => tab.getByRole('region', { name: 'Données du tableau', exact: true });
    const owner = properties(page);
    const observer = properties(reader).getByRole('table', { name: 'Cellules du tableau' });
    const cell = address => owner.getByRole('textbox', { name: 'Cellule ' + address, exact: true });
    const save = owner.getByRole('button', { name: 'Enregistrer les cellules', exact: true });

    await owner.getByText('Modifier les colonnes du tableau', { exact: true }).click();
    const columns = owner.getByRole('combobox', { name: 'Colonne à modifier dans le tableau' });
    await columns.selectOption('2');
    const expression = owner.getByRole('textbox', { name: 'Formule par ligne' });
    await expression.fill('A * B + 1');
    await owner.getByRole('button', { name: 'Appliquer au brouillon' }).click();
    await expect(cell('C2')).toHaveValue('3.5');
    await expect(cell('C2')).not.toBeEditable();
    await expect(observer.getByText('3.5', { exact: true })).toHaveCount(0);
    await save.click();
    await expect(observer.getByText('3.5', { exact: true })).toBeVisible();

    await columns.selectOption('0');
    await owner.getByRole('button', { name: 'Déplacer après', exact: true }).click();
    await columns.selectOption('2');
    await expect(expression).toHaveValue('B * A + 1');
    await cell('B2').fill('4');
    await expect(cell('C2')).toHaveValue('6');
    await save.click();
    await expect(observer.getByText('6', { exact: true })).toBeVisible();

    await page.reload();
    await showObjectProperties(page);
    await expect(cell('B2')).toHaveValue('4');
    await expect(cell('C2')).toHaveValue('6');
    await expect(cell('C2')).not.toBeEditable();
  } finally { await context.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const rows = [
  ['Projet', 'Montant', 'Échéance', 'Lot'],
  ['Aube', '12,5', '2026-05-01', 'Équipe nord'],
  ['Bêta', '8', '2026-04-15', 'Équipe nord'],
  ['Chêne', '20.25', '2026-07-01', 'ÉQUIPE NORD'],
  ['Dune', '10,50', '2026-06-01', 'Équipe nord'],
  ['Escalier', '24', '2026-05-20', 'Équipe sud'],
];

const button = (view, name) => view.getByRole('button', { name, exact: true });
const combo = (view, name) => view.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function expectSourceRows(view, positions) {
  const cells = grid(view).getByRole('textbox', { name: /^Cellule A\d+$/u });
  await expect.poll(() => cells.evaluateAll(inputs => inputs.map(input => input.getAttribute('aria-label'))))
    .toEqual(positions.map(position => `Cellule A${position}`));
}

test('advanced typed filters stay local and a filtered draft keeps its source row until saving', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Sam Organise'), registerByApi(reader, 'Nour Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: serializeTableText(rows) };
    const fields = ['text', 'decimal', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Recette des filtres avancés', objects: [object], tableFields: [{ objectId: object.id, fields }],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const [edit, viewOnly] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await page.bringToFront();
    const quickSearch = edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    await quickSearch.fill('equipe nord');
    await combo(edit, 'Colonne du tri').selectOption('1');
    await combo(edit, 'Sens du tri').selectOption('desc');
    await expectSourceRows(edit, [1, 4, 2, 5, 3]);

    await edit.getByText('Filtres avancés', { exact: true }).click();
    const combine = combo(edit, 'Combiner les filtres');
    await expect(combine).toHaveValue('all');
    const add = button(edit, 'Ajouter un filtre');
    await add.click();
    const first = edit.getByRole('group', { name: 'Filtre 1', exact: true });
    await combo(first, 'Colonne du filtre 1').selectOption({ label: 'Montant' });
    await combo(first, 'Opérateur du filtre 1').selectOption('greater');
    await first.getByLabel('Valeur du filtre 1', { exact: true }).fill('10,5');
    await expectSourceRows(edit, [1, 4, 2]);

    await add.click();
    const second = edit.getByRole('group', { name: 'Filtre 2', exact: true });
    await combo(second, 'Colonne du filtre 2').selectOption({ label: 'Échéance' });
    await combo(second, 'Opérateur du filtre 2').selectOption('less');
    const date = second.getByLabel('Valeur du filtre 2', { exact: true });
    await expect(date).toHaveAttribute('type', 'date');
    await date.fill('2026-06-01');
    await expectSourceRows(edit, [1, 2]);
    await combine.selectOption('any');
    await expectSourceRows(edit, [1, 4, 2, 3]);

    await button(first, 'Supprimer le filtre 1').click();
    await expect(second).toHaveCount(0);
    await expect(first.getByLabel('Valeur du filtre 1', { exact: true })).toHaveValue('2026-06-01');
    await expect(quickSearch).toHaveValue('equipe nord');
    await expectSourceRows(edit, [1, 2, 3]);
    await expect(grid(viewOnly).getByRole('cell', { name: 'Escalier', exact: true })).toBeVisible();

    const changedDate = '2026-08-19';
    const sourceCell = grid(edit).getByRole('textbox', { name: 'Cellule C2', exact: true });
    await sourceCell.fill(changedDate);
    await expect(sourceCell).toHaveValue(changedDate);
    await expectSourceRows(edit, [1, 2, 3]);
    const boardPath = `/api/boards/${board.id}`;
    const initialScene = await reader.request.get(boardPath);
    expect(initialScene.status()).toBe(200);
    expect(await initialScene.json()).toMatchObject({ revision: 0, objects: [object] });

    await button(edit, 'Enregistrer les cellules').click();
    await expectSourceRows(edit, [1, 3]);
    await expect(grid(viewOnly).getByRole('cell', { name: changedDate, exact: true })).toBeVisible();
    const changedText = serializeTableText(rows.map((row, index) => index === 1 ? [row[0], row[1], changedDate, row[3]] : row));
    const finalScene = await reader.request.get(boardPath);
    expect(finalScene.status()).toBe(200);
    expect(await finalScene.json()).toMatchObject({ revision: 1, objects: [{ ...object, text: changedText }] });
  } finally {
    await context.close();
  }
});

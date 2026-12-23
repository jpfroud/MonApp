import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'Code', 'Coût', 'Commentaire'],
  ['Alpha', 'Phase retenue', '10', 'Priorité'],
  ['Bêta', 'Phase exclue', '20', 'Phase retenue'],
  ['Delta', 'Phase retenue', '30', 'Prévu'],
];
const finalRows = initial.map(([project, code, , comment]) => [code, project, comment]);
const originalText = serializeTableText(initial);
const finalText = serializeTableText(finalRows);
const structureLabel = 'Modifier les colonnes du tableau';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const columns = view => grid(view).getByRole('columnheader');
const cell = (view, address) => grid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const readCell = (view, text) => grid(view).getByRole('cell', { name: text, exact: true });
const columnToChange = view => combo(view, 'Colonne à modifier dans le tableau');
const filterColumn = view => combo(view, 'Colonne du filtre');
const deleteColumn = view => button(view, 'Supprimer la colonne');
const save = view => button(view, 'Enregistrer les cellules');

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function exportRows(page, view) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(view, 'Exporter en CSV').click()]);
  expect(download.suggestedFilename()).toBe('tableau.csv');
  return (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/u, '').trimEnd().split('\r\n');
}

test('moving and deleting table columns are guarded structural edits that keep logical filters and a canonical CSV', async ({ page, browser, baseURL }) => {
  test.setTimeout(115_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Structure'), registerByApi(reader, 'Ari Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 25, y: 40, w: 520, h: 280, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Colonnes de structure', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const sent = [];
    const observe = (tab, actor) => tab.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type?.startsWith('op')) sent.push({ actor, frame });
        peer.send(message);
      });
      peer.onMessage(message => route.send(message));
    });
    await Promise.all([observe(page, 'writer'), observe(reader, 'reader')]);
    async function snapshot() {
      const response = await reader.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    // Une colonne retirée emporte sa largeur.
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text, ...(text === finalText && { w: 390 }) }] });
    const [edit, readOnly] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await expect(readOnly.getByText(structureLabel, { exact: true })).toHaveCount(0);
    await expect(save(readOnly)).toHaveCount(0);
    await expect(columns(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(readCell(readOnly, 'Coût')).toBeVisible();

    await filterColumn(edit).selectOption('1');
    const filter = edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    await filter.fill('phase retenue');
    await edit.getByText('Colonnes affichées', { exact: true }).click();
    await edit.getByRole('checkbox', { name: 'Afficher la colonne C', exact: true }).uncheck();
    await button(edit, 'Monter la colonne D').click();
    await expect(columns(edit)).toHaveText(['A', 'D', 'B']);

    await edit.getByText(structureLabel, { exact: true }).click();
    await columnToChange(edit).selectOption('1');
    await button(edit, 'Déplacer après').click();
    await expect(filterColumn(edit)).toHaveValue('2');
    await expect(cell(edit, 'C2')).toHaveValue('Phase retenue');
    await columnToChange(edit).selectOption('2');
    await button(edit, 'Déplacer avant').click();
    await expect(filterColumn(edit)).toHaveValue('1');
    await columnToChange(edit).selectOption('1');
    await button(edit, 'Déplacer avant').click();
    await expect(filterColumn(edit)).toHaveValue('0');
    await expect(filter).toHaveValue('phase retenue');
    await expect(cell(edit, 'A1')).toHaveValue('Code');
    await expect(cell(edit, 'B1')).toHaveValue('Projet');
    await expect(cell(edit, 'A2')).toHaveValue('Phase retenue');
    await expect(cell(edit, 'B3')).toHaveCount(0);
    await expect(cell(edit, 'B4')).toHaveValue('Delta');

    await columnToChange(edit).selectOption('2');
    await deleteColumn(edit).click();
    await expect(columns(edit)).toHaveText(['B', 'C', 'A']);
    await expect(cell(edit, 'C1')).toHaveValue('Commentaire');
    await expect(cell(edit, 'C2')).toHaveValue('Priorité');
    await expect(cell(edit, 'D2')).toHaveCount(0);
    await expect(filterColumn(edit)).toHaveValue('0');
    await expect(columns(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(readCell(readOnly, 'Coût')).toBeVisible();
    expect(await exportRows(page, edit)).toEqual(finalRows.map(row => row.map(value => `"${value}"`).join(',')));
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await save(edit).click();
    await expect(edit.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect.poll(snapshot).toEqual(scene(1, finalText));
    await expect(columns(readOnly)).toHaveText(['A', 'B', 'C']);
    await expect(readCell(readOnly, 'Coût')).toHaveCount(0);
    await expect(readCell(readOnly, 'Bêta')).toBeVisible();
    await expect(readCell(readOnly, 'Prévu')).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ actor: 'writer', frame: {
      type: 'op', op: { kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: finalText } },
    } });

    await columnToChange(edit).selectOption('0');
    await deleteColumn(edit).click();
    await expect(filterColumn(edit)).toHaveValue('');
    await columnToChange(edit).selectOption('0');
    await deleteColumn(edit).click();
    await expect(columns(edit)).toHaveText(['A']);
    await expect(deleteColumn(edit)).toBeDisabled();
    expect(await snapshot()).toEqual(scene(1, finalText));
    await button(edit, 'Annuler le brouillon').click();
    await expect(filterColumn(edit)).toHaveValue('0');
    await expect(filter).toHaveValue('phase retenue');
    await expect(columns(edit)).toHaveText(['B', 'C', 'A']);
    expect(sent).toHaveLength(1);

    await reader.reload();
    await showObjectProperties(reader);
    await expect(columns(readOnly)).toHaveText(['A', 'B', 'C']);
    await expect(readCell(readOnly, 'Commentaire')).toBeVisible();
    await expect(readOnly.getByText(structureLabel, { exact: true })).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(snapshot).toEqual(scene(2, originalText));
    await expect(columns(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(readCell(readOnly, 'Coût')).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ actor: 'writer', frame: {
      type: 'op', op: { kind: 'update', objectId: object.id, expectedText: finalText, patch: { text: originalText } },
    } });
  } finally {
    await context.close();
  }
});

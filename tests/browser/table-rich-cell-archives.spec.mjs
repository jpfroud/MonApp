import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { chooseLibraryImport, registerByApi, openExport, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const online = page => expect(page.locator('#connection-status')).toContainText('En direct');
const boardPath = id => `/api/boards/${id}`;
const cellFormatsHeader = 'x-monapp-native-archive-cell-formats';

async function assertRenderedCell(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await online(page);
  await showObjectProperties(page);
  const table = page.getByRole('table', { name: 'Cellules du tableau', exact: true });
  await expect(table.getByText('Préparer', { exact: true })).toHaveCSS('font-weight', '700');
  await expect(table.getByRole('textbox', { name: 'Cellule B2', exact: true })).toHaveValue('2026-12-05');
}

for (const version of [2, 3]) {
  test(`V${version} cell formatting survives JSON download and import${version === 3 ? ' and board duplication' : ''}`, async ({ page }) => {
    await registerByApi(page, 'Célia Cellules portables');
    const identity = await page.request.get('/api/auth/me');
    expect(identity.status()).toBe(200);
    const { user } = await identity.json();
    const headers = { 'x-monapp-account': user.id, [cellFormatsHeader]: '1' };
    const basis = 'Préparer l’atelier';
    const table = { id: randomUUID(), type: 'table', x: 30, y: 55, w: 520, h: 300,
      text: serializeTableText([['Projet', 'Échéance'], [basis, '2026-12-05']]) };
    const fields = [{ id: randomUUID(), kind: 'text' }, { id: randomUUID(), kind: 'date' }];
    const rowLayout = { ids: [randomUUID()], edges: [] };
    const tableTextFormats = [{ objectId: table.id, format: { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[0].id,
      format: { basis, runs: [{ start: 0, end: 8, bold: true, family: 'serif' }] } }] } }];
    const grid = { id: randomUUID(), type: 'frame', x: 600, y: 65, w: 360, h: 80, text: 'Zone portative' };
    const portable = { textFormats: [], tableTextFormats, tableFields: [{ objectId: table.id, fields }],
      tableRowLayouts: [{ objectId: table.id, rowLayout }],
      ...(version === 3 && { gridAreas: [{ objectId: grid.id, noteIds: [] }] }) };
    const created = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version, name: 'Cellules portables', scene: {
        objects: version === 3 ? [table, grid] : [table], ...portable,
      },
    } });
    expect(created.status()).toBe(201);
    const { board: original } = await created.json();

    await page.goto(`/?board=${original.id}`);
    await online(page);
    await button(page, 'Options du tableau').click();
    const exporter = await openExport(page, 'Exporter le tableau (JSON)');
    const [download, exportRequest] = await Promise.all([
      page.waitForEvent('download'),
      page.waitForRequest(request => new URL(request.url()).pathname === `${boardPath(original.id)}/native-archive` && request.method() === 'GET'),
      button(exporter, 'Exporter le tableau (JSON)').click(),
    ]);
    expect(await exportRequest.allHeaders()).toMatchObject({ ...headers, 'x-monapp-native-archive-version': '3' });
    const buffer = await readFile(await download.path());
    const file = JSON.parse(buffer.toString('utf8'));
    expect(file).toMatchObject({ format: 'canevif-board', version, scene: portable });
    expect(file).not.toHaveProperty('objects');
    if (version === 2) expect(file.scene).not.toHaveProperty('gridAreas');

    await page.goto('/');
    await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
    const dialog = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
    await dialog.getByLabel('Fichier JSON', { exact: true }).setInputFiles({
      name: download.suggestedFilename(), mimeType: 'application/json', buffer,
    });
    const [imported] = await Promise.all([
      page.waitForResponse(item => new URL(item.url()).pathname === '/api/boards/import' && item.request().method() === 'POST'),
      button(dialog, 'Importer').click(),
    ]);
    expect(imported.status()).toBe(201);
    expect(await imported.request().allHeaders()).toMatchObject(headers);
    const submitted = imported.request().postDataJSON();
    expect(submitted).not.toHaveProperty('objects');
    expect(submitted).toMatchObject({ version, importId: expect.any(String), scene: portable });
    const { board: restored } = await imported.json();
    expect(restored.id).not.toBe(original.id);
    await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(restored.id);
    await assertRenderedCell(page, restored.id, table.id);

    if (version === 3) {
      await button(page, 'Options du tableau').click();
      const manage = await showBoardOptionsGroup(page, 'Gérer le tableau');
      await button(manage, 'Dupliquer').click();
      const [duplicated] = await Promise.all([
        page.waitForResponse(item => new URL(item.url()).pathname === `${boardPath(restored.id)}/duplicate` && item.request().method() === 'POST'),
        page.getByRole('dialog', { name: 'Dupliquer le tableau', exact: true }).getByRole('button', { name: 'Dupliquer', exact: true }).click(),
      ]);
      expect(duplicated.status()).toBe(201);
      const { board: copy } = await duplicated.json();
      expect(copy.id).not.toBe(restored.id);
      await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(copy.id);
      await assertRenderedCell(page, copy.id, table.id);
      const copied = await page.request.get(`${boardPath(copy.id)}/native-archive`, { headers: { ...headers, 'x-monapp-native-archive-version': '3' } });
      expect(copied.status()).toBe(200);
      await expect(copied.json()).resolves.toMatchObject(portable);
    }
  });
}

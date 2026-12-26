import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { readDelimitedRows } from '../../src/table.ts';
import { createBoardByApi, openCommandPalette, registerByApi, openExport, showBoardOptionsGroup } from './support.mjs';

const exportLabel = 'Exporter l’organigramme en CSV';
const importLabel = 'Importer un organigramme CSV';
const button = (view, name) => view.getByRole('button', { name, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('an allowed reader exports a native hierarchy, which the owner can reimport, and a restriction blocks further export', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(page, 'Alix Édition'), registerByApi(reader, 'Camille Lecture')]);
    const [{ user: owner }, { user: observer }] = await Promise.all([
      page.request.get('/api/auth/me').then(json), reader.request.get('/api/auth/me').then(json),
    ]);
    const headers = { 'X-Canevif-Account': owner.id };
    const { organization } = await json(await page.request.post('/api/organizations', {
      headers, data: { name: 'Organisation des organigrammes' },
    }), 201);
    const org = '/api/organizations/' + organization.id;
    const { space } = await json(await page.request.post(org + '/spaces', { headers, data: { name: 'Équipe' } }), 201);
    const { token } = await json(await page.request.post(org + '/invites', { headers }), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put('/api/spaces/' + space.id + '/members/' + observer.id, { headers, data: { role: 'viewer' } }));
    const policy = org + '/classification';
    const initialLabel = { id: 'orgchart', name: 'Organigrammes', description: '', color: 'teal', guidelineUrl: null };
    async function publish(restrictReplication) {
      const { state } = await json(await page.request.get(policy, { headers }));
      const { state: draft } = await json(await page.request.put(policy, { headers, data: {
        expectedVersion: state.version, catalog: {
          labels: [{ ...initialLabel, ...(restrictReplication && { restrictReplication }) }], defaultId: initialLabel.id,
        },
      } }));
      await json(await page.request.post(policy + '/publish', { headers, data: { expectedVersion: draft.version } }));
    }

    await publish(false);
    const person = (text, y) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x: -80, y, w: 160, h: 65, text });
    const lead = { ...person('Camille\nDirection', -160), linkUrl: 'https://excluded.example.test/' };
    const manager = person('Camille\nSoutien', -35);
    const report = person('Noémie\nÉquipe "Sud", France', 90);
    const link = (from, to) => ({
      id: randomUUID(), type: 'connector', fromId: from.id, toId: to.id, x: 0, y: from.y, w: 0, h: to.y - from.y,
      lineAnchors: 'outline', lineEndArrow: 'none', layer: -1,
    });
    const links = [link(lead, manager), link(manager, report)];
    const { boards: [board] } = await json(await page.request.post('/api/boards/import-batch', { headers, data: {
      importId: randomUUID(), spaceId: space.id, boards: [{ name: 'Source exclue du fichier', objects: [lead, manager, report, ...links] }],
    } }), 201);
    const path = '/api/boards/' + board.id;
    const snapshot = () => reader.request.get(path).then(json);
    const before = await snapshot();
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await reader.getByTestId('board-canvas').press('ControlOrMeta+a');
    await button(reader, 'Options du tableau').click();
    await openExport(reader, exportLabel);
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, exportLabel).press('Enter')]);
    expect(download.suggestedFilename()).toBe('organigramme.csv');
    const csv = await readFile(await download.path(), 'utf8');
    expect(readDelimitedRows(csv.replace(/^\uFEFF/u, ''), ',')).toEqual([
      ['PersonID', 'SupervisorID', 'Name', 'Title'],
      [lead.id, '', 'Camille', 'Direction'],
      [manager.id, lead.id, 'Camille', 'Soutien'],
      [report.id, manager.id, 'Noémie', 'Équipe "Sud", France'],
    ]);
    for (const value of [board.name, lead.linkUrl, ...links.map(connector => connector.id)]) expect(csv).not.toContain(value);

    await publish(true);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Exporter');
    await expect(reader.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toBeVisible();
    await expect(button(reader, exportLabel)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    if (await reader.locator('#board-options-panel').isVisible()) await reader.keyboard.press('Escape');
    await expect(reader.locator('#board-options-panel')).toHaveCount(0);
    await openCommandPalette(reader);
    const palette = reader.getByRole('dialog', { name: 'Actions', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une action' }).fill(exportLabel);
    await expect(palette.getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
    expect(downloads).toHaveLength(1);
    const source = await snapshot();
    expect(source.board.classification.restrictReplication).toBe(true);
    expect(source.revision).toBe(before.revision);
    expect(source.objects).toEqual(before.objects);

    const other = await createBoardByApi(page, 'Organigramme réimporté');
    await page.goto('/?board=' + other);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, importLabel).click();
    const dialog = page.getByRole('dialog', { name: importLabel, exact: true });
    await dialog.getByLabel('Fichier CSV').setInputFiles({ name: 'organigramme.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(button(dialog, 'Prévisualiser')).toBeEnabled();
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('status')).toHaveText('3 personnes');
    await button(dialog, 'Insérer l’organigramme').click();
    await expect(dialog).toHaveCount(0);
    const { objects, revision } = await json(await page.request.get('/api/boards/' + other));
    expect(revision).toBe(5);
    expect(objects).toHaveLength(5);
    const labels = new Map(objects.map(object => [object.id, object.text]));
    const hierarchy = objects.filter(object => object.type === 'connector').map(edge => [labels.get(edge.fromId), labels.get(edge.toId)]);
    expect(hierarchy).toHaveLength(2);
    expect(hierarchy).toEqual(expect.arrayContaining([[lead.text, manager.text], [manager.text, report.text]]));
    const originalIds = new Set([lead.id, manager.id, report.id, ...links.map(connector => connector.id)]);
    expect(objects.every(object => !originalIds.has(object.id))).toBe(true);
  } finally { await context.close(); }
});

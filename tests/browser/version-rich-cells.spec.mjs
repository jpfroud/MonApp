import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showObjectProperties, openVersionHistory, openVersionDetails } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const liveStatus = page => page.locator('#connection-status');
const compareLabel = 'Comparer au tableau actuel';
const changeLabel = 'Mise en forme des cellules modifiée';
const cellName = 'Préparer';
const savedColor = 'rgb(50, 22, 117)';
const currentColor = 'rgb(50, 104, 55)';

test.use({ serviceWorkers: 'block' });

test('a private version shows and compares confirmed cell styles, then restores them in a separate board', async ({ baseURL, page }) => {
  await registerByApi(page, 'Noa Historique');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const pins = { 'X-Canevif-Account': user.id };
  const fields = ['text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  const rowLayout = { ids: [randomUUID()], edges: [] };
  const label = { basis: cellName, runs: [{ start: 0, end: cellName.length, color: '#321675' }] };
  const table = { id: randomUUID(), type: 'table', x: 30, y: 80, w: 440, h: 220,
    text: serializeTableText([['Sujet', 'Points'], [cellName, '12']]) };
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone de contrôle', x: 0, y: 0, w: 480, h: 350 };
  const seeded = await page.request.post('/api/boards/import', {
    headers: { ...pins, 'X-Canevif-Native-Archive-Cell-Formats': '1' },
    data: { format: 'canevif-board', version: 2, name: 'Cellules historiques', scene: {
      objects: [frame, table], textFormats: [], tableFields: [{ objectId: table.id, fields }],
      tableRowLayouts: [{ objectId: table.id, rowLayout }],
      tableTextFormats: [{ objectId: table.id, format: { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[0].id, format: label }] } }],
    } },
  });
  expect(seeded.status()).toBe(201);
  const { board } = await seeded.json();
  const boardPath = `/api/boards/${board.id}`;
  const versionName = 'Style avant réunion';
  let simulatePreviousServer = false;
  let legacyReads = 0;
  await page.route(url => url.pathname.startsWith(`${boardPath}/versions/`) && !url.search, async route => {
    if (!simulatePreviousServer || route.request().method() !== 'GET') return route.continue();
    const original = await route.fetch();
    const { tableTextFormats: supported, ...previous } = await original.json();
    expect(Array.isArray(supported)).toBe(true);
    legacyReads += 1;
    await route.fulfill({ status: original.status(), headers: { 'Cache-Control': 'no-store' }, json: previous });
  });
  await page.goto(`/?board=${board.id}#object=${table.id}`);
  await expect(liveStatus(page)).toContainText('En direct');
  const liveGrid = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await showObjectProperties(page);
  await expect(liveGrid.getByText(cellName, { exact: true })).toHaveCSS('color', savedColor);
  await button(await openVersionHistory(page), 'Enregistrer une version').click();
  const save = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
  await save.getByLabel('Nom de la version', { exact: true }).fill(versionName);
  const savedResponse = page.waitForResponse(item => new URL(item.url()).pathname === `${boardPath}/versions` && item.request().method() === 'POST');
  await button(save, 'Enregistrer la version').click();
  const saved = await savedResponse;
  expect(saved.status()).toBe(201);
  const { version } = await saved.json();
  const versionPath = `${boardPath}/versions/${version.id}`;

  const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
  expect(Boolean(cookie)).toBe(true);
  const peer = connectBoard(baseURL, board.id, `${cookie.name}=${cookie.value}`,
    [['account', user.id], ['richText', '1'], ['richTextCells', '1']]);
  try {
    await peer.open;
    const { draftScope, revision } = await peer.next(item => item.type === 'snapshot');
    const layout = await page.request.get(`${boardPath}/table-fields/${table.id}`, {
      headers: { ...pins, 'X-Canevif-Table-Relations': '1' },
    });
    expect(layout.status()).toBe(200);
    const op = { id: randomUUID(), objectId: table.id, observedRevision: revision, expectedTableFields: await layout.json(),
      rowId: rowLayout.ids[0], columnId: fields[0].id, expectedText: cellName, text: cellName,
      expectedTextFormat: { version: 1, label }, textFormat: { version: 1, label: { ...label, runs: [{ ...label.runs[0], color: '#326837' }] } } };
    peer.send({ type: 'op-rich-cell', draftScope, op });
    const committed = await peer.next(item => item.op?.id === op.id || item.opId === op.id);
    expect(committed.type).toBe('op');
    expect(committed.revision).toBe(version.revision + 1);
  } finally { await peer.close(); }

  const response = page.waitForResponse(item => new URL(item.url()).pathname === versionPath && item.request().method() === 'GET');
  await openVersionDetails(page, versionName);
  const privateResponse = await response;
  expect(privateResponse.request().headers()['x-canevif-version-table-text-formats']).toBe('1');
  expect((await privateResponse.json()).tableTextFormats[0].format.cells[0].format).toEqual(label);
  const preview = page.getByRole('dialog', { name: versionName, exact: true });
  const outline = preview.getByRole('region', { name: 'Objets de la version', exact: true });
  const savedGrid = preview.getByRole('region', { name: 'Grille enregistrée', exact: true });
  const comparison = preview.getByRole('region', { name: 'Comparaison avec le tableau actuel', exact: true });
  const selectGrid = () => outline.getByRole('button', { name: /Sujet/u }).click();
  await selectGrid();
  await expect(savedGrid.getByText(cellName, { exact: true })).toHaveCSS('color', savedColor);
  await expect(savedGrid.getByRole('textbox', { name: 'Cellule A2', exact: true })).toHaveCount(0);
  await button(comparison, compareLabel).click();
  await expect(button(comparison, 'Modifiés (1)')).toBeVisible();
  await expect(comparison.getByText(changeLabel, { exact: true })).toBeVisible();
  await expect(button(comparison, 'Rétablir le texte')).toHaveCount(0);
  await button(preview, 'Fermer').click();

  simulatePreviousServer = true;
  await openVersionDetails(page, versionName);
  await expect.poll(() => legacyReads).toBe(1);
  await selectGrid();
  await expect(savedGrid.getByText('Les styles des cellules sont inconnus sur ce serveur.', { exact: true })).toBeVisible();
  await expect(savedGrid.getByText(cellName, { exact: true })).not.toHaveCSS('color', savedColor);
  await button(comparison, compareLabel).click();
  await expect(comparison.getByText('La comparaison des styles des cellules est indisponible sur ce serveur.', { exact: true })).toBeVisible();
  await expect(comparison.getByText('Aucun changement d’objet.', { exact: true })).toBeVisible();
  await expect(comparison.getByText(changeLabel, { exact: true })).toHaveCount(0);
  await button(preview, 'Fermer').click();
  simulatePreviousServer = false;

  await openVersionDetails(page, versionName);
  await button(preview, 'Restaurer en copie privée').click();
  const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true });
  await restore.getByLabel('Nom de la copie', { exact: true }).fill('Cellules avant réunion');
  const restoredResponse = page.waitForResponse(item => new URL(item.url()).pathname === versionPath && item.request().method() === 'POST');
  await button(restore, 'Créer la copie privée').click();
  const restored = await restoredResponse;
  expect(restored.status()).toBe(201);
  const { board: copy } = await restored.json();
  expect(copy.id).not.toBe(board.id);
  // La page ouvre d’elle-même la copie : une adresse demandée au même moment pouvait se perdre.
  await expect(page).toHaveURL(url => url.searchParams.get('board') === copy.id);
  await expect(liveStatus(page)).toContainText('En direct');
  await page.goto(`/?board=${copy.id}#object=${table.id}`);
  await expect(liveStatus(page)).toContainText('En direct');
  await showObjectProperties(page);
  await expect(liveGrid.getByText(cellName, { exact: true })).toHaveCSS('color', savedColor);
  await page.goto(`/?board=${board.id}#object=${table.id}`);
  await expect(liveStatus(page)).toContainText('En direct');
  await showObjectProperties(page);
  await expect(liveGrid.getByText(cellName, { exact: true })).toHaveCSS('color', currentColor);

  const replays = `${boardPath}/replays`;
  const share = await page.request.post(replays, { headers: pins, data: { versionId: version.id } });
  expect(share.status()).toBe(201);
  const { replay } = await share.json();
  const replayResponse = page.waitForResponse(item => new URL(item.url()).pathname === `${replays}/${replay.id}` && !new URL(item.url()).search);
  await page.goto(`/?board=${board.id}#replay=${replay.id}`);
  const shared = await replayResponse;
  expect(shared.status()).toBe(200);
  expect(shared.request().headers()).not.toHaveProperty('x-canevif-version-table-text-formats');
  expect(await shared.json()).not.toHaveProperty('tableTextFormats');
  const playback = page.getByRole('dialog', { name: 'Parcours partagé', exact: true });
  await expect(playback.getByRole('region', { name: 'Canevas de la version', exact: true })).toBeVisible();
  await playback.getByRole('region', { name: 'Objets de la version', exact: true }).getByRole('button', { name: /Sujet/u }).click();
  await expect(playback.getByRole('region', { name: 'Grille enregistrée', exact: true })).toHaveCount(0);
});

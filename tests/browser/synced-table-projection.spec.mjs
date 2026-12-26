import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

test('a linked table opens its full current grid and follows role changes in the original board', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let writer;
  try {
    const participant = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Mira Source'), registerByApi(participant, 'Jules Destination')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const rows = [['Sujet', 'Points', 'Statut', 'Échéance'], ...Array.from({ length: 8 }, (_, index) =>
      [`Séquence ${index + 1}`, String(index + 1), index % 2 ? 'Prête' : 'À faire', `2032-05-0${index + 1}`])];
    const text = serializeTableText(rows);
    const object = { id: randomUUID(), type: 'table', x: 30, y: 45, w: 480, h: 200, text };
    const fields = ['text', 'decimal', 'text', 'date'].map(kind => ({ id: randomUUID(), kind }));
    const ids = rows.slice(1).map(() => randomUUID());
    const rowLayout = { ids, edges: [[ids[0], ids[1]]] };
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Grille de référence', objects: [object], tableFields: [{ objectId: object.id, fields }],
      tableRowLayouts: [{ objectId: object.id, rowLayout }],
    } });
    expect(imported.status()).toBe(201);
    const { board: source } = await imported.json();
    const target = await createBoardByApi(page, 'Repère de consultation');
    await grantByApi(page, source.id, email, 'viewer');
    await grantByApi(page, target, email, 'editor');
    const targetPath = `/api/boards/${target}`;
    const sourcePath = `/api/boards/${source.id}`;
    const { draftScope } = await (await page.request.get(targetPath)).json();
    const marker = randomUUID();
    const linked = await page.request.post(`${targetPath}/synced-copies`, {
      headers: { 'X-Canevif-Account': user.id }, data: {
        id: marker, sourceBoardId: source.id, sourceObjectId: object.id, draftScope, x: 10, y: 25,
      },
    });
    expect(linked.status()).toBe(201);
    const destination = async () => {
      const { revision, objects } = await (await page.request.get(targetPath)).json();
      return { revision, marker: objects.find(item => item.id === marker) };
    };
    const before = await destination();
    expect(before.marker).toMatchObject({ id: marker, x: 10, y: 25 });
    const staleDraftScope = randomUUID();
    let injectStaleScope = true;
    let liveBridge;
    let ownerMembers;
    await page.routeWebSocket(url => url.pathname === targetPath + '/live', route => {
      liveBridge = route;
      route.connectToServer().onMessage(raw => {
        const data = JSON.parse(raw.toString());
        if (data.type === 'snapshot') ownerMembers = data.members;
        if (injectStaleScope && (data.type === 'snapshot' || data.type === 'members') && data.draftScope === draftScope) {
          route.send(JSON.stringify({ ...data, draftScope: staleDraftScope }));
        } else {
          route.send(raw);
        }
      });
    });
    const url = `/?board=${target}#object=${marker}`;
    const openOwner = page.getByText('Lire la grille synchronisée', { exact: true });
    const ownerChronology = page.getByRole('region', { name: 'Chronologie des lignes', exact: true });
    await page.goto(url);
    await page.bringToFront();
    await showObjectProperties(page);
    await expect(openOwner).toBeVisible({ timeout: 16_000 });
    await openOwner.click();
    await page.getByRole('button', { name: 'Chronologie', exact: true }).click();
    await expect(ownerChronology).toBeVisible();
    await ownerChronology.getByLabel('Aller à la date', { exact: true }).fill('2032-05-03');
    const saveOwner = page.getByRole('button', { name: 'Enregistrer la disposition de cette copie', exact: true });
    const editOwner = page.getByRole('button', { name: 'Modifier les cellules', exact: true });
    const responseFor = (method, view) => response => {
      const url = new URL(response.url());
      return url.pathname === `${targetPath}/synced-copies/${marker}` && url.searchParams.get('view') === view
        && response.request().method() === method;
    };
    let refused = false;
    const [rejected, refreshed] = await Promise.all([
      page.waitForResponse(response => {
        if (!responseFor('PUT', 'table-presentation')(response)) return false;
        refused = true;
        return true;
      }),
      page.waitForEvent('requestfinished', async request => {
        if (!refused || request.method() !== 'GET') return false;
        const response = await request.response();
        return response?.status() === 200 && responseFor('GET', 'table')(response);
      }).then(async request => (await request.response()).json()),
      saveOwner.click(),
    ]);
    expect(rejected.status()).toBe(403);
    expect(rejected.request().postDataJSON().draftScope).toBe(staleDraftScope);
    expect((await rejected.json()).code).toBe('write_scope_changed');
    const staleScopeNotice = page.getByRole('alert').filter({ hasText: 'Les droits d’édition ont changé. Rouvrez le tableau.' });
    await expect(staleScopeNotice).toBeVisible();
    expect(refreshed.table.savedPresentation).toMatchObject({ writable: true, tag: null });
    await expect(ownerChronology).toBeVisible();
    await expect(saveOwner).toHaveCount(0);
    await expect(editOwner).toHaveCount(0);

    injectStaleScope = false;
    liveBridge.send(JSON.stringify({ type: 'members', members: ownerMembers, draftScope }));
    // The new scope can refresh an open reader without replacing its summary.
    const closedReader = page.locator('details:not([open]) > summary').and(openOwner);
    await expect(editOwner.or(closedReader).filter({ visible: true })).toBeVisible({ timeout: 16_000 });
    if (await closedReader.isVisible()) await closedReader.click();
    await expect(editOwner).toBeEnabled({ timeout: 16_000 });
    await expect(staleScopeNotice).toHaveCount(0);
    await page.getByRole('button', { name: 'Chronologie', exact: true }).click();
    await ownerChronology.getByLabel('Aller à la date', { exact: true }).fill('2032-05-03');
    const [accepted] = await Promise.all([page.waitForResponse(responseFor('PUT', 'table-presentation')), saveOwner.click()]);
    expect(accepted.status()).toBe(200);
    expect(accepted.request().postDataJSON().draftScope).toBe(draftScope);
    await expect(page.getByText('Disposition enregistrée pour cette copie.', { exact: true })).toBeVisible();
    await page.reload();
    await showObjectProperties(page);
    await expect(openOwner).toBeVisible({ timeout: 16_000 });
    await openOwner.click();
    await expect(ownerChronology.getByLabel('Aller à la date', { exact: true })).toHaveValue('2032-05-03');
    expect(await destination()).toEqual(before);
    const reads = [];
    participant.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === `${targetPath}/synced-copies/${marker}` && url.searchParams.get('view') === 'table') {
        reads.push(request.method());
      }
    });
    await participant.goto(url);
    await participant.bringToFront();
    await expect(participant.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(participant);
    const open = participant.getByText('Lire la grille synchronisée', { exact: true });
    const grid = participant.getByRole('table', { name: 'Cellules du tableau', exact: true });
    await expect(open).toBeVisible({ timeout: 16_000 });
    expect(reads).toEqual([]);
    await open.click();
    await expect(grid.getByRole('cell', { name: 'Séquence 8', exact: true })).toBeVisible();
    await expect(grid.getByRole('columnheader', { name: /Décimal/u })).toBeVisible();
    const filter = participant.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    const mode = name => participant.getByRole('button', { name, exact: true });
    const timeline = participant.getByRole('region', { name: 'Chronologie des lignes', exact: true });
    const kanban = participant.getByRole('region', { name: 'Colonnes Kanban', exact: true });
    await expect(mode('Chronologie')).toHaveCount(0);
    await expect(mode('Kanban')).toHaveCount(0);
    await expect(filter).toHaveCount(0);
    await expect(participant.getByRole('button', { name: 'Enregistrer les cellules', exact: true })).toHaveCount(0);
    await expect(participant.getByRole('button', { name: 'Exporter en CSV', exact: true })).toHaveCount(0);
    await expect(participant.getByRole('button', { name: 'Exporter en Excel', exact: true })).toHaveCount(0);

    await grantByApi(page, source.id, email, 'editor');
    await expect(filter).toBeVisible({ timeout: 16_000 });
    await expect(timeline.getByLabel('Aller à la date', { exact: true })).toHaveValue('2032-05-03', { timeout: 16_000 });
    await expect(mode('Enregistrer la disposition de cette copie')).toHaveCount(0);
    await mode('Kanban').click();
    const group = participant.getByRole('combobox', { name: 'Colonne de regroupement', exact: true });
    const kanbanTitle = participant.getByRole('combobox', { name: 'Titre des cartes', exact: true });
    await group.selectOption({ label: 'Statut' });
    await kanbanTitle.selectOption({ label: 'Points' });
    await kanbanTitle.selectOption({ label: 'Sujet' });
    await filter.fill('Séquence 8');
    await expect(kanban.getByRole('heading', { name: 'Séquence 8', exact: true })).toBeVisible();
    await expect(kanban.getByRole('heading', { name: 'Séquence 1', exact: true })).toHaveCount(0);
    await expect(kanban.locator('[draggable="true"]')).toHaveCount(0);
    await expect(kanban.getByRole('button', { name: 'Ajouter une carte', exact: true })).toHaveCount(0);
    await filter.fill('');
    await mode('Chronologie').click();
    const timelineTitle = timeline.getByRole('combobox', { name: 'Titre des lignes', exact: true });
    await timelineTitle.selectOption({ label: 'Points' });
    await timelineTitle.selectOption({ label: 'Sujet' });
    const date = timeline.getByLabel('Aller à la date', { exact: true });
    const links = timeline.getByText('Dépendances visibles (1)', { exact: true });
    await expect(date).toHaveValue('2032-05-01');
    await expect(links).toBeVisible();
    await expect(mode('Modifier les dates')).toHaveCount(0);
    await filter.fill('Séquence 8');
    await expect(links).toHaveCount(0);
    await filter.fill('');

    await mode('Modifier les cellules').click();
    await expect(mode('Chronologie')).toBeFocused();
    await expect(mode('Chronologie')).toHaveAttribute('aria-pressed', 'true');
    const editDates = timeline.getByRole('button', { name: 'Modifier les dates', exact: true });
    const dateForm = timeline.getByRole('form', { name: 'Modifier les dates d’une ligne', exact: true });
    await editDates.press('Enter');
    await expect(dateForm.getByRole('combobox', { name: 'Ligne à planifier', exact: true })).toBeFocused();
    await dateForm.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(dateForm).toHaveCount(0);
    await expect(editDates).toBeFocused();
    await expect(mode('Enregistrer les cellules')).toBeDisabled();
    await mode('Terminer l’édition').click();
    await expect(mode('Modifier les cellules')).toBeFocused();
    await expect(editDates).toHaveCount(0);
    await expect(date).toHaveValue('2032-05-01');
    await expect(links).toBeVisible();
    expect(await destination()).toEqual(before);
    expect((await (await page.request.get(sourcePath)).json()).revision).toBe(0);
    const columnFields = await (await page.request.get(`${sourcePath}/table-fields/${object.id}`, {
      headers: { 'X-Canevif-Table-Relations': '1' },
    })).json();
    expect(columnFields.rowLayout).toEqual(rowLayout);
    const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    writer = connectBoard(baseURL, source.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const sourceSnapshot = await writer.next(message => message.type === 'snapshot');
    const order = [2, 0, 1, 3];
    const amended = rows.map((row, index) => order.map(column => index === 1 && column === 0 ? 'Séquence actualisée' : row[column]));
    const change = { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: text,
      expectedTableFields: columnFields, patch: { text: serializeTableText(amended), tableRowLayout: rowLayout,
        tableFields: order.map(index => index === 1 ? { ...fields[index], kind: 'text' } : fields[index]) } };
    writer.send({ type: 'op', draftScope: sourceSnapshot.draftScope, op: change });
    const applied = await writer.next(message => message.op?.id === change.id || message.opId === change.id);
    expect(applied.type).toBe('op');
    const timelineRows = timeline.getByRole('list', { name: 'Lignes dans cette période', exact: true });
    await expect(timelineRows.getByText('Séquence actualisée', { exact: true })).toBeVisible({ timeout: 16_000 });
    await expect(timelineTitle.locator('option:checked')).toHaveText('Sujet');
    await expect(date).toHaveValue('2032-05-01');
    await links.click();
    await expect(timeline.getByRole('list', { name: 'Dépendances visibles' }).getByRole('listitem'))
      .toHaveText(['Séquence actualisée précède Séquence 2']);
    await mode('Kanban').click();
    await expect(group.locator('option:checked')).toHaveText('Statut');
    await expect(kanbanTitle.locator('option:checked')).toHaveText('Sujet');
    await expect(kanban.getByRole('heading', { name: 'Séquence actualisée', exact: true })).toBeVisible();
    expect(await destination()).toEqual(before);

    await grantByApi(page, source.id, email, 'viewer');
    await expect(kanban).toHaveCount(0, { timeout: 16_000 });
    await expect(mode('Chronologie')).toHaveCount(0);
    await expect(grid.getByRole('cell', { name: 'Séquence actualisée', exact: true })).toBeVisible();
    await expect(grid.getByRole('columnheader', { name: /^C\s*Texte$/u })).toBeVisible();
    await expect(filter).toHaveCount(0);
    const revoked = await page.request.delete(`${sourcePath}/share?email=${encodeURIComponent(email)}`);
    expect(revoked.status()).toBe(200);
    await expect(grid).toHaveCount(0, { timeout: 16_000 });
    await expect(open).toHaveCount(0);
    await expect(participant.getByText('Original indisponible.', { exact: true })).toBeVisible();
    expect(reads.every(method => method === 'GET')).toBe(true);
    expect(reads.length).toBeGreaterThan(1);
  } finally {
    await writer?.close();
    await context.close();
  }
});

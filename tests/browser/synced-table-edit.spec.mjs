import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard, temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const gridText = (points = '3') => serializeTableText([['Sujet', 'Points'], ['Essai', points], ['Relecture', '9']]);

const kanbanText = (status = 'À faire') => serializeTableText(
  [['Sujet', 'Points', 'Statut'], ['Essai', '3', status], ['Relecture', '9', 'Terminé']]);

const timelineText = (start = '2032-03-05', end = '2032-03-20') => serializeTableText(
  [['Sujet', 'Début', 'Fin'], ['Essai', start, end], ['Relecture', '2032-03-22', '2032-03-25']]);

async function fixture(page, participant, sourceRole, destinationRole = 'editor', view = 'grid') {
  const [, email] = await Promise.all([registerByApi(page, 'Mira Source'), registerByApi(participant, 'Jules Destination')]);
  const [{ user: owner }, { user: actor }] = await Promise.all([page, participant].map(async browserPage =>
    (await browserPage.request.get('/api/auth/me')).json()));
  const text = view === 'timeline' ? timelineText() : view === 'kanban' ? kanbanText() : gridText();
  const grid = { id: randomUUID(), type: 'table', x: 30, y: 45, w: 480, h: 200, text };
  const types = view === 'timeline' ? ['text', 'date', 'date'] : view === 'kanban' ? ['text', 'decimal', 'text'] : ['text', 'decimal'];
  const fields = types.map(kind => ({ id: randomUUID(), kind }));
  const ids = view === 'grid' ? undefined : [randomUUID(), randomUUID()];
  const rowLayout = ids && { ids, edges: [[ids[0], ids[1]]] };
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Grille de référence', objects: [grid], tableFields: [{ objectId: grid.id, fields }],
    ...(rowLayout && { tableRowLayouts: [{ objectId: grid.id, rowLayout }] }),
  } });
  expect(imported.status()).toBe(201);
  const { board: source } = await imported.json();
  const destination = await createBoardByApi(page, 'Repère synchronisé');
  await grantByApi(page, source.id, email, sourceRole);
  await grantByApi(page, destination, email, destinationRole);
  const destinationPath = `/api/boards/${destination}`;
  const sourcePath = `/api/boards/${source.id}`;
  const marker = randomUUID();
  const { draftScope } = await (await page.request.get(destinationPath)).json();
  const linked = await page.request.post(`${destinationPath}/synced-copies`, {
    headers: { 'X-Canevif-Account': owner.id },
    data: { id: marker, sourceBoardId: source.id, sourceObjectId: grid.id, draftScope, x: 10, y: 25 },
  });
  expect(linked.status()).toBe(201);
  const endpoint = `${destinationPath}/synced-copies/${marker}?view=table`;
  const matchesEndpoint = url => url.pathname + url.search === endpoint;
  const isWrite = request => request.method() === 'PATCH' && matchesEndpoint(new URL(request.url()));
  async function snapshot(path) {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }
  await participant.goto(`/?board=${destination}#object=${marker}`);
  await participant.bringToFront();
  await expect(participant.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(participant);
  const open = participant.getByText('Lire la grille synchronisée', { exact: true });
  await expect(open).toBeVisible({ timeout: 16_000 });
  await open.click();
  const panel = participant.getByRole('table', { name: 'Cellules du tableau', exact: true });
  await expect(panel.getByRole('cell', { name: 'Essai', exact: true })).toBeVisible();
  return { actor, email, source, sourcePath, destination, destinationPath, marker, grid, fields, rowLayout, endpoint, isWrite, snapshot, panel,
    edit: participant.getByRole('button', { name: 'Modifier les cellules', exact: true }),
    save: participant.getByRole('button', { name: 'Enregistrer les cellules', exact: true }),
    points: panel.getByRole('textbox', { name: 'Cellule B2', exact: true }),
    columnFields: async () => (await page.request.get(`${sourcePath}/table-fields/${grid.id}`,
      { headers: { 'X-Canevif-Table-Relations': '1' } })).json() };
}

test('linked cell edits require both edit roles and publish only to the original board', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let watcher;
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'viewer');
    await expect(f.edit).toHaveCount(0);
    await expect(f.points).toHaveCount(0);
    await grantByApi(page, f.source.id, f.email, 'editor');
    await expect(f.edit).toBeVisible({ timeout: 16_000 });
    const [sourceBefore, destinationBefore, columnFields, cookie] = await Promise.all([
      f.snapshot(f.sourcePath), f.snapshot(f.destinationPath), f.columnFields(),
      page.context().cookies(baseURL).then(cookies => cookies.find(item => item.name === 'canevif_session')),
    ]);
    watcher = connectBoard(baseURL, f.source.id, `${cookie.name}=${cookie.value}`);
    await watcher.open;
    await watcher.next(event => event.type === 'snapshot');
    const writes = [];
    participant.on('request', request => { if (f.isWrite(request)) writes.push(request); });

    await f.edit.click();
    await expect(f.panel.getByRole('textbox', { name: 'Cellule A1', exact: true })).toBeFocused();
    await expect(participant.getByRole('button', { name: 'Ajouter une ligne', exact: true })).toHaveCount(0);
    await expect(participant.getByText('Modifier les colonnes du tableau', { exact: true })).toHaveCount(0);
    await expect(participant.getByRole('button', { name: 'Exporter en CSV', exact: true })).toHaveCount(0);
    await f.points.fill('trois');
    await f.save.click();
    await expect(participant.getByRole('alert').filter({ hasText: 'La cellule B2 doit contenir un nombre décimal.' })).toBeVisible();
    expect(writes).toHaveLength(0);

    await f.points.fill('12,5');
    const response = participant.waitForResponse(item => f.isWrite(item.request()));
    await f.save.click();
    const accepted = await response;
    expect(accepted.status()).toBe(200);
    await expect(participant.getByText('Cellules enregistrées.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    const submitted = writes[0].postDataJSON();
    expect(await writes[0].headerValue('X-Canevif-Account')).toBe(f.actor.id);
    expect(submitted).toEqual({ id: expect.any(String), draftScope: expect.any(String), expectedText: gridText(),
      expectedTableFields: columnFields, text: gridText('12,5') });
    const published = await watcher.next(event => event.type === 'op' && event.op.id === submitted.id);
    expect(published.revision).toBe(sourceBefore.revision + 1);
    expect(published.op.patch).toEqual({ text: gridText('12,5') });
    expect(await f.snapshot(f.sourcePath)).toEqual({ revision: sourceBefore.revision + 1, objects: [{ ...f.grid, text: gridText('12,5') }] });
    expect(await f.snapshot(f.destinationPath)).toEqual(destinationBefore);
    expect(await f.columnFields()).toEqual(columnFields);

    await participant.getByRole('button', { name: 'Terminer l’édition', exact: true }).click();
    await expect(f.edit).toBeFocused();
    await expect(f.panel.getByRole('cell', { name: '12,5', exact: true })).toBeVisible();
    await grantByApi(page, f.source.id, f.email, 'viewer');
    await expect(f.edit).toHaveCount(0, { timeout: 16_000 });
    await expect(f.panel.getByRole('cell', { name: '12,5', exact: true })).toBeVisible();
  } finally {
    await watcher?.close();
    await context.close();
  }
});

test('an original change during submission refreshes the comparison before a second linked edit', async ({ browser }) => {
  const database = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: database.path, secureCookies: false, authRateLimit: false });
  const held = Promise.withResolvers();
  const paused = Promise.withResolvers();
  let holdPath;
  const edge = createServer((request, response) => {
    if (holdPath && request.method === 'PATCH' && request.url === holdPath) {
      holdPath = undefined;
      paused.resolve();
      void held.promise.then(() => app.server.emit('request', request, response));
      return;
    }
    app.server.emit('request', request, response);
  });
  edge.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  let ownerContext;
  let context;
  let writer;
  try {
    const listening = once(edge, 'listening');
    edge.listen(0, '127.0.0.1');
    await listening;
    const baseURL = `http://127.0.0.1:${edge.address().port}`;
    ownerContext = await browser.newContext({ baseURL });
    context = await browser.newContext({ baseURL });
    const page = await ownerContext.newPage();
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor');
    const writes = [];
    participant.on('request', request => { if (f.isWrite(request)) writes.push(request.postDataJSON()); });
    holdPath = f.endpoint;
    const initialFields = await f.columnFields();
    const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    writer = connectBoard(baseURL, f.source.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    await f.edit.click();
    await f.points.fill('77');
    const result = participant.waitForResponse(item => f.isWrite(item.request()));
    await f.save.click();
    await paused.promise;
    const first = { id: randomUUID(), kind: 'update', objectId: f.grid.id, expectedText: gridText(),
      expectedTableFields: initialFields, patch: { text: gridText('42'), tableFields: f.fields } };
    writer.send({ type: 'op', op: first, draftScope });
    const applied = await writer.next(message => message.op?.id === first.id || message.opId === first.id);
    expect(applied.type, applied.code).toBe('op');
    held.resolve();
    const conflict = await result;
    expect(conflict.status()).toBe(409);
    expect((await conflict.json()).code).toBe('text_changed');
    const reload = participant.getByRole('button', { name: 'Recharger les cellules', exact: true });
    await expect(reload).toBeEnabled();
    await expect(f.save).toBeDisabled();
    await expect(f.points).toHaveValue('77');
    await reload.click();
    await expect(f.points).toHaveValue('42');
    await expect(f.save).toBeDisabled();
    await f.points.fill('43');
    const next = participant.waitForResponse(item => f.isWrite(item.request()));
    await f.save.click();
    expect((await next).status()).toBe(200);
    await expect(participant.getByText('Cellules enregistrées.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1].id).not.toBe(writes[0].id);
    expect(writes[1].expectedText).toBe(gridText('42'));
    expect(await f.snapshot(f.sourcePath)).toEqual({ revision: applied.revision + 1, objects: [{ ...f.grid, text: gridText('43') }] });
  } finally {
    held.resolve();
    await writer?.close();
    await Promise.all([ownerContext?.close(), context?.close()]);
    edge.closeAllConnections();
    await Promise.all([app.close(), new Promise(resolve => edge.close(resolve))]);
    await database.close();
  }
});

test('permission to edit only the original leaves the destination panel in read-only mode', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const f = await fixture(page, await context.newPage(), 'editor', 'viewer');
    await expect(f.edit).toHaveCount(0);
    await expect(f.points).toHaveCount(0);
    await expect(f.save).toHaveCount(0);
    await expect(f.panel.getByRole('cell', { name: '3', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('during a private round, a linked cell says why it waits and keeps what was typed', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor');
    await f.edit.click();
    await f.points.fill('5');
    const started = await page.request.post(`${f.destinationPath}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    const { round } = await started.json();
    await f.save.click();
    await expect(participant.getByText('Le mode privé est en cours : ce texte n’a pas été montré aux autres.', { exact: false })).toBeVisible();
    await expect(f.points).toHaveValue('5');
    expect((await f.snapshot(f.sourcePath)).objects[0].text).toBe(gridText());
    expect((await page.request.post(`${f.destinationPath}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
    await f.save.click();
    await expect.poll(async () => (await f.snapshot(f.sourcePath)).objects[0].text).toBe(gridText('5'));
  } finally { await context.close(); }
});

test('linked Kanban stages one guarded cell with drag and keyboard on the original row', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let watcher;
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor', 'editor', 'kanban');
    const action = name => participant.getByRole('button', { name, exact: true });
    const lane = name => participant.getByRole('region', { name: 'Colonnes Kanban', exact: true })
      .getByRole('region', { name, exact: true });
    const task = name => lane(name).getByRole('article', { name: 'Essai (ligne 2)', exact: true });
    const [beforeSource, beforeDestination, fields, cookie] = await Promise.all([
      f.snapshot(f.sourcePath), f.snapshot(f.destinationPath), f.columnFields(),
      page.context().cookies(baseURL).then(cookies => cookies.find(item => item.name === 'canevif_session')),
    ]);
    expect(fields.rowLayout).toEqual(f.rowLayout);
    watcher = connectBoard(baseURL, f.source.id, `${cookie.name}=${cookie.value}`);
    await watcher.open;
    await watcher.next(event => event.type === 'snapshot');
    const writes = [];
    participant.on('request', request => { if (f.isWrite(request)) writes.push(request); });

    await action('Kanban').click();
    await expect(task('À faire')).toHaveAttribute('draggable', 'false');
    await f.edit.click();
    await expect(action('Kanban')).toBeFocused();
    await expect(task('À faire')).toHaveAttribute('draggable', 'true');
    await task('À faire').dragTo(lane('Terminé').locator('header'), { sourcePosition: { x: 12, y: 12 } });
    await expect(task('Terminé').getByRole('heading', { name: 'Essai', exact: true })).toBeFocused();
    expect(writes).toHaveLength(0);
    expect(await f.snapshot(f.sourcePath)).toEqual(beforeSource);

    await action('Grille').click();
    await expect(f.panel.getByRole('textbox', { name: 'Cellule C2', exact: true })).toHaveValue('Terminé');
    await action('Kanban').click();
    await expect(task('Terminé')).toBeVisible();
    await action('Annuler le brouillon').click();
    await expect(task('À faire')).toBeVisible();
    expect(writes).toHaveLength(0);

    const select = task('À faire').getByRole('combobox', { name: 'Destination de Essai (ligne 2)', exact: true });
    await select.selectOption(JSON.stringify('Terminé'));
    await action('Déplacer Essai (ligne 2)').press('Enter');
    await expect(task('Terminé').getByRole('heading', { name: 'Essai', exact: true })).toBeFocused();
    const [confirmed] = await Promise.all([participant.waitForResponse(item => f.isWrite(item.request())), f.save.click()]);
    expect(confirmed.status()).toBe(200);
    await expect(participant.getByText('Cellules enregistrées.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    const input = writes[0].postDataJSON();
    expect(input).toMatchObject({ expectedText: f.grid.text, expectedTableFields: fields, text: kanbanText('Terminé') });
    const published = await watcher.next(event => event.type === 'op' && event.op.id === input.id);
    expect(published).toMatchObject({ revision: beforeSource.revision + 1, op: { objectId: f.grid.id, patch: { text: kanbanText('Terminé') } } });
    expect(await f.columnFields()).toEqual(fields);
    expect(await f.snapshot(f.destinationPath)).toEqual(beforeDestination);

    await action('Terminer l’édition').click();
    await expect(f.edit).toBeFocused();
    await expect(task('Terminé')).toHaveAttribute('draggable', 'false');
    await grantByApi(page, f.source.id, f.email, 'viewer');
    await expect(action('Kanban')).toHaveCount(0, { timeout: 16_000 });
    await expect(f.edit).toHaveCount(0);
    await expect(f.save).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    await watcher?.close();
    await context.close();
  }
});

function timelineControls(page) {
  const timeline = page.getByRole('region', { name: 'Chronologie des lignes', exact: true });
  const form = timeline.getByRole('form', { name: 'Modifier les dates d’une ligne', exact: true });
  const action = name => page.getByRole('button', { name, exact: true });
  return {
    action, form, period: timeline.locator('.table-timeline-period'),
    mode: action('Chronologie'),
    edit: timeline.getByRole('button', { name: 'Modifier les dates', exact: true }),
    row: form.getByRole('combobox', { name: 'Ligne à planifier', exact: true }),
    start: form.getByLabel('Début de la période', { exact: true }),
    end: form.getByLabel('Fin de la période', { exact: true }),
    apply: form.getByRole('button', { name: 'Appliquer au brouillon', exact: true }),
  };
}

test('linked timeline keeps its period and saves both dates in one source revision', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  let watcher;
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor', 'editor', 'timeline');
    const t = timelineControls(participant);
    const [beforeSource, beforeDestination, fields, cookies] = await Promise.all([
      f.snapshot(f.sourcePath), f.snapshot(f.destinationPath), f.columnFields(), page.context().cookies(baseURL),
    ]);
    expect(fields.rowLayout).toEqual(f.rowLayout);
    const cookie = cookies.find(item => item.name === 'canevif_session');
    watcher = connectBoard(baseURL, f.source.id, `${cookie.name}=${cookie.value}`);
    await watcher.open;
    await watcher.next(event => event.type === 'snapshot');
    const writes = [];
    participant.on('request', request => { if (f.isWrite(request)) writes.push(request); });

    await t.mode.click();
    await expect(t.edit).toHaveCount(0);
    const period = await t.period.textContent();
    await f.edit.press('Enter');
    await expect(t.mode).toBeFocused();
    await t.edit.press('Enter');
    await expect(t.row).toBeFocused();
    await t.row.selectOption({ label: 'Essai · ligne 2' });
    await expect(t.start).toHaveValue('2032-03-05');
    await expect(t.end).toHaveValue('2032-03-20');
    await t.start.fill('2032-03-24');
    await t.apply.press('Enter');
    await expect(t.form.getByRole('alert')).toContainText('La date de début doit précéder ou égaler la date de fin.');
    await expect(f.save).toBeDisabled();
    await t.end.fill('2032-03-27');
    await t.apply.press('Enter');
    await expect(t.edit).toBeFocused();
    await expect(t.period).toHaveText(period);
    await expect(f.save).toBeEnabled();
    expect(writes).toHaveLength(0);
    expect(await f.snapshot(f.sourcePath)).toEqual(beforeSource);
    expect(await f.snapshot(f.destinationPath)).toEqual(beforeDestination);

    const [response] = await Promise.all([participant.waitForResponse(item => f.isWrite(item.request())), f.save.click()]);
    expect(response.status()).toBe(200);
    await expect(participant.getByText('Cellules enregistrées.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    const dateText = timelineText('2032-03-24', '2032-03-27');
    const input = writes[0].postDataJSON();
    expect(input).toMatchObject({ expectedText: f.grid.text, expectedTableFields: fields, text: dateText });
    const published = await watcher.next(event => event.type === 'op' && event.op.id === input.id);
    expect(published).toMatchObject({ revision: beforeSource.revision + 1, op: { objectId: f.grid.id, patch: { text: dateText } } });
    expect(await f.snapshot(f.sourcePath)).toEqual({ revision: beforeSource.revision + 1, objects: [{ ...f.grid, text: dateText }] });
    expect(await f.snapshot(f.destinationPath)).toEqual(beforeDestination);
    expect(await f.columnFields()).toEqual(fields);
    await expect(t.period).toHaveText(period);

    await t.edit.press('Enter');
    await t.start.fill('2032-03-25');
    await t.apply.press('Enter');
    await t.action('Annuler le brouillon').click();
    await expect(t.mode).toHaveAttribute('aria-pressed', 'true');
    await expect(t.period).toHaveText(period);
    await expect(f.save).toBeDisabled();
    await t.action('Grille').click();
    await t.action('Terminer l’édition').click();
    await expect(f.edit).toBeFocused();
    await expect(t.mode).toHaveAttribute('aria-pressed', 'true');
    await expect(t.edit).toHaveCount(0);
    await f.edit.press('Enter');
    await expect(t.mode).toBeFocused();
    await expect(t.edit).toBeEnabled();
    await t.action('Terminer l’édition').click();
    await t.action('Grille').click();
    await f.edit.press('Enter');
    await expect(f.panel.getByRole('textbox', { name: 'Cellule A1', exact: true })).toBeFocused();
    await t.mode.click();
    await t.edit.press('Enter');
    await expect(t.start).toHaveValue('2032-03-24');
    await expect(t.end).toHaveValue('2032-03-27');
    await grantByApi(page, f.source.id, f.email, 'viewer');
    await expect(f.edit).toHaveCount(0, { timeout: 16_000 });
    await expect(t.form).toHaveCount(0);
    await expect(f.save).toHaveCount(0);
    await expect(f.panel.getByRole('cell', { name: '2032-03-24', exact: true })).toBeVisible();
    await expect(f.panel.getByRole('cell', { name: '2032-03-27', exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
  } finally {
    await watcher?.close();
    await context.close();
  }
});

test('a concurrent original change rejects linked timeline dates without writing the destination', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const held = Promise.withResolvers();
  const arrived = Promise.withResolvers();
  let writer;
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor', 'editor', 'timeline');
    const t = timelineControls(participant);
    const [beforeDestination, fields, cookies] = await Promise.all([
      f.snapshot(f.destinationPath), f.columnFields(), page.context().cookies(baseURL),
    ]);
    await participant.route(url => url.pathname + url.search === f.endpoint, async route => {
      if (!f.isWrite(route.request())) return route.continue();
      arrived.resolve();
      await held.promise;
      await route.continue();
    });
    const cookie = cookies.find(item => item.name === 'canevif_session');
    writer = connectBoard(baseURL, f.source.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const { draftScope, revision } = await writer.next(message => message.type === 'snapshot');

    await f.edit.click();
    await expect(t.mode).toBeVisible();
    await t.mode.click();
    await t.edit.click();
    await t.start.fill('2032-03-07');
    await t.end.fill('2032-03-28');
    await t.apply.click();
    const pending = participant.waitForResponse(item => f.isWrite(item.request()));
    await f.save.click();
    await arrived.promise;

    const newText = timelineText('2032-03-08', '2032-03-21');
    const op = { id: randomUUID(), kind: 'update', objectId: f.grid.id, expectedText: f.grid.text, expectedTableFields: fields,
      patch: { text: newText, tableFields: f.fields, tableRowLayout: f.rowLayout } };
    writer.send({ type: 'op', op, draftScope });
    const committed = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(committed).toMatchObject({ type: 'op', revision: revision + 1 });
    held.resolve();
    const conflict = await pending;
    expect(conflict.status()).toBe(409);
    expect((await conflict.json()).code).toBe('text_changed');
    const reload = t.action('Recharger les cellules');
    await expect(reload).toBeEnabled();
    await expect(f.save).toBeDisabled();
    await expect(t.edit).toBeDisabled();
    await reload.click();
    await t.edit.click();
    await expect(t.start).toHaveValue('2032-03-08');
    await expect(t.end).toHaveValue('2032-03-21');
    expect(await f.snapshot(f.sourcePath)).toEqual({ revision: revision + 1, objects: [{ ...f.grid, text: newText }] });
    expect(await f.snapshot(f.destinationPath)).toEqual(beforeDestination);
    expect(await f.columnFields()).toEqual(fields);
  } finally {
    held.resolve();
    await writer?.close();
    await context.close();
  }
});

test('replacing a linked grid marker discards its pending date draft', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  let writer;
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor', 'editor', 'timeline');
    const t = timelineControls(participant);
    const writes = [];
    participant.on('request', request => { if (f.isWrite(request)) writes.push(request); });
    const [before, fields, cookies] = await Promise.all([
      f.snapshot(f.sourcePath), f.columnFields(), page.context().cookies(baseURL),
    ]);
    const actorBoard = await participant.request.get(f.destinationPath);
    expect(actorBoard.ok()).toBe(true);
    const { draftScope: actorScope } = await actorBoard.json();
    const cookie = cookies.find(item => item.name === 'canevif_session');
    writer = connectBoard(baseURL, f.destination, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const { draftScope, revision } = await writer.next(message => message.type === 'snapshot');

    await f.edit.click();
    await t.mode.click();
    await t.edit.click();
    await t.start.fill('2032-03-16');
    await t.end.fill('2032-03-31');
    await t.apply.click();
    await expect(f.save).toBeEnabled();

    const remove = { id: randomUUID(), kind: 'delete', objectId: f.marker };
    writer.send({ type: 'op', op: remove, draftScope });
    const removed = await writer.next(message => message.op?.id === remove.id || message.opId === remove.id);
    expect(removed).toMatchObject({ type: 'op', revision: revision + 1 });
    const marker = { id: f.marker, type: 'rect', x: 10, y: 25, w: 480, h: 200, text: 'Repère local', fill: '#e6e2f2' };
    const create = { id: randomUUID(), kind: 'create', object: marker };
    writer.send({ type: 'op', op: create, draftScope });
    const recreated = await writer.next(message => message.op?.id === create.id || message.opId === create.id);
    expect(recreated).toMatchObject({ type: 'op', revision: revision + 2 });
    await expect(t.edit).toHaveCount(0);
    await expect(f.save).toHaveCount(0);
    expect(writes).toHaveLength(0);

    const rejected = await participant.request.patch(f.endpoint, {
      headers: { 'X-Canevif-Account': f.actor.id },
      data: { id: randomUUID(), draftScope: actorScope, expectedText: f.grid.text,
        expectedTableFields: fields, text: timelineText('2032-03-16', '2032-03-31') },
    });
    expect(rejected.status()).toBe(404);
    expect((await rejected.json()).code).toBe('synced_copy_source_unavailable');
    expect(await f.snapshot(f.sourcePath)).toEqual(before);
    expect(await f.snapshot(f.destinationPath)).toEqual({ revision: revision + 2, objects: [marker] });
  } finally {
    await writer?.close();
    await context.close();
  }
});

test('une cellule de copie liée suit le mode dans lequel elle a été écrite', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const participant = await context.newPage();
    const f = await fixture(page, participant, 'editor');
    await f.edit.click();
    const { round } = await (await page.request.post(`${f.destinationPath}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).json();
    await expect(participant.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    const gate = Promise.withResolvers();
    let left = false;
    await participant.route(url => url.pathname + url.search === f.endpoint, async route => {
      if (route.request().method() === 'PATCH') { left = true; await gate.promise; }
      await route.continue();
    });
    await f.points.fill('42');
    await f.save.click();
    await expect.poll(() => left).toBe(true);
    expect((await page.request.post(`${f.destinationPath}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
    gate.resolve();
    await expect(participant.getByText('Le mode privé est terminé', { exact: false }).first()).toBeVisible();
    await expect(f.points).toHaveValue('42');
    expect((await f.snapshot(f.sourcePath)).objects[0].text).toBe(gridText());
  } finally { await context.close(); }
});

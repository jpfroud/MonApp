import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { alwaysFirstVisit, chooseCellCommand, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function json(response, status = 200) {
  const result = await response;
  expect(result.status()).toBe(status);
  return result.json();
}

test('duplicates a typed grid from the menu and keyboard and restores the copy independently of the source', async ({ page, browser, baseURL }, testInfo) => {
  const editorContext = await browser.newContext({ baseURL });
  let editorSocket;
  try {
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([registerByApi(page, 'Anne Grille'), registerByApi(editor, 'Jo Autre éditeur')]);
    const [{ user: owner }, { user: peer }] = await Promise.all([
      json(page.request.get('/api/auth/me')), json(editor.request.get('/api/auth/me')),
    ]);
    const fieldIds = [randomUUID(), randomUUID(), randomUUID()];
    const fields = [
      { id: fieldIds[0], kind: 'text' }, { id: fieldIds[1], kind: 'decimal' },
      { id: fieldIds[2], kind: 'decimal', formula: [{ fieldId: fieldIds[1] }, '*', { constant: '2' }] },
    ];
    const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
    const text = serializeTableText([['Projet', 'Coût', 'Total'], ['Alpha', '2', '4'], ['Beta', '3', '6']]);
    const source = { id: randomUUID(), type: 'table', x: -250, y: -120, w: 420, h: 220, text };
    const format = { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fieldIds[0], format: {
      basis: 'Alpha', runs: [{ start: 0, end: 5, bold: true, link: 'https://links.example.test/grille' }],
    } }] };
    const headers = { 'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Cell-Formats': '1' };
    const { board } = await json(page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Copie indépendante', scene: {
        objects: [source], textFormats: [], ...portableTableFields([{ objectId: source.id, fields, rowLayout }]),
        tableTextFormats: [{ objectId: source.id, format }],
      },
    } }), 201);
    const path = '/api/boards/' + board.id;
    const startView = { x: 0, y: 0, zoom: 1 };
    expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
    await grantByApi(page, board.id, editorEmail, 'editor');
    const readBoard = () => json(page.request.get(path));
    const readFields = (actor, user, id) => json(actor.request.get(path + '/table-fields/' + id, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Table-Relations': '1' } }));
    const archive = () => json(page.request.get(path + '/native-archive', { headers: {
      ...headers, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
    } }));

    let view;
    const writes = [];
    const receipts = [];
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== path + '/live') return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'view') view = message.view;
        if (message.type === 'table-independent-copy') writes.push(message.command);
      });
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'table-independent-copy-ack') receipts.push(message.receipt);
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => view).toMatchObject(startView);
    const canvas = page.getByTestId('board-canvas');
    async function pickSource(mouse) {
      const area = await canvas.boundingBox();
      const position = {
        x: area.width / 2 + (source.x + 12 - view.x) * view.zoom,
        y: area.height / 2 + (source.y + 12 - view.y) * view.zoom,
      };
      await canvas.click({ button: mouse, position });
    }

    async function verifyCopy(receipt, originalText, step = 1) {
      const scene = await readBoard();
      const copy = scene.objects.find(({ id }) => id === receipt.objectId);
      expect(copy).toEqual({ ...source, id: receipt.objectId, x: source.x + step * (source.w + 24), y: source.y, text: originalText, locked: false });
      expect(await readFields(page, owner, copy.id)).toEqual({ generation: receipt.generation, fields, rowLayout });
      const formats = (await archive()).tableTextFormats;
      expect(formats.find(entry => entry.objectId === copy.id)?.format).toEqual(format);
      return copy;
    }

    const undo = button(page, 'Annuler (Ctrl+Z)');
    const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await expect(undo).toBeDisabled();
    await pickSource('right');
    const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await chooseCellCommand(page, 'Dupliquer');
    await expect.poll(() => receipts.map(({ action }) => action)).toEqual(['copy']);
    const [created] = receipts;
    expect(created.objectId).not.toBe(source.id);
    expect(created.generation).toBe(created.revision);
    const first = await verifyCopy(created, text);
    await expect(undo).toBeEnabled();

    const cookies = (await editorContext.cookies(baseURL)).map(({ name, value }) => name + '=' + value).join('; ');
    editorSocket = connectBoard(baseURL, board.id, cookies, [['account', peer.id]]);
    await editorSocket.open;
    const editorSnapshot = await editorSocket.next(message => message.type === 'snapshot');
    const expectedTableFields = await readFields(editor, peer, source.id);
    const changedText = serializeTableText([['Projet', 'Coût', 'Total'], ['Alpha', '9', '18'], ['Beta', '3', '6']]);
    const input = { id: randomUUID(), kind: 'update', objectId: source.id, expectedText: text, expectedTableFields,
      patch: { text: changedText, tableFields: fields, tableRowLayout: rowLayout } };
    editorSocket.send({ type: 'op', op: input, draftScope: editorSnapshot.draftScope });
    const byPeer = await editorSocket.next(message => message.op?.id === input.id || message.opId === input.id);
    expect(byPeer.type).toBe('op');
    expect((await readBoard()).objects.find(({ id }) => id === source.id)?.text).toBe(changedText);

    await undo.click();
    await expect.poll(() => receipts.map(({ action }) => action)).toEqual(['copy', 'undo']);
    await expect.poll(async () => (await readBoard()).objects.map(({ id }) => id)).toEqual([source.id]);
    await redo.click();
    await expect.poll(() => receipts.map(({ action }) => action)).toEqual(['copy', 'undo', 'redo']);
    const redone = receipts[2];
    expect(redone.objectId).toBe(created.objectId);
    expect(redone.generation).toBeGreaterThan(created.generation);
    expect(await verifyCopy(redone, text)).toEqual(first);
    expect((await readBoard()).objects.find(({ id }) => id === source.id)?.text).toBe(changedText);

    await pickSource('left');
    await canvas.press('Control+d');
    await expect.poll(() => receipts.map(({ action }) => action)).toEqual(['copy', 'undo', 'redo', 'copy']);
    const keyboardCopy = receipts[3];
    expect(keyboardCopy.objectId).not.toBe(created.objectId);
    // La première copie est toujours là : la seconde se pose un pas plus loin, sans la cacher.
    await verifyCopy(keyboardCopy, changedText, 2);
    expect(writes.map(({ action }) => action)).toEqual(['copy', 'undo', 'redo', 'copy']);
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('grille-dupliquee.png') });
  } finally { try { await editorSocket?.close(); } finally { await editorContext.close(); } }
});

test('duplicates a selection of grids atomically, retries a lost confirmation and keeps the single-grid fallback', async ({ page, browser, baseURL }) => {
  test.setTimeout(85_000);
  const viewerContext = await browser.newContext({ baseURL });
  let readerSocket;
  try {
    const viewer = await viewerContext.newPage();
    const [, viewerEmail] = await Promise.all([registerByApi(page, 'Anne Grilles multiples'), registerByApi(viewer, 'Jo Lecteur des grilles')]);
    const [{ user: owner }, { user: reader }] = await Promise.all([json(page.request.get('/api/auth/me')), json(viewer.request.get('/api/auth/me'))]);
    const fieldIds = [randomUUID(), randomUUID()];
    const fields = [{ id: fieldIds[0], kind: 'text' }, { id: fieldIds[1], kind: 'decimal' }];
    const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
    const text = serializeTableText([['Projet', 'Coût'], ['Alpha', '2'], ['Beta', '3']]);
    const grids = [-420, 50].map(x => ({ id: randomUUID(), type: 'table', x, y: -100, w: 340, h: 170, text }));
    const format = { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fieldIds[0], format: {
      basis: 'Alpha', runs: [{ start: 0, end: 5, bold: true, link: 'https://links.example.test/grille' }],
    } }] };
    const headers = { 'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Cell-Formats': '1',
      'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' };
    const { board } = await json(page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Copie groupée des grilles', scene: { objects: grids, textFormats: [],
        ...portableTableFields(grids.map(object => ({ objectId: object.id, fields, rowLayout }))),
        tableTextFormats: [{ objectId: grids[0].id, format }],
      },
    } }), 201);
    const path = '/api/boards/' + board.id, startView = { x: 0, y: 0, zoom: 1 };
    expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
    await grantByApi(page, board.id, viewerEmail, 'viewer');
    const readBoard = () => json(page.request.get(path));
    const archive = () => json(page.request.get(path + '/native-archive', { headers }));
    const before = await readBoard();
    const viewerCookies = (await viewerContext.cookies(baseURL)).map(({ name, value }) => name + '=' + value).join('; ');
    const query = [['account', reader.id], ['richText', '1'], ['richTextCells', '1'], ['richTextCellLists', '1'],
      ['richTextCellLinks', '1'], ['tableIndependentCopies', '1'], ['tableIndependentCopyBatches', '1']];
    readerSocket = connectBoard(baseURL, board.id, viewerCookies, query);
    const observed = [];
    readerSocket.socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'op') observed.push(message);
      if (message.type === 'ops') observed.push(...message.operations);
    });
    await readerSocket.open;
    const readerSnapshot = await readerSocket.next(message => message.type === 'snapshot');
    expect(readerSnapshot.tableIndependentCopyBatches).toBe(true);
    const refused = { id: randomUUID(), action: 'copy', draftScope: readerSnapshot.draftScope, observedRevision: before.revision,
      items: grids.map(grid => ({ sourceId: grid.id, sourceGeneration: -1, objectId: randomUUID() })) };
    readerSocket.send({ type: 'table-independent-copy-group', command: refused });
    expect((await readerSocket.next(message => message.type === 'error' && message.opId === refused.id)).code).toBe('forbidden');

    let view, loseFirstResponse = true, legacy = false;
    const writes = [], receipts = [], singleReceipts = [];
    await page.routeWebSocket('**/live?*', socket => {
      const server = socket.connectToServer();
      socket.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'view') view = message.view;
        if (message.type === 'table-independent-copy-group') writes.push(message.command);
        server.send(raw);
      });
      server.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'snapshot' && legacy) {
          delete message.tableIndependentCopyBatches;
          delete message.tableLayouts;
          socket.send(JSON.stringify(message));
          return;
        }
        if (message.type === 'table-independent-copy-ack') singleReceipts.push(message.receipt);
        if (message.type === 'table-independent-copy-group-ack') {
          receipts.push(message.receipt);
          if (loseFirstResponse) { loseFirstResponse = false; return; }
        }
        socket.send(raw);
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => view).toMatchObject(startView);
    const canvas = page.getByTestId('board-canvas');
    async function pick(grid, options = {}) {
      const area = await canvas.boundingBox();
      await canvas.click({ ...options, position: {
        x: area.width / 2 + (grid.x + 12 - view.x) * view.zoom,
        y: area.height / 2 + (grid.y + 12 - view.y) * view.zoom,
      } });
    }
    const initialArea = await canvas.boundingBox();
    await page.mouse.move(initialArea.x + initialArea.width / 2 + (grids[0].x + 12 - view.x) * view.zoom,
      initialArea.y + initialArea.height / 2 + (grids[0].y + 12 - view.y) * view.zoom);
    await page.mouse.down();
    try {
      // Une sélection n’ouvre plus les propriétés et le canevas garde sa largeur.
      await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
      expect((await canvas.boundingBox()).width).toBe(initialArea.width);
    } finally { await page.mouse.up(); }
    expect(await readBoard()).toEqual(before);
    expect(observed).toHaveLength(0);
    await pick(grids[1], { modifiers: ['Shift'] });
    await pick(grids[1], { button: 'right' });
    await page.getByRole('menu', { name: 'Actions de la sélection', exact: true })
      .getByRole('menuitem', { name: 'Dupliquer', exact: true }).click();
    await expect.poll(() => receipts.length).toBe(1);
    await expect.poll(() => observed.map(({ op, revision }) => ({ kind: op.kind, objectId: op.object?.id ?? op.objectId, revision })))
      .toEqual(receipts[0].objects.map(object => ({ kind: 'create', objectId: object.objectId, revision: object.revision })));
    expect(writes[0].items.map(item => item.sourceId)).toEqual(grids.map(grid => grid.id));
    expect(writes[0].items.every(item => Number.isSafeInteger(item.sourceGeneration) && item.sourceGeneration < 0)).toBe(true);
    const created = receipts[0];
    expect(created.objects).toHaveLength(2);
    await expect.poll(async () => (await readBoard()).revision).toBe(before.revision + 2);
    await expect(page.getByText('La copie attend une confirmation. Réessayez la même commande.', { exact: true })).toBeVisible({ timeout: 12_000 });
    await canvas.press('Control+d');
    await expect.poll(() => receipts.length).toBe(2);
    expect(receipts[1]).toEqual(created);
    expect(writes[1]).toEqual(writes[0]);
    expect(observed).toHaveLength(2);
    const copied = await readBoard();
    for (const [index, item] of created.objects.entries()) {
      const expectedCopy = { ...grids[index], id: item.objectId, x: grids[index].x + 834, y: grids[index].y, locked: false };
      expect(copied.objects.find(object => object.id === item.objectId)).toEqual(expectedCopy);
      expect(await json(page.request.get(path + '/table-fields/' + item.objectId, { headers: {
        'X-Canevif-Account': owner.id, 'X-Canevif-Table-Relations': '1',
      } }))).toEqual({ generation: item.generation, fields, rowLayout });
    }
    const copiedFormats = (await archive()).tableTextFormats;
    expect(copiedFormats.find(entry => entry.objectId === created.objects[0].objectId)?.format).toEqual(format);
    const undo = button(page, 'Annuler (Ctrl+Z)'), redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(() => receipts.length).toBe(3);
    expect(receipts[2].action).toBe('undo');
    await expect.poll(async () => (await readBoard()).objects.map(object => object.id)).toEqual(grids.map(grid => grid.id));
    await redo.click();
    await expect.poll(() => receipts.length).toBe(4);
    expect(receipts[3].action).toBe('redo');
    expect(receipts[3].objects.map(object => object.objectId)).toEqual(created.objects.map(object => object.objectId));
    expect(receipts[3].objects.every((object, index) => object.generation > created.objects[index].generation)).toBe(true);
    await expect.poll(async () => (await readBoard()).objects).toEqual(copied.objects);
    expect((await archive()).tableTextFormats).toEqual(copiedFormats);
    // Redo reselects both clones. A fresh keyboard command therefore duplicates
    // those two standalone tables, without requiring the selection to be remade.
    await canvas.press('Control+d');
    await expect.poll(() => receipts.length).toBe(5);
    expect(writes[4].items.map(item => item.sourceId)).toEqual(created.objects.map(object => object.objectId));

    // A compatible single-grid server that predates the new capability keeps
    // its original gesture. No group envelope is sent in that configuration.
    // La vue a glissé pour montrer les copies : on rouvre comme à la première visite, à la vue de départ.
    legacy = true;
    await alwaysFirstVisit(page);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => view).toMatchObject(startView);
    await pick(grids[0]);
    await pick(grids[1], { modifiers: ['Shift'] });
    await canvas.press('Control+d');
    await expect(page.getByText('La copie indépendante est disponible sur un tableau en édition avec un serveur compatible.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(5);
    const area = await canvas.boundingBox();
    await canvas.click({ position: { x: area.width / 2, y: area.height / 2 + 150 } });
    await pick(grids[0]);
    await canvas.press('Control+d');
    await expect.poll(() => singleReceipts.length).toBe(1);
  } finally { try { await readerSocket?.close(); } finally { await viewerContext.close(); } }
});

test('a real grid drag leaves the properties closed and keeps the intended pointer displacement', async ({ page }) => {
  await registerByApi(page, 'Anne Déplacement précis');
  const grid = { id: randomUUID(), type: 'table', x: -170, y: -90, w: 340, h: 170,
    text: serializeTableText([['Projet', 'Coût'], ['Alpha', '2']]) };
  const { board } = await json(page.request.post('/api/boards/import', { data: { name: 'Déplacement contrôlé', objects: [grid] } }), 201);
  const path = '/api/boards/' + board.id, start = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: start })).status()).toBe(200);
  const read = () => json(page.request.get(path)), before = await read();
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type === 'op') writes.push(message.op);
    });
  });
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(start);
  const canvas = page.getByTestId('board-canvas'), bounds = await canvas.boundingBox();
  const pointer = { x: bounds.x + bounds.width / 2 + grid.x + 12, y: bounds.y + bounds.height / 2 + grid.y + 12 };
  const delta = { x: 64, y: 32 };
  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.down();
  try {
    // Une sélection n’ouvre plus les propriétés et le canevas garde sa largeur.
    await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
    expect((await canvas.boundingBox()).width).toBe(bounds.width);
    expect(await read()).toEqual(before);
    await page.mouse.move(pointer.x + delta.x, pointer.y + delta.y, { steps: 4 });
  } finally { await page.mouse.up(); }
  await expect.poll(async () => (await read()).objects).toEqual([{ ...grid, x: grid.x + delta.x, y: grid.y + delta.y }]);
  // Le serveur peut répondre avant que Playwright n’ait signalé le message envoyé.
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].patch).toEqual({ x: grid.x + delta.x, y: grid.y + delta.y });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await read()).objects).toEqual(before.objects);
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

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
    const headers = { 'X-MonApp-Account': owner.id, 'X-MonApp-Native-Archive-Cell-Formats': '1' };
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
    const readFields = (actor, user, id) => json(actor.request.get(path + '/table-fields/' + id, { headers: { 'X-MonApp-Account': user.id, 'X-MonApp-Table-Relations': '1' } }));
    const archive = () => json(page.request.get(path + '/native-archive', { headers: {
      ...headers, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1',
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

    async function verifyCopy(receipt, originalText) {
      const scene = await readBoard();
      const copy = scene.objects.find(({ id }) => id === receipt.objectId);
      expect(copy).toEqual({ ...source, id: receipt.objectId, x: source.x + 28, y: source.y + 28, text: originalText, locked: false });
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
    await menu.getByRole('menuitem', { name: 'Dupliquer', exact: true }).click();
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
    await verifyCopy(keyboardCopy, changedText);
    expect(writes.map(({ action }) => action)).toEqual(['copy', 'undo', 'redo', 'copy']);
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('grille-dupliquee.png') });
  } finally { try { await editorSocket?.close(); } finally { await editorContext.close(); } }
});

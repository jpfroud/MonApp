import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardSearch, registerByApi, registerByApi as registerApiOnly } from './support.mjs';

const batchLabel = 'Ajouter des post-it en série';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const more = page => button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Plus d’outils');
const toolMenu = page => page.getByRole('group', { name: 'Plus d’outils', exact: true });
async function openBatch(page, input = 'click') {
  if (input === 'press') { await more(page).press('Enter'); await toolMenu(page).getByRole('button', { name: /^Post-it en série/u }).press('Enter'); }
  else { await more(page)[input](); await toolMenu(page).getByRole('button', { name: /^Post-it en série/u })[input](); }
}
const dialogOf = page => page.getByRole('dialog', { name: batchLabel, exact: true });
const editorOf = dialog => dialog.getByRole('textbox', { name: 'Une idée par ligne', exact: true });
const submit = dialog => button(dialog, 'Créer les post-it');
const statusOf = page => page.locator('#connection-status');
const notesOf = page => page.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
const paletteLabel = 'Actions';

async function openBoard(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(statusOf(page)).toContainText('En direct');
}

async function snapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function searchPalette(page) {
  await button(page, `${paletteLabel} (Ctrl+/)`).press('Enter');
  const palette = page.getByRole('dialog', { name: paletteLabel, exact: true });
  await palette.getByRole('searchbox', { name: 'Rechercher une action', exact: true }).fill(batchLabel);
  return palette;
}

function watchBoard(page, boardId) {
  const writes = [], committed = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const event = JSON.parse(payload.toString());
      if (event.type === 'op' || event.type.startsWith('op-batch')) writes.push(event);
    });
    socket.on('framereceived', ({ payload }) => {
      const event = JSON.parse(payload.toString());
      if (event.type === 'op' || event.type === 'ops') committed.push(event);
    });
  });
  return { writes, committed };
}

function expectCommit(editorWire, readerWire, turn, kind, notes, afterRevision) {
  expect(editorWire.writes).toHaveLength(turn + 1);
  expect(readerWire.committed).toHaveLength(turn + 1);
  const outgoing = editorWire.writes[turn];
  const incoming = readerWire.committed[turn];
  expect(outgoing.type).toBe(`op-batch-${kind}`);
  expect(outgoing.operations).toHaveLength(notes.length);
  expect(incoming.type).toBe('ops');
  expect(incoming.operations).toHaveLength(notes.length);
  expect(incoming.operations.map(({ revision }) => revision)).toEqual(notes.map((_, index) => afterRevision + 1 + index));
  expect(incoming.operations.map(({ op }) => op.id)).toEqual(outgoing.operations.map(op => op.id));
  const targetOf = op => kind === 'create' ? op.object.id : op.objectId;
  const ids = new Set(notes.map(note => note.id));
  expect(new Set(outgoing.operations.map(targetOf))).toEqual(ids);
  expect(new Set(incoming.operations.map(({ op }) => targetOf(op)))).toEqual(ids);
  expect(outgoing.operations.every(op => op.kind === kind)).toBe(true);
  expect(incoming.operations.every(({ op }) => op.kind === kind)).toBe(true);
  return kind === 'create' ? new Map(incoming.operations.map(({ op, revision }) => [op.object.id, revision])) : outgoing.operations;
}

test('an editor previews notes before creating one atomic batch and a reader receives each undo and redo', async ({ page: editor, browser, baseURL, request }) => {
  test.setTimeout(80_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const owner = { request };
    const [, editorEmail, readerEmail] = await Promise.all([
      registerApiOnly(owner, 'Noa Responsable'), registerByApi(editor, 'Léa Édition'), registerByApi(reader, 'Mina Lecture'),
    ]);
    const existing = { id: randomUUID(), type: 'sticky', text: 'Note déjà présente', x: -450, y: -250, w: 185, h: 110 };
    const seeded = await owner.request.post('/api/boards/import', { data: { name: 'Idées en série', objects: [existing] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    await grantByApi(owner, board.id, editorEmail, 'editor');
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const editorWire = watchBoard(editor, board.id);
    const readerWire = watchBoard(reader, board.id);
    await editor.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([openBoard(editor, board.id), openBoard(reader, board.id)]);
    const before = await snapshot(editor, board.id);
    expect(before.board.role).toBe('editor');
    expect((await snapshot(reader, board.id)).board.role).toBe('viewer');
    await expect(more(reader)).toHaveCount(0);
    const readerPalette = await searchPalette(reader);
    await expect(button(readerPalette, batchLabel)).toHaveCount(0);
    await button(readerPalette, 'Fermer').press('Enter');

    await openBatch(editor, 'press');
    const dialog = dialogOf(editor);
    const input = editorOf(dialog);
    const wrong = `Courte idée\n${'x'.repeat(601)}`;
    await input.fill(wrong);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveValue(wrong);
    await expect(dialog.getByRole('alert')).toContainText('La ligne 2 dépasse 600 caractères');
    await expect(submit(dialog)).toBeDisabled();
    await expect(dialog.getByRole('list', { name: 'Aperçu des post-it', exact: true })).toHaveCount(0);

    const notes = ['Choisir le cap', 'Comparer les options 🌿', 'Retour client'];
    const lines = `  ${notes[0]}  \n\n${notes[1]}\u2028 ${notes[2]} `;
    await input.fill(lines);
    await expect(dialog.getByRole('status')).toHaveText('3 post-it à créer');
    const preview = dialog.getByRole('list', { name: 'Aperçu des post-it', exact: true });
    await expect(preview.getByRole('listitem')).toHaveText(notes);
    expect(editorWire.writes).toEqual([]);
    expect(readerWire.committed).toEqual([]);
    expect(await snapshot(reader, board.id)).toMatchObject({ revision: before.revision, objects: before.objects });
    await button(dialog, 'Annuler').press('Enter');
    await expect(more(editor)).toBeFocused();

    const palette = await searchPalette(editor);
    await button(palette, batchLabel).press('Enter');
    await expect(input).toBeVisible();
    await input.fill(lines);
    await expect(preview.getByRole('listitem')).toHaveText(notes);
    expect(editorWire.writes).toHaveLength(0);
    await submit(dialog).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(more(editor)).toBeFocused();
    await expect.poll(() => readerWire.committed.length).toBe(1);
    const first = await snapshot(reader, board.id);
    expect(first.revision).toBe(before.revision + notes.length);
    expect(first.objects[0]).toEqual(existing);
    const created = first.objects.slice(1);
    expect(created.map(note => note.text)).toEqual(notes);
    expect(created.every(note => note.type === 'sticky' && note.w > 0 && note.h > 0)).toBe(true);
    expect(new Set(created.map(({ x, y }) => `${x},${y}`)).size).toBe(notes.length);
    const generations = expectCommit(editorWire, readerWire, 0, 'create', created, before.revision);
    await openBoardSearch(reader);
    for (const title of notes) await expect(notesOf(reader).getByText(title, { exact: true })).toBeVisible();

    const undo = button(editor, 'Annuler (Ctrl+Z)');
    const redo = button(editor, 'Rétablir (Ctrl+Maj+Z)');
    await undo.click();
    await expect.poll(() => readerWire.committed.length).toBe(2);
    const removed = await snapshot(reader, board.id);
    expect(removed.revision).toBe(first.revision + notes.length);
    expect(removed.objects).toEqual(before.objects);
    const deletes = expectCommit(editorWire, readerWire, 1, 'delete', created, first.revision);
    for (const { objectId, expectedCreatedRevision } of deletes) expect(expectedCreatedRevision).toBe(generations.get(objectId));
    for (const title of notes) await expect(notesOf(reader).getByText(title, { exact: true })).toHaveCount(0);

    await redo.click();
    await expect.poll(() => readerWire.committed.length).toBe(3);
    const redone = await snapshot(reader, board.id);
    const restored = redone.objects.slice(1);
    expect(redone.revision).toBe(removed.revision + notes.length);
    const fields = ({ id, locked = false, ...note }) => ({ ...note, locked });
    expect(restored.map(fields)).toEqual(created.map(fields));
    expect(restored.every(note => !generations.has(note.id))).toBe(true);
    expectCommit(editorWire, readerWire, 2, 'create', restored, removed.revision);
    expect(readerWire.writes).toEqual([]);

    await Promise.all([editor.reload(), reader.reload()]);
    await Promise.all([editor, reader].map(page => expect(statusOf(page)).toContainText('En direct')));
    await openBoardSearch(reader);
    for (const title of notes) await expect(notesOf(reader).getByText(title, { exact: true })).toBeVisible();
    expect(await snapshot(editor, board.id)).toMatchObject({ revision: redone.revision, objects: redone.objects });
  } finally { await readerContext.close(); }
});

function storedBatch(page, boardId, marker) {
  return page.evaluate(async ({ boardId, marker }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('canevif-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction('operations').objectStore('operations').getAll();
        request.onsuccess = () => resolve(request.result.filter(record => record.boardId === boardId).map(record => ({
          encrypted: record.ciphertext instanceof ArrayBuffer && record.ciphertext.byteLength > 16 && record.iv.length === 12,
          hasClearText: JSON.stringify(record).includes(marker),
        })));
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }, { boardId, marker });
}

test('the form keeps its draft after a refusal and a committed retry replays after a lost acknowledgement', async ({ page }) => {
  test.setTimeout(100_000);
  await registerByApi(page, 'Noa Reconnexion');
  const id = await createBoardByApi(page, 'Notes à confirmer');
  const marker = `Idée-${randomUUID()}`;
  const draft = `${marker}\nRetour à conserver`;
  const sends = [], commits = [], acks = [], refusals = [];
  let refusedId;
  let openedSockets = 0;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${id}/live`, route => {
    const socket = ++openedSockets;
    const server = route.connectToServer();
    route.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (event.type === 'op-batch-create') {
        if (socket === 1 && !refusedId) {
          refusedId = event.id;
          // Make the server reject the last member and prove the whole attempted batch stays absent.
          const last = event.operations.at(-1);
          last.object.x = 'coordonnée invalide';
          server.send(JSON.stringify(event));
          return;
        }
        sends.push({ socket, batch: event });
      }
      server.send(message);
    });
    server.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (event.type === 'batch-error') refusals.push({ id: event.id, code: event.code });
      if (socket === 1 && ['ops', 'op', 'ack'].includes(event.type)) {
        if (event.type === 'ops') commits.push(event.operations);
        return;
      }
      if (socket > 1 && event.type === 'ack') acks.push({ opId: event.opId, revision: event.revision });
      route.send(message);
    });
  });

  await openBoard(page, id);
  await openBatch(page);
  const dialog = dialogOf(page);
  await editorOf(dialog).fill(draft);
  await submit(dialog).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(refusals).toEqual([{ id: refusedId, code: 'invalid_request' }]);
  await expect(editorOf(dialog)).toHaveValue(draft);
  await expect(submit(dialog)).toBeEnabled();
  await expect.poll(() => storedBatch(page, id, marker)).toEqual([]);
  expect(await snapshot(page, id)).toMatchObject({ revision: 0, objects: [] });
  expect(commits).toEqual([]);

  await submit(dialog).click();
  await expect(dialog.getByText('Création des post-it en cours…', { exact: true })).toBeVisible();
  await expect(editorOf(dialog)).toHaveValue(draft);
  await expect.poll(() => commits.length).toBe(1);
  expect(sends.map(send => send.socket)).toEqual([1]);
  expect(sends[0].batch.id).not.toBe(refusedId);
  await expect.poll(() => storedBatch(page, id, marker)).toEqual([{ encrypted: true, hasClearText: false }]);
  const committed = await snapshot(page, id);
  expect(committed.revision).toBe(2);
  expect(committed.objects.map(({ text }) => text)).toEqual(draft.split('\n'));
  expect(commits[0].map(({ op }) => op.object.id)).toEqual(committed.objects.map(({ id }) => id));

  await page.reload();
  await expect(statusOf(page)).toContainText('En direct');
  await expect.poll(() => storedBatch(page, id, marker)).toEqual([]);
  expect(sends.map(send => send.socket)).toEqual([1, 2]);
  expect(sends[1].batch).toEqual(sends[0].batch);
  expect(acks).toEqual(commits[0].map(({ op, revision }) => ({ opId: op.id, revision })));
  expect(await snapshot(page, id)).toMatchObject({ revision: committed.revision, objects: committed.objects });
});

test('spreadsheet cells keep their original grid slots and literal text in one durable note batch', async ({ page, browser, baseURL }) => {
  test.setTimeout(75_000);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Tableur'), registerByApi(reader, 'Mina Lecture')]);
    const id = await createBoardByApi(page, 'Plage de cellules');
    await grantByApi(page, id, readerEmail, 'viewer');
    const editorWire = watchBoard(page, id);
    const readerWire = watchBoard(reader, id);
    await Promise.all([openBoard(page, id), openBoard(reader, id)]);
    const before = await snapshot(page, id);
    expect(before.objects).toEqual([]);

    await openBatch(page, 'press');
    const dialog = dialogOf(page);
    const format = dialog.getByRole('combobox', { name: 'Format des données', exact: true });
    const sheet = dialog.getByRole('textbox', { name: 'Cellules du tableur', exact: true });
    const cellPreview = dialog.getByRole('list', { name: 'Aperçu des cellules', exact: true });
    await expect(format).toHaveValue('lines');
    const lineDraft = 'Brouillon du format texte\nAutre idée à garder';
    await editorOf(dialog).fill(lineDraft);
    await format.selectOption({ label: 'Cellules d’un tableur' });
    await expect(sheet).toHaveValue('');
    await expect(submit(dialog)).toBeDisabled();

    await sheet.fill('Une cellule\t"Guillemet ouvert');
    await expect(sheet).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('alert')).toContainText('Le tableau collé est illisible');
    await expect(cellPreview).toHaveCount(0);
    await expect(submit(dialog)).toBeDisabled();
    await sheet.fill(`Note courte\t\t${'x'.repeat(601)}`);
    await expect(dialog.getByRole('alert')).toContainText('ligne 1, colonne 3 dépasse 600 caractères');
    await expect(submit(dialog)).toBeDisabled();
    expect(editorWire.writes).toEqual([]);
    expect(readerWire.committed).toEqual([]);

    // The first slot, a hole in row 2, the last column and the last row are empty.
    const tsv = '\t"Choix ""Alpha"""\t  À vérifier  \t\r\n"Ligne A\r\nLigne B"\t\t=SUM(A1:A2)\t\r\n\t \t\t';
    const cells = [
      { row: 0, column: 1, text: 'Choix "Alpha"' },
      { row: 0, column: 2, text: '  À vérifier  ' },
      { row: 1, column: 0, text: 'Ligne A\nLigne B' },
      { row: 1, column: 2, text: '=SUM(A1:A2)' },
    ];
    await sheet.fill(tsv);
    await format.selectOption('lines');
    await expect(editorOf(dialog)).toHaveValue(lineDraft);
    await expect(dialog.getByRole('list', { name: 'Aperçu des post-it', exact: true }).getByRole('listitem')).toHaveText(lineDraft.split('\n'));
    await format.selectOption('cells');
    await expect(sheet).toHaveValue(tsv.replaceAll('\r\n', '\n'));
    await expect(dialog.getByRole('status')).toHaveText('4 post-it à créer');
    await expect(dialog.getByText('3 lignes × 4 colonnes', { exact: true })).toBeVisible();
    const items = cellPreview.getByRole('listitem');
    await expect(items).toHaveCount(cells.length);
    for (const [index, cell] of cells.entries()) {
      const item = items.nth(index);
      await expect(item.getByText(`Ligne ${cell.row + 1}, colonne ${cell.column + 1}`, { exact: true })).toBeVisible();
      expect(await item.locator('span').last().textContent()).toBe(cell.text);
    }
    expect(await snapshot(reader, id)).toMatchObject({ revision: before.revision, objects: [] });
    expect(editorWire.writes).toEqual([]);
    expect(readerWire.committed).toEqual([]);

    await submit(dialog).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => readerWire.committed.length).toBe(1);
    const after = await snapshot(reader, id);
    expect(after.revision).toBe(before.revision + cells.length);
    expect(after.objects.map(object => object.text)).toEqual(cells.map(cell => cell.text));
    expectCommit(editorWire, readerWire, 0, 'create', after.objects, before.revision);
    const offset = { x: after.objects[2].x, y: after.objects[0].y };
    for (const [index, cell] of cells.entries()) {
      const note = after.objects[index];
      expect(note).toMatchObject({ type: 'sticky', w: 160, h: 160 });
      expect(note.x - offset.x).toBe(cell.column * 184);
      expect(note.y - offset.y).toBe(cell.row * 184);
      // Firefox's Playwright frame events can present UTF-8 bytes as Latin-1 text.
      // Compare the observed envelope geometry and verify literal content through the live board and API.
      expect(editorWire.writes[0].operations[index].object).toMatchObject({ id: note.id, type: note.type,
        x: note.x, y: note.y, w: note.w, h: note.h });
    }
    expect(readerWire.writes).toEqual([]);
    await openBoardSearch(reader);
    for (const { text } of cells) await expect(notesOf(reader).getByText(text, { exact: true })).toBeVisible();

    await page.reload();
    await expect(statusOf(page)).toContainText('En direct');
    expect(await snapshot(page, id)).toMatchObject({ revision: after.revision, objects: after.objects });
    expect(editorWire.writes).toHaveLength(1);
    await openBatch(page, 'press');
    await expect(format).toHaveValue('lines');
  } finally { await readerContext.close(); }
});

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { alwaysFirstVisit, openBoardMenu, chooseLibraryImport, registerByApi, openExport, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const boardIdFrom = page => new URL(page.url()).searchParams.get('board');
const online = page => expect(page.locator('#connection-status')).toContainText('En direct');

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function snapshot(page, board) {
  const response = await page.request.get(`/api/boards/${board.id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function fixture(page) {
  await registerByApi(page, 'Anne Archive en grille');
  const identity = await page.request.get('/api/auth/me');
  expect(identity.status()).toBe(200);
  const { user } = await identity.json();
  const headers = { 'X-Canevif-Account': user.id };
  const note = (text, y) => ({ id: randomUUID(), type: 'sticky', text, x: -124, y, w: 164, h: 60, fill: '#bde9e1' });
  const first = note('Idée Z prioritaire', 120);
  const second = note('Idée A secondaire', 260);
  const format = { version: 1, label: { basis: first.text, runs: [{ start: 0, end: 4, bold: true, family: 'serif' }] } };
  const created = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Archive des idées en grille',
    scene: { objects: [second, first], textFormats: [{ objectId: first.id, format }] },
  } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const before = await snapshot(page, board);
  const grid = { id: randomUUID(), x: 150, y: 185, w: 420, text: 'Zone des idées' };
  const grouped = await page.request.post(`/api/boards/${board.id}/grid-areas`, { headers, data: {
    id: randomUUID(), draftScope: before.draftScope, observedRevision: before.revision,
    areas: [{ id: grid.id, expected: null, next: { x: grid.x, y: grid.y, w: grid.w, text: grid.text, noteIds: [first.id, second.id] } }],
    notes: [first, second].map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })),
  } });
  expect(grouped.status()).toBe(200);
  const formats = new Map();
  await page.exposeFunction('captureGridArchiveFormats', (id, entries) => formats.set(id, entries));
  await page.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        const boardId = /^\/api\/boards\/([^/]+)\/live$/u.exec(new URL(this.url).pathname)?.[1];
        if (!boardId) return;
        this.addEventListener('message', ({ data }) => {
          if (typeof data !== 'string') return;
          const message = JSON.parse(data);
          if (message.type === 'snapshot') void window.captureGridArchiveFormats(boardId, message.textFormats ?? []);
        });
      }
    };
  });
  await page.goto(`/?board=${board.id}`);
  await online(page);
  await expect.poll(() => formats.get(board.id)).toEqual([{ objectId: first.id, format }]);
  return { board, headers, first, second, grid, format, formats };
}

async function gridContents(page, board, texts) {
  let state;
  await expect.poll(async () => {
    const { objects, revision } = await snapshot(page, board);
    const frame = objects.find(item => item.type === 'frame');
    const ordered = frame?.gridArea?.noteIds.map(id => objects.find(item => item.id === id));
    state = { frame, ordered, revision, objects };
    return { type: frame?.gridArea?.version, texts: ordered?.map(item => item?.text ?? ''),
      stickyCount: objects.filter(item => item.type === 'sticky').length };
  }, { message: 'La zone doit garder son ordre de notes éditable' })
    .toEqual({ type: 1, texts, stickyCount: texts.length });
  expect(state.frame).toMatchObject({ text: 'Zone des idées', w: 420 });
  expect(new Set(state.ordered.map(({ id }) => id)).size).toBe(texts.length);
  for (const note of state.ordered) expect(note.frameParentId).toBe(state.frame.id);
  return state;
}

async function navigateToNote(page, board, note) {
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await page.reload();
  await online(page);
  await showObjectProperties(page, 'Disposition et position');
  await expect(button(page, 'Retirer de la zone')).toBeEnabled();
}

async function doubleClickEmptySlot(page, board, grid) {
  const startView = { x: grid.x + grid.w / 2, y: grid.y + grid.h / 2, zoom: 1 };
  await page.goto('about:blank');
  const saved = await page.request.put(`/api/boards/${board.id}/start-view`, { data: startView });
  expect(saved.status()).toBe(200);
  let view;
  const observeView = socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
  };
  page.on('websocket', observeView);
  await alwaysFirstVisit(page);
  try {
    await page.goto(`/?board=${board.id}`);
    await online(page);
    await expect.poll(() => view).toMatchObject(startView);
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const point = { x: bounds.x + bounds.width / 2 + (grid.x + grid.w - 22 - view.x) * view.zoom,
      y: bounds.y + bounds.height / 2 + (grid.y + 48 - view.y) * view.zoom };
    expect(await canvas.evaluate((surface, at) => document.elementFromPoint(at.x, at.y) === surface, point)).toBe(true);
    await page.mouse.dblclick(point.x, point.y);
    await expect(editor(page)).toBeFocused();
    await expect(editor(page)).toHaveValue('');
  } finally { page.off('websocket', observeView); }
}

test('a downloaded V3 archive keeps grid order and formatting and can be edited after import', async ({ page }) => {
  const f = await fixture(page);
  const order = [f.first.text, f.second.text];
  const original = await gridContents(page, f.board, order);
  await button(page, 'Options du tableau').click();
  const exportMenu = await openExport(page, 'Exporter le tableau (JSON)');
  const [download] = await Promise.all([page.waitForEvent('download'), button(exportMenu, 'Exporter le tableau (JSON)').click()]);
  const filename = download.suggestedFilename();
  expect(filename).toMatch(/\.canevif\.json$/u);
  const file = await readFile(await download.path());
  const archive = JSON.parse(file.toString('utf8'));
  const portable = { gridAreas: [{ objectId: f.grid.id, noteIds: [f.first.id, f.second.id] }],
    textFormats: [{ objectId: f.first.id, format: f.format }] };
  expect(archive, 'Le fichier téléchargé doit représenter une vraie zone, avec son ordre et ses styles')
    .toMatchObject({ format: 'canevif-board', version: 3, name: f.board.name, scene: portable });
  expect(archive).not.toHaveProperty('objects');

  await page.goto('/');
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const dialog = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
  await dialog.getByLabel('Fichier JSON', { exact: true }).setInputFiles({ name: filename, mimeType: 'application/json', buffer: file });
  const [imported] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/boards/import' && response.request().method() === 'POST'),
    button(dialog, 'Importer').click(),
  ]);
  expect(imported.status()).toBe(201);
  expect((await imported.request().allHeaders())['x-canevif-account']).toBe(f.headers['X-Canevif-Account']);
  expect(imported.request().postDataJSON()).toMatchObject({ version: 3, scene: portable });
  const { board: copy } = await imported.json();
  expect(copy.id).not.toBe(f.board.id);
  await expect.poll(() => boardIdFrom(page)).toBe(copy.id);
  await online(page);
  const copied = await gridContents(page, copy, order);
  const [first, second] = copied.ordered;
  await expect.poll(() => f.formats.get(copy.id)).toEqual([{ objectId: first.id, format: f.format }]);

  await navigateToNote(page, copy, second);
  await button(page, 'Monter dans la zone').click();
  const reversed = [f.second.text, f.first.text];
  const reordered = await gridContents(page, copy, reversed);
  expect(reordered.ordered.map(({ id }) => id)).toEqual([second.id, first.id]);
  await doubleClickEmptySlot(page, copy, reordered.frame);
  const withAdded = await gridContents(page, copy, [...reversed, '']);
  expect(withAdded.ordered.at(-1).id).not.toBe(first.id);
  expect(withAdded.ordered.at(-1).id).not.toBe(second.id);
  await editor(page).press('Escape');
  await button(page, 'Annuler (Ctrl+Z)').click();
  expect((await gridContents(page, copy, reversed)).objects).toEqual(reordered.objects);
  await page.reload();
  await online(page);
  expect((await gridContents(page, copy, reversed)).objects).toEqual(reordered.objects);
  expect((await gridContents(page, f.board, order)).objects).toEqual(original.objects);
});

test('duplicating a board keeps a separately editable grid and its rich text', async ({ page }) => {
  const f = await fixture(page);
  const order = [f.first.text, f.second.text];
  const original = await gridContents(page, f.board, order);
  await button(page, 'Options du tableau').click();
  const manage = await openBoardMenu(page);
  await button(manage, 'Dupliquer').click();
  const [duplicated] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${f.board.id}/duplicate`
      && response.request().method() === 'POST'),
    page.getByRole('dialog', { name: 'Dupliquer le tableau', exact: true }).getByRole('button', { name: 'Dupliquer', exact: true }).click(),
  ]);
  expect(duplicated.status()).toBe(201);
  const { board: copy } = await duplicated.json();
  expect(copy.id).not.toBe(f.board.id);
  await expect.poll(() => boardIdFrom(page)).toBe(copy.id);
  await online(page);
  const copied = await gridContents(page, copy, order);
  await expect.poll(() => f.formats.get(copy.id)).toEqual([{ objectId: copied.ordered[0].id, format: f.format }]);
  await navigateToNote(page, copy, copied.ordered[1]);
  await button(page, 'Monter dans la zone').click();
  const reversed = [f.second.text, f.first.text];
  const reordered = await gridContents(page, copy, reversed);
  await page.reload();
  await online(page);
  expect((await gridContents(page, copy, reversed)).objects).toEqual(reordered.objects);
  expect((await gridContents(page, f.board, order)).objects).toEqual(original.objects);
});

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseLibraryImport, registerByApi, openExport } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const label = (type, text, x) => ({ id: randomUUID(), type, text, x, y: 25, w: 188, h: 160 });
const format = (basis, range, list) => ({ version: 1, label: { basis, runs: [range], ...(list && { list }) } });
const byId = entries => [...entries].sort((a, b) => a.objectId.localeCompare(b.objectId));

test('a downloaded rich board file imports through the library and restores styles in its live snapshot', async ({ page }) => {
  await registerByApi(page, 'Anne Archive du canevas');
  const identity = await page.request.get('/api/auth/me');
  expect(identity.ok()).toBe(true);
  const { user } = await identity.json();
  const note = label('sticky', 'C’est quand même pas mal\nÉtape suivante', -160);
  const free = label('text', 'Équipe e\u0301👩‍💻 demain', 60);
  const snapshot = {
    objects: [note, free], description: 'Une archive réimportée depuis la bibliothèque.',
    textFormats: [
      { objectId: note.id, format: format(note.text, { start: 12, end: 16, family: 'serif', underline: true, link: 'https://example.test/guide' }, [
        { start: 0, kind: 'ordered', depth: 1 }, { start: note.text.indexOf('\n') + 1, kind: 'ordered', depth: 2 },
      ]) },
      { objectId: free.id, format: format(free.text, { start: 7, end: 14, family: 'mono', strikethrough: true }) },
    ],
  };
  const source = await page.request.post('/api/boards/import', {
    headers: { 'X-Canevif-Account': user.id },
    data: { format: 'canevif-board', version: 2, name: 'Archive des notes de recette', scene: snapshot },
  });
  expect(source.status()).toBe(201);
  const { board: original } = await source.json();

  const sockets = new Map();
  await page.exposeFunction('captureCanevifArchiveSnapshot', (boardId, data) => { sockets.set(boardId, data); });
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
          if (message.type !== 'snapshot') return;
          const { revision, objects, textFormats } = message;
          void window.captureCanevifArchiveSnapshot(boardId, { revision, objects, textFormats });
        });
      }
    };
  });
  await page.goto(`/?board=${original.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => sockets.get(original.id)?.textFormats).toEqual(expect.arrayContaining(snapshot.textFormats));
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter le tableau (JSON)');
  const [download, exportRequest] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest(request => new URL(request.url()).pathname === `/api/boards/${original.id}/native-archive` && request.method() === 'GET'),
    button(page, 'Exporter le tableau (JSON)').click(),
  ]);
  expect(await exportRequest.allHeaders()).toMatchObject({ 'x-canevif-account': user.id, 'x-canevif-native-archive-version': '3',
    'x-canevif-native-archive-links': '1' });
  const filename = download.suggestedFilename();
  expect(filename).toMatch(/\.canevif\.json$/u);
  const file = await readFile(await download.path());
  const parsed = JSON.parse(file.toString('utf8'));
  expect(parsed).toMatchObject({ format: 'canevif-board', version: 2, name: original.name });
  expect(parsed).not.toHaveProperty('objects');
  expect(parsed).not.toHaveProperty('importId');
  expect(parsed.scene.objects).toEqual(snapshot.objects);
  expect(byId(parsed.scene.textFormats)).toEqual(byId(snapshot.textFormats));
  for (const field of ['organizationId', 'classification', 'draftScope', 'members']) {
    expect(parsed).not.toHaveProperty(field);
    expect(parsed.scene).not.toHaveProperty(field);
  }

  await page.goto('/');
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const dialog = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
  await dialog.getByLabel('Fichier JSON', { exact: true }).setInputFiles({ name: filename, mimeType: 'application/json', buffer: file });
  const [saved] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/boards/import' && response.request().method() === 'POST'),
    button(dialog, 'Importer').click(),
  ]);
  expect(saved.status()).toBe(201);
  expect((await saved.request().allHeaders())['x-canevif-account']).toBe(user.id);
  const submitted = saved.request().postDataJSON();
  expect(submitted).not.toHaveProperty('objects');
  expect(submitted).toMatchObject({ format: 'canevif-board', version: 2, name: original.name,
    importId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u) });
  expect(byId(submitted.scene.textFormats)).toEqual(byId(snapshot.textFormats));
  const { board: copy } = await saved.json();
  expect(copy.id).not.toBe(original.id);
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(copy.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => sockets.get(copy.id)).toMatchObject({ revision: 0, objects: snapshot.objects,
    textFormats: expect.arrayContaining(snapshot.textFormats) });
  expect(sockets.get(copy.id).textFormats).toHaveLength(2);
});

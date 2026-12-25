import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, registerByApi } from './support.mjs';

const item = (page, name = 'Copier le texte') => contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), name);
const note = (text, x = -80, y = -50) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 160, h: 100 });
const writes = page => page.evaluate(() => window.plainTextWrites);

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function importBoard(page, objects, textFormats = []) {
  const { user } = await json(await page.request.get('/api/auth/me'));
  const { board } = await json(await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: {
    format: 'canevif-board', version: 2, name: 'Copier le texte', scene: { objects, textFormats },
  } }), 201);
  await json(await page.request.put('/api/boards/' + board.id + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
  return '/api/boards/' + board.id;
}

async function open(page, path, { nativeClipboard = false } = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + path.split('/').at(-1));
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (!nativeClipboard) await page.evaluate(() => {
    window.plainTextWrites = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { window.plainTextWrites.push(text); },
    } });
  });
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible();
  return canvas;
}

async function rightClick(canvas, object) {
  const box = await canvas.boundingBox();
  await canvas.click({ button: 'right', position: {
    x: box.width / 2 + object.x + object.w / 2, y: box.height / 2 + object.y + object.h / 2,
  } });
}

test('right-click exports only visible labels in reading order and keeps the native object copy', async ({ page }) => {
  await registerByApi(page, 'Anne Compte rendu');
  const title = { ...note('Décisions', -195, -125), type: 'text', fontWeight: 'bold', fontSize: 30 };
  const paragraph = { ...note('Projet\nalpha', 35, -125), type: 'text' };
  const sticky = { ...note('=1+2', 0, 40), linkUrl: 'https://example.test/guide', tags: ['Important'] };
  const format = { version: 1, label: { basis: paragraph.text, runs: [
    { start: 0, end: 6, bold: true, link: 'https://example.test/projet' },
  ] } };
  const path = await importBoard(page, [sticky, paragraph, title], [{ objectId: paragraph.id, format }]);
  const before = await json(await page.request.get(path));
  const canvas = await open(page, path);
  await canvas.press('ControlOrMeta+a');
  await rightClick(canvas, paragraph);
  await (await item(page)).click();
  await expect(page.getByText('Texte copié.', { exact: true })).toBeVisible();
  await expect(canvas).toBeFocused();
  expect(await writes(page)).toEqual(["Décisions\nProjet alpha\n'=1+2"]);

  await canvas.press('Shift+F10');
  await (await item(page, 'Copier')).click();
  const [, native] = await writes(page);
  expect(native).toMatch(/^Canevif\/1\n/u);
  expect(native).toContain(sticky.id);
  expect(native).toContain('https://example.test/projet');
  await page.evaluate(() => {
    window.addEventListener('copy', event => { window.nativeText = event.clipboardData?.getData('application/x-canevif-selection'); }, { once: true });
  });
  await canvas.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => window.nativeText)).toBe(native);
  const after = await json(await page.request.get(path));
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('a single sticky works from keyboard and pointer, refuses clipboard denial and keeps private rounds out', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  const sticky = note('À retenir');
  const path = await importBoard(page, [sticky]);
  const canvas = await open(page, path);
  await canvas.press('ControlOrMeta+a');
  await canvas.press('Shift+F10');
  const copyText = await item(page);
  await expect(copyText).toBeVisible();
  const index = await copyText.evaluate(target => Array.from(target.closest('[role="menu"]')
    .querySelectorAll('button[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])')).indexOf(target));
  expect(index).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Home');
  for (let step = 0; step < index; step++) await page.keyboard.press('ArrowDown');
  await expect(copyText).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(canvas).toBeFocused();
  expect(await writes(page)).toEqual([sticky.text]);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Détail privé'); }; });
  await rightClick(canvas, sticky);
  await (await item(page)).click();
  await expect(page.getByText(/Impossible de copier le texte/)).toBeVisible();
  await expect(page.getByText('Détail privé')).toHaveCount(0);
  await rightClick(canvas, sticky);
  const shown = await item(page);
  await expect(shown).toBeVisible();
  const { user } = await json(await page.request.get('/api/auth/me'));
  await json(await page.request.post(path + '/private-workshop', { headers: { 'X-Canevif-Account': user.id },
    data: { action: 'start', anonymous: true, allowOthersToClose: false },
  }));
  await expect(shown).toHaveCount(0);
  expect(await writes(page)).toEqual([sticky.text]);
});

test('pasting the labels in an outside field leaves undo and redo on the preceding edit', async ({ page, context, browserName, baseURL }) => {
  await registerByApi(page, 'Anne Historique');
  const path = await importBoard(page, [note('Idée\nà tester')]);
  const nativeClipboard = browserName === 'chromium';
  if (nativeClipboard) await context.grantPermissions(['clipboard-write'], { origin: new URL(baseURL).origin });
  const canvas = await open(page, path, { nativeClipboard });
  const count = async () => (await json(await page.request.get(path))).objects.length;
  await canvas.press('ControlOrMeta+a');
  await canvas.press('ControlOrMeta+d');
  await expect.poll(count).toBe(2);
  // Le serveur a la copie avant la page : l’annulation s’ouvre à sa réponse, et la copie se dessine à l’image suivante.
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await canvas.press('ControlOrMeta+a');
  await canvas.press('Shift+F10');
  await (await item(page)).click();
  await expect(page.getByText('Texte copié.', { exact: true })).toBeVisible();
  const expected = 'Idée à tester\nIdée à tester';
  if (nativeClipboard) {
    const document = await context.newPage();
    try {
      await document.setContent('<textarea autofocus></textarea>');
      await document.bringToFront();
      await document.locator('textarea').press('ControlOrMeta+v');
      await expect(document.locator('textarea')).toHaveValue(expected);
    } finally { await document.close(); }
    await page.bringToFront();
  } else expect(await writes(page)).toEqual([expected]);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(count).toBe(1);
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(count).toBe(2);
});

test('a reader cannot export stale, mixed or linked content from an open menu', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Source'), registerByApi(reader, 'Lou Lecture')]);
    const original = note('Idée externe');
    const source = await importBoard(page, [original]);
    const sticky = note('Idée locale', -200);
    const path = await importBoard(page, [sticky]);
    for (const board of [path, source]) await grantByApi(page, board.split('/').at(-1), email, 'viewer');
    const { user } = await json(await page.request.get('/api/auth/me'));
    const { draftScope } = await json(await page.request.get(path));
    const linked = { ...original, x: 40 };
    const projection = path + '/synced-copies';
    await json(await page.request.post(projection, { headers: { 'X-Canevif-Account': user.id }, data: {
      id: randomUUID(), draftScope, sourceBoardId: source.split('/').at(-1), sourceObjectId: original.id, x: linked.x, y: linked.y,
    } }), 201);
    const [canvas] = await Promise.all([open(reader, path), reader.waitForResponse(response =>
      new URL(response.url()).pathname === projection && response.status() === 200)]);
    await rightClick(canvas, linked);
    await expect(await item(reader, 'Propriétés')).toBeVisible();
    await expect(await item(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await canvas.press('ControlOrMeta+a');
    await canvas.press('Shift+F10');
    await expect(await item(reader, 'Propriétés')).toBeVisible();
    await expect(await item(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await canvas.press('Escape');
    await rightClick(canvas, sticky);
    await (await item(reader)).click();
    expect(await writes(reader)).toEqual([sticky.text]);

    const owner = await open(page, path);
    await rightClick(canvas, sticky);
    await expect(await item(reader)).toBeVisible();
    await rightClick(owner, sticky);
    await (await item(page, 'Mettre au premier plan')).click();
    await expect(await item(reader)).toHaveCount(0);
    await expect(await item(reader, 'Propriétés')).toBeVisible();
    expect(await writes(reader)).toEqual([sticky.text]);
  } finally { await context.close(); }
});

test('a live classification change removes plain text and object copy together for a reader', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(page, 'Anne Diffusion'), registerByApi(reader, 'Lou Recette')]);
    const { user } = await json(await page.request.get('/api/auth/me'));
    const { user: member } = await json(await reader.request.get('/api/auth/me'));
    const headers = { 'X-Canevif-Account': user.id };
    const { organization } = await json(await page.request.post('/api/organizations', {
      headers, data: { name: 'Organisation des idées' },
    }), 201);
    const root = '/api/organizations/' + organization.id;
    const { space } = await json(await page.request.post(root + '/spaces', { headers, data: { name: 'Équipe' } }), 201);
    const { token } = await json(await page.request.post(root + '/invites', { headers }), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put('/api/spaces/' + space.id + '/members/' + member.id, { headers, data: { role: 'viewer' } }));
    const policy = root + '/classification';
    const label = { id: 'notes', name: 'Notes internes', description: '', color: 'teal', guidelineUrl: null };
    async function publish(restrictReplication) {
      const { state } = await json(await page.request.get(policy, { headers }));
      const { state: draft } = await json(await page.request.put(policy, { headers, data: {
        expectedVersion: state.version, catalog: { labels: [{ ...label, restrictReplication }], defaultId: label.id },
      } }));
      await json(await page.request.post(policy + '/publish', { headers, data: { expectedVersion: draft.version } }));
    }
    await publish(false);
    const { boards: [board] } = await json(await page.request.post('/api/boards/import-batch', { headers, data: {
      importId: randomUUID(), spaceId: space.id, boards: [{ name: 'Diffusion contrôlée', objects: [note('Décision')] }],
    } }), 201);
    const path = '/api/boards/' + board.id;
    const canvas = await open(reader, path);
    await canvas.press('ControlOrMeta+a');
    await canvas.press('Shift+F10');
    await expect(await item(reader)).toBeVisible();
    await publish(true);
    await expect(await item(reader)).toHaveCount(0);
    await expect(await item(reader, 'Copier')).toHaveCount(0);
    await expect(await item(reader, 'Propriétés')).toBeVisible();
    expect(await writes(reader)).toEqual([]);
    const owner = await open(page, path);
    await owner.press('ControlOrMeta+a');
    await owner.press('Shift+F10');
    await (await item(page)).click();
    expect(await writes(page)).toEqual(['Décision']);
  } finally { await context.close(); }
});


test('a reader copies native shape labels together with notes and texts from the context menu', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Formes'), registerByApi(reader, 'Lou Lecture formes')]);
    const rectangle = { ...note('Décision\nà prendre', -200, -120), type: 'rect', shape: 'diamond', linkUrl: 'https://example.test/secret' };
    const ellipse = { ...note('=1+2', 40, -120), type: 'ellipse' };
    const text = { ...note('Résumé', -200, 40), type: 'text' };
    const sticky = note('À retenir', 40, 40);
    const path = await importBoard(page, [sticky, text, ellipse, rectangle]);
    await grantByApi(page, path.split('/').at(-1), email, 'viewer');
    const before = await json(await page.request.get(path));
    const canvas = await open(reader, path);
    await canvas.press('ControlOrMeta+a');
    await rightClick(canvas, rectangle);
    await (await item(reader)).click();
    await expect(reader.getByText('Texte copié.', { exact: true })).toBeVisible();
    await expect(canvas).toBeFocused();
    expect(await writes(reader)).toEqual(["Décision à prendre\n'=1+2\nRésumé\nÀ retenir"]);
    await canvas.press('Shift+F10');
    await (await item(reader, 'Copier')).click();
    const [, native] = await writes(reader);
    expect(native).toContain(rectangle.id);
    expect(native).toContain('https://example.test/secret');
    const after = await json(await page.request.get(path));
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  } finally { await context.close(); }
});

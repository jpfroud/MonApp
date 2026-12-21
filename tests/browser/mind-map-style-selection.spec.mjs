import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const palette = (page, label) => toolbar(page).getByRole('group', { name: label, exact: true });
const sizeField = page => toolbar(page).getByRole('spinbutton', { name: 'Taille du texte des nœuds sélectionnés' });
const node = (text, fields) => ({ id: randomUUID(), type: 'rect', mindMapParentId: null, shape: 'rounded-rectangle', text,
  x: -250, y: -70, w: 176, h: 56, ...fields });

async function seed(page, { rich = false, fullRich = false, firstText = 'Carte de départ', secondStyle = {}, background } = {}) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Carte mentale');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Shape-Labels': '1', 'X-MonApp-Native-Archive-Version': '2',
    ...(fullRich && { 'X-MonApp-Native-Archive-Links': '1' }) };
  const first = node(firstText, { fill: '#dff8f5', stroke: '#438b87', fontWeight: 'bold' });
  const second = node('Piste de travail', { x: 25, mindMapParentId: first.id, fontSize: 22, fontStyle: 'italic',
    textColor: '#123456', textAlign: 'center', stroke: '#aabbcc', ...secondStyle });
  const textFormats = rich ? [{ objectId: second.id, format: { version: 1, label: { basis: second.text,
    runs: [{ start: 0, end: 5, bold: true, italic: false, color: '#334455', family: 'serif', underline: true,
      ...(fullRich && { link: 'https://example.test/guide' }) }], ...(fullRich && { list: [{ start: 0, kind: 'bullet', depth: 1 }] }) } } }] : [];
  const imported = await page.request.post('/api/boards/import', { headers, data: { name: 'Carte mentale collective', format: 'canevif-board', version: 2,
    scene: { objects: [first, second], textFormats, ...(background && { background }) } } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = `/api/boards/${id}`;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { headers, data: startView })).status()).toBe(200);
  const read = async () => {
    const response = await page.request.get(path, { headers });
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  return { id, path, headers, first, second, textFormats, read, startView };
}

async function seedSticky(page) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Police de post-it');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1' };
  const first = { id: randomUUID(), type: 'sticky', text: '', x: -250, y: -70, w: 132, h: 110, fill: '#bde9e1' };
  const second = { ...first, id: randomUUID(), x: 25, text: 'Piste\nSuite', fontSize: 24, fill: '#fff1a5', tags: ['Garder'] };
  const textFormats = [{ objectId: second.id, format: { version: 1, label: { basis: second.text,
    defaults: { underline: true }, runs: [{ start: 0, end: 5, family: 'serif', bold: true, link: 'https://example.test/guide' },
      { start: 6, end: 11, italic: true, color: '#123456' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'ordered', depth: 1 }] } } }];
  const imported = await page.request.post('/api/boards/import', { headers, data: { name: 'Police collective post-it', format: 'canevif-board', version: 2,
    scene: { objects: [first, second], textFormats } } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json(), path = `/api/boards/${id}`, startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { headers, data: startView })).status()).toBe(200);
  const read = async () => {
    const response = await page.request.get(path, { headers });
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  return { id, path, headers, first, second, textFormats, read, startView };
}

async function seedObjects(page) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Police des objets');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Shape-Labels': '1',
    'X-MonApp-Native-Archive-Links': '1' };
  const first = { id: randomUUID(), type: 'text', text: 'Projet\nItération', x: -250, y: -70, w: 190, h: 110,
    fontSize: 24, textAlign: 'left', textColor: '#123456' };
  const second = { id: randomUUID(), type: 'rect', text: '', x: 30, y: -70, w: 176, h: 108, shape: 'rounded-rectangle',
    rotation: 17, rotationActive: true, stroke: '#123456', fill: '#bde9e1' };
  const textFormats = [{ objectId: first.id, format: { version: 1, label: { basis: first.text,
    defaults: { underline: true }, runs: [{ start: 0, end: 6, family: 'serif', bold: true, link: 'https://example.test/guide' },
      { start: 7, end: 16, italic: true, color: '#123456' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 7, kind: 'ordered', depth: 1 }] } } }];
  const imported = await page.request.post('/api/boards/import', { headers, data: { name: 'Police collective des objets', format: 'canevif-board', version: 2,
    scene: { objects: [first, second], textFormats } } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json(), path = `/api/boards/${id}`, startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { headers, data: startView })).status()).toBe(200);
  const read = async () => {
    const response = await page.request.get(path, { headers });
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  return { id, path, headers, first, second, textFormats, read, startView };
}

async function open(page, board) {
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== board.path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type.startsWith('op')) writes.push(message);
    });
  });
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(board.startView);
  const plan = page.getByRole('complementary', { name: 'Plan du tableau', exact: true });
  if (await plan.isVisible()) await button(plan, 'Fermer le volet').click();
  const canvas = page.getByTestId('board-canvas');
  async function position(object) {
    const box = await canvas.boundingBox();
    return { x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom };
  }
  async function pick(object, add = false) {
    await canvas.click({ position: await position(object), modifiers: add ? ['Shift'] : [] });
  }
  return { canvas, writes, pick, edit: async object => canvas.dblclick({ position: await position(object) }) };
}

test('a Shift-selected pair of mind-map nodes receives complete scalar styling with exact atomic undo and redo', async ({ page, browser, baseURL }) => {
  const board = await seed(page);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice carte collective');
    await grantByApi(page, board.id, email, 'viewer');
    const { pick, writes } = await open(page, board);
    await pick(board.first);
    await pick(board.second, true);
    const before = await board.read();
    const bold = button(toolbar(page), 'Mettre la sélection en gras');
    const italic = button(toolbar(page), 'Mettre la sélection en italique');
    const size = sizeField(page);
    await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
    await expect(italic).toHaveAttribute('aria-pressed', 'mixed');
    await expect(size).toHaveAttribute('placeholder', 'Mixte');
    const history = [before.objects];
    let revision = before.revision;
    async function changed(patch) {
      const objects = history.at(-1).map((object, index) => ({ ...object, ...(typeof patch === 'function' ? patch(object, index) : patch) }));
      revision += 2;
      await expect.poll(board.read).toEqual({ revision, objects });
      history.push(objects);
    }
    await button(toolbar(page), 'Augmenter la taille du texte').press('Enter');
    await changed((object, index) => ({ fontSize: index === 0 ? 19 : 24 }));
    await size.fill('30');
    await size.press('Enter');
    await changed({ fontSize: 30 });
    await bold.press('Space');
    await changed({ fontWeight: 'bold' });
    await italic.click();
    await changed({ fontStyle: 'italic' });
    await button(toolbar(page), 'Couleur de remplissage').click();
    await button(palette(page, 'Couleur de remplissage'), 'Plus de couleurs').click();
    await button(palette(page, 'Couleur de remplissage'), 'Appliquer la couleur Glacier').click();
    await changed({ fill: '#b7e5f4' });
    for (const [label, field, value] of [['Couleur du contour', 'stroke', '#135724'], ['Couleur du texte', 'textColor', '#663366']]) {
      const trigger = button(toolbar(page), label);
      await trigger.press('Enter');
      const panel = palette(page, label);
      await button(panel, 'Couleur personnalisée').click();
      const input = panel.getByRole('textbox', { name: 'Hexadécimal' });
      await input.fill(value);
      await input.press('Enter');
      await expect(trigger).toBeFocused();
      await changed({ [field]: value });
    }
    await button(toolbar(page), 'Alignement du texte').press('Enter');
    await page.getByRole('menuitemradio', { name: 'Aligner le texte à droite' }).click();
    await changed({ textAlign: 'right' });
    const final = history.at(-1);
    for (const objects of history.slice(0, -1).reverse()) {
      await button(page, 'Annuler (Ctrl+Z)').click();
      revision += 2;
      await expect.poll(board.read).toEqual({ revision, objects });
    }
    await expect(size).toHaveAttribute('placeholder', 'Mixte');
    for (const objects of history.slice(1)) {
      await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
      revision += 2;
      await expect.poll(board.read).toEqual({ revision, objects });
    }
    expect(writes).toHaveLength((history.length - 1) * 3);
    for (const packet of writes) {
      expect(packet.type).toBe('op-batch');
      expect(packet.operations).toHaveLength(2);
      expect(packet.operations.every(operation => operation.expectedFrameLayout?.mindMapStyle && Object.keys(operation.patch).length === 1)).toBe(true);
    }
    const readerView = await open(reader, board);
    await readerView.pick(board.first);
    await readerView.pick(board.second, true);
    await expect(sizeField(reader)).toHaveCount(0);
    await expect(button(toolbar(reader), 'Couleur du contour')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await board.read()).toEqual({ revision, objects: final });
  } finally { await context.close(); }
});

test('collective font size preserves rich runs while explicit bold, italic and text ink are protected', async ({ page }) => {
  const board = await seed(page, { rich: true });
  const { pick, writes, canvas } = await open(page, board);
  await pick(board.first);
  await pick(board.second, true);
  const before = await board.read();
  for (const label of ['Mettre la sélection en gras', 'Mettre la sélection en italique', 'Couleur du texte']) {
    const control = button(toolbar(page), label);
    await expect(control).toHaveAttribute('aria-disabled', 'true');
    await control.press('Enter');
  }
  expect(writes).toEqual([]);
  expect(await board.read()).toEqual(before);
  await sizeField(page).fill('26');
  await sizeField(page).press('Enter');
  await expect.poll(board.read).toEqual({ revision: before.revision + 2, objects: before.objects.map(object => ({ ...object, fontSize: 26 })) });
  const archive = await page.request.get(board.path + '/native-archive', { headers: board.headers });
  expect(archive.status()).toBe(200);
  expect((await archive.json()).textFormats).toEqual(board.textFormats);
  await canvas.press('Escape');
  await pick(board.first);
  await expect(button(toolbar(page), 'Mettre la sélection en gras')).not.toHaveAttribute('aria-disabled', 'true');
});

test('a Shift-selected pair receives one family, undo restores exact rich runs, and an empty node retains its chosen family when typed', async ({ page, browser, baseURL }) => {
  const board = await seed(page, { rich: true, fullRich: true, firstText: '' });
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice police collective');
    await grantByApi(page, board.id, email, 'viewer');
    const view = await open(page, board);
    await view.pick(board.first);
    await view.pick(board.second, true);
    const format = button(toolbar(page), 'Format du texte');
    await format.press('Enter');
    const family = toolbar(page).getByRole('combobox', { name: 'Police', exact: true });
    await expect(family).toBeFocused();
    await expect(family).toHaveValue('');
    const original = await board.read();
    const readFormats = async () => {
      const archive = await page.request.get(board.path + '/native-archive', { headers: board.headers });
      expect(archive.status()).toBe(200);
      return (await archive.json()).textFormats.sort((a, b) => a.objectId.localeCompare(b.objectId));
    };
    const formats = await readFormats();
    const { family: _family, ...mark } = formats[0].format.label.runs[0];
    const expected = [{ objectId: board.first.id, format: { version: 1, label: { basis: '', defaults: { family: 'mono' } } } },
      { objectId: board.second.id, format: { version: 1, label: { basis: board.second.text, defaults: { family: 'mono' }, runs: [mark], list: formats[0].format.label.list } } }]
      .sort((a, b) => a.objectId.localeCompare(b.objectId));
    await family.selectOption('mono');
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 2, objects: original.objects });
    await expect(family).toHaveValue('mono');
    await family.press('Escape');
    await expect(format).toBeFocused();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readFormats).toEqual(formats);
    await expect.poll(board.read).toEqual({ revision: original.revision + 4, objects: original.objects });
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 6, objects: original.objects });
    expect(view.writes.map(packet => packet.type)).toEqual(Array(3).fill('op-batch-mind-map-rich-font'));
    await view.canvas.press('Escape');
    await view.edit(board.first);
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeVisible();
    await editor.fill('Nouveau titre');
    await editor.press('Control+Enter');
    await expect.poll(async () => (await readFormats()).find(entry => entry.objectId === board.first.id)?.format.label).toEqual({
      basis: 'Nouveau titre', defaults: { family: 'mono' },
    });
    await reader.bringToFront();
    const readerView = await open(reader, board);
    await readerView.pick(board.first);
    await readerView.pick(board.second, true);
    await expect(button(toolbar(reader), 'Format du texte')).toHaveCount(0);
  } finally { await context.close(); }
});

test('a Shift-selected pair of sticky notes receives one family while preserving marks and the empty note default', async ({ page, browser, baseURL }) => {
  const board = await seedSticky(page);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice des polices de post-it');
    await grantByApi(page, board.id, email, 'viewer');
    const view = await open(page, board), original = await board.read();
    await view.pick(board.first);
    await view.pick(board.second, true);
    const format = button(toolbar(page), 'Format du texte');
    await format.press('Enter');
    const family = toolbar(page).getByRole('combobox', { name: 'Police', exact: true });
    await expect(family).toBeFocused();
    await expect(family).toHaveValue('');
    const readFormats = async () => {
      const archive = await page.request.get(board.path + '/native-archive', { headers: board.headers });
      expect(archive.status()).toBe(200);
      return (await archive.json()).textFormats.sort((a, b) => a.objectId.localeCompare(b.objectId));
    };
    const before = await readFormats();
    const label = before[0].format.label;
    const expected = [
      { objectId: board.first.id, format: { version: 1, label: { basis: '', defaults: { family: 'mono' } } } },
      { objectId: board.second.id, format: { version: 1, label: { ...label, defaults: { ...label.defaults, family: 'mono' },
        runs: label.runs.map(({ family, ...mark }) => mark) } } },
    ].sort((a, b) => a.objectId.localeCompare(b.objectId));
    await family.selectOption('mono');
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 2, objects: original.objects });
    await expect(family).toHaveValue('mono');
    await family.press('Escape');
    await expect(format).toBeFocused();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readFormats).toEqual(before);
    await expect.poll(board.read).toEqual({ revision: original.revision + 4, objects: original.objects });
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 6, objects: original.objects });
    expect(view.writes.map(packet => packet.type)).toEqual(Array(3).fill('op-batch-sticky-rich-font'));
    await view.canvas.press('Escape');
    await view.edit(board.first);
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeVisible();
    await editor.fill('Nouveau titre');
    await editor.press('Control+Enter');
    await expect.poll(async () => (await readFormats()).find(entry => entry.objectId === board.first.id)?.format.label).toEqual({
      basis: 'Nouveau titre', defaults: { family: 'mono' },
    });
    await reader.bringToFront();
    const readerView = await open(reader, board);
    await readerView.pick(board.first);
    await readerView.pick(board.second, true);
    await expect(button(toolbar(reader), 'Format du texte')).toHaveCount(0);
  } finally { await context.close(); }
});

test('a prior server retains individual sticky formatting and scalar selection controls without the collective family capability', async ({ page }) => {
  const board = await seedSticky(page);
  await page.routeWebSocket('**/api/boards/*/live?*', route => {
    const server = route.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'snapshot') delete frame.stickyRichFontBatches;
      route.send(JSON.stringify(frame));
    });
  });
  const { pick, writes } = await open(page, board);
  await pick(board.second);
  await expect(button(toolbar(page), 'Format du texte')).toBeVisible();
  await pick(board.first, true);
  await expect(button(toolbar(page), 'Mettre la sélection en gras')).toBeVisible();
  await expect(button(toolbar(page), 'Format du texte')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a Shift-selected text and rotated shape receive one font family while preserving layout and rich formatting', async ({ page, browser, baseURL }) => {
  const board = await seedObjects(page);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice police des objets');
    await grantByApi(page, board.id, email, 'viewer');
    const view = await open(page, board), original = await board.read();
    await view.pick(board.first);
    await view.pick(board.second, true);
    const buttonFormat = button(toolbar(page), 'Format du texte');
    await buttonFormat.press('Enter');
    const family = toolbar(page).getByRole('combobox', { name: 'Police', exact: true });
    await expect(family).toBeFocused();
    await expect(family).toHaveValue('');
    const readFormats = async () => {
      const archive = await page.request.get(board.path + '/native-archive', { headers: board.headers });
      expect(archive.status()).toBe(200);
      return (await archive.json()).textFormats.sort((a, b) => a.objectId.localeCompare(b.objectId));
    };
    const before = await readFormats();
    const label = before[0].format.label;
    const expected = [
      { objectId: board.first.id, format: { version: 1, label: { ...label, defaults: { ...label.defaults, family: 'mono' },
        runs: label.runs.map(({ family, ...mark }) => mark) } } },
      { objectId: board.second.id, format: { version: 1, label: { basis: '', defaults: { family: 'mono' } } } },
    ].sort((a, b) => a.objectId.localeCompare(b.objectId));
    await family.selectOption('mono');
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 2, objects: original.objects });
    await expect(family).toHaveValue('mono');
    await family.press('Escape');
    await expect(buttonFormat).toBeFocused();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readFormats).toEqual(before);
    await expect.poll(board.read).toEqual({ revision: original.revision + 4, objects: original.objects });
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readFormats).toEqual(expected);
    await expect.poll(board.read).toEqual({ revision: original.revision + 6, objects: original.objects });
    expect(view.writes.map(packet => packet.type)).toEqual(Array(3).fill('op-batch-object-rich-font'));
    await view.canvas.press('Escape');
    await view.edit(board.second);
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeVisible();
    await editor.fill('Nouveau titre');
    await editor.press('Control+Enter');
    await expect.poll(async () => (await readFormats()).find(entry => entry.objectId === board.second.id)?.format.label).toEqual({
      basis: 'Nouveau titre', defaults: { family: 'mono' },
    });
    await reader.bringToFront();
    const readerView = await open(reader, board);
    await readerView.pick(board.first);
    await readerView.pick(board.second, true);
    await expect(button(toolbar(reader), 'Format du texte')).toHaveCount(0);
  } finally { await context.close(); }
});

test('a prior server retains single text formatting while hiding the collective text-and-shape family command', async ({ page }) => {
  const board = await seedObjects(page);
  await page.routeWebSocket('**/api/boards/*/live?*', route => {
    const server = route.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'snapshot') delete frame.objectRichFontBatches;
      route.send(JSON.stringify(frame));
    });
  });
  const { pick, writes } = await open(page, board);
  await pick(board.first);
  await expect(button(toolbar(page), 'Format du texte')).toBeVisible();
  await pick(board.second, true);
  await expect(button(toolbar(page), 'Format du texte')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('the collective controls disappear against a snapshot without their negotiated capability', async ({ page }) => {
  const board = await seed(page);
  await page.routeWebSocket('**/api/boards/*/live?*', route => {
    const server = route.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'snapshot') delete frame.mindMapStyleBatches;
      route.send(JSON.stringify(frame));
    });
  });
  const { pick, writes } = await open(page, board);
  await pick(board.first);
  await expect(button(toolbar(page), 'Couleur du contour')).toBeVisible();
  await pick(board.second, true);
  await expect(sizeField(page)).toHaveCount(0);
  await expect(button(toolbar(page), 'Couleur du contour')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a prior server can keep scalar node styles without offering the collective family action', async ({ page }) => {
  const board = await seed(page);
  await page.routeWebSocket('**/api/boards/*/live?*', route => {
    const server = route.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'snapshot') delete frame.mindMapRichFontBatches;
      route.send(JSON.stringify(frame));
    });
  });
  const { pick, writes } = await open(page, board);
  await pick(board.first);
  await pick(board.second, true);
  await expect(sizeField(page)).toBeVisible();
  await expect(button(toolbar(page), 'Couleur du contour')).toBeVisible();
  await expect(button(toolbar(page), 'Format du texte')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a node with a BPMN silhouette contributes its rendered inherited alignment and ink', async ({ page }) => {
  const board = await seed(page, { background: 'night', secondStyle: { shape: 'bpmn-start', textAlign: undefined, textColor: undefined } });
  const { pick } = await open(page, board);
  await pick(board.first);
  await pick(board.second, true);
  const before = await board.read();
  await expect(button(toolbar(page), 'Couleur du texte')).toHaveAttribute('aria-description', 'Plusieurs couleurs sont sélectionnées.');
  await button(toolbar(page), 'Alignement du texte').press('Enter');
  const menu = page.getByRole('menu', { name: 'Alignement du texte', exact: true });
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(0);
  await menu.getByRole('menuitemradio', { name: 'Aligner le texte à droite' }).click();
  await expect.poll(board.read).toEqual({ revision: before.revision + 2, objects: before.objects.map(object => ({ ...object, textAlign: 'right' })) });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(board.read).toEqual({ revision: before.revision + 4, objects: before.objects });
});

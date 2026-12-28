import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { chooseContextCommand, contextCommand, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const ordinary = view => view.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
const placeLabel = 'Verrouiller pour l’animation';
const releaseLabel = 'Lever le verrou d’animation';
const actionSection = 'Étiquettes, liens et actions';

test.use({ serviceWorkers: 'block' });

test('board-wide sticky unlock previews without writing and keeps facilitator locks through history', async ({ page, browser, baseURL }, testInfo) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([registerByApi(page, 'Anne Verrous'), registerByApi(editor, 'Lou Édition')]);
    const { user: owner } = await (await page.request.get('/api/auth/me')).json();
    const note = { id: randomUUID(), groupId: randomUUID(), type: 'sticky', text: 'Première idée', x: -180, y: -70, w: 150, h: 115, locked: true };
    const other = { ...note, id: randomUUID(), text: 'Autre idée', x: 70 };
    const protectedNote = { ...note, id: randomUUID(), groupId: null, text: 'Consigne réservée', y: 120, locked: false };
    const paragraph = { ...note, id: randomUUID(), groupId: null, type: 'text', text: 'Paragraphe verrouillé', x: 70, y: 120 };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Déverrouillage du tableau', objects: [note, other, protectedNote, paragraph] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = `/api/boards/${id}`;
    const headers = { 'X-Canevif-Account': owner.id };
    const snapshot = async () => {
      const response = await page.request.get(path, { headers });
      expect(response.status()).toBe(200);
      return response.json();
    };
    await grantByApi(page, id, editorEmail, 'editor');
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const lockPath = `${path}/object-lock/${protectedNote.id}`;
    const lockDetails = await page.request.get(lockPath, { headers });
    expect(lockDetails.status()).toBe(200);
    const { generation, token } = await lockDetails.json();
    expect((await page.request.put(lockPath, { headers, data: {
      operationId: randomUUID(), draftScope: (await snapshot()).draftScope,
      expectedGeneration: generation, expectedToken: token, mode: 'facilitator',
    } })).status()).toBe(200);
    const before = await snapshot();
    const revisionAndLocks = async () => {
      const { revision, objects } = await snapshot();
      return { revision, locks: [note, other, protectedNote, paragraph]
        .map(object => objects.find(source => source.id === object.id)?.locked) };
    };
    const commands = [];
    editor.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'POST' && url.pathname === path + '/object-lock' && url.searchParams.get('all') === '1') {
        commands.push(request.postDataJSON().action);
      }
    });
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const position = { x: bounds.width / 2 + 20, y: bounds.height / 2 + 80 };
    const unlockLabel = 'Déverrouiller tous les post-it';
    const dialog = editor.getByRole('dialog', { name: unlockLabel, exact: true });
    async function openPreview() {
      await canvas.click({ button: 'right', position });
      const menu = editor.getByRole('menu', { name: 'Actions du tableau', exact: true });
      await menu.getByRole('menuitem', { name: unlockLabel, exact: true }).click();
      await expect(dialog.getByText('2 post-it à déverrouiller.', { exact: true })).toBeVisible();
      await expect(dialog.getByText(/^1 post-it .*verrou d’animation\.$/u)).toBeVisible();
      await expect(button(dialog, 'Confirmer le déverrouillage')).toBeEnabled();
    }

    await openPreview();
    if (testInfo.project.name === 'chromium') await editor.screenshot({ path: testInfo.outputPath('apercu-deverrouillage-global.png') });
    expect(await revisionAndLocks()).toEqual({ revision: before.revision, locks: [true, true, true, true] });
    await button(dialog, 'Annuler').click();
    await expect(dialog).toHaveCount(0);
    expect(await revisionAndLocks()).toEqual({ revision: before.revision, locks: [true, true, true, true] });
    expect(commands).toEqual([]);

    await openPreview();
    await button(dialog, 'Confirmer le déverrouillage').press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(revisionAndLocks).toEqual({ revision: before.revision + 2, locks: [false, false, true, true] });
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(revisionAndLocks).toEqual({ revision: before.revision + 4, locks: [true, true, true, true] });
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(revisionAndLocks).toEqual({ revision: before.revision + 6, locks: [false, false, true, true] });
    expect(commands).toEqual(['apply', 'undo', 'redo']);
    const final = await snapshot();
    expect(final.objects).toEqual(before.objects.map(object =>
      object.id === note.id || object.id === other.id ? { ...object, locked: false } : object));
  } finally { await editorContext.close(); }
});

test('board-wide sticky unlock recovers its history after two lost confirmations', async ({ page }) => {
  await registerByApi(page, 'Anne Reprise du déverrouillage');
  const note = { id: randomUUID(), type: 'sticky', text: 'Note verrouillée', x: -180, y: -70, w: 150, h: 115, locked: true };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Confirmation de déverrouillage perdue', objects: [note] },
  });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  const path = `/api/boards/${id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, locked: objects.find(object => object.id === note.id)?.locked };
  };
  const { revision } = await read();
  const attempts = [];
  await page.route(url => url.pathname === path + '/object-lock' && url.searchParams.get('all') === '1', async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const command = request.postDataJSON();
    if (command.action !== 'apply') return route.continue();
    const result = await route.fetch();
    attempts.push({ command, status: result.status() });
    if (attempts.length <= 2) await route.abort('failed');
    else await route.fulfill({ response: result });
  });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const unlockLabel = 'Déverrouiller tous les post-it';
  const dialog = page.getByRole('dialog', { name: unlockLabel, exact: true });
  await canvas.click({ button: 'right', position: { x: bounds.width / 2 + 130, y: bounds.height / 2 + 100 } });
  await page.getByRole('menu', { name: 'Actions du tableau', exact: true })
    .getByRole('menuitem', { name: unlockLabel, exact: true }).click();
  await expect(dialog.getByText('1 post-it à déverrouiller.', { exact: true })).toBeVisible();
  await button(dialog, 'Confirmer le déverrouillage').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(attempts.map(({ status }) => status)).toEqual([201, 200]);
  expect(attempts[1].command).toEqual(attempts[0].command);
  expect(await read()).toEqual({ revision: revision + 1, locked: false });
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  await button(dialog, 'Annuler').click();
  await expect(dialog).toHaveCount(0);

  await canvas.click({ button: 'right', position: { x: bounds.width / 2 + 130, y: bounds.height / 2 + 100 } });
  await page.getByRole('menu', { name: 'Actions du tableau', exact: true })
    .getByRole('menuitem', { name: 'Reprendre le déverrouillage global', exact: true }).click();
  await button(dialog, 'Reprendre la confirmation').click();
  await expect(dialog).toHaveCount(0);
  expect(attempts.map(({ status }) => status)).toEqual([201, 200, 200]);
  expect(attempts[2].command).toEqual(attempts[0].command);
  expect(await read()).toEqual({ revision: revision + 1, locked: false });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(read).toEqual({ revision: revision + 2, locked: true });
});

const lockSelection = 'Verrouiller la sélection';
const unlockSelection = 'Déverrouiller la sélection';

async function selectionFixture(page, types, { locked, legacy } = {}) {
  await registerByApi(page, 'Anne Sélection en atelier');
  const objects = types.map((type, index) => ({ id: randomUUID(), type, text: 'Repère ' + (index + 1),
    x: -380 + index * 175, y: -70, w: 145, h: 115, locked: index === locked }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Verrous de la sélection', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = `/api/boards/${id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  if (legacy) await page.routeWebSocket(url => url.pathname === path + '/live', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(String(raw));
      if (frame.type !== 'snapshot') return socket.send(raw);
      delete frame.selectionLockBatches;
      socket.send(JSON.stringify(frame));
    });
  });
  const commands = [];
  page.on('request', request => {
    // « ?facilitator » ne verrouille rien : la page y lit les niveaux avant de déverrouiller.
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() === 'POST' && pathname === path + '/object-lock' && !searchParams.has('facilitator')) commands.push(request.postDataJSON());
  });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const position = index => ({ x: bounds.width / 2 + objects[index].x + 60, y: bounds.height / 2 + objects[index].y + 60 });
  await canvas.press('Control+Shift+a');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await canvas.press('Shift+F10');
  await chooseContextCommand(menu, 'Propriétés');
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByText(types.length + ' objets', { exact: true })).toBeVisible();
  const read = async () => (await page.request.get(path)).json();
  const before = await read();
  const check = async (delta, states) => {
    await expect.poll(async () => {
      const { revision, objects } = await read();
      return { revision, objects };
    }).toEqual({ revision: before.revision + delta, objects: before.objects.map((object, i) => ({ ...object, locked: states[i] })) });
  };
  return { canvas, position, check, path, before, commands, menu };
}

test('mixed selection locks round-trip through the toolbar, right-click menu and keyboard', async ({ page }, testInfo) => {
  const { canvas, position, menu, check, commands } = await selectionFixture(page, ['sticky', 'text', 'rect', 'ellipse'], { locked: 1 });
  const mixed = [false, true, false, false];
  const closed = [true, true, true, true];
  const open = [false, false, false, false];
  await expect(button(page, lockSelection)).toBeVisible();
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('verrou-selection.png') });
  await button(page, lockSelection).click();
  await check(3, closed);
  await expect(button(page, unlockSelection)).toBeVisible();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await check(6, mixed);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await check(9, closed);
  await canvas.click({ position: position(0), button: 'right' });
  await chooseContextCommand(menu, 'Déverrouiller');
  await check(13, open);
  await expect(button(page, lockSelection)).toBeVisible();
  await canvas.press('Meta+Shift+l');
  await check(17, closed);
  await expect(button(page, unlockSelection)).toBeVisible();
  await canvas.press('Shift+F10');
  await (await contextCommand(menu, 'Déverrouiller')).press('Enter');
  await check(21, open);
  await expect.poll(() => commands.length).toBe(6);
  expect(commands.every(command => command.selection === true && command.items.length === 4)).toBe(true);
});

test('mixed selection locks use the original intent if a peer locks the selection during a press', async ({ page }) => {
  const { before, check, path, commands } = await selectionFixture(page, ['text', 'rect'], { locked: 1 });
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const target = button(page, lockSelection);
  await target.hover();
  await page.mouse.down();
  const response = await page.request.post(path + '/object-lock', {
    headers: { 'X-Canevif-Account': user.id },
    data: { selection: true, requestId: randomUUID(), draftScope: before.draftScope, observedRevision: before.revision,
      items: before.objects.map(object => ({ objectId: object.id, expectedLocked: object.locked, locked: true })) },
  });
  expect(response.status()).toBe(201);
  await expect(button(page, unlockSelection)).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Un objet ou son verrou a changé. Relisez la sélection.', { exact: true })).toBeVisible();
  expect(commands).toHaveLength(1);
  expect(commands[0].items.every(item => item.locked)).toBe(true);
  await check(1, [true, true]);
  await page.getByTestId('board-canvas').press('Control+Shift+l');
  await check(3, [false, false]);
});

test('mixed selection locks require the negotiated capability and leave legacy note batches available', async ({ page }) => {
  const { canvas, menu, position, check, commands } = await selectionFixture(page, ['sticky', 'text', 'sticky'], { legacy: true });
  await expect(button(page, lockSelection)).toBeVisible();
  await canvas.press('Shift+F10');
  await expect(await contextCommand(menu, 'Verrouiller')).toBeVisible();
  await page.keyboard.press('Escape');
  await canvas.press('Meta+Shift+l');
  await check(3, [true, true, true]);
  expect(commands).toHaveLength(0);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await check(6, [false, false, false]);
  expect(commands).toHaveLength(0);
  await canvas.click({ position: position(1), modifiers: ['Control'] });
  await button(page, 'Verrouiller les post-it').click();
  await check(8, [true, false, true]);
  expect(commands).toHaveLength(1);
  expect(commands[0]).not.toHaveProperty('selection');
});

test('selection locks confirm a lost receipt after deselection without changing the original intent', async ({ page }) => {
  const { canvas, path, check, commands } = await selectionFixture(page, ['text', 'text'], { locked: 1 });
  const statuses = [];
  await page.route(url => url.pathname === path + '/object-lock', async route => {
    const result = await route.fetch();
    statuses.push(result.status());
    if (statuses.length <= 2) await route.abort('failed');
    else await route.fulfill({ response: result });
  });
  await canvas.press('Control+Shift+l');
  const confirm = button(page, 'Confirmer le changement de verrou');
  await expect(confirm).toBeVisible();
  expect(statuses).toEqual([201, 200]);
  await check(1, [true, true]);
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  await canvas.press('Escape');
  await expect(button(page, lockSelection)).toHaveCount(0);
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  expect(statuses).toEqual([201, 200, 200]);
  expect(commands).toEqual([commands[0], commands[0], commands[0]]);
  await check(1, [true, true]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await check(2, [false, true]);
});

test('mixed selection locks never override a facilitator lock, including from the owner toolbar', async ({ page }) => {
  const { before, path, check } = await selectionFixture(page, ['sticky', 'text']);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const lockPath = path + '/object-lock/' + before.objects[1].id;
  const { generation, token } = await (await page.request.get(lockPath, { headers })).json();
  expect((await page.request.put(lockPath, { headers, data: {
    operationId: randomUUID(), draftScope: before.draftScope, expectedGeneration: generation, expectedToken: token, mode: 'facilitator',
  } })).status()).toBe(200);
  await expect(page.getByText('La sélection contient un objet verrouillé.', { exact: true })).toBeVisible();
  await button(page, lockSelection).click();
  await expect(page.getByText('Le propriétaire doit lever le verrou d’animation dans les propriétés de l’objet.', { exact: true })).toBeVisible();
  await check(1, [false, true]);
  expect((await (await page.request.get(lockPath, { headers })).json()).mode).toBe('facilitator');
});

test('a shared presentation suspends mixed lock undo without consuming it', async ({ page, context, baseURL }) => {
  const { before, path, commands, check, canvas, position } = await selectionFixture(page, ['text', 'rect', 'frame']);
  const session = (await context.cookies(baseURL)).find(item => item.name === 'canevif_session');
  const peer = connectBoard(baseURL, path.split('/').at(-1), session.name + '=' + session.value);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    await canvas.press('Escape');
    await canvas.click({ position: position(0) });
    await canvas.click({ position: position(1), modifiers: ['Control'] });
    await expect(button(page, lockSelection)).toBeVisible();
    await button(page, lockSelection).click();
    await check(2, [true, true, false]);
    await expect(button(page, unlockSelection)).toBeVisible();
    peer.send({ type: 'shared-presentation-start', draftScope });
    const { presentation } = await peer.next(message => message.type === 'shared-presentation' && message.presentation);
    await expect(button(page, 'Rejoindre la présentation')).toBeVisible();
    await expect(button(page, unlockSelection)).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(page.getByText('Terminez la présentation avant de modifier les verrous de la sélection.', { exact: true })).toBeVisible();
    expect(commands).toHaveLength(1);
    await check(2, [true, true, false]);
    peer.send({ type: 'shared-presentation-stop', draftScope, id: presentation.id });
    await expect(button(page, unlockSelection)).toBeVisible();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await check(4, [false, false, false]);
    expect(commands[1].observedRevision).toBe(before.revision + 2);
  } finally { await peer.close(); }
});

test('successive mixed lock commands undo and redo through their own confirmed revisions', async ({ page }) => {
  const { check, commands } = await selectionFixture(page, ['text', 'rect']);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await button(page, lockSelection).click();
  await check(2, [true, true]);
  await button(page, unlockSelection).click();
  await check(4, [false, false]);
  await undo.click();
  await check(6, [true, true]);
  await undo.click();
  await check(8, [false, false]);
  await redo.click();
  await check(10, [true, true]);
  await redo.click();
  await check(12, [false, false]);
  await expect.poll(() => commands.length).toBe(6);
});

test('overlapping lock history cannot skip a peer changing a target and restoring its previous value', async ({ page }) => {
  const { before, path, check, commands, canvas, position } = await selectionFixture(page, ['text', 'rect', 'ellipse']);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await button(page, lockSelection).click();
  await check(3, [true, true, true]);
  await expect(button(page, unlockSelection)).toBeVisible();
  await canvas.click({ position: position(2), modifiers: ['Control', 'Shift'] });
  await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
  await button(page, unlockSelection).click();
  await check(5, [false, false, true]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  for (const [offset, locked] of [[5, false], [6, true]]) {
    const response = await page.request.post(path + '/object-lock', {
      headers: { 'X-Canevif-Account': user.id },
      data: { selection: true, requestId: randomUUID(), draftScope: before.draftScope, observedRevision: before.revision + offset,
        items: [
          { objectId: before.objects[0].id, expectedLocked: false, locked: false },
          { objectId: before.objects[2].id, expectedLocked: !locked, locked },
        ] },
    });
    expect(response.status()).toBe(201);
  }
  await undo.click();
  await check(9, [true, true, true]);
  await undo.click();
  await expect(page.getByText('Un objet ou son verrou a changé. Relisez la sélection.', { exact: true })).toBeVisible();
  expect(commands.at(-1).observedRevision).toBe(before.revision + 3);
  await check(9, [true, true, true]);
});

async function downgradeOnReconnect(page) {
  let firstSocket;
  let legacySnapshot = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    firstSocket ??= socket;
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(String(raw));
      if (frame.type !== 'snapshot' || socket === firstSocket) return socket.send(raw);
      delete frame.selectionLockBatches;
      legacySnapshot = frame.stickyLockBatches === true;
      socket.send(JSON.stringify(frame));
    });
  });
  return async () => {
    await firstSocket.close({ code: 4001, reason: 'Changement de connexion' });
    await expect.poll(() => legacySnapshot).toBe(true);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  };
}

test('reconnecting without mixed locks retires only unsupported undo and redo entries', async ({ page }) => {
  const downgrade = await downgradeOnReconnect(page);
  const { canvas, position, check, commands } = await selectionFixture(page, ['sticky', 'sticky', 'text', 'rect']);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await canvas.press('Escape');
  await canvas.click({ position: position(0) });
  await canvas.click({ position: position(1), modifiers: ['Control'] });
  await expect(button(page, 'Verrouiller les post-it')).toBeVisible();
  await button(page, 'Verrouiller les post-it').click();
  await check(2, [true, true, false, false]);
  await expect(button(page, 'Déverrouiller les post-it')).toBeVisible();
  await canvas.press('Escape');
  await canvas.click({ position: position(2) });
  await canvas.click({ position: position(3), modifiers: ['Control'] });
  await expect(button(page, lockSelection)).toBeVisible();
  await button(page, lockSelection).click();
  await check(4, [true, true, true, true]);
  await button(page, unlockSelection).click();
  await check(6, [true, true, false, false]);
  await undo.click();
  await check(8, [true, true, true, true]);
  await expect(redo).toBeEnabled();
  await downgrade();
  await expect(redo).toBeDisabled();
  await expect(undo).toBeEnabled();
  await canvas.press('Control+z');
  await check(10, [false, false, true, true]);
  expect(commands.map(command => Boolean(command.selection))).toEqual([false, true, true, true, false]);
});

test('reconnecting without mixed locks lets notes proceed after two lost acknowledgements', async ({ page }) => {
  const downgrade = await downgradeOnReconnect(page);
  const { canvas, path, position, check, commands } = await selectionFixture(page, ['text', 'rect', 'sticky', 'sticky']);
  await canvas.press('Escape');
  await canvas.click({ position: position(0) });
  await canvas.click({ position: position(1), modifiers: ['Control'] });
  await page.route(url => url.pathname === path + '/object-lock', async route => {
    if (!route.request().postDataJSON().selection) return route.continue();
    await route.fetch();
    await route.abort('failed');
  });
  await expect(button(page, lockSelection)).toBeVisible();
  await button(page, lockSelection).click();
  const confirm = button(page, 'Confirmer le changement de verrou');
  await expect(confirm).toBeVisible();
  await check(2, [true, true, false, false]);
  await downgrade();
  await expect(confirm).toHaveCount(0);
  await canvas.press('Control+a');
  await expect(button(page, 'Verrouiller les post-it')).toBeVisible();
  await button(page, 'Verrouiller les post-it').click();
  await check(4, [true, true, true, true]);
  expect(commands.map(command => Boolean(command.selection))).toEqual([true, true, false]);
});

test('Ctrl+A immediately excludes newly locked notes while canvas painting is delayed', async ({ page }) => {
  const opening = page.waitForEvent('websocket', socket => new URL(socket.url()).pathname.endsWith('/live'));
  const { canvas, position, check, before } = await selectionFixture(page, ['sticky', 'sticky', 'text', 'rect']);
  await canvas.press('Escape');
  await canvas.click({ position: position(0) });
  await canvas.click({ position: position(1), modifiers: ['Control'] });
  const lock = button(page, 'Verrouiller les post-it');
  await expect(lock).toBeVisible();
  const received = (await opening).waitForEvent('framereceived', ({ payload }) => {
    const message = JSON.parse(String(payload));
    const entries = message.type === 'ops' ? message.operations : [message];
    return entries.some(entry => entry.op?.objectId === before.objects[1].id && entry.op.patch?.locked);
  });
  await page.evaluate(() => {
    const schedule = window.requestAnimationFrame;
    const queue = [];
    window.requestAnimationFrame = callback => -queue.push(callback);
    window.resumeLockPainting = () => {
      window.requestAnimationFrame = schedule;
      for (const callback of queue) window.requestAnimationFrame(callback);
    };
  });
  try {
    await lock.press('Enter');
    await received;
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await canvas.press('Control+a');
  } finally { await page.evaluate(() => window.resumeLockPainting()); }
  await expect(button(page, lockSelection)).toBeVisible();
  await canvas.press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByText('2 objets', { exact: true })).toBeVisible();
  await button(page, lockSelection).click();
  await check(4, [true, true, true, true]);
  await button(page, unlockSelection).click();
  await check(6, [true, true, false, false]);
});

test('ordinary sticky lock batches work from the shortcut, toolbar and menu and round-trip through history', async ({ page }) => {
  await registerByApi(page, 'Anne Verrous groupés');
  const groupId = randomUUID();
  const first = { id: randomUUID(), groupId, type: 'sticky', text: 'Première idée', x: -180, y: -70, w: 150, h: 115 };
  const second = { ...first, id: randomUUID(), text: 'Deuxième idée', x: 70, locked: true };
  const outside = { ...second, id: randomUUID(), groupId: null, x: -180, y: 170, text: 'Note hors sélection' };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Verrous du groupe', objects: [first, second, outside] },
  });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = `/api/boards/${id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const position = { x: bounds.width / 2 + first.x + 25, y: bounds.height / 2 + first.y + 35 };
  const read = async () => (await (await page.request.get(path)).json());
  const lockState = async () => {
    const { objects } = await read();
    return [first, second, outside].map(source => Boolean(objects.find(({ id }) => source.id === id).locked));
  };
  const { revision, objects } = await read();
  await canvas.click({ position });
  await canvas.press('Meta+Shift+l');
  await expect.poll(lockState).toEqual([true, true, true]);
  expect((await read()).revision).toBe(revision + 1);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(lockState).toEqual([false, true, true]);
  await button(page, 'Verrouiller les post-it').click();
  await expect.poll(lockState).toEqual([true, true, true]);
  expect((await read()).revision).toBe(revision + 3);
  await expect(button(page, 'Déverrouiller les post-it')).toBeVisible();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(lockState).toEqual([false, true, true]);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(lockState).toEqual([true, true, true]);

  await canvas.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await chooseContextCommand(menu, 'Déverrouiller');
  await expect.poll(lockState).toEqual([false, false, true]);
  expect((await read()).objects).toEqual(objects.map(object =>
    object.groupId === groupId ? { ...object, locked: false } : object));
  const beforeToggle = (await read()).revision;
  await expect(button(page, 'Verrouiller les post-it')).toBeVisible();
  await canvas.press('Meta+Shift+l');
  await expect(button(page, 'Déverrouiller les post-it')).toBeVisible();
  await expect.poll(lockState).toEqual([true, true, true]);
  await canvas.press('Control+Shift+l');
  await expect(button(page, 'Verrouiller les post-it')).toBeVisible();
  await expect.poll(lockState).toEqual([false, false, true]);
  expect((await read()).revision).toBe(beforeToggle + 4);
});

test('the canvas unlock shortcut respects focus and the facilitator lock of a single post-it', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([registerByApi(page, 'Anne Verrou clavier'), registerByApi(editor, 'Lou Verrou clavier')]);
    const { user: owner } = await (await page.request.get('/api/auth/me')).json();
    const note = { id: randomUUID(), type: 'sticky', text: 'Post-it ordinaire', x: -180, y: -70, w: 150, h: 115, locked: true };
    const protectedNote = { ...note, id: randomUUID(), text: 'Réserve animateur', x: 70, locked: false };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Raccourci de verrou', objects: [note, protectedNote] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = `/api/boards/${id}`;
    const headers = { 'X-Canevif-Account': owner.id };
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, id, editorEmail, 'editor');
    const lockPath = `${path}/object-lock/${protectedNote.id}`;
    const initial = await page.request.get(lockPath, { headers });
    expect(initial.status()).toBe(200);
    const { generation, token } = await initial.json();
    const snapshot = async () => (await (await page.request.get(path, { headers })).json());
    const { draftScope } = await snapshot();
    const protectedResponse = await page.request.put(lockPath, { headers,
      data: { operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: token, mode: 'facilitator' } });
    expect(protectedResponse.status()).toBe(200);
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const select = object => canvas.click({ position: { x: bounds.width / 2 + object.x + 25, y: bounds.height / 2 + object.y + 35 } });
    const isLocked = async target => (await snapshot()).objects.find(({ id }) => id === target.id).locked;
    await select(protectedNote);
    const protectedRevision = (await snapshot()).revision;
    await canvas.press('Control+Shift+l');
    await expect(editor.getByText('Seules les personnes qui animent le tableau peuvent lever ce verrou.', { exact: true })).toBeVisible();
    expect(await isLocked(protectedNote)).toBe(true);
    expect((await snapshot()).revision).toBe(protectedRevision);

    await editor.reload();
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await select(note);
    await canvas.press('Control+f');
    const search = editor.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await expect(search).toBeFocused();
    await editor.keyboard.press('Control+Shift+l');
    expect(await isLocked(note)).toBe(true);
    await canvas.focus();
    await expect(canvas).toBeFocused();
    await canvas.press('Control+Shift+l');
    await expect.poll(() => isLocked(note)).toBe(false);

  } finally { await editorContext.close(); }
});

test('only the owner manages the protected lock and rereads it after a conflict or lost response', async ({ page, browser, baseURL }) => {
  const viewport = { width: 1200, height: 760 };
  const editorContext = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  let releaseHeldRead;
  let heldReadReady;
  const heldRead = new Promise(resolve => { releaseHeldRead = resolve; });
  const heldReadStarted = new Promise(resolve => { heldReadReady = resolve; });
  try {
    await page.setViewportSize(viewport);
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([
      registerByApi(page, 'Anne Animation'),
      registerByApi(editor, 'Lou Édition'),
    ]);
    const { user: owner } = await (await page.request.get('/api/auth/me')).json();
    const note = { id: randomUUID(), type: 'sticky', text: 'Note de l’atelier', x: 60, y: 120, w: 175, h: 90 };
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone de l’atelier', x: 300, y: 50, w: 360, h: 260 };
    const framed = { ...note, id: randomUUID(), text: 'Note rattachée', x: 360, frameParentId: frame.id };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Verrouillage de l’atelier', objects: [note, frame, framed] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id: boardId } } = await imported.json();
    await grantByApi(page, boardId, editorEmail, 'editor');
    const lockPath = '/api/boards/' + boardId + '/object-lock/' + note.id;
    const writes = [];
    let inspections = 0;
    let inspectionFailure = null;
    const editorInspections = [];
    editor.on('request', request => {
      if (new URL(request.url()).pathname.includes('/object-lock/')) editorInspections.push(request.method());
    });
    await page.route('**' + lockPath, async route => {
      const request = route.request();
      expect(request.headers()['x-canevif-account']).toBe(owner.id);
      if (request.method() === 'GET') {
        inspections++;
        if (inspectionFailure) return route.fulfill({ status: 404, json: inspectionFailure });
        if (inspections === 1) {
          const response = await route.fetch();
          expect(response.status()).toBe(200);
          heldReadReady();
          await heldRead;
          return route.fulfill({ response });
        }
        return route.continue();
      }
      expect(request.method()).toBe('PUT');
      const change = request.postDataJSON();
      expect(change).toEqual({ operationId: expect.any(String), draftScope: expect.any(String),
        expectedGeneration: expect.any(Number), expectedToken: change.mode === 'open' ? expect.any(String) : null,
        mode: change.mode });
      writes.push(change);
      if (writes.length === 1) {
        return route.fulfill({ status: 409, json: { code: 'facilitator_lock_changed',
          message: 'Le verrou ou la note a changé. Relisez son état.' } });
      }
      if (writes.length === 2) {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        return route.abort('failed');
      }
      return route.continue();
    });

    const boardPath = '/?board=' + boardId + '#object=';
    await editor.goto(boardPath + framed.id);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const editorProperties = await showObjectProperties(editor, 'Disposition et position');
    const horizontal = editorProperties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await expect(horizontal).toHaveValue(String(framed.x));
    const ownerConnection = page.waitForEvent('websocket', socket =>
      new URL(socket.url()).pathname === '/api/boards/' + boardId + '/live');
    await page.goto(boardPath + note.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const live = await ownerConnection;
    await showObjectProperties(page, actionSection);
    await heldReadStarted;
    const movement = live.waitForEvent('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return false;
      const frame = JSON.parse(payload);
      const operations = frame.type === 'op' ? [frame.op] : frame.type === 'ops' ? frame.operations.map(change => change.op) : [];
      return operations.some(op => op.objectId === framed.id && op.patch?.x === framed.x + 14);
    });
    await horizontal.fill(String(framed.x + 14));
    await horizontal.press('Tab');
    await movement;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(inspections).toBe(1);
    releaseHeldRead();
    await showObjectProperties(page, actionSection);
    await expect(button(page, placeLabel)).toBeEnabled();
    expect(inspections).toBe(1);
    await editor.evaluate(id => { window.location.hash = new URLSearchParams({ object: id }).toString(); }, note.id);
    await expect(editorProperties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(note.text);
    await showObjectProperties(editor, actionSection);
    await expect(button(editor, placeLabel)).toHaveCount(0);
    await expect(ordinary(editor)).toBeEnabled();

    await ordinary(page).check();
    await expect(ordinary(editor)).toBeChecked();
    await expect(ordinary(editor)).toBeEnabled();
    await expect(ordinary(page)).toBeEnabled();
    await expect(button(page, placeLabel)).toHaveCount(0);
    expect(writes).toHaveLength(0);
    await ordinary(page).uncheck();
    await expect(ordinary(editor)).not.toBeChecked();
    await expect(button(page, placeLabel)).toBeEnabled();

    await button(page, placeLabel).click();
    await button(page, 'Annuler').click();
    await expect(button(page, placeLabel)).toBeEnabled();
    expect(writes).toHaveLength(0);
    await button(page, placeLabel).click();
    await button(page, 'Confirmer le verrouillage').click();
    await expect(page.getByText('Le verrou ou la note a changé. Relisez son état.', { exact: true })).toBeVisible();
    await expect(button(page, placeLabel)).toBeEnabled();
    expect(writes).toHaveLength(1);
    await expect(ordinary(editor)).not.toBeChecked();

    await button(page, placeLabel).click();
    await button(page, 'Confirmer le verrouillage').click();
    await expect(page.getByText('Verrou d’animation actif.', { exact: true })).toBeVisible();
    await expect(ordinary(page)).toHaveCount(0);
    await expect(ordinary(editor)).toBeChecked();
    await expect(editor.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    await expect(ordinary(editor)).toBeDisabled();
    await expect(button(editor, releaseLabel)).toHaveCount(0);
    expect(writes.map(({ mode }) => mode)).toEqual(['facilitator', 'facilitator']);
    expect(writes.at(-1).operationId).not.toBe(writes[0].operationId);

    await button(page, releaseLabel).click();
    await button(page, 'Confirmer le déverrouillage').click();
    await expect(button(page, placeLabel)).toBeEnabled();
    await expect(ordinary(editor)).not.toBeChecked();
    expect(writes.map(({ mode }) => mode)).toEqual(['facilitator', 'facilitator', 'open']);
    expect(editorInspections.length).toBeGreaterThanOrEqual(2);
    expect(new Set(editorInspections)).toEqual(new Set(['GET']));
    await page.evaluate(id => { window.location.hash = new URLSearchParams({ object: id }).toString(); }, framed.id);
    const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(framed.text);
    await showObjectProperties(page, 'Disposition et position');
    await expect(properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue(String(framed.x + 14));
    await showObjectProperties(page, actionSection);
    await expect(button(page, placeLabel)).toHaveCount(0);
    await expect(ordinary(page)).toBeEnabled();

    inspectionFailure = { code: 'board_not_found', message: 'Tableau introuvable.' };
    await page.evaluate(id => { window.location.hash = new URLSearchParams({ object: id }).toString(); }, note.id);
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(note.text);
    await showObjectProperties(page, actionSection);
    await expect(page.getByText('Tableau introuvable.', { exact: true })).toBeVisible();
    await expect(ordinary(page)).toBeDisabled();
    inspectionFailure = { code: 'not_found', message: 'Ressource introuvable.' };
    await button(page, 'Relire le verrou').click();
    await expect(ordinary(page)).toBeEnabled();
    await expect(button(page, placeLabel)).toHaveCount(0);
  } finally {
    releaseHeldRead();
    await editorContext.close();
  }
});

test('an editor unlocks only after acknowledgement and never projects a rejected unlock', async ({ page, browser, baseURL }) => {
  const viewport = { width: 1200, height: 760 };
  const editorContext = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  let firstCheckArrived;
  let releaseFirstCheck;
  const firstCheck = new Promise(resolve => { firstCheckArrived = resolve; });
  const heldCheck = new Promise(resolve => { releaseFirstCheck = resolve; });
  try {
    await page.setViewportSize(viewport);
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([
      registerByApi(page, 'Anne Verrou'),
      registerByApi(editor, 'Lou Déverrouillage'),
    ]);
    const { user: editorUser } = await (await editor.request.get('/api/auth/me')).json();
    const note = { id: randomUUID(), type: 'sticky', text: 'Note verrouillée', x: 70, y: 120, w: 175, h: 90, locked: true };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Déverrouillage confirmé', objects: [note] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id: boardId } } = await imported.json();
    await grantByApi(page, boardId, editorEmail, 'editor');
    const boardPath = '/api/boards/' + boardId;
    const lockPath = boardPath + '/object-lock/' + note.id;
    const reads = [];
    let simulateStale = false;
    await editor.route('**' + lockPath, async route => {
      const request = route.request();
      expect(request.method()).toBe('GET');
      expect(request.headers()['x-canevif-account']).toBe(editorUser.id);
      expect(request.headers()['x-canevif-draft-scope']).toEqual(expect.any(String));
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body).toEqual({ ordinaryUnlockAllowed: expect.any(Boolean) });
      reads.push(body.ordinaryUnlockAllowed);
      if (reads.length === 1) {
        expect(body.ordinaryUnlockAllowed).toBe(true);
        firstCheckArrived();
        await heldCheck;
        return route.fulfill({ status: 404, json: { code: 'not_found', message: 'Ressource introuvable.' } });
      }
      if (simulateStale && !body.ordinaryUnlockAllowed) {
        simulateStale = false;
        return route.fulfill({ status: 200, json: { ordinaryUnlockAllowed: true } });
      }
      return route.fulfill({ response });
    });
    const heldCommands = [];
    await editor.routeWebSocket(url => url.pathname === boardPath + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(message => {
        if (typeof message === 'string') {
          const packet = JSON.parse(message);
          if (packet.type === 'op' && packet.op.kind === 'update' && packet.op.objectId === note.id
            && packet.op.patch.locked === false) {
            heldCommands.push(() => upstream.send(message));
            return;
          }
        }
        upstream.send(message);
      });
      upstream.onMessage(message => downstream.send(message));
    });

    const boardUrl = '/?board=' + boardId + '#object=' + note.id;
    await Promise.all([page, editor].map(view => view.goto(boardUrl)));
    for (const view of [page, editor]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await Promise.all([page, editor].map(view => showObjectProperties(view, actionSection)));
    await firstCheck;
    const lockedLabel = editor.getByText('Objet verrouillé', { exact: true });
    await expect(ordinary(editor)).toBeChecked();
    await expect(ordinary(editor)).toBeDisabled();
    releaseFirstCheck();
    await expect(ordinary(editor)).toBeEnabled();
    await ordinary(editor).click();
    await expect.poll(() => heldCommands.length).toBe(1);
    await expect(ordinary(editor)).toBeChecked();
    await expect(ordinary(editor)).toBeDisabled();
    await expect(lockedLabel).toBeVisible();
    heldCommands[0]();
    await expect(ordinary(editor)).not.toBeChecked();

    simulateStale = true;
    await button(page, placeLabel).click();
    await button(page, 'Confirmer le verrouillage').click();
    await expect(page.getByText('Verrou d’animation actif.', { exact: true })).toBeVisible();
    await expect(ordinary(editor)).toBeChecked();
    await expect(ordinary(editor)).toBeEnabled();
    await ordinary(editor).click();
    await expect.poll(() => heldCommands.length).toBe(2);
    await expect(ordinary(editor)).toBeChecked();
    await expect(lockedLabel).toBeVisible();
    heldCommands[1]();
    await expect(editor.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    await expect(ordinary(editor)).toBeChecked();
    await expect(ordinary(editor)).toBeDisabled();
    expect(reads).toEqual([true, false, false]);
    const snapshot = await (await editor.request.get(boardPath)).json();
    expect(snapshot.objects.find(object => object.id === note.id)?.locked).toBe(true);
  } finally {
    releaseFirstCheck();
    await editorContext.close();
  }
});

test('a pending owner unlock waits for confirmation after the owner becomes an editor', async ({ page, browser, baseURL }) => {
  const viewport = { width: 1200, height: 760 };
  const successorContext = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  try {
    await page.setViewportSize(viewport);
    const successor = await successorContext.newPage();
    const [, successorEmail] = await Promise.all([
      registerByApi(page, 'Anne Transfert'),
      registerByApi(successor, 'Lou Nouveau propriétaire'),
    ]);
    const { user: owner } = await (await page.request.get('/api/auth/me')).json();
    const { user: newOwner } = await (await successor.request.get('/api/auth/me')).json();
    const note = { id: randomUUID(), type: 'sticky', text: 'Note avant transfert', x: 70, y: 120, w: 175, h: 90, locked: true };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Transfert en cours de déverrouillage', objects: [note] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id: boardId } } = await imported.json();
    await grantByApi(page, boardId, successorEmail, 'editor');
    const boardPath = '/api/boards/' + boardId;
    async function readBoard(actor) {
      const response = await actor.request.get(boardPath);
      expect(response.status()).toBe(200);
      return response.json();
    }
    const original = await readBoard(page);
    const pending = [];
    const attemptedLocks = [];
    const snapshots = [];
    const confirmed = [];
    await page.routeWebSocket(url => url.pathname === boardPath + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(message => {
        if (typeof message === 'string') {
          const packet = JSON.parse(message);
          if (packet.type === 'op' && packet.op.kind === 'update' && packet.op.objectId === note.id
            && typeof packet.op.patch.locked === 'boolean') {
            attemptedLocks.push(packet.op.patch.locked);
            if (!packet.op.patch.locked) {
              pending.push({ packet, release: () => upstream.send(message) });
              return;
            }
          }
        }
        upstream.send(message);
      });
      upstream.onMessage(message => {
        if (typeof message === 'string') {
          const frame = JSON.parse(message);
          if (frame.type === 'snapshot') snapshots.push({ role: frame.board.role, scope: frame.draftScope });
          const entries = frame.type === 'ops' ? frame.operations : [frame];
          for (const entry of entries) if (entry.op?.id === pending[0]?.packet.op.id && entry.op) confirmed.push(entry.revision);
        }
        downstream.send(message);
      });
    });

    await page.goto('/?board=' + boardId + '#object=' + note.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(page, actionSection);
    await expect(ordinary(page)).toBeChecked();
    await expect(ordinary(page)).toBeEnabled();
    await ordinary(page).press('Space');
    await expect.poll(() => pending.length).toBe(1);
    await expect(ordinary(page)).not.toBeChecked();
    const scope = snapshots.find(snapshot => snapshot.role === 'owner')?.scope;
    expect(scope).toEqual(expect.any(String));
    expect(pending[0].packet).toMatchObject({ draftScope: scope, op: { patch: { locked: false } } });

    const transfer = await page.request.post(boardPath + '/ownership', {
      headers: { 'X-Canevif-Account': owner.id }, data: { userId: newOwner.id },
    });
    expect(transfer.status()).toBe(200);
    expect((await transfer.json()).board.role).toBe('editor');
    await expect.poll(() => snapshots.find(snapshot => snapshot.role === 'editor')?.scope).toBe(scope);
    await expect(ordinary(page)).toBeChecked();
    await expect(ordinary(page)).toBeDisabled();
    await expect(page.getByText('Objet verrouillé', { exact: true })).toBeVisible();
    await expect(page.getByText('Attente de la confirmation du déverrouillage…', { exact: true })).toBeVisible();
    expect(attemptedLocks).toEqual([false]);
    expect(confirmed).toHaveLength(0);
    const transferred = await readBoard(successor);
    expect(transferred.board.role).toBe('owner');
    expect(transferred.revision).toBe(original.revision);
    expect(transferred.objects.find(object => object.id === note.id)?.locked).toBe(true);

    pending[0].release();
    await expect.poll(() => confirmed).toEqual([original.revision + 1]);
    await expect(ordinary(page)).not.toBeChecked();
    await expect(page.getByText('Objet verrouillé', { exact: true })).toHaveCount(0);
    const committed = await readBoard(successor);
    expect(attemptedLocks).toEqual([false]);
    expect(committed.revision).toBe(original.revision + 1);
    expect(committed.objects.find(object => object.id === note.id)?.locked).toBe(false);
  } finally {
    await successorContext.close();
  }
});

test('a facilitator can protect standalone text and ellipses across both editors', async ({ page, browser, baseURL }) => {
  const viewport = { width: 1200, height: 760 };
  const editorContext = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  try {
    await page.setViewportSize(viewport);
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([
      registerByApi(page, 'Anne Animation'),
      registerByApi(editor, 'Lou Édition'),
    ]);
    const text = { id: randomUUID(), type: 'text', text: 'Consigne de l’atelier', x: 70, y: 120, w: 175, h: 90 };
    const ellipse = { id: randomUUID(), type: 'ellipse', x: 330, y: 120, w: 175, h: 90 };
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone de l’atelier', x: 600, y: 50, w: 360, h: 260 };
    const framed = { ...text, id: randomUUID(), text: 'Consigne rattachée', x: 660, frameParentId: frame.id };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Verrous des formes de l’atelier', objects: [text, ellipse, frame, framed] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id: boardId } } = await imported.json();
    await grantByApi(page, boardId, editorEmail, 'editor');
    const boardPath = '/?board=' + boardId + '#object=';
    await Promise.all([page, editor].map(view => view.goto(boardPath + text.id)));
    for (const view of [page, editor]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await Promise.all([page, editor].map(view => showObjectProperties(view)));

    for (const target of [text, ellipse]) {
      for (const view of [page, editor]) {
        await view.evaluate(id => { window.location.hash = new URLSearchParams({ object: id }).toString(); }, target.id);
        await showObjectProperties(view, target.type === 'text' ? 'Disposition et position' : undefined);
        await expect(view.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue(String(target.x));
      }
      await expect(button(page, placeLabel)).toBeEnabled();
      await button(page, placeLabel).click();
      await button(page, 'Confirmer le verrouillage').click();
      await expect(page.getByText('Verrou d’animation actif.', { exact: true })).toBeVisible();
      await expect(ordinary(editor)).toBeChecked();
      await expect(editor.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
      await expect(ordinary(editor)).toBeDisabled();
      await expect(button(editor, releaseLabel)).toHaveCount(0);
      await button(page, releaseLabel).click();
      await button(page, 'Confirmer le déverrouillage').click();
      await expect(button(page, placeLabel)).toBeEnabled();
      await expect(ordinary(editor)).not.toBeChecked();
    }

    await page.evaluate(id => { window.location.hash = new URLSearchParams({ object: id }).toString(); }, framed.id);
    await showObjectProperties(page, 'Disposition et position');
    await expect(page.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue(String(framed.x));
    await expect(button(page, placeLabel)).toHaveCount(0);
    await expect(ordinary(page)).toBeEnabled();
  } finally {
    await editorContext.close();
  }
});

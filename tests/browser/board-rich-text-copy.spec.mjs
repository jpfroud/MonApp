import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

function richLabels() {
  const sticky = { id: randomUUID(), type: 'sticky', text: 'Projet alpha\nÉtape suivante', x: -252, y: -82, w: 188, h: 160 };
  const free = { id: randomUUID(), type: 'text', text: 'Compte rendu', x: 86, y: -94, w: 230, h: 100, fontSize: 24 };
  return [
    { object: sticky, format: { version: 1, label: { basis: sticky.text, runs: [
      { start: 0, end: 6, family: 'serif', bold: true },
      { start: 7, end: 12, underline: true, link: 'https://example.test/projet' },
    ], list: [{ start: 0, kind: 'ordered', depth: 1 }, { start: 13, kind: 'ordered', depth: 2 }] } } },
    { object: free, format: { version: 1, label: { basis: free.text, runs: [
      { start: 0, end: 6, family: 'mono', italic: true, strikethrough: true },
      { start: 7, end: 12, bold: true, link: 'https://example.test/compte-rendu' },
    ] } } },
  ];
}

const mark = ({ object, format }) => ({ objectId: object.id, format });
const marksById = marks => [...marks].sort((a, b) => a.objectId.localeCompare(b.objectId));

async function setInitialView(page, boardId) {
  const result = await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(result.status()).toBe(200);
}

async function fixture(page) {
  await registerByApi(page, 'Anne Copie enrichie');
  const identity = await page.request.get('/api/auth/me');
  expect(identity.status()).toBe(200);
  const { user } = await identity.json();
  const headers = { 'X-Canevif-Account': user.id };
  const labels = richLabels();
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Source de texte enrichi',
    scene: { objects: labels.map(({ object }) => object), textFormats: labels.map(mark) },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await setInitialView(page, board.id);
  return { boardId: board.id, headers, labels };
}

async function archive(page, boardId, ownerHeaders) {
  const response = await page.request.get(`/api/boards/${boardId}/native-archive`, { headers: {
    ...ownerHeaders, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
  } });
  expect(response.status()).toBe(200);
  const result = await response.json();
  expect(result.archiveVersion).toBe(2);
  return result;
}

async function openBoard(page, boardId) {
  let latest;
  const listen = socket => {
    if (new URL(socket.url()).pathname === `/api/boards/${boardId}/live`) {
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(String(payload));
        if (frame.type === 'snapshot') latest = frame;
      });
    }
  };
  page.on('websocket', listen);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => latest?.type).toBe('snapshot');
    const close = button(page, 'Fermer le volet');
    if (await close.isVisible()) await close.click();
    return { canvas: page.getByTestId('board-canvas'), snapshot: latest };
  } finally { page.off('websocket', listen); }
}

async function at(canvas, point, options = {}) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await canvas.click({ ...options, position: {
    x: Math.round(box.width / 2 + point.x), y: Math.round(box.height / 2 + point.y),
  } });
}

const center = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });

async function assertCopy(page, boardId, headers, label, expectedCount) {
  const objectsForText = ({ objects }) => objects.filter(object => object.type === label.object.type && object.text === label.object.text);
  await expect.poll(async () => objectsForText(await archive(page, boardId, headers)).length).toBe(expectedCount);
  const board = await archive(page, boardId, headers);
  const copies = objectsForText(board).filter(object => object.id !== label.object.id);
  expect(copies).toHaveLength(1);
  const [object] = copies;
  expect(object).toMatchObject({ type: label.object.type, text: label.object.text, w: label.object.w, h: label.object.h });
  if (Object.hasOwn(label.object, 'fontSize')) expect(object.fontSize).toBe(label.object.fontSize);
  else expect(object).not.toHaveProperty('fontSize');
  await expect.poll(async () => (await archive(page, boardId, headers)).textFormats.find(entry => entry.objectId === object.id),
    { message: 'La copie confirmée doit retrouver exactement le format du texte dans l’archive native' })
    .toEqual({ objectId: object.id, format: label.format });
  return { object, format: label.format };
}

test('contextual and keyboard duplication preserve native rich labels through undo, redo and a second session', async ({ page, browser, baseURL }) => {
  // Une copie saute son voisin de droite : la fenêtre montre toute la rangée.
  const viewport = { width: 1800, height: 800 };
  await page.setViewportSize(viewport);
  const { boardId, headers, labels } = await fixture(page);
  expect(marksById((await archive(page, boardId, headers)).textFormats)).toEqual(marksById(labels.map(mark)));
  const [sticky, text] = labels;
  const { canvas } = await openBoard(page, boardId);
  await at(canvas, center(sticky.object), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Dupliquer');
  const stickyCopy = await assertCopy(page, boardId, headers, sticky, 2);

  await at(canvas, center(text.object));
  await canvas.press('ControlOrMeta+d');
  const textCopy = await assertCopy(page, boardId, headers, text, 2);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => {
    const state = await archive(page, boardId, headers);
    return { ids: state.objects.map(object => object.id).sort(), marks: marksById(state.textFormats) };
  }).toEqual({ ids: [...labels, stickyCopy].map(({ object }) => object.id).sort(), marks: marksById([...labels, stickyCopy].map(mark)) });
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  const redoneCopy = await assertCopy(page, boardId, headers, text, 2);
  expect(redoneCopy.object.id).not.toBe(textCopy.object.id);
  const all = [...labels, stickyCopy, redoneCopy];
  const allMarks = marksById(all.map(mark));
  expect(marksById((await archive(page, boardId, headers)).textFormats)).toEqual(allMarks);

  const peerContext = await browser.newContext({ baseURL, viewport });
  try {
    const peer = await peerContext.newPage();
    const email = await registerByApi(peer, 'Lou Copie enrichie');
    await grantByApi(page, boardId, email, 'editor');
    for (const view of [peer, page]) {
      const { canvas: peerCanvas, snapshot } = await openBoard(view, boardId);
      // Firefox's frame observer may present UTF-8 bytes as code units. Check the visible editor for decoded text.
      const objectFields = ({ text: _text, ...fields }) => fields;
      const formatFields = ({ objectId, format: { label: { basis: _basis, ...label }, ...format } }) => ({ objectId, format: { ...format, label } });
      expect(snapshot.objects.map(objectFields)).toEqual(expect.arrayContaining(all.map(({ object }) => objectFields(object))));
      expect(marksById(snapshot.textFormats).map(formatFields)).toEqual(allMarks.map(formatFields));
      for (const { object } of [stickyCopy, redoneCopy]) {
        await at(peerCanvas, { x: object.x + object.w - 14, y: object.y + object.h - 14 }, { clickCount: 2 });
        const editor = view.getByTestId('canvas-text-editor');
        await expect(editor).toHaveValue(object.text);
        await editor.press('Escape');
        await expect(editor).toHaveCount(0);
      }
    }
  } finally { await peerContext.close(); }
});

test('the Chromium clipboard preserves rich labels across two board tabs', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette utilise les permissions de presse-papiers de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  const { boardId, headers, labels } = await fixture(page);
  const destination = await createBoardByApi(page, 'Destination de texte enrichi');
  await setInitialView(page, destination);
  const [sticky, text] = labels;
  const { canvas } = await openBoard(page, boardId);

  await at(canvas, center(sticky.object));
  await at(canvas, center(text.object), { modifiers: ['Shift'] });
  // Observe only the synthetic payload produced by this gesture, never the existing clipboard.
  await page.evaluate(() => {
    document.documentElement.dataset.richCopyReady = '';
    window.addEventListener('copy', event => {
      const text = event.clipboardData?.getData('text/plain');
      document.documentElement.dataset.richCopyReady = String(Boolean(text?.includes('Projet alpha') && text?.includes('Compte rendu')));
    }, { once: true });
  });
  await canvas.press('ControlOrMeta+c');
  await expect(page.locator('html')).toHaveAttribute('data-rich-copy-ready', 'true');

  const recipient = await context.newPage();
  try {
    const { canvas: destinationCanvas } = await openBoard(recipient, destination);
    await recipient.bringToFront();
    await destinationCanvas.press('ControlOrMeta+v');
    for (const label of labels) await assertCopy(recipient, destination, headers, label, 1);
    expect(marksById((await archive(page, boardId, headers)).textFormats)).toEqual(marksById(labels.map(mark)));
  } finally { await recipient.close(); }
});

test('a session without a complete format snapshot cannot silently flatten a rich selection', async ({ page }) => {
  const { boardId, headers, labels } = await fixture(page);
  const initial = await archive(page, boardId, headers);
  await page.routeWebSocket(url => url.pathname === `/api/boards/${boardId}/live`, route => {
    const server = route.connectToServer();
    server.onMessage(message => {
      const { richText, textFormats, ...plain } = JSON.parse(String(message));
      route.send(plain.type === 'snapshot' ? JSON.stringify(plain) : message);
    });
  });
  const target = center(labels[0].object);
  for (const action of ['Dupliquer', 'Copier', 'Couper']) {
    const { canvas } = await openBoard(page, boardId);
    await at(canvas, target, { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), action);
    await expect(page.getByText('Rouvrez le tableau avec une version compatible pour vérifier la mise en forme de la sélection.',
      { exact: true })).toBeVisible();
    const current = await archive(page, boardId, headers);
    expect(current.revision).toBe(initial.revision);
    expect(current.objects).toEqual(initial.objects);
    expect(current.textFormats).toEqual(initial.textFormats);
  }
});

test('undo of a contextual cut restores the original rich label', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette utilise les permissions de presse-papiers de Chromium.');
  await context.grantPermissions(['clipboard-write'], { origin: new URL(baseURL).origin });
  const { boardId, headers, labels } = await fixture(page);
  const [sticky, text] = labels;
  const original = await archive(page, boardId, headers);
  const { canvas } = await openBoard(page, boardId);
  await at(canvas, center(sticky.object), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Couper');
  await expect.poll(async () => (await archive(page, boardId, headers)).objects.map(object => object.id)).toEqual([text.object.id]);
  expect((await archive(page, boardId, headers)).textFormats).toEqual([mark(text)]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  const byId = (a, b) => a.id.localeCompare(b.id);
  const contents = async () => {
    const state = await archive(page, boardId, headers);
    return { objects: [...state.objects].sort(byId), marks: marksById(state.textFormats) };
  };
  const restored = { objects: [...original.objects].sort(byId), marks: marksById(labels.map(mark)) };
  await expect.poll(contents).toEqual(restored);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(contents).toEqual({ objects: original.objects.filter(object => object.id === text.object.id), marks: [mark(text)] });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(contents).toEqual(restored);
});

/** Échap referme le panneau du format, puis termine la saisie en gardant le texte. */
async function finishEditing(page) {
  const panel = page.getByRole('group', { name: 'Format du texte', exact: true });
  if (await panel.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
  await page.getByTestId('canvas-text-editor').press('Escape');
}

test('a concurrent rich format edit leaves a pending contextual cut as a clipboard copy', async ({ page, context, browser, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette utilise les permissions de presse-papiers de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  const { boardId, headers, labels } = await fixture(page);
  const [sticky, text] = labels;
  const initial = await archive(page, boardId, headers);
  const opening = page.waitForEvent('websocket', { predicate: socket => new URL(socket.url()).pathname === `/api/boards/${boardId}/live` });
  const { canvas } = await openBoard(page, boardId);
  const ownerSocket = await opening;
  const peerContext = await browser.newContext({ baseURL });
  try {
    const peer = await peerContext.newPage();
    const email = await registerByApi(peer, 'Lou Couper en concurrence');
    await grantByApi(page, boardId, email, 'editor');
    const { canvas: peerCanvas } = await openBoard(peer, boardId);

    await page.bringToFront();
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
      const originalWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      const state = { started: false, written: false, release: undefined };
      const gate = new Promise(resolve => { state.release = resolve; });
      window.syntheticCutWrite = state;
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async content => {
        state.started = true;
        await gate;
        await originalWrite(content);
        state.written = true;
      } });
    });
    await at(canvas, center(sticky.object), { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Couper');
    await expect.poll(() => page.evaluate(() => window.syntheticCutWrite.started)).toBe(true);

    await peer.bringToFront();
    const peerBox = await peerCanvas.boundingBox();
    expect(peerBox).toBeTruthy();
    const middle = center(sticky.object);
    await peerCanvas.dblclick({ position: { x: Math.round(peerBox.width / 2 + middle.x), y: Math.round(peerBox.height / 2 + middle.y) } });
    const field = peer.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(sticky.object.text);
    await field.evaluate(input => input.setSelectionRange(7, 12));
    await field.press('Shift');
    await button(peer, 'Format du texte').click();
    await button(peer.getByRole('group', { name: 'Format du texte', exact: true }), 'Italique').click();

    const changed = structuredClone(sticky.format);
    changed.label.runs[1].italic = true;
    const delivered = ownerSocket.waitForEvent('framereceived', { predicate: ({ payload }) => {
      const frame = JSON.parse(String(payload));
      return frame.type === 'op' && frame.op?.objectId === sticky.object.id && Boolean(frame.textFormat);
    } });
    await finishEditing(peer);
    const frame = JSON.parse(String((await delivered).payload));
    expect(frame).toMatchObject({ revision: initial.revision + 1, op: { patch: {} }, textFormat: changed });
    const confirmed = await archive(page, boardId, headers);
    expect(confirmed.objects).toEqual(initial.objects);
    expect(marksById(confirmed.textFormats)).toEqual(marksById([mark(text), { objectId: sticky.object.id, format: changed }]));

    await page.bringToFront();
    await page.evaluate(() => window.syntheticCutWrite.release());
    await expect.poll(() => page.evaluate(() => window.syntheticCutWrite.written)).toBe(true);
    await expect(page.getByText('La sélection a changé. La copie est dans le presse-papiers et le tableau est intact.', { exact: true })).toBeVisible();
    const payload = await page.evaluate(() => navigator.clipboard.readText());
    expect(payload).toMatch(/^Canevif\/1\r?\n/u);
    expect(JSON.parse(payload.replace(/^Canevif\/1\r?\n/u, ''))).toEqual({
      version: 2, objects: [sticky.object], textFormats: [mark(sticky)],
    });
    const retained = await archive(page, boardId, headers);
    expect(retained.revision).toBe(confirmed.revision);
    expect(retained.objects).toEqual(confirmed.objects);
    expect(marksById(retained.textFormats)).toEqual(marksById(confirmed.textFormats));
  } finally {
    await page.evaluate(() => window.syntheticCutWrite?.release());
    await peerContext.close();
  }
});

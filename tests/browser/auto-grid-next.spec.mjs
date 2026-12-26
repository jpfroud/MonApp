import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, expectBoardFocused, followBoard, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const viewport = { width: 1440, height: 900 };
const startView = { x: 360, y: 240, zoom: 1 };
const color = '#bde9e1';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

test.use({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function openBoard(page, boardId, observeOperation) {
  let publishedView;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') publishedView = message.view;
      if (observeOperation) for (const op of message.operations ?? [message.op]) observeOperation(op);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => publishedView).toMatchObject(startView);
  return { canvas: page.getByTestId('board-canvas'), view: () => publishedView };
}

async function fixture(page, peer, { role = 'viewer', extra = 0, sourceAppearance } = {}) {
  const [, email] = await Promise.all([registerByApi(page, 'Anne Saisie en grille'), registerByApi(peer, 'Camille Collaboration')]);
  const makeNote = (text, y) => ({ id: randomUUID(), type: 'sticky', text, x: -124, y, w: 164, h: 60, fill: color });
  const source = { ...makeNote('Première piste', 120), ...sourceAppearance };
  const tail = makeNote('Note déjà suivante', 260);
  const notes = [source, tail, ...Array.from({ length: extra }, (_, index) => makeNote(`Repère ${index + 1}`, 400 + index * 64))];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Saisie enchaînée en grille', objects: notes } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const gridPath = `${path}/grid-areas`;
  const snapshot = async (viewer = peer) => {
    const response = await viewer.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const initial = await snapshot(page);
  const grid = { id: randomUUID(), x: 150, y: 185, w: 420, text: 'Zone de recette' };
  const create = await page.request.post(gridPath, { headers: { 'X-Canevif-Account': board.ownerId }, data: {
    id: randomUUID(), draftScope: initial.draftScope, observedRevision: initial.revision,
    areas: [{ id: grid.id, expected: null, next: { x: grid.x, y: grid.y, w: grid.w, text: grid.text, noteIds: notes.map(({ id }) => id) } }],
    notes: notes.map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })),
  } });
  expect(create.status()).toBe(200);
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
  await grantByApi(page, board.id, email, role);
  const ordinaryCreates = [];
  const received = followBoard(peer, board.id);
  const ownerReceived = followBoard(page, board.id);
  const [owner, collaborator] = await Promise.all([openBoard(page, board.id, op => {
    if (op?.kind === 'create' && op.object.type === 'sticky') ordinaryCreates.push(op.object.id);
  }), openBoard(peer, board.id)]);
  expect((await snapshot()).board.role).toBe(role);
  return { grid, gridPath, source, tail, snapshot, owner, collaborator, ordinaryCreates, received, ownerReceived };
}

async function pointOnCanvas({ canvas, view }, { x, y }) {
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  const camera = view();
  const point = { x: bounds.x + bounds.width / 2 + (x - camera.x) * camera.zoom,
    y: bounds.y + bounds.height / 2 + (y - camera.y) * camera.zoom };
  expect(await canvas.evaluate((surface, point) => document.elementFromPoint(point.x, point.y) === surface, point)).toBe(true);
  return point;
}

async function editNote(page, board, note) {
  const previousWidth = (await board.canvas.boundingBox()).width;
  const previousView = board.view();
  const point = await pointOnCanvas(board, centre(note));
  await page.mouse.dblclick(point.x, point.y);
  const field = editor(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(note.text);
  // Automatic outline closure keeps the world origin in place and shifts the published centre.
  if ((await board.canvas.boundingBox()).width !== previousWidth) {
    await expect.poll(board.view).not.toEqual(previousView);
  }
  return field;
}

async function expectGrid({ grid, snapshot }, texts) {
  let current;
  await expect.poll(async () => {
    const { objects, revision } = await snapshot();
    const frame = objects.find(item => item.id === grid.id);
    const ordered = frame.gridArea.noteIds.map(id => objects.find(item => item.id === id));
    current = { frame, ordered, revision };
    return { texts: ordered.map(item => item?.text ?? ''), count: objects.filter(item => item.type === 'sticky').length };
  }, { message: 'Chaque successeur doit rester dans la zone, à sa place, sans note libre' }).toEqual({ texts, count: texts.length });
  expect(current.frame).toMatchObject({ x: grid.x, y: grid.y, w: 420, h: texts.length <= 2 ? 100 : 184 });
  expect(new Set(current.ordered.map(({ id }) => id)).size).toBe(texts.length);
  for (const [index, item] of current.ordered.entries()) {
    expect(item).toMatchObject({ type: 'sticky', frameParentId: grid.id, x: grid.x + 20 + index % 2 * 188,
      y: grid.y + 20 + Math.floor(index / 2) * 84, w: 164, h: 60 });
    expect(item.fill ?? item.color).toBe(color);
  }
  return current;
}

test('Tab inserts twice into the grid order and wrap with the same sticky size and color', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const f = await fixture(page, reader);
    const initial = await expectGrid(f, [f.source.text, f.tail.text]);
    const field = await editNote(page, f.owner, initial.ordered[0]);
    const first = 'Première idée confirmée';
    await field.fill(first);
    await field.press('Tab');
    const afterTab = await expectGrid(f, [first, '', f.tail.text]);
    const [saved, successor] = afterTab.ordered;
    expect(saved.id).toBe(f.source.id);
    expect(afterTab.ordered[2].id).toBe(f.tail.id);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');

    const second = 'Deuxième idée composée';
    await field.fill(second);
    const composingTab = await field.evaluate(input => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', isComposing: true });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(composingTab).toBe(false);
    await expect(field).toHaveValue(second);
    expect((await f.snapshot()).revision).toBe(afterTab.revision);
    await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await field.press('Tab');
    const afterSecondTab = await expectGrid(f, [first, second, '', f.tail.text]);
    expect(afterSecondTab.ordered[1].id).toBe(successor.id);
    expect(afterSecondTab.ordered[3].id).toBe(f.tail.id);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');

    const peerPoint = await pointOnCanvas(f.collaborator, centre(afterSecondTab.ordered[1]));
    await reader.mouse.click(peerPoint.x, peerPoint.y);
    await f.collaborator.canvas.press('Shift+F10');
    await chooseContextCommand(reader.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
    const readerText = reader.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('textbox', { name: 'Texte', exact: true });
    await expect(readerText).toHaveValue(second);
    await expect(readerText).not.toBeEditable();

    await field.press('Escape');
    const undo = button(page, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    const undone = await expectGrid(f, [first, second, f.tail.text]);
    expect(undone.ordered.map(({ id }) => id)).toEqual([f.source.id, successor.id, f.tail.id]);
    expect(f.ordinaryCreates).toEqual([]);
  } finally { await context.close(); }
});

test('Tab creates a grid successor with the source outline, paper and text defaults through redo', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const appearance = { shape: 'ellipse', w: 112, h: 88, color: '#fff1a5', fill: '#f5d992', stroke: '#365189',
      strokeWidth: 3, textColor: '#25304a', fontWeight: 'bold', fontStyle: 'italic', textAlign: 'center', fontSize: 18 };
    const f = await fixture(page, reader, { sourceAppearance: { ...appearance, linkUrl: 'https://example.test/repere' } });
    const scene = await f.snapshot();
    const source = scene.objects.find(object => object.id === f.source.id);
    const field = await editNote(page, f.owner, source);
    await field.fill('Première idée retenue');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');

    const readSuccessor = async () => {
      const current = await f.snapshot();
      const grid = current.objects.find(object => object.id === f.grid.id);
      if (grid.gridArea.noteIds.length < 3) return;
      return current.objects.find(object => object.id === grid.gridArea.noteIds[1]);
    };
    await expect.poll(readSuccessor).toMatchObject({ ...appearance, type: 'sticky', text: '', frameParentId: f.grid.id });
    const { id } = await readSuccessor();
    expect((await readSuccessor()).linkUrl).toBeUndefined();
    await field.press('Escape');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readSuccessor).toBeUndefined();
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readSuccessor).toMatchObject({ ...appearance, id, type: 'sticky', text: '', frameParentId: f.grid.id });
  } finally { await context.close(); }
});

test('a lost grid receipt reuses the same command after another text save and opens its only successor', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  const release = Promise.withResolvers();
  try {
    const reader = await context.newPage();
    const f = await fixture(page, reader);
    const initial = await expectGrid(f, [f.source.text, f.tail.text]);
    const requests = [];
    const receipts = [];
    await page.route(url => url.pathname === f.gridPath, async route => {
      const request = route.request();
      if (request.method() !== 'POST') return route.continue();
      requests.push(request.postDataJSON());
      const attempt = requests.length;
      const response = await route.fetch();
      receipts.push({ status: response.status(), ...(await response.json()) });
      if (attempt > 2) return route.fulfill({ response });
      if (attempt === 1) await release.promise;
      await route.abort('failed');
    });
    const field = await editNote(page, f.owner, initial.ordered[0]);
    const text = 'Piste enregistrée avant le reçu';
    await field.fill(text);
    await field.press('Tab');
    await expect.poll(() => receipts[0]?.status).toBe(200);
    const committed = await expectGrid(f, [text, '', f.tail.text]);
    await expect(field).toHaveValue(text);
    release.resolve();
    await expect.poll(() => receipts.length).toBe(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(receipts[1]).toEqual(receipts[0]);
    await expect(field).toHaveCount(0);
    expect(await expectGrid(f, [text, '', f.tail.text])).toEqual(committed);

    await editNote(page, f.owner, committed.ordered[0]);
    const updatedText = 'Piste corrigée après la perte du reçu';
    await field.fill(updatedText);
    await field.press('Tab');
    await expect.poll(() => receipts.length).toBe(3);
    expect(requests[2]).toEqual(requests[0]);
    expect(receipts[2]).toEqual(receipts[0]);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    const recovered = await expectGrid(f, [updatedText, '', f.tail.text]);
    expect(recovered.ordered.map(({ id }) => id)).toEqual(committed.ordered.map(({ id }) => id));
    expect(recovered.revision).toBe(committed.revision + 1);
    expect(f.ordinaryCreates).toEqual([]);
  } finally {
    release.resolve();
    await context.close();
  }
});

test('a late receipt leaves the colleague’s edited successor alone and allows another insertion', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  const release = Promise.withResolvers();
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, { role: 'editor' });
    const initial = await expectGrid(f, [f.source.text, f.tail.text]);
    const requests = [];
    const receipts = [];
    await page.route(url => url.pathname === f.gridPath, async route => {
      const request = route.request();
      if (request.method() !== 'POST') return route.continue();
      const attempt = requests.push(request.postDataJSON());
      const response = await route.fetch();
      receipts.push({ status: response.status(), ...(await response.json()) });
      if (attempt === 1) await release.promise;
      await route.fulfill({ response });
    });

    const field = await editNote(page, f.owner, initial.ordered[0]);
    const sourceText = 'Piste enregistrée avant la collaboration';
    await field.fill(sourceText);
    await field.press('Tab');
    await expect.poll(() => receipts[0]?.status).toBe(200);
    const committed = await expectGrid(f, [sourceText, '', f.tail.text]);
    const firstSuccessor = committed.ordered[1];
    expect(receipts[0].receipt.noteChange.id).toBe(firstSuccessor.id);
    await expect(field).toHaveValue(sourceText);

    await f.received();
    const peerField = await editNote(peer, f.collaborator, firstSuccessor);
    const peerText = 'Idée saisie par le collègue';
    await peerField.fill(peerText);
    await peerField.press('Control+Enter');
    await expect(peerField).toHaveCount(0);
    const withPeerEdit = await expectGrid(f, [sourceText, peerText, f.tail.text]);
    expect(withPeerEdit.revision).toBe(committed.revision + 1);
    // La réponse tardive arrive après le texte du collègue.
    await f.ownerReceived();
    release.resolve();
    await expectBoardFocused(page);
    await expect(field).toHaveCount(0);
    expect(await expectGrid(f, [sourceText, peerText, f.tail.text])).toEqual(withPeerEdit);

    await editNote(page, f.owner, withPeerEdit.ordered[0]);
    await field.evaluate(input => input.setSelectionRange(input.value.length, input.value.length));
    await field.press('Tab');
    await expect.poll(() => receipts[1]?.status).toBe(200);
    expect(requests[1].id).not.toBe(requests[0].id);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    const finished = await expectGrid(f, [sourceText, '', peerText, f.tail.text]);
    expect(finished.ordered.map(({ id }) => id)).toEqual([
      f.source.id, receipts[1].receipt.noteChange.id, firstSuccessor.id, f.tail.id,
    ]);
    expect(finished.revision).toBeGreaterThan(withPeerEdit.revision);
    expect(f.ordinaryCreates).toEqual([]);
  } finally {
    release.resolve();
    await context.close();
  }
});

test('locking the grid in another session during continuation prevents both a grid successor and a free note', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  const release = Promise.withResolvers();
  try {
    const peer = await context.newPage();
    const f = await fixture(page, peer, { role: 'editor' });
    const initial = await expectGrid(f, [f.source.text, f.tail.text]);
    let submitted = false;
    let result;
    await page.route(url => url.pathname === f.gridPath, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      submitted = true;
      await release.promise;
      const response = await route.fetch();
      result = response.status();
      await route.fulfill({ response });
    });
    const field = await editNote(page, f.owner, initial.ordered[0]);
    const text = 'Piste confirmée avant le verrou';
    await field.fill(text);
    await field.press('Tab');
    await expect.poll(() => submitted).toBe(true);
    const afterSave = await expectGrid(f, [text, f.tail.text]);
    expect(afterSave.ordered[0].id).toBe(f.source.id);

    const peerPoint = await pointOnCanvas(f.collaborator, { x: f.grid.x + 335, y: f.grid.y + 2 });
    await peer.mouse.click(peerPoint.x, peerPoint.y);
    await (await showObjectProperties(peer)).getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true }).click();
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === f.grid.id)?.locked).toBe(true);
    const locked = await expectGrid(f, [text, f.tail.text]);
    release.resolve();
    await expect.poll(() => result).toBe(409);
    await expect(field).toHaveCount(0);
    expect(await expectGrid(f, [text, f.tail.text])).toEqual(locked);
    expect(f.ordinaryCreates).toEqual([]);
  } finally {
    release.resolve();
    await context.close();
  }
});

test('continuation at the grid capacity saves the source without creating a free sticky', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const f = await fixture(page, reader, { extra: 197 });
    const before = await f.snapshot();
    const fullGrid = before.objects.find(item => item.id === f.grid.id);
    expect(fullGrid.gridArea.noteIds).toHaveLength(199);
    const note = before.objects.find(item => item.id === f.source.id);
    const field = await editNote(page, f.owner, note);
    const text = 'Piste enregistrée dans une zone pleine';
    await field.fill(text);
    await field.press('Tab');
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === note.id)?.text).toBe(text);
    await expect(field).toHaveCount(0);
    const after = await f.snapshot();
    expect(after.revision).toBe(before.revision + 1);
    expect(after.objects).toEqual(before.objects.map(item => item.id === note.id ? { ...item, text } : item));
    expect(f.ordinaryCreates).toEqual([]);
  } finally { await context.close(); }
});

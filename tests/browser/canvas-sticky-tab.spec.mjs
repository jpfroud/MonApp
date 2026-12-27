import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectBoardFocused, grantByApi, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');

async function fixture(page, { text = 'Post-it de départ', list = [], empty = false } = {}) {
  await registerByApi(page, 'Anne Saisie de post-it');
  const identity = await page.request.get('/api/auth/me');
  expect(identity.status()).toBe(200);
  const { user } = await identity.json();
  const headers = { 'X-Canevif-Account': user.id };
  const note = { id: randomUUID(), type: 'sticky', text, x: -320, y: -70, w: 166, h: 104, fill: '#bde9e1' };
  const scene = { objects: empty ? [] : [note], textFormats: list.length ? [{ objectId: note.id,
    format: { version: 1, label: { basis: text, runs: [], list } } }] : [] };
  const response = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Saisie de post-it de recette', scene,
  } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = `/api/boards/${board.id}`;
  const view = await page.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } });
  expect(view.status()).toBe(200);
  return { path, boardId: board.id, note, headers };
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const close = button(page, 'Fermer le volet');
  if (await close.isVisible()) await close.click();
  return page.getByTestId('board-canvas');
}

async function writeNote(page, canvas, note) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await canvas.dblclick({ position: { x: Math.round(box.width / 2 + note.x + note.w / 2),
    y: Math.round(box.height / 2 + note.y + note.h / 2) } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(note.text);
  return field;
}

async function snapshot(page, fixture) {
  const reply = await page.request.get(fixture.path, { headers: fixture.headers });
  expect(reply.status()).toBe(200);
  const { revision, objects } = await reply.json();
  return { revision, objects: [...objects].sort((a, b) => a.x - b.x) };
}

async function expectNotes(page, fixture, texts) {
  await expect.poll(async () => (await snapshot(page, fixture)).objects.map(item => item.text ?? ''),
    { message: 'Chaque nouvelle note doit suivre une confirmation et garder son propre texte' }).toEqual(texts);
  const { objects } = await snapshot(page, fixture);
  expect(new Set(objects.map(item => item.id)).size).toBe(texts.length);
  expect(objects[0].id).toBe(fixture.note.id);
  for (const [index, item] of objects.entries()) {
    expect(item).toMatchObject({ type: 'sticky', w: fixture.note.w, h: fixture.note.h, y: fixture.note.y });
    expect(item.fill ?? item.color).toBe(fixture.note.fill ?? fixture.note.color);
    if (index) expect(item.x).toBeGreaterThanOrEqual(objects[index - 1].x + objects[index - 1].w);
  }
  return objects;
}

async function holdFirstStickyCreationReceipt(page, board) {
  const outgoingCreations = [];
  const replies = [];
  let release;
  await page.routeWebSocket(url => url.pathname === board.path + '/live', route => {
    const server = route.connectToServer();
    let holding = true;
    release = () => {
      holding = false;
      for (const reply of replies.splice(0)) route.send(reply);
    };
    route.onMessage(wire => {
      const { op, operations } = JSON.parse(String(wire));
      outgoingCreations.push(...(operations ?? [op]).filter(item => item?.kind === 'create' && item.object.type === 'sticky'));
      server.send(wire);
    });
    server.onMessage(wire => {
      const frame = JSON.parse(String(wire));
      const first = outgoingCreations[0];
      const confirmsCreation = first && (frame.type === 'ack' && frame.opId === first.id
        || frame.type === 'op' && frame.op?.id === first.id
        || frame.type === 'ops' && frame.operations.some(({ op }) => op.id === first.id));
      if (holding && confirmsCreation) replies.push(wire);
      else route.send(wire);
    });
  });
  return { outgoingCreations, received: () => replies.length > 0, release: () => release() };
}

test('Tab writes three individually edited sticky notes', async ({ page }) => {
  const board = await fixture(page);
  const canvas = await openBoard(page, board.boardId);
  const field = await writeNote(page, canvas, board.note);
  await field.fill('Première idée');
  await field.press('Tab');
  await expectNotes(page, board, ['Première idée', '']);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');

  await field.fill('Deuxième idée');
  await field.press('Tab');
  await expectNotes(page, board, ['Première idée', 'Deuxième idée', '']);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');

  await field.fill('Troisième idée');
  await field.press('Control+Enter');
  await expect(field).toHaveCount(0);
  const [, , third] = await expectNotes(page, board, ['Première idée', 'Deuxième idée', 'Troisième idée']);
  const complete = await snapshot(page, board);
  await writeNote(page, canvas, third);
  await field.press('Shift+Tab');
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
    .getByRole('button', { name: 'Redimensionner', exact: true })).toBeFocused();
  await expect(field).toHaveValue('Troisième idée');
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  expect(await snapshot(page, board)).toEqual(complete);
});

test('Tab indents an existing rich list before considering a new sticky note', async ({ page }) => {
  const list = [{ start: 0, kind: 'ordered', depth: 1 }, { start: 6, kind: 'ordered', depth: 1 }];
  const board = await fixture(page, { text: 'Alpha\nBeta', list });
  const canvas = await openBoard(page, board.boardId);
  const before = await snapshot(page, board);
  const field = await writeNote(page, canvas, board.note);
  await field.evaluate(input => input.setSelectionRange(6, 6));
  await field.press('Shift');
  await field.press('Tab');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(board.note.text);
  expect(await snapshot(page, board)).toEqual(before);
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect.poll(async () => {
    const reply = await page.request.get(board.path + '/native-archive', { headers: {
      ...board.headers, 'X-Canevif-Native-Archive-Version': '2',
    } });
    expect(reply.status()).toBe(200);
    const archive = await reply.json();
    return { ids: archive.objects.map(object => object.id), list: archive.textFormats[0]?.format.label.list };
  }).toEqual({ ids: [board.note.id], list: [list[0], { ...list[1], depth: 2 }] });
});

test('a pending sticky save cannot add a note when a member locks its source before acceptance', async ({ page, browser, baseURL }) => {
  const board = await fixture(page);
  const ownerCanvas = await openBoard(page, board.boardId);
  const editableContext = await browser.newContext({ baseURL });
  try {
    const editable = await editableContext.newPage();
    const email = await registerByApi(editable, 'Lou Sauvegarde en attente');
    await grantByApi(page, board.boardId, email, 'editor');
    const proposed = 'Idée concurrente en attente';
    let held, rejection;
    await editable.routeWebSocket(url => url.pathname === board.path + '/live', route => {
      const server = route.connectToServer();
      route.onMessage(wire => {
        const frame = JSON.parse(String(wire));
        const operations = frame.operations ?? [frame.op];
        const proposedOperation = operations.find(op => op?.objectId === board.note.id && op.patch?.text === proposed);
        if (!held && proposedOperation) {
          held = { id: frame.id ?? proposedOperation.id, release: () => server.send(wire) };
        } else server.send(wire);
      });
      server.onMessage(wire => {
        const frame = JSON.parse(String(wire));
        if (held && (frame.type === 'error' || frame.type === 'batch-error') && (frame.id ?? frame.opId) === held.id) {
          rejection = frame.code;
        }
        route.send(wire);
      });
    });
    const canvas = await openBoard(editable, board.boardId);
    const before = await snapshot(page, board);
    const field = await writeNote(editable, canvas, board.note);
    await field.fill(proposed);
    await field.press('Tab');
    await expect.poll(() => Boolean(held)).toBe(true);
    expect(await snapshot(page, board)).toEqual(before);

    const box = await ownerCanvas.boundingBox();
    expect(box).toBeTruthy();
    await ownerCanvas.click({ position: { x: Math.round(box.width / 2 + board.note.x + board.note.w / 2),
      y: Math.round(box.height / 2 + board.note.y + board.note.h / 2) } });
    await button(page, 'Verrouiller le post-it').click();
    await expect.poll(async () => (await snapshot(page, board)).objects).toEqual([{ ...before.objects[0], locked: true }]);
    const locked = await snapshot(page, board);
    held.release();
    await expect.poll(() => rejection).toBe('object_locked');
    expect(await snapshot(page, board)).toEqual(locked);
  } finally { await editableContext.close(); }
});

test('Tab waits for the very first sticky creation receipt and opens only one blank neighbor', async ({ page }) => {
  const board = await fixture(page, { empty: true });
  const { outgoingCreations, received, release } = await holdFirstStickyCreationReceipt(page, board);
  const canvas = await openBoard(page, board.boardId);
  await canvas.dblclick({ position: { x: 290, y: 210 } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  const text = 'Note tapée avant le premier reçu';
  await field.fill(text);
  await expect.poll(received).toBe(true);
  expect(outgoingCreations).toHaveLength(1);
  const firstCreation = outgoingCreations[0].object;
  const before = await snapshot(page, board);
  expect(before.objects).toHaveLength(1);
  expect(before.objects[0].id).toBe(firstCreation.id);
  expect(before.objects[0].text ?? '').toBe('');

  await page.keyboard.down('Tab');
  try { await page.keyboard.down('Tab'); }
  finally { await page.keyboard.up('Tab'); }
  // Le champ d’attente reçoit déjà la suite, sans rien créer.
  await expect(page.getByTestId('canvas-next-field')).toBeFocused();
  await expect(field).toHaveValue(text);
  expect(await snapshot(page, board)).toEqual(before);
  expect(outgoingCreations).toHaveLength(1);

  release();
  const [first, next] = await expectNotes(page, { ...board, note: firstCreation }, [text, '']);
  expect(outgoingCreations.map(({ object }) => object.id)).toEqual([first.id, next.id]);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
});

test('retrying after a late neighbor receipt reopens the existing sticky note without another create', async ({ page }) => {
  const board = await fixture(page);
  const { outgoingCreations, received, release } = await holdFirstStickyCreationReceipt(page, board);
  const creationIds = () => [...new Set(outgoingCreations.map(({ object }) => object.id))];
  const canvas = await openBoard(page, board.boardId);
  const sourceText = 'Source confirmée avant le reçu tardif';
  const field = await writeNote(page, canvas, board.note);
  await field.fill(sourceText);
  await field.press('Tab');
  await expect.poll(received).toBe(true);
  const [source, neighbor] = await expectNotes(page, board, [sourceText, '']);
  const confirmed = await snapshot(page, board);
  expect(creationIds()).toEqual([neighbor.id]);
  await expect(field).toHaveValue(sourceText);

  // The host committed both notes. Only the editor's receipt for the neighbor is held.
  await expect(field).toHaveCount(0, { timeout: 12_000 });
  await expectBoardFocused(page);
  expect(await snapshot(page, board)).toEqual(confirmed);
  release();

  await writeNote(page, canvas, source);
  await field.press('Control+End');
  const caret = await field.evaluate(input => [input.selectionStart, input.selectionEnd]);
  expect(caret).toEqual([sourceText.length, sourceText.length]);
  await field.press('Tab');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  expect(await snapshot(page, board)).toEqual({ revision: confirmed.revision + 1, objects: confirmed.objects });
  expect(creationIds()).toEqual([neighbor.id]);

  const neighborText = 'Saisie dans le voisin déjà confirmé';
  await field.fill(neighborText);
  await field.press('Control+Enter');
  await expect(field).toHaveCount(0);
  const [savedSource, savedNeighbor] = await expectNotes(page, board, [sourceText, neighborText]);
  expect([savedSource.id, savedNeighbor.id]).toEqual([source.id, neighbor.id]);
  expect(creationIds()).toEqual([neighbor.id]);
});

// Mesuré à la main : au bord droit, la vue se recentrait, environ 500 px de côté et 150 de haut.
test('at the edge of the view, Tab slides the board by what the next note needs, without moving it up or down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const board = await fixture(page, { text: 'Départ' });
  const canvas = await openBoard(page, board.boardId);
  const field = await writeNote(page, canvas, board.note);
  const place = () => field.evaluate(element => { const { x, y } = element.getBoundingClientRect(); return { x: Math.round(x), y: Math.round(y) }; });
  const start = await place();
  let before = start;
  for (let index = 0; index < 7; index += 1) {
    await field.fill(`Idée ${index}`);
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    // Aucun recul vers le centre : la note suivante est toujours à droite de la précédente, ou collée au bord.
    await expect.poll(async () => { const next = await place(); return next.x >= before.x - 2 && next.x + board.note.w <= 1440 && Math.abs(next.y - start.y) <= 1; }).toBe(true);
    // La vue glisse encore : la position ne compte qu’une fois la note posée.
    await expect.poll(async () => { const last = before; before = await place(); return before.x === last.x && before.y === last.y; }, { intervals: [120] }).toBe(true);
  }
  // La série a bien dépassé le bord : sept notes de 190 px partent du tiers gauche.
  expect(before.x).toBeGreaterThan(1100);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the next note never opens under the tool bar, even when it is inside the canvas', async ({ page }) => {
    const board = await fixture(page, { text: 'Départ' });
    // Vue éloignée : la suivante tient à l’écran en largeur, mais sa rangée passe sous la barre du bas.
    const view = await page.request.put(board.path + '/start-view', { headers: board.headers, data: { x: -160, y: -730, zoom: 0.5 } });
    expect(view.status()).toBe(200);
    await openBoard(page, board.boardId);
    const bar = await page.locator('.board-toolbar').boundingBox();
    const canvas = await page.getByTestId('board-canvas').boundingBox();
    const top = canvas.y + canvas.height / 2 + (board.note.y + 730) * 0.5;
    expect(top + board.note.h * 0.5).toBeGreaterThan(bar.y);
    expect(top + board.note.h * 0.5).toBeLessThan(canvas.y + canvas.height - 16);
    await page.mouse.dblclick(canvas.x + canvas.width / 2 + (board.note.x + 160 + board.note.w / 2) * 0.5, top + 6);
    const field = editor(page);
    await expect(field).toBeFocused();
    await field.fill('Première');
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect.poll(async () => { const next = await field.boundingBox(); return next.y + next.height; }).toBeLessThanOrEqual(bar.y);
  });
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardSearch, registerByApi, showObjectProperties, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const startView = { x: 360, y: 240, zoom: 1 };
const horizontal = page => page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const object = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });

async function importBoard(page, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Dépôt dans les zones', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const view = await page.request.put(`/api/boards/${board.id}/start-view`, { data: startView });
  expect(view.status()).toBe(200);
  return board.id;
}

async function openBoard(page, board) {
  let view;
  const observeView = socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
  };
  page.on('websocket', observeView);
  try {
    await page.goto(`/?board=${board}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => view).toMatchObject(startView);
  } finally { page.off('websocket', observeView); }
  return page.getByTestId('board-canvas');
}

async function scene(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.status()).toBe(200);
  const { objects, revision } = await response.json();
  return { revision, objects: new Map(objects.map(entry => [entry.id, entry])) };
}

function centre(note) {
  return { x: note.x + note.w / 2, y: note.y + note.h / 2 };
}

async function drag(page, canvas, from, to, modifier) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const screen = ({ x, y }) => ({ x: box.x + box.width / 2 + x - startView.x, y: box.y + box.height / 2 + y - startView.y });
  const start = screen(from);
  const end = screen(to);
  expect(await canvas.evaluate((surface, point) => document.elementFromPoint(point.x, point.y) === surface, start)).toBe(true);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  if (modifier) await page.keyboard.down(modifier);
  try {
    if (start.x !== end.x || start.y !== end.y) await page.mouse.move(end.x, end.y, { steps: 6 });
  } finally {
    await page.mouse.up();
    if (modifier) await page.keyboard.up(modifier);
  }
}

async function expectPosition(page, board, id, x, y) {
  await expect.poll(async () => {
    const item = (await scene(page, board)).objects.get(id);
    return item && Math.max(Math.abs(item.x - x), Math.abs(item.y - y));
  }, { message: 'Le geste doit enregistrer les coordonnées de l’objet' }).toBeLessThanOrEqual(1);
  return (await scene(page, board)).objects.get(id);
}

async function expectTranslation(page, board, before, dx, dy) {
  await expect.poll(async () => {
    const { objects } = await scene(page, board);
    return Math.max(...before.map(item => {
      const current = objects.get(item.id);
      return current ? Math.max(Math.abs(current.x - item.x - dx), Math.abs(current.y - item.y - dy)) : Infinity;
    }));
  }, { message: 'Chaque objet sélectionné doit recevoir exactement le même déplacement' }).toBeLessThanOrEqual(1);
  const { objects } = await scene(page, board);
  return before.map(item => objects.get(item.id));
}

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test('a sticky and rectangle in one group join and leave a frame together with undo and redo', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Groupe'), registerByApi(reader, 'Camille Lecture')]);
    const frame = object('frame', 'Zone de tri', 320, 80, 360, 270);
    const groupId = randomUUID();
    const note = object('sticky', 'Post-it groupé', 72, 160, 90, 62, { groupId });
    const rectangle = object('rect', 'Rectangle groupé', 183, 197, 100, 58, { shape: 'rectangle', groupId });
    const board = await importBoard(page, [note, rectangle, frame]);
    await grantByApi(page, board, readerEmail, 'viewer');
    const seen = new Map();
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `/api/boards/${board}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        const commits = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
        for (const { op } of commits) {
          if (op?.kind === 'update' && (op.objectId === note.id || op.objectId === rectangle.id)) seen.set(op.objectId, op.patch);
        }
      });
    });
    await reader.goto(`/?board=${board}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const before = await scene(reader, board);
    const members = [before.objects.get(note.id), before.objects.get(rectangle.id)];
    expect(members.map(item => [item.groupId, item.frameParentId ?? null])).toEqual([[groupId, null], [groupId, null]]);

    let canvas = await openBoard(page, board);
    const start = centre(note);
    await drag(page, canvas, start, { x: start.x + 260, y: start.y });
    const attached = await expectTranslation(reader, board, members, 260, 0);
    expect(attached.map(item => [item.groupId, item.frameParentId]), 'La même zone doit être enregistré pour les deux membres du groupe')
      .toEqual([[groupId, frame.id], [groupId, frame.id]]);
    await expect.poll(() => attached.map(item => seen.get(item.id))).toMatchObject(
      attached.map(item => ({ x: item.x, y: item.y, frameParentId: frame.id })));
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const snapshotAfterReload = await scene(reader, board);
    expect(attached.map(item => snapshotAfterReload.objects.get(item.id))).toEqual(attached);
    canvas = await openBoard(page, board);

    const header = { x: frame.x + frame.w / 2, y: frame.y + 2 };
    await drag(page, canvas, header, { x: header.x + 54, y: header.y + 31 });
    const [movedFrame, ...carried] = await expectTranslation(reader, board, [frame, ...attached], 54, 31);
    expect(carried.map(item => [item.groupId, item.frameParentId])).toEqual([[groupId, movedFrame.id], [groupId, movedFrame.id]]);
    expect(carried.map(item => [item.x - movedFrame.x, item.y - movedFrame.y]))
      .toEqual(attached.map(item => [item.x - frame.x, item.y - frame.y]));

    await drag(page, canvas, centre(carried[0]), centre(note));
    const detached = await expectTranslation(reader, board, carried, note.x - carried[0].x, note.y - carried[0].y);
    expect(detached.map(item => [item.groupId, item.frameParentId ?? null])).toEqual([[groupId, null], [groupId, null]]);
    await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
    await canvas.press('Control+z');
    await expect.poll(async () => {
      const { objects } = await scene(reader, board);
      return carried.map(item => objects.get(item.id));
    }).toEqual(carried);
    const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(async () => {
      const { objects } = await scene(reader, board);
      return detached.map(item => objects.get(item.id));
    }).toEqual(detached);
  } finally { await readerContext.close(); }
});

test('a mixed selection moves the group as one unit and preserves every parent with Ctrl or Cmd', async ({ page }) => {
  await registerByApi(page, 'Anne Sélection groupée');
  const frame = object('frame', 'Zone de tri', 320, 80, 360, 270);
  const secondFrame = object('frame', 'Zone individuel', 160, 248, 135, 90);
  const groupId = randomUUID();
  const note = object('sticky', 'Post-it groupé', 72, 160, 90, 62, { groupId });
  const rectangle = object('rect', 'Rectangle groupé', 183, 195, 100, 58, { shape: 'rectangle', groupId });
  const independent = object('sticky', 'Post-it indépendant', -75, 265, 85, 55);
  const board = await importBoard(page, [note, rectangle, independent, frame, secondFrame]);
  const canvas = await openBoard(page, board);
  const selected = [note, rectangle, independent];
  await drag(page, canvas, { x: -108, y: 120 }, { x: 293, y: 341 });

  function parents(items) {
    return items.map(item => [item.groupId ?? null, item.frameParentId ?? null]);
  }
  const original = centre(note);
  const inside = { x: original.x + 260, y: original.y };
  await drag(page, canvas, original, inside);
  let attached = await expectTranslation(page, board, selected, 260, 0);
  const expectedParents = [[groupId, frame.id], [groupId, frame.id], [null, secondFrame.id]];
  expect(parents(attached)).toEqual(expectedParents);
  for (const modifier of ['Control', 'Meta']) {
    await drag(page, canvas, centre(attached[0]), original, modifier);
    const outside = await expectTranslation(page, board, attached, -260, 0);
    expect(parents(outside)).toEqual(expectedParents);
    if (modifier === 'Control') {
      await drag(page, canvas, centre(outside[0]), inside);
      attached = await expectTranslation(page, board, outside, 260, 0);
      expect(parents(attached)).toEqual(expectedParents);
    }
  }
});

test('a group across two source frames joins one destination and undo restores its individual parents', async ({ page }) => {
  await registerByApi(page, 'Anne Plusieurs zones');
  const left = object('frame', 'Origine gauche', 35, 95, 125, 130);
  const right = object('frame', 'Origine droite', 174, 100, 135, 155);
  const target = object('frame', 'Zone commun', 340, 85, 350, 275);
  const groupId = randomUUID();
  const note = object('sticky', 'Post-it lié', 55, 150, 70, 52, { groupId, frameParentId: left.id });
  const rectangle = object('rect', 'Rectangle lié', 195, 165, 85, 55, { groupId, frameParentId: right.id });
  const board = await importBoard(page, [note, rectangle, left, right, target]);
  const canvas = await openBoard(page, board);
  const members = [note, rectangle];
  const before = await scene(page, board);
  const readMembers = async () => {
    const { objects } = await scene(page, board);
    return members.map(item => objects.get(item.id));
  };
  const parents = items => items.map(item => item.frameParentId ?? null);
  const start = centre(note);
  await drag(page, canvas, start, { ...start, x: start.x + 315 });
  const joined = await expectTranslation(page, board, members, 315, 0);
  expect(parents(joined)).toEqual([target.id, target.id]);

  const joinedCentre = centre(joined[0]);
  await drag(page, canvas, joinedCentre, { ...joinedCentre, x: joinedCentre.x - 120 });
  const outside = await expectTranslation(page, board, joined, -120, 0);
  expect(outside[0].x).toBeLessThan(target.x);
  expect(outside[1].x).toBeGreaterThan(target.x);
  expect(parents(outside)).toEqual([null, null]);
  expect(outside.map(item => item.groupId)).toEqual([groupId, groupId]);

  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  await undo.click();
  await expect.poll(readMembers).toEqual(joined);
  await undo.click();
  await expect.poll(readMembers).toEqual(members.map(item => before.objects.get(item.id)));
  expect((await scene(page, board)).revision).toBe(before.revision + 8);
});

test('a sticky joins a frame on drop, travels with it, then detaches and can be restored by undo', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Zones'), registerByApi(reader, 'Camille Lecture')]);
    const frame = object('frame', 'Zone de tri', 300, 80, 360, 270);
    const note = object('sticky', 'Post-it à ranger', 72, 160, 112, 80);
    const overlay = object('sticky', 'Post-it superposé', 500, 101, 80, 54);
    const board = await importBoard(page, [note, overlay, frame]);
    await grantByApi(page, board, readerEmail, 'viewer');
    await reader.goto(`/?board=${board}#object=${note.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader, 'Disposition et position');
    await expect(horizontal(reader)).toHaveValue(String(note.x));
    await expect(horizontal(reader)).toBeDisabled();

    let canvas = await openBoard(page, board);
    await openBoardSearch(page);
    const original = await scene(reader, board);
    await drag(page, canvas, centre(overlay), centre(overlay));
    expect(await scene(reader, board)).toEqual(original);
    expect(original.objects.get(overlay.id).frameParentId ?? null).toBeNull();

    const destination = { ...note, x: 397, y: 168 };
    await drag(page, canvas, centre(note), centre(destination));
    const attached = await expectPosition(reader, board, note.id, destination.x, destination.y);
    expect(attached.frameParentId, 'Le dépôt entièrement dans la zone doit enregistrer son identifiant parent').toBe(frame.id);
    await expect(horizontal(reader)).toHaveValue(String(Math.round(attached.x * 10) / 10));

    canvas = await openBoard(page, board);
    expect((await scene(page, board)).objects.get(note.id)).toEqual(attached);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader, 'Disposition et position');
    expect((await scene(reader, board)).objects.get(note.id)).toEqual(attached);

    const header = { x: frame.x + frame.w / 2, y: frame.y + 2 };
    await drag(page, canvas, header, { x: header.x + 55, y: header.y + 38 });
    const movedFrame = await expectPosition(reader, board, frame.id, frame.x + 55, frame.y + 38);
    const carried = await expectPosition(reader, board, note.id, attached.x + movedFrame.x - frame.x, attached.y + movedFrame.y - frame.y);
    expect(carried.frameParentId).toBe(frame.id);
    expect((await scene(reader, board)).objects.get(overlay.id), 'une note déjà posée dans la zone part avec elle')
      .toEqual({ ...original.objects.get(overlay.id), x: overlay.x + 55, y: overlay.y + 38, frameParentId: frame.id });
    await expect(horizontal(reader)).toHaveValue(String(Math.round(carried.x * 10) / 10));

    await drag(page, canvas, centre(carried), centre(note));
    const detached = await expectPosition(reader, board, note.id, note.x, note.y);
    expect(detached.frameParentId ?? null).toBeNull();
    await expect(horizontal(reader)).toHaveValue(String(Math.round(detached.x * 10) / 10));

    await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
    await canvas.press('Control+z');
    await expect.poll(async () => (await scene(reader, board)).objects.get(note.id)).toEqual(carried);
    await expect(horizontal(reader)).toHaveValue(String(Math.round(carried.x * 10) / 10));

    const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(async () => (await scene(reader, board)).objects.get(note.id)).toEqual(detached);
    await expect(horizontal(reader)).toHaveValue(String(Math.round(detached.x * 10) / 10));

    await undoReady(page);
    await canvas.press('Control+z');
    await expect.poll(async () => (await scene(reader, board)).objects.get(note.id)).toEqual(carried);
    await drag(page, canvas, centre(carried), centre(note), 'Control');
    const keptParent = await expectPosition(reader, board, note.id, note.x, note.y);
    expect(keptParent.frameParentId).toBe(frame.id);
    await expect(horizontal(reader)).toHaveValue(String(Math.round(keptParent.x * 10) / 10));
  } finally { await readerContext.close(); }
});

test('a rectangle dropped into equal-area frames chooses the first in durable scene order again after reload', async ({ page }) => {
  await registerByApi(page, 'Anne Zones superposés');
  const left = object('frame', 'Zone gauche', 300, 85, 270, 250);
  const right = object('frame', 'Zone droit', 395, 100, 250, 270);
  const rectangle = object('rect', 'Rectangle à ranger', 72, 160, 90, 62, { shape: 'rectangle' });
  const board = await importBoard(page, [rectangle, right, left]);
  let canvas = await openBoard(page, board);
  const before = await scene(page, board);
  expect([...before.objects.keys()].filter(id => id === right.id || id === left.id)).toEqual([right.id, left.id]);

  const overlap = { ...rectangle, x: 420, y: 170 };
  await drag(page, canvas, centre(rectangle), centre(overlap));
  const firstDrop = await expectPosition(page, board, rectangle.id, overlap.x, overlap.y);
  expect(firstDrop.frameParentId).toBe(right.id);
  await drag(page, canvas, centre(firstDrop), centre(rectangle));
  const detached = await expectPosition(page, board, rectangle.id, rectangle.x, rectangle.y);
  expect(detached.frameParentId ?? null).toBeNull();

  canvas = await openBoard(page, board);
  await drag(page, canvas, centre(detached), centre(overlap));
  const secondDrop = await expectPosition(page, board, rectangle.id, firstDrop.x, firstDrop.y);
  expect(secondDrop.frameParentId).toBe(firstDrop.frameParentId);
});

test('a sticky stays free over a locked frame and joins the innermost fully containing frame', async ({ page }) => {
  await registerByApi(page, 'Anne Zones imbriquées');
  const outer = object('frame', 'Zone extérieur', 300, 80, 360, 270);
  const inner = object('frame', 'Zone intérieur', 415, 150, 155, 140, { frameParentId: outer.id });
  const locked = object('frame', 'Zone verrouillée', -150, 95, 190, 195, { locked: true });
  const note = object('sticky', 'Post-it de passage', 72, 160, 90, 62);
  const board = await importBoard(page, [note, inner, outer, locked]);
  const canvas = await openBoard(page, board);
  const before = await scene(page, board);
  expect(before.objects.get(locked.id).locked).toBe(true);
  expect(before.objects.get(inner.id).frameParentId).toBe(outer.id);

  const overLocked = { ...note, x: -88, y: 170 };
  await drag(page, canvas, centre(note), centre(overLocked));
  const free = await expectPosition(page, board, note.id, overLocked.x, overLocked.y);
  expect(free.frameParentId ?? null).toBeNull();
  expect((await scene(page, board)).objects.get(locked.id)).toEqual(before.objects.get(locked.id));

  const nested = { ...note, x: 445, y: 177 };
  await drag(page, canvas, centre(free), centre(nested));
  const attached = await expectPosition(page, board, note.id, nested.x, nested.y);
  expect(attached.frameParentId).toBe(inner.id);
});

test('cancelled motion restores the visible note and a partial inner drop joins the outer frame', async ({ page }) => {
  await registerByApi(page, 'Anne Dépôt interrompu');
  const outer = object('frame', 'Zone extérieur', 300, 80, 360, 270);
  const inner = object('frame', 'Zone intérieur', 415, 150, 155, 140, { frameParentId: outer.id });
  const note = object('sticky', 'P', 440, 175, 90, 62, { frameParentId: inner.id, fill: '#bde9e1', fontSize: 12 });
  const destination = { ...note, x: 525, y: 181 };
  const board = await importBoard(page, [note, inner, outer]);
  const sent = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/boards/' + board + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type === 'op-batch') sent.push(message);
    });
  });
  const canvas = await openBoard(page, board);
  const initial = await scene(page, board);
  expect(initial.objects.get(note.id).frameParentId).toBe(inner.id);

  const samples = [{ x: note.x + 17, y: note.y + 14 }, { x: destination.x + 17, y: destination.y + 14 }];
  const pixelColors = () => canvas.evaluate((surface, { points, view }) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const context = surface.getContext('2d');
    return points.map(({ x, y }) => {
      const px = Math.floor((surface.clientWidth / 2 + x - view.x) * ratio);
      const py = Math.floor((surface.clientHeight / 2 + y - view.y) * ratio);
      return Array.from(context.getImageData(px, py, 1, 1).data);
    });
  }, { points: samples, view: startView });
  const noteColor = [189, 233, 225, 255];
  await expect.poll(async () => (await pixelColors())[0]).toEqual(noteColor);
  expect((await pixelColors())[1]).not.toEqual(noteColor);

  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const screen = ({ x, y }) => ({ x: box.x + box.width / 2 + x - startView.x, y: box.y + box.height / 2 + y - startView.y });
  const start = screen(centre(note));
  const end = screen(centre(destination));
  await canvas.evaluate(surface => {
    surface.addEventListener('pointerdown', event => { surface.dataset.dropTestPointer = String(event.pointerId); }, { once: true });
  });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  try {
    await page.mouse.move(end.x, end.y, { steps: 6 });
    // La note prise par la zone extérieure passe du vert d’eau au bleu : le bleu y domine alors nettement le rouge et le vert.
    await expect.poll(async () => {
      const [red, green, blue, alpha] = (await pixelColors())[1];
      return blue - red > 50 && blue - green > 30 && alpha === 255;
    }).toBe(true);
    expect((await pixelColors())[0]).not.toEqual(noteColor);
    expect(await scene(page, board)).toEqual(initial);
    await canvas.evaluate(surface => {
      const pointerId = Number(surface.dataset.dropTestPointer);
      if (!Number.isInteger(pointerId)) throw new Error('Le pointeur du geste est introuvable.');
      surface.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId, pointerType: 'mouse' }));
    });
  } finally { await page.mouse.up(); }

  await expect.poll(async () => (await pixelColors())[0]).toEqual(noteColor);
  expect((await pixelColors())[1]).not.toEqual(noteColor);
  expect(await scene(page, board)).toEqual(initial);
  expect(sent).toHaveLength(0);

  await drag(page, canvas, centre(note), centre(destination));
  const moved = await expectPosition(page, board, note.id, destination.x, destination.y);
  expect(moved.x).toBeLessThan(inner.x + inner.w);
  expect(moved.x + moved.w).toBeGreaterThan(inner.x + inner.w);
  expect(moved.x + moved.w).toBeLessThanOrEqual(outer.x + outer.w);
  expect(moved.frameParentId).toBe(outer.id);
  expect((await scene(page, board)).revision).toBe(initial.revision + 1);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ type: 'op', op: { objectId: note.id, patch: { x: moved.x, y: moved.y, frameParentId: outer.id } } });
});

test('undo of a frame drop remains available after another editor unlocks the note', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const peer = await editorContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Historique'), registerByApi(peer, 'Lou Verrouillage')]);
    const frame = object('frame', 'Zone de tri', 300, 80, 360, 270);
    const note = object('sticky', 'Post-it à ranger', 72, 160, 112, 80);
    const board = await importBoard(page, [note, frame]);
    await grantByApi(page, board, email, 'editor');
    const messages = [];
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== '/api/boards/' + board + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'error') messages.push(message);
      });
    });

    const canvas = await openBoard(page, board);
    const initial = await scene(page, board);
    const destination = { ...note, x: 395, y: 170 };
    await drag(page, canvas, centre(note), centre(destination));
    const attached = await expectPosition(page, board, note.id, destination.x, destination.y);
    expect(attached.frameParentId).toBe(frame.id);

    await peer.goto('/?board=' + board + '#object=' + note.id);
    await expect(peer.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(peer, 'Étiquettes, liens et actions');
    const lock = peer.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await expect(lock).not.toBeChecked();
    await lock.click();
    await expect.poll(async () => (await scene(peer, board)).objects.get(note.id).locked).toBe(true);
    const locked = await scene(peer, board);
    expect(locked.revision).toBe(initial.revision + 2);

    const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
    await undo.click();
    await expect.poll(() => messages.map(message => message.code)).toContain('object_locked');
    expect(await scene(peer, board)).toEqual(locked);
    await expect(undo).toBeEnabled();

    await expect(lock).toBeChecked();
    await lock.click();
    await expect.poll(async () => Boolean((await scene(peer, board)).objects.get(note.id).locked)).toBe(false);
    await undo.click();
    const restored = await expectPosition(peer, board, note.id, note.x, note.y);
    expect(restored.frameParentId ?? null).toBeNull();
    expect((await scene(peer, board)).revision).toBe(initial.revision + 4);
    await expect(undo).toBeDisabled();
  } finally { await editorContext.close(); }
});

test('a group drops into the larger available frame when an overlapping smaller frame is full', async ({ page }) => {
  await registerByApi(page, 'Anne Zones pleins');
  const groupId = randomUUID();
  const note = object('sticky', 'Post-it groupé', 72, 160, 90, 62, { groupId });
  const rectangle = object('rect', 'Rectangle groupé', 183, 197, 100, 58, { shape: 'rectangle', groupId });
  const full = object('frame', 'Petite zone plein', 345, -1200, 280, 1560);
  const roomy = object('frame', 'Grande zone disponible', 295, -1300, 445, 1770);
  const witness = object('sticky', 'Post-it indépendant', 695, 325, 82, 50);
  const occupants = Array.from({ length: 599 }, (_, index) => object('sticky', 'Occupant',
    355 + index % 11 * 24, -1105 + Math.floor(index / 11) * 20, 17, 14, { frameParentId: full.id }));
  const board = await importBoard(page, [note, rectangle, witness, full, roomy, ...occupants]);
  let batchError;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/boards/' + board + '/live') return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'batch-error') batchError = message.code;
    });
  });
  const canvas = await openBoard(page, board);
  const before = await scene(page, board);
  expect([...before.objects.values()].filter(item => item.frameParentId === full.id)).toHaveLength(599);
  expect([...before.objects.values()].filter(item => item.frameParentId === roomy.id)).toHaveLength(0);

  const dx = 300;
  for (const item of [note, rectangle]) {
    expect(item.x + dx).toBeGreaterThan(full.x);
    expect(item.x + dx + item.w).toBeLessThan(full.x + full.w);
    expect(item.y).toBeGreaterThan(full.y);
    expect(item.y + item.h).toBeLessThan(full.y + full.h);
  }
  await drag(page, canvas, centre(note), centre({ ...note, x: note.x + dx }));
  await expect.poll(async () => {
    const { revision, objects } = await scene(page, board);
    return { revision, parents: [objects.get(note.id).frameParentId ?? null, objects.get(rectangle.id).frameParentId ?? null], batchError };
  }).toEqual({ revision: before.revision + 2, parents: [roomy.id, roomy.id], batchError: undefined });

  const moved = await expectTranslation(page, board, [note, rectangle], dx, 0);
  expect(moved.map(item => item.groupId)).toEqual([groupId, groupId]);
  const after = await scene(page, board);
  for (const item of [witness, full, roomy, ...occupants]) expect(after.objects.get(item.id)).toEqual(before.objects.get(item.id));
});

test('a partially confirmed frame drop replays the whole lot once and adds a single undo', async ({ page }) => {
  await registerByApi(page, 'Anne Rejeu du groupe');
  const frame = object('frame', 'Zone de tri', 320, 80, 360, 270);
  const groupId = randomUUID();
  const note = object('sticky', 'Post-it groupé', 72, 160, 90, 62, { groupId });
  const rectangle = object('rect', 'Rectangle groupé', 183, 197, 100, 58, { shape: 'rectangle', groupId });
  const board = await importBoard(page, [note, rectangle, frame]);
  const members = [note, rectangle];
  const before = await scene(page, board);
  const sends = [];
  const snapshots = [];
  const replayAcks = [];
  let sockets = 0;
  let disconnect;
  let partial;
  let releaseLastAck;

  await page.routeWebSocket(url => url.pathname === `/api/boards/${board}/live`, route => {
    const server = route.connectToServer();
    const connection = ++sockets;
    route.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op-batch-frame-drop') sends.push({ connection, message });
      server.send(wire);
    });
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const firstBatch = sends[0]?.message;
      if (message.type === 'snapshot') snapshots.push({ connection, scope: message.draftScope });
      if (firstBatch && connection === 1 && message.type === 'ops'
        && message.operations.some(({ op }) => op.id === firstBatch.operations[0].id)) {
        const [first] = message.operations;
        route.send(JSON.stringify({ ...message, operations: [first] }));
        partial = message.operations.map(({ op, revision }) => ({ id: op.id, revision }));
        disconnect = () => route.close({ code: 1012, reason: 'Reconnect test' });
        return;
      }
      if (firstBatch && connection === 2 && message.type === 'ack'
        && firstBatch.operations.some(({ id }) => id === message.opId)) {
        replayAcks.push({ id: message.opId, revision: message.revision });
        if (message.opId === firstBatch.operations.at(-1).id) {
          releaseLastAck = () => route.send(wire);
          return;
        }
      }
      route.send(wire);
    });
  });

  const canvas = await openBoard(page, board);
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  await expect(undo).toBeDisabled();
  const start = centre(note);
  await drag(page, canvas, start, { x: start.x + 260, y: start.y });
  await expect.poll(() => partial?.length).toBe(2);
  const original = sends[0].message;
  const ids = original.operations.map(({ id }) => id);
  expect(partial).toEqual(ids.map((id, index) => ({ id, revision: before.revision + index + 1 })));
  const attached = await expectTranslation(page, board, members, 260, 0);
  expect(attached.map(item => item.frameParentId)).toEqual([frame.id, frame.id]);
  expect((await scene(page, board)).revision).toBe(before.revision + 2);
  await expect(undo).toBeDisabled();
  await disconnect();

  await expect.poll(() => sends.length).toBe(2);
  expect(sends.map(({ connection }) => connection)).toEqual([1, 2]);
  // Le renvoi ajoute seulement ce que son auteur voyait.
  const { seen, ...replayed } = sends[1].message;
  expect(seen.writes.length).toBeGreaterThan(0);
  expect(seen.writes.every(([id]) => original.operations.some(operation => operation.id === id))).toBe(true);
  expect(replayed).toEqual(original);
  expect(snapshots.slice(0, 2)).toEqual([1, 2].map(connection => ({ connection, scope: original.draftScope })));
  expect(typeof original.draftScope).toBe('string');
  await expect.poll(() => replayAcks.length).toBe(2);
  expect(replayAcks).toEqual(partial);
  await expect(undo).toBeDisabled();
  expect((await scene(page, board)).revision).toBe(before.revision + 2);

  releaseLastAck();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(async () => {
    const { objects, revision } = await scene(page, board);
    return { members: members.map(({ id }) => objects.get(id)), revision };
  }).toEqual({ members: members.map(({ id }) => ({ ...before.objects.get(id), frameParentId: null })), revision: before.revision + 4 });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  expect(sends).toHaveLength(3);
  expect(sends[2].connection).toBe(2);
  expect(sends[2].message.operations).toHaveLength(2);
  expect(sends[2].message.operations.every(({ id }) => !ids.includes(id))).toBe(true);
});

test('Ctrl on pointerdown drags only the unselected target and does not attach it or carry old selections', async ({ page }) => {
  await registerByApi(page, 'Placement libre');
  const first = object('sticky', 'Rester ici', 100, 105, 120, 80);
  const second = object('sticky', 'Emporter', 100, 260, 120, 80);
  const frame = object('frame', 'Repère', 350, 190, 300, 225);
  const id = await importBoard(page, [first, second, frame]);
  const canvas = await openBoard(page, id);
  await openBoardSearch(page);
  const before = await scene(page, id);
  await drag(page, canvas, centre(first), centre(first));
  await showObjectProperties(page, 'Disposition et position');
  await expect(horizontal(page)).toHaveValue(String(first.x));
  await page.keyboard.down('Control');
  try {
    await drag(page, canvas, centre(second), centre(frame));
  } finally { await page.keyboard.up('Control'); }
  const moved = await expectPosition(page, id, second.id, centre(frame).x - second.w / 2, centre(frame).y - second.h / 2);
  expect(moved.frameParentId ?? null).toBeNull();
  const after = await scene(page, id);
  expect(after.objects.get(first.id)).toEqual(before.objects.get(first.id));
  expect(after.revision).toBe(before.revision + 1);
  await showObjectProperties(page, 'Disposition et position');
  await expect(horizontal(page)).toHaveValue(String(moved.x));
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expectPosition(page, id, second.id, second.x, second.y);
});

test('Ctrl drag refuses a note grouped remotely while the pointer is held', async ({ browser, baseURL, page }) => {
  const other = await browser.newContext({ baseURL });
  try {
    const peer = await other.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Déplacement'), registerByApi(peer, 'Lou Assemblage')]);
    const note = object('sticky', 'Déplacer', 100, 160, 112, 80);
    const second = object('sticky', 'Associer', 340, 140, 112, 80);
    const id = await importBoard(page, [note, second]);
    await grantByApi(page, id, email, 'editor');
    const remoteGroup = new Set();
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== '/api/boards/' + id + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(String(payload));
        const operations = frame.type === 'op' ? [frame.op] : frame.type === 'ops' ? frame.operations.map(entry => entry.op) : [];
        for (const op of operations) if (op.patch?.groupId) remoteGroup.add(op.objectId);
      });
    });
    const [canvas, peerCanvas] = await Promise.all([openBoard(page, id), openBoard(peer, id)]);
    const before = await scene(page, id);
    const box = await canvas.boundingBox();
    const x = box.x + box.width / 2 + centre(note).x - startView.x;
    const y = box.y + box.height / 2 + centre(note).y - startView.y;
    await page.mouse.move(x, y);
    await page.keyboard.down('Control');
    await page.mouse.down();
    try {
      await page.mouse.move(x + 95, y + 100, { steps: 4 });
      await peerCanvas.press('Control+a');
      await peerCanvas.press('Control+g');
      await expect.poll(() => remoteGroup.size).toBe(2);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    } finally {
      await page.mouse.up();
      await page.keyboard.up('Control');
    }
    await expect(page.getByText('Ce déplacement ne peut plus être confirmé dans le contexte actuel.', { exact: true })).toBeVisible();
    const after = await scene(page, id);
    expect(after.revision).toBe(before.revision + 2);
    expect(after.objects.get(note.id)).toMatchObject({ x: note.x, y: note.y, groupId: after.objects.get(second.id).groupId });
  } finally { await other.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { armTool, chooseLockTypes, expectBoardFocused, grantByApi, openFacilitation, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const palette = page => page.getByRole('group', { name: 'Prolonger la liaison', exact: true });
const source = fields => ({ id: randomUUID(), x: -220, y: -50, w: 140, h: 100, type: 'rect', shape: 'rectangle',
  text: 'Départ', fill: '#eaddca', stroke: '#564824', strokeWidth: 3, fontWeight: 'bold', ...fields });

async function seed(page, ...objects) {
  await registerByApi(page, 'Anne Atelier');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Prolongements', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = '/api/boards/' + board.id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  return { id: board.id, snapshot };
}

async function open(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const canvas = page.getByTestId('board-canvas');
  const views = [];
  const bounds = [];
  const pairs = [];
  page.on('websocket', socket => {
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') views.push(frame.view);
      if (frame.type === 'op-batch-connected-shape') pairs.push(frame.connectedShape);
    });
    socket.on('framereceived', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'board-canvas-bounds') bounds.push(frame.canvasBounds.version);
    });
  });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  await canvas.focus();
  async function drag(x = 160, y = 0, fromX = -150) {
    const area = await canvas.boundingBox();
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    await page.mouse.move(cx + fromX, cy);
    await page.mouse.down();
    await page.mouse.move(cx + x, cy + y, { steps: 4 });
    await page.mouse.up();
  }
  return { canvas, drag, pairs, bounds, view: () => views.at(-1) };
}

test('le clic sur un point part du bon côté d’une forme tournée, sans menu', async ({ page }) => {
  const from = source({ rotation: 180 });
  const { id, snapshot } = await seed(page, from, source({ x: 230, y: -52, text: 'Voisine' }));
  const { canvas } = await open(page, id);
  const area = await canvas.boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  const middle = [from.x + from.w / 2, from.y + from.h / 2];
  const reach = from.h / 2 + 12;
  await page.mouse.click(...at(...middle));
  // Retournée, son bas est en haut : la suite se pose au-dessus.
  await page.mouse.click(...at(middle[0], middle[1] - reach));
  await expect.poll(async () => (await snapshot()).objects.length).toBe(4);
  expect((await snapshot()).objects.find(object => object.type === 'rect' && !object.text)).toMatchObject({ x: from.x, y: from.y - from.h - 135, rotation: 180 });
  await expect(palette(page)).toHaveCount(0);
});

test('un clic sur un point de liaison crée la suite de ce côté, à côté de ce qui y est déjà', async ({ page }) => {
  const from = source();
  const { id, snapshot } = await seed(page, from, source({ x: -220, y: 110, text: 'Dessous' }));
  const { canvas } = await open(page, id);
  const area = await canvas.boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  await page.mouse.click(...at(-150, 0));
  // L’autre forme occupe le bas : la suite se range à côté, sans la pousser ni la couvrir.
  await page.mouse.click(...at(-150, 64));
  await expect.poll(async () => (await snapshot()).objects.length).toBe(4);
  await expect(palette(page)).toHaveCount(0);
  const { objects } = await snapshot();
  const line = objects.find(({ type }) => type === 'connector');
  const next = objects.find(object => object.id === line.toId);
  expect(line.fromId).toBe(from.id);
  expect(next).toMatchObject({ y: from.y + from.h + 135, w: from.w, h: from.h, type: 'rect', text: '' });
  const under = objects.find(({ text }) => text === 'Dessous');
  expect(next.x >= under.x + under.w || next.x + next.w <= under.x).toBe(true);
  expect(objects.find(({ text }) => text === 'Dessous')).toMatchObject({ x: -220, y: 110 });
});

test('la palette reste disponible après un déplacement confirmé après affichage', async ({ page }) => {
  const note = source({ type: 'sticky' });
  const { id, snapshot } = await seed(page, note);
  let confirm;
  await page.routeWebSocket(url => url.pathname === '/api/boards/' + id + '/live', client => {
    const server = client.connectToServer();
    server.onMessage(wire => {
      const frame = JSON.parse(String(wire));
      if (frame.op?.objectId === note.id && frame.op.patch?.x === note.x + 1) confirm = () => client.send(wire);
      else client.send(wire);
    });
  });
  const { canvas, view } = await open(page, id);
  const area = await canvas.boundingBox();
  await canvas.click({ position: { x: area.width / 2 - 150, y: area.height / 2 } });
  const properties = await showObjectProperties(page, 'Disposition et position');
  const horizontal = properties.getByRole('spinbutton', { name: 'Position horizontale' });
  await expect(horizontal).toHaveValue(String(note.x));
  await canvas.press('ArrowRight');
  await expect(horizontal).toHaveValue(String(note.x + 1));
  await expect(page.locator('#connection-status')).toContainText('Synchronisation');
  await expect.poll(() => Boolean(confirm)).toBe(true);
  confirm();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const viewport = await canvas.boundingBox();
  const camera = view();
  const screen = (x, y) => ({
    x: viewport.x + viewport.width / 2 + (x - camera.x) * camera.zoom,
    y: viewport.y + viewport.height / 2 + (y - camera.y) * camera.zoom,
  });
  const from = screen(note.x + 1 + note.w / 2, note.y + note.h / 2);
  const to = screen(160, 0);
  await page.keyboard.down('c');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('c');
  await expect(palette(page)).toBeVisible();
  expect((await snapshot()).objects).toEqual([{ ...note, x: note.x + 1 }]);
  await button(palette(page), 'Rectangle').click();
  await expect.poll(async () => (await snapshot()).objects.length).toBe(3);
  const [, target, connector] = (await snapshot()).objects;
  expect(connector).toMatchObject({ type: 'connector', fromId: note.id, toId: target.id });
});

test('la palette au clavier isole les commandes et le presse-papiers de la sélection', async ({ page }) => {
  const selected = source({ x: 50, y: -205, text: 'Sélection initiale' });
  const { id, snapshot } = await seed(page, selected, source());
  const before = await snapshot();
  const { canvas, drag } = await open(page, id);
  const area = await canvas.boundingBox();
  await canvas.click({ position: { x: area.width / 2 + 120, y: area.height / 2 - 155 } });
  const properties = await showObjectProperties(page);
  await expect(properties.getByRole('spinbutton', { name: 'Position horizontale' })).toHaveValue('50');
  await canvas.focus();
  await page.keyboard.down('c');
  await drag();
  await page.keyboard.up('c');
  await page.keyboard.press('Tab');
  const first = button(palette(page), 'Même objet');
  await expect(first).toBeFocused();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(first).toBeFocused();
  await expect(properties.getByRole('spinbutton', { name: 'Position horizontale' })).toHaveValue('50');
  const received = await first.evaluate(element => {
    const calls = [];
    for (const type of ['copy', 'cut', 'paste']) {
      const record = () => calls.push(type);
      window.addEventListener(type, record);
      element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      window.removeEventListener(type, record);
    }
    return calls;
  });
  expect(received).toEqual([]);
  await page.keyboard.press('Escape');
  await expectBoardFocused(page);
  expect(await snapshot()).toEqual(before);
});

test('C propose le style du départ, crée une paire annulable et permet d’enchaîner', async ({ page }) => {
  const shape = source();
  const { id, snapshot } = await seed(page, shape);
  const { canvas, drag } = await open(page, id);
  const menu = palette(page);
  const before = await snapshot();
  await page.keyboard.down('c');
  await drag();
  await expect(menu.getByRole('button').first()).toHaveAccessibleName('Même objet');
  await expect(canvas).toBeFocused();
  expect(await snapshot()).toEqual(before);
  await page.screenshot({ path: test.info().outputPath('prolongement.png') });
  await button(menu, 'Même objet').click();
  await expect(canvas).toBeFocused();
  await expect(button(page, 'Formes et connecteurs')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
  const [, target, connector] = (await snapshot()).objects;
  expect(target).toMatchObject({ type: 'rect', text: '', fill: shape.fill, stroke: shape.stroke, strokeWidth: 3,
    w: shape.w, h: shape.h, fontWeight: 'bold' });
  expect(Math.abs(target.x - 160)).toBeLessThanOrEqual(1);
  expect(Math.abs(target.y + target.h / 2)).toBeLessThanOrEqual(1);
  expect(connector).toMatchObject({ type: 'connector', fromId: shape.id, toId: target.id, lineAnchors: 'outline' });
  await drag(90, 165);
  await expect(menu).toBeVisible();
  await page.keyboard.up('c');
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await button(menu, 'Post-it').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 4);
  const [sticky, line] = (await snapshot()).objects.slice(-2);
  expect(sticky).toMatchObject({ type: 'sticky', text: '' });
  expect(line).toMatchObject({ type: 'connector', fromId: shape.id, toId: sticky.id });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot()).objects).toEqual([shape, target, connector]);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 8);
  const [restored, again] = (await snapshot()).objects.slice(-2);
  expect(restored.id).not.toBe(sticky.id);
  expect(restored).toEqual({ ...sticky, id: restored.id });
  expect(again).toEqual({ ...line, id: again.id, toId: restored.id });
});

test('la touche L permet de choisir au clavier, d’abandonner ou de garder la liaison libre', async ({ page }) => {
  const note = source({ type: 'sticky', color: '#b2efe1', shape: 'ellipse', w: 120, h: 120 });
  const { id, snapshot } = await seed(page, note);
  const { canvas, drag } = await open(page, id);
  const before = await snapshot();
  const menu = palette(page);
  await canvas.press('l');
  await drag();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(button(menu, 'Même objet')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(canvas).toBeFocused();
  expect(await snapshot()).toEqual(before);
  await drag();
  await expect(menu).toBeVisible();
  await canvas.click({ position: { x: 100, y: 180 } });
  await expect(menu).toHaveCount(0);
  await expect(button(page, 'Formes et connecteurs')).toHaveAttribute('aria-pressed', 'true');
  expect(await snapshot()).toEqual(before);
  await drag();
  await button(menu, 'Garder libre').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 1);
  const line = (await snapshot()).objects.at(-1);
  expect(line).toMatchObject({ type: 'connector', fromId: note.id });
  expect(line.toId).toBeUndefined();
  await canvas.press('l');
  await drag(100, 150);
  await button(menu, 'Ellipse').press('Enter');
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 3);
  const [ellipse, connected] = (await snapshot()).objects.slice(-2);
  expect(ellipse.type).toBe('ellipse');
  expect(connected).toMatchObject({ type: 'connector', fromId: note.id, toId: ellipse.id });
});

test('la modification du départ et la lecture seule retirent la proposition sans écriture', async ({ page, browser, baseURL }) => {
  const shape = source();
  const { id, snapshot } = await seed(page, shape);
  const peer = await browser.newContext({ baseURL });
  let live;
  try {
    const editor = await peer.newPage();
    const email = await registerByApi(editor, 'Lou Recette');
    await grantByApi(page, id, email, 'editor');
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    live = connectBoard(baseURL, id, session.name + '=' + session.value);
    await live.open;
    const initial = await live.next(frame => frame.type === 'snapshot');
    const { canvas, drag } = await open(editor, id);
    const menu = palette(editor);
    await canvas.press('l');
    await drag();
    await expect(menu).toBeVisible();
    const op = { id: randomUUID(), kind: 'update', objectId: shape.id, patch: { text: 'Modifié' } };
    live.send({ type: 'op', draftScope: initial.draftScope, op });
    await live.next(frame => frame.op?.id === op.id);
    await expect(menu).toHaveCount(0);
    await drag();
    await expect(menu).toBeVisible();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const tools = (version, shapes) => page.request.patch('/api/boards/' + id + '/workshop/tools?shapeTools=1', {
      headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: initial.draftScope, expectedVersion: version, active: true, images: true, drawing: true, shapes },
    });
    expect((await tools(0, false)).status()).toBe(200);
    await expect(menu).toHaveCount(0);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
    expect((await tools(1, true)).status()).toBe(200);
    await expect(button(editor, 'Formes et connecteurs')).toBeEnabled();
    await canvas.press('l');
    await drag();
    await expect(menu).toBeVisible();
    await grantByApi(page, id, email, 'viewer');
    await expect(menu).toHaveCount(0);
    await expect(editor.locator('.board-access-mode')).toHaveText('Lecture seule');
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
    expect((await snapshot()).objects).toEqual([{ ...shape, text: 'Modifié' }]);
  } finally { await live?.close(); await peer.close(); }
});

test('près du bord sur téléphone, les choix restent visibles et tactiles', async ({ browser, browserName, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await mobile.newPage();
    const shape = source({ shape: 'diamond' });
    const { id, snapshot } = await seed(page, shape);
    const { canvas, drag } = await open(page, id);
    const menu = palette(page);
    await canvas.press('l');
    if (browserName === 'chromium') {
      const session = await mobile.newCDPSession(page);
      const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const area = await canvas.boundingBox();
      const cx = area.x + area.width / 2;
      const cy = area.y + area.height / 2;
      await touch('touchStart', { x: cx - 150, y: cy });
      await touch('touchMove', { x: cx + 145, y: cy + 200 });
      await touch('touchEnd');
      await session.detach();
    } else await drag(145, 200);
    await expect(menu.getByRole('button').first()).toHaveAccessibleName('Même objet');
    const box = await menu.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: test.info().outputPath('prolongement-mobile.png') });
    await button(menu, 'Même objet').tap();
    await expect.poll(async () => (await snapshot()).objects.length).toBe(3);
    const [, target, connector] = (await snapshot()).objects;
    expect(target).toMatchObject({ type: 'rect', text: '', shape: 'diamond' });
    expect(connector).toMatchObject({ fromId: shape.id, toId: target.id });
  } finally { await mobile.close(); }
});

test('rétablir deux liaisons en chaîne retrouve la nouvelle cible confirmée', async ({ page }) => {
  const first = source();
  const { id, snapshot } = await seed(page, first);
  const { canvas, drag, pairs } = await open(page, id);
  const before = await snapshot();
  let revision = before.revision;
  async function confirmed() {
    revision += 2;
    await expect.poll(async () => (await snapshot()).revision).toBe(revision);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    return (await snapshot()).objects;
  }
  await canvas.press('l');
  await drag(45);
  await button(palette(page), 'Rectangle').click();
  const [, middle] = await confirmed();
  await armTool(page, 'l');
  await drag(245, 0, 45);
  await button(palette(page), 'Post-it').click();
  const [, , , last] = await confirmed();
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  let previous = middle;
  for (let cycle = 0; cycle < 2; cycle++) {
    await undo.click();
    await confirmed();
    await undo.click();
    expect(await confirmed()).toEqual([first]);
    await redo.click();
    const [, restored, link] = await confirmed();
    expect(restored.id).not.toBe(previous.id);
    expect(link).toMatchObject({ type: 'connector', fromId: first.id, toId: restored.id });
    const observed = revision;
    await redo.click();
    const [, , , target, outgoing] = await confirmed();
    expect(pairs.at(-1)).toMatchObject({ sourceId: restored.id, sourceRevision: observed });
    expect(target).toEqual({ ...last, id: target.id });
    expect(outgoing).toMatchObject({ type: 'connector', fromId: restored.id, toId: target.id });
    previous = restored;
  }
});

async function undoLockAndPair(page) {
  const note = source({ type: 'sticky' });
  const paragraph = { id: randomUUID(), type: 'text', text: 'Consigne', x: -180, y: 170, w: 200, h: 80 };
  const { id, snapshot } = await seed(page, note, paragraph);
  const { canvas, drag } = await open(page, id);
  const path = '/api/boards/' + id;
  const commands = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === path + '/object-lock') commands.push(request.postDataJSON());
  });
  const start = (await snapshot()).revision;
  const read = async delta => {
    await expect.poll(async () => (await snapshot()).revision).toBe(start + delta);
    return (await snapshot()).objects;
  };
  await canvas.press('l');
  await drag();
  await button(palette(page), 'Rectangle').click();
  const [, , target, connector] = await read(2);
  expect(connector).toMatchObject({ type: 'connector', fromId: note.id, toId: target.id });
  await openFacilitation(page, 'Verrouiller des objets');
  await chooseLockTypes(page.getByRole('dialog', { name: 'Verrouiller des objets', exact: true }), ['Textes', 'Formes']);
  await button(page, 'Verrouiller 2 objets').click();
  expect(await read(4)).toEqual([note, { ...paragraph, locked: true }, { ...target, locked: true }, connector]);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await undo.click();
  await read(6);
  await undo.click();
  expect(await read(8)).toEqual([note, { ...paragraph, locked: false }]);
  return { path, read, undo, redo, commands, note, paragraph, target, connector, start };
}

test('le rétablissement du verrou d’atelier suit la cible recréée de la liaison', async ({ page }) => {
  const { read, undo, redo, commands, note, paragraph, target, connector } = await undoLockAndPair(page);
  let previous = target;
  for (const offset of [0, 8]) {
    await redo.click();
    const [, , current, line] = await read(10 + offset);
    expect(current.id).not.toBe(previous.id);
    expect(current).toEqual({ ...target, id: current.id });
    expect(line).toEqual({ ...connector, id: line.id, toId: current.id });
    await redo.click();
    expect(await read(12 + offset)).toEqual([note, { ...paragraph, locked: true }, { ...current, locked: true }, line]);
    expect(commands.at(-1).items.map(item => item.objectId).sort()).toEqual([paragraph.id, current.id].sort());
    await undo.click();
    expect(await read(14 + offset)).toEqual([note, { ...paragraph, locked: false }, { ...current, locked: false }, line]);
    await undo.click();
    expect(await read(16 + offset)).toEqual([note, { ...paragraph, locked: false }]);
    previous = current;
  }
});

test('la cible recréée ne masque pas un changement distant du verrou du paragraphe', async ({ page, context, baseURL }) => {
  const { path, read, redo, commands, paragraph, start } = await undoLockAndPair(page);
  const session = (await context.cookies(baseURL)).find(item => item.name === 'canevif_session');
  const peer = connectBoard(baseURL, path.split('/').at(-1), session.name + '=' + session.value);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    for (const locked of [true, false]) {
      const op = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { locked } };
      peer.send({ type: 'op', draftScope, op });
      await peer.next(message => message.op?.id === op.id);
    }
    await redo.click();
    const before = await read(12);
    await redo.click();
    await expect(page.getByText('Un objet ou son verrou a changé. Relisez la sélection.', { exact: true })).toBeVisible();
    expect(commands.at(-1).items.map(item => item.objectId).sort()).toEqual([paragraph.id, before[2].id].sort());
    expect(commands.at(-1).observedRevision).toBe(start + 6);
    expect(await read(12)).toEqual(before);
  } finally { await peer.close(); }
});

async function resizeCanvas(page, id, expectedVersion, bounds) {
  const path = '/api/boards/' + id;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const bound = await page.request.patch(path + '/appearance/canvas-bounds', {
    headers: { 'X-Canevif-Account': user.id },
    data: { expectedVersion, bounds, draftScope },
  });
  expect(bound.status()).toBe(200);
}

test('la réduction du canevas bloque le rétablissement sans perdre la commande', async ({ page }) => {
  const { id, snapshot } = await seed(page, source());
  const { canvas, drag, pairs, bounds } = await open(page, id);
  const before = await snapshot();
  await canvas.press('l');
  await drag(390, 40);
  await button(palette(page), 'Post-it').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 4);
  await resizeCanvas(page, id, 0, { width: 900, height: 600 });
  await expect.poll(() => bounds.at(-1)).toBe(1);
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await redo.click();
  await expect(page.getByText('Agrandissez le canevas pour rétablir cet objet relié.')).toBeVisible();
  expect(pairs).toHaveLength(1);
  expect((await snapshot()).objects).toEqual(before.objects);
  await resizeCanvas(page, id, 1, null);
  await expect.poll(() => bounds.at(-1)).toBe(2);
  await redo.click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 6);
  expect(pairs).toHaveLength(2);
});

test('une réduction du canevas en transit laisse réessayer la commande refusée', async ({ page }) => {
  const { id, snapshot } = await seed(page, source());
  const attempts = [];
  let release;
  await page.routeWebSocket(url => url.pathname === '/api/boards/' + id + '/live', client => {
    const server = client.connectToServer();
    client.onMessage(wire => {
      const command = JSON.parse(String(wire));
      if (command.type === 'op-batch-connected-shape') {
        attempts.push(command);
        if (attempts.length === 2) {
          release = () => server.send(wire);
          return;
        }
      }
      server.send(wire);
    });
  });
  const { canvas, drag, bounds } = await open(page, id);
  const before = await snapshot();
  await canvas.press('l');
  await drag(390, 40);
  await button(palette(page), 'Post-it').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 4);
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await redo.click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await resizeCanvas(page, id, 0, { width: 900, height: 600 });
  await expect.poll(() => bounds.at(-1)).toBe(1);
  release();
  await expect(page.getByText('L’objet relié doit tenir en entier dans le canevas.')).toBeVisible();
  expect(await snapshot()).toEqual({ revision: before.revision + 4, objects: before.objects });
  await resizeCanvas(page, id, 1, null);
  await expect.poll(() => bounds.at(-1)).toBe(2);
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 6);
  expect(attempts).toHaveLength(3);
  expect(attempts[2].id).not.toBe(attempts[1].id);
  expect(attempts[2].connectedShape).toEqual(attempts[1].connectedShape);
  const [start, target, connector] = (await snapshot()).objects;
  expect(connector).toMatchObject({ type: 'connector', fromId: start.id, toId: target.id });
});

test('sur canevas borné, la cible doit tenir en entier et la liaison libre reste disponible', async ({ page }) => {
  const { id, snapshot } = await seed(page, source());
  await resizeCanvas(page, id, 0, { width: 900, height: 600 });
  const before = await snapshot();
  const { canvas, drag } = await open(page, id);
  await canvas.press('l');
  await drag(390, 40);
  await button(palette(page), 'Post-it').click();
  await expect(page.getByText('Relâchez la liaison plus loin du bord pour placer cet objet dans le tableau.')).toBeVisible();
  expect(await snapshot()).toEqual(before);
  await drag(390, 40);
  await button(palette(page), 'Garder libre').click();
  await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 1);
});

for (const locked of [true, false]) test('le lâcher reste libre ' + (locked ? 'avec une source verrouillée' : 'sur un ancien serveur'), async ({ page }) => {
  const shape = source({ locked });
  const { id, snapshot } = await seed(page, shape);
  if (!locked) await page.routeWebSocket(url => url.pathname === '/api/boards/' + id + '/live', downstream => {
    const upstream = downstream.connectToServer();
    upstream.onMessage(wire => {
      const frame = JSON.parse(String(wire));
      if (frame.type === 'snapshot') delete frame.connectorDropActions;
      downstream.send(JSON.stringify(frame));
    });
  });
  const { canvas, drag } = await open(page, id);
  await canvas.press('l');
  await drag();
  await expect.poll(async () => (await snapshot()).objects.length).toBe(2);
  await expect(palette(page)).toHaveCount(0);
  const line = (await snapshot()).objects.at(-1);
  expect(line).toMatchObject({ type: 'connector', fromId: shape.id });
  expect(line.toId).toBeUndefined();
});

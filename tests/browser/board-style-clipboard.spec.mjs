import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const copiedStyle = { textColor: '#492177', fontSize: 29, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'right', opacity: 0.46,
  fill: '#b565ce', stroke: '#613883', strokeWidth: 4 };
const originalStyle = { textColor: '#40342a', fontSize: 18, fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', opacity: 0.9,
  fill: '#eab068', stroke: '#6d4b24', strokeWidth: 1 };
const shape = (type, shape, x, y, text, formatting) => ({ id: randomUUID(), type, shape, x, y, w: 125, h: 89, text, ...formatting });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const canvas = page => page.getByTestId('board-canvas');

async function open(page, boardId) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function selectShape(page, shape, modifiers = []) {
  const { width, height } = await canvas(page).boundingBox();
  await canvas(page).click({ modifiers, position: { x: width / 2 + shape.x + shape.w / 2, y: height / 2 + shape.y + shape.h / 2 } });
}

async function rightConnection(page, object) {
  const { width, height } = await canvas(page).boundingBox();
  await canvas(page).click({ button: 'right', position: { x: width / 2 + object.x + object.w / 2, y: height / 2 + object.y + object.h / 2 } });
  return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
}

function observe(page, path, flag, type) {
  const packets = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${path}/live`) return;
    socket.on(flag, ({ payload }) => {
      const packet = JSON.parse(payload.toString());
      if (type(packet.type)) packets.push(packet);
    });
  });
  return packets;
}

async function liveFormat(panel, formatting) {
  const appearance = panel.locator('details:not([open]) > summary').filter({ hasText: 'Apparence et format du texte' });
  if (await appearance.isVisible()) await appearance.click();
  await expect(panel.getByLabel('Remplissage', { exact: true })).toHaveValue(formatting.fill);
  await expect(panel.getByLabel('Contour', { exact: true })).toHaveValue(formatting.stroke);
  await expect(panel.getByLabel('Couleur du texte', { exact: true })).toHaveValue(formatting.textColor);
  await expect(panel.getByRole('combobox', { name: 'Alignement', exact: true })).toHaveValue(formatting.textAlign);
  await expect(button(panel, 'Gras')).toHaveAttribute('aria-pressed', String(formatting.fontWeight === 'bold'));
}

test('style copied from Properties and applied by shortcut uses one live batch through undo and redo', async ({ page: editor, browser, baseURL }) => {
  test.setTimeout(85_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(editor, 'Ari Édition style'), registerByApi(reader, 'Mina Lecture style')]);
    const source = shape('ellipse', 'ellipse', -250, -145, 'Échantillon source', copiedStyle);
    const rectangle = { ...shape('rect', 'diamond', -80, 28, 'Cible losange', originalStyle),
      linkUrl: 'https://example.test/document', rotation: 17, layer: 2 };
    const ellipse = shape('ellipse', 'ellipse', 114, 35, 'Cible ellipse', originalStyle);
    const seeded = [source, rectangle, ellipse];
    const imported = await editor.request.post('/api/boards/import', { data: { name: 'Transfert visuel', objects: seeded } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await editor.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(editor, board.id, readerEmail, 'viewer');
    const read = async () => {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await read();
    const edits = observe(editor, path, 'framesent', type => type === 'op' || type === 'op-batch');
    const commits = observe(reader, path, 'framereceived', type => type === 'op' || type === 'ops');
    await Promise.all([open(editor, board.id), open(reader, board.id)]);
    await selectShape(reader, rectangle);
    const readerPanel = properties(reader);
    await expect(readerPanel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(rectangle.text);
    await liveFormat(readerPanel, originalStyle);
    await expect(button(readerPanel, 'Copier le style')).toHaveCount(0);
    await expect(button(readerPanel, 'Appliquer le style')).toHaveCount(0);
    await expect(readerPanel.getByLabel('Remplissage', { exact: true })).toBeDisabled();

    await selectShape(editor, source);
    const panel = properties(editor);
    await expect(panel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(source.text);
    await panel.locator('summary').filter({ hasText: 'Apparence et format du texte' }).click();
    await button(panel, 'Copier le style').click();
    await expect(editor.getByText('Style copié.', { exact: true })).toBeVisible();
    expect(await read()).toEqual(before);
    expect(edits).toHaveLength(0);

    await selectShape(editor, rectangle);
    const field = panel.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(field).toHaveValue(rectangle.text);
    await field.press('ControlOrMeta+Alt+v');
    await expect(field).toHaveValue(rectangle.text);
    await expect(field).toBeFocused();
    expect(await read()).toEqual(before);
    expect(edits).toHaveLength(0);

    await selectShape(editor, ellipse, ['Shift']);
    await expect(panel.getByText('2 objets', { exact: true })).toBeVisible();
    await expect(button(panel, 'Appliquer le style')).toBeEnabled();
    await button(editor, 'Palette de commandes (Ctrl+K)').click();
    const palette = editor.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Appliquer le style');
    await expect(button(palette, 'Appliquer le style')).toBeVisible();
    await button(palette, 'Fermer').click();
    await canvas(editor).press('ControlOrMeta+Alt+v');

    const staged = before.objects.map(object => object.id === source.id ? object : { ...object, ...copiedStyle });
    async function expectBatch(index, expectedObjects, expectedPatch) {
      const revision = before.revision + (index + 1) * 2;
      await expect.poll(read).toEqual({ revision, objects: expectedObjects });
      await expect.poll(() => commits.length).toBe(index + 1);
      await expect.poll(() => edits.length).toBe(index + 1);
      const envelope = edits[index];
      expect(envelope.type).toBe('op-batch');
      expect(envelope.draftScope).toBeTruthy();
      expect(envelope.operations).toHaveLength(2);
      expect(new Set(envelope.operations.map(op => op.objectId))).toEqual(new Set([rectangle.id, ellipse.id]));
      for (const op of envelope.operations) {
        expect(op.kind).toBe('update');
        expect(op.patch).toEqual(expectedPatch);
      }
      expect(commits[index].type).toBe('ops');
      expect(commits[index].operations.map(entry => entry.op)).toEqual(envelope.operations);
      expect(commits[index].operations.map(entry => entry.revision)).toEqual([revision - 1, revision]);
    }
    await expectBatch(0, staged, copiedStyle);
    await liveFormat(readerPanel, copiedStyle);
    await expect(readerPanel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(rectangle.text);

    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expectBatch(1, before.objects, originalStyle);
    await liveFormat(readerPanel, originalStyle);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expectBatch(2, staged, copiedStyle);
    await liveFormat(readerPanel, copiedStyle);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await selectShape(reader, rectangle);
    await liveFormat(readerPanel, copiedStyle);
    await expect(readerPanel.getByRole('combobox', { name: 'Forme', exact: true })).toHaveValue('diamond');
    expect(await read()).toEqual({ revision: before.revision + 6, objects: staged });
  } finally { await context.close(); }
});

async function connectionFixture(editor) {
  const source = { id: randomUUID(), type: 'arrow', x: -250, y: -190, w: 230, h: 0, text: 'Style de référence', color: '#314159',
    strokeWidth: 5, fontSize: 24, fontWeight: 'bold', fontStyle: 'italic', textColor: '#225588', opacity: .48,
    lineRoute: 'curve', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none' };
  const first = shape('rect', 'rectangle', -280, 135, 'Ancre A', {});
  const second = shape('rect', 'rectangle', 100, 135, 'Ancre B', {});
  const free = { id: randomUUID(), type: 'line', x: -235, y: -35, w: 220, h: 0, text: 'Trait libre', color: '#abc', linkUrl: 'https://example.test/guide' };
  const attached = { id: randomUUID(), type: 'connector', x: first.x + first.w / 2, y: first.y + first.h / 2,
    w: second.x - first.x, h: 0, fromId: first.id, toId: second.id, lineAnchors: 'outline', text: 'Connexion ancrée', stroke: '#c4b099', strokeWidth: 2 };
  const locked = { id: randomUUID(), type: 'line', x: -235, y: 65, w: 220, h: 0, text: 'Trait verrouillé', locked: true };
  const identical = { ...source, id: randomUUID(), x: 70, y: -190, text: 'Style identique' };
  const imported = await editor.request.post('/api/boards/import', { data: { name: 'Styles de connexions', objects: [source, first, second, free, attached, locked, identical] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await editor.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => {
    const response = await editor.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  return { board, path, source, free, attached, locked, identical, read };
}

test('connection style is copied from the selection menu and applied by keyboard and menu with exact confirmed history', async ({ page: editor, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await registerByApi(editor, 'Édition des traits');
    const readerEmail = await registerByApi(reader, 'Lecture des traits');
    const f = await connectionFixture(editor);
    await grantByApi(editor, f.board.id, readerEmail, 'viewer');
    const writes = observe(editor, f.path, 'framesent', type => type === 'op-batch-connection-style' || type === 'op-batch' || type === 'op');
    const commits = observe(reader, f.path, 'framereceived', type => type === 'ops' || type === 'op');
    await Promise.all([open(editor, f.board.id), open(reader, f.board.id)]);
    await selectShape(reader, f.free);
    await expect(button(properties(reader), 'Copier le style')).toHaveCount(0);
    await selectShape(editor, f.source);
    const panel = properties(editor);
    const appearance = panel.locator('details:not([open]) > summary').filter({ hasText: 'Apparence et format du texte' });
    if (await appearance.isVisible()) await appearance.click();
    await expect(button(panel, 'Copier le style')).toBeVisible();
    const menu = await rightConnection(editor, f.source);
    await menu.getByRole('menuitem', { name: 'Copier le style', exact: true }).click();
    await expect(editor.getByText('Style copié.', { exact: true })).toBeVisible();
    const baseline = await f.read();
    expect(writes).toHaveLength(0);
    await selectShape(editor, f.free);
    await selectShape(editor, f.attached, ['Shift']);
    await selectShape(editor, f.locked, ['Shift']);
    await selectShape(editor, f.identical, ['Shift']);
    await expect(button(panel, 'Appliquer le style')).toBeEnabled();
    await canvas(editor).press('ControlOrMeta+Alt+v');
    await expect.poll(() => writes.length).toBe(1);
    await expect.poll(async () => (await f.read()).revision).toBe(baseline.revision + 2);
    const styled = await f.read();
    expect(writes[0].type).toBe('op-batch-connection-style');
    expect(writes[0].operations.map(op => op.objectId).sort()).toEqual([f.free.id, f.attached.id].sort());
    for (const op of writes[0].operations) {
      expect(op.expectedConnectionStyle.observedRevision).toBe(baseline.revision);
      expect(op.expectedConnectionStyle.legacyColor).toBe(op.objectId === f.free.id ? '#abc' : null);
      const old = baseline.objects.find(object => object.id === op.objectId);
      expect(styled.objects.find(object => object.id === op.objectId)).toEqual({ ...old, ...op.patch });
    }
    expect(styled.objects.find(object => object.id === f.free.id).linkUrl).toBe(f.free.linkUrl);
    expect(styled.objects.find(object => object.id === f.attached.id)).toMatchObject({ fromId: f.attached.fromId, toId: f.attached.toId, lineAnchors: 'outline' });
    for (const object of [f.source, f.locked, f.identical]) expect(styled.objects.find(item => item.id === object.id)).toEqual(baseline.objects.find(item => item.id === object.id));
    await expect.poll(() => commits.length).toBe(1);
    expect(commits[0].operations.map(({ op }) => op)).toEqual(writes[0].operations.map(({ expectedConnectionStyle, ...op }) => op));
    await expect(button(properties(reader), 'Couleur du trait')).toContainText('#314159');
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(f.read).toEqual({ revision: baseline.revision + 4, objects: baseline.objects });
    expect(writes[1].operations.every(op => op.expectedConnectionStyle.observedRevision === styled.revision)).toBe(true);
    expect(writes[1].operations.some(op => Object.values(op.patch).includes(null))).toBe(true);
    await expect(button(properties(reader), 'Couleur du trait')).toContainText('#aabbcc');
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(f.read).toEqual({ revision: baseline.revision + 6, objects: styled.objects });
    expect(writes[2].operations.every(op => op.expectedConnectionStyle.observedRevision === baseline.revision + 4)).toBe(true);
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(f.read).toEqual({ revision: baseline.revision + 8, objects: baseline.objects });
    // The right-click command uses the selected cohort, just like the keyboard shortcut.
    const applyMenu = await rightConnection(editor, f.free);
    await applyMenu.getByRole('menuitem', { name: 'Appliquer le style', exact: true }).click();
    await expect.poll(f.read).toEqual({ revision: baseline.revision + 10, objects: styled.objects });
    await expect.poll(() => writes.length).toBe(5);
    await canvas(editor).press('ControlOrMeta+Alt+v');
    expect(writes).toHaveLength(5);
  } finally { await context.close(); }
});

test('connection style transfer disappears without the negotiated capability while individual stroke controls remain', async ({ page }) => {
  await registerByApi(page, 'Ancien serveur de traits');
  const f = await connectionFixture(page);
  await page.routeWebSocket('**/api/boards/*/live?*', route => {
    const upstream = route.connectToServer();
    upstream.onMessage(raw => {
      const packet = JSON.parse(String(raw));
      if (packet.type === 'snapshot') delete packet.connectionStyleBatches;
      route.send(JSON.stringify(packet));
    });
  });
  const writes = observe(page, f.path, 'framesent', type => type.startsWith('op'));
  await open(page, f.board.id);
  await selectShape(page, f.source);
  await expect(button(properties(page), 'Copier le style')).toHaveCount(0);
  await expect(button(properties(page), 'Couleur du trait')).toBeEnabled();
  const menu = await rightConnection(page, f.source);
  await expect(menu.getByRole('menuitem', { name: 'Copier le style', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await canvas(page).press('ControlOrMeta+Alt+c');
  expect(writes).toEqual([]);
});

test('native shape style is available from the context menu with familiar keyboard hints', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Menu Style'), registerByApi(reader, 'Lecture Menu Style')]);
    const source = shape('ellipse', 'ellipse', -250, -145, 'Source', copiedStyle);
    const target = shape('rect', 'diamond', 30, -40, 'Cible', originalStyle);
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Menu style forme', objects: [source, target] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'viewer');
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await Promise.all([open(page, board.id), open(reader, board.id)]);
    await reader.bringToFront();
    const readerMenu = await rightConnection(reader, source);
    await expect(readerMenu.getByRole('menuitem', { name: 'Copier le style', exact: true })).toHaveCount(0);
    await expect(readerMenu.getByRole('menuitem', { name: 'Appliquer le style', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await page.bringToFront();
    const menu = await rightConnection(page, source);
    const copy = menu.getByRole('menuitem', { name: 'Copier le style', exact: true });
    await expect(copy).toHaveAttribute('aria-keyshortcuts', 'Control+Alt+C Meta+Alt+C');
    await expect(copy).toHaveAttribute('data-shortcut', /Alt/);
    await expect(menu.getByRole('menuitem', { name: 'Dupliquer', exact: true })).toHaveAttribute('aria-keyshortcuts', 'Control+D Meta+D');
    await copy.press('Enter');
    const targetMenu = await rightConnection(page, target);
    const apply = targetMenu.getByRole('menuitem', { name: 'Appliquer le style', exact: true });
    await expect(apply).toHaveAttribute('aria-keyshortcuts', 'Control+Alt+V Meta+Alt+V');
    await apply.click();
    const read = async () => (await (await reader.request.get(path)).json()).objects.find(object => object.id === target.id);
    await expect.poll(read).toEqual({ ...target, ...copiedStyle });
    await canvas(page).press('ControlOrMeta+z');
    await expect.poll(read).toEqual(target);
  } finally { await context.close(); }
});

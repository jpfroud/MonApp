import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const canvas = page => page.getByTestId('board-canvas');
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const note = (x, y, text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 115, h: 95, ...fields });
const appearance = { fill: '#b565ce', stroke: '#613883', strokeWidth: 4, fontWeight: 'bold', fontStyle: 'italic',
  textAlign: 'left', textColor: '#492177', opacity: .46 };

async function open(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const closePanel = button(page, 'Fermer le volet');
  if (await closePanel.isVisible()) await closePanel.click();
}

async function select(page, object, options = {}) {
  const { width, height } = await canvas(page).boundingBox();
  await canvas(page).click({ ...options, position: { x: width / 2 + object.x + object.w / 2, y: height / 2 + object.y + object.h / 2 } });
}

function observe(page, outbound = false) {
  const packets = [];
  page.on('websocket', socket => {
    if (!socket.url().includes('/live')) return;
    socket.on(outbound ? 'framesent' : 'framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (['op-batch-sticky-style', 'op', 'ops'].includes(message.type)) packets.push(message);
    });
  });
  return packets;
}

test('right-click sticky formatting sample applies to multiple notes with one undo and redo', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Canevif style Post-it'), registerByApi(viewer, 'Canevif lecture Post-it')]);
    const source = note(-210, -160, 'Source', appearance);
    const a = note(-80, 20, 'Texte et lien', { color: '#bde9e1', tags: ['Garder'], fontSize: 24 });
    const b = note(100, 20, 'Cible ellipse', { shape: 'ellipse', w: 110, h: 110, fontSize: 22 });
    const textFormats = [{ objectId: a.id, format: { version: 1, label: { basis: a.text,
      runs: [{ start: 0, end: 5, italic: true, link: 'https://example.test/guide' }] } } }];
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1' };
    const response = await page.request.post('/api/boards/import', { headers, data: { name: 'Format de post-it', format: 'canevif-board', version: 2,
      scene: { objects: [source, a, b], textFormats } } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const scene = async () => {
      const result = await viewer.request.get(path);
      expect(result.status()).toBe(200);
      const { revision, objects } = await result.json();
      return { revision, objects };
    };
    const before = await scene(), writes = observe(page, true), commits = observe(viewer);
    await Promise.all([open(page, board.id), open(viewer, board.id)]);
    await select(viewer, a, { button: 'right' });
    await expect(menu(viewer)).toBeVisible();
    await expect(menu(viewer).getByRole('menuitem', { name: 'Copier le style', exact: true })).toHaveCount(0);
    await expect(menu(viewer).getByRole('menuitem', { name: 'Appliquer le style', exact: true })).toHaveCount(0);
    await viewer.keyboard.press('Escape');

    await select(page, source, { button: 'right' });
    await menu(page).getByRole('menuitem', { name: 'Copier le style', exact: true }).click();
    await expect(page.getByText('Style copié.', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(0);
    await select(page, a);
    await select(page, b, { modifiers: ['Shift'] });
    await expect(button(page, 'Couleur des post-it')).toBeVisible();
    await canvas(page).press('ControlOrMeta+Alt+v');
    const styled = before.objects.map(object => {
      if (object.id === source.id) return object;
      const { fontSize, ...original } = object;
      return { ...original, ...appearance };
    });
    await expect.poll(scene).toEqual({ revision: before.revision + 2, objects: styled });
    await expect.poll(() => commits.length).toBe(1);
    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('op-batch-sticky-style');
    expect(new Set(writes[0].operations.map(op => op.objectId))).toEqual(new Set([a.id, b.id]));
    for (const operation of writes[0].operations) {
      expect(operation.patch).toEqual({ ...appearance, fontSize: null });
      expect(operation.expectedStickyStyle.fields.fontSize).toBe(operation.objectId === a.id ? 24 : 22);
    }
    // Applying again after the receipt leaves the object revisions untouched.
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await select(page, b, { button: 'right' });
    await menu(page).getByRole('menuitem', { name: 'Appliquer le style', exact: true }).click();
    expect(await scene()).toEqual({ revision: before.revision + 2, objects: styled });
    expect(writes).toHaveLength(1);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(scene).toEqual({ revision: before.revision + 4, objects: before.objects });
    await expect.poll(() => commits.length).toBe(2);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(scene).toEqual({ revision: before.revision + 6, objects: styled });
    await expect.poll(() => commits.length).toBe(3);
    expect(writes).toHaveLength(3);
    for (const packet of commits) {
      expect(packet.type).toBe('ops');
      expect(packet.operations).toHaveLength(2);
      expect(packet.operations.every(entry => !Object.hasOwn(entry.op, 'expectedStickyStyle'))).toBe(true);
    }
    expect(writes[1].operations[0].expectedStickyStyle.observedRevision).toBe(before.revision + 2);
    expect(writes[2].operations[0].expectedStickyStyle.observedRevision).toBe(before.revision + 4);
    const archive = await page.request.get(`${path}/native-archive`, { headers });
    expect(archive.status()).toBe(200);
    expect((await archive.json()).textFormats).toEqual(textFormats);
  } finally { await context.close(); }
});

test('sticky copy formatting stays hidden when the connected server does not negotiate it', async ({ page }) => {
  await registerByApi(page, 'Canevif serveur historique style');
  const source = note(-120, 0, 'Style historique', appearance);
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Serveur historique', objects: [source] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json(), path = `/api/boards/${board.id}`;
  expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.routeWebSocket('**/live?*', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const packet = JSON.parse(raw.toString());
      if (packet.type === 'snapshot') delete packet.stickyStyleBatches;
      socket.send(JSON.stringify(packet));
    });
  });
  const writes = observe(page, true);
  await open(page, board.id);
  await select(page, source, { button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole('menuitem', { name: 'Copier le style', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await canvas(page).press('ControlOrMeta+Alt+c');
  await canvas(page).press('ControlOrMeta+Alt+v');
  expect(writes).toHaveLength(0);
});

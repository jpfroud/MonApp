import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseLockTypes, grantByApi, openFacilitation, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const locking = page => page.getByRole('dialog', { name: 'Verrouiller des objets', exact: true });
const option = (page, name) => locking(page).getByRole('checkbox', { name, exact: true });

async function join(page, id, { owner = true } = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (!owner) return;
  await openFacilitation(page, 'Verrouiller des objets');
  await expect(locking(page)).toBeVisible();
}

async function start(page, types = ['sticky', 'text', 'rect', 'ellipse'], { legacy = false, lockedIndex = 1 } = {}) {
  await registerByApi(page, 'Animation par type');
  const objects = types.map((type, i) => ({ id: randomUUID(), type, text: 'Repère ' + (i + 1),
    x: -380 + (i % 5) * 156, y: -70 + Math.floor(i / 5) * 137, w: 138, h: 105, locked: i === lockedIndex }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Consignes de l’atelier', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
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
    if (request.method() === 'POST' && new URL(request.url()).pathname === path + '/object-lock') commands.push(request.postDataJSON());
  });
  await join(page, id);
  return { id, commands, scene: async () => (await page.request.get(path)).json() };
}

test('préparer les consignes sans toucher aux notes puis verrouiller ou déverrouiller par type', async ({ page }) => {
  const { scene, commands } = await start(page);
  const flags = async () => (await scene()).objects.map(item => item.locked);
  await expect(button(page, 'Verrouiller 3 objets')).toBeEnabled();
  await chooseLockTypes(locking(page), ['Textes', 'Formes']);
  await button(page, 'Verrouiller 2 objets').focus();
  await page.keyboard.press('Delete');
  await expect(button(page, 'Verrouiller 2 objets')).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(button(page, 'Verrouiller 2 objets')).toBeVisible();
  expect((await scene()).objects).toHaveLength(4);
  expect(commands).toHaveLength(0);
  await page.screenshot({ path: test.info().outputPath('verrouillage-types.png') });
  await button(page, 'Verrouiller 2 objets').click();
  await expect.poll(flags).toEqual([false, true, true, true]);
  expect(commands).toHaveLength(1);
  expect(commands[0].items).toHaveLength(2);
  await expect(locking(page)).toHaveCount(0);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(flags).toEqual([false, true, false, false]);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(flags).toEqual([false, true, true, true]);
  await openFacilitation(page, 'Déverrouiller des objets');
  await button(page, 'Déverrouiller 3 objets').click();
  await expect.poll(flags).toEqual([false, false, false, false]);
});

test('la sélection seule se verrouille puis se libère depuis Animer', async ({ page }) => {
  const { scene } = await start(page, ['sticky', 'text', 'rect', 'ellipse'], { lockedIndex: -1 });
  const flags = async () => (await scene()).objects.map(item => item.locked);
  const selection = locking(page).getByRole('radio', { name: /^La sélection/u });
  await expect(selection).toBeDisabled();
  await page.keyboard.press('Escape');
  const { x, y, width, height } = await page.getByTestId('board-canvas').boundingBox();
  const middle = index => [x + width / 2 - 311 + index * 156, y + height / 2 - 40];
  await page.mouse.click(...middle(1));
  await page.keyboard.down('Shift');
  await page.mouse.click(...middle(2));
  await page.keyboard.up('Shift');
  await openFacilitation(page, 'Verrouiller des objets');
  await locking(page).getByRole('radio', { name: 'La sélection (2 objets)', exact: true }).check();
  await button(page, 'Verrouiller 2 objets').click();
  await expect.poll(flags).toEqual([false, true, true, false]);
  await openFacilitation(page, 'Déverrouiller des objets');
  await page.getByRole('radio', { name: 'La sélection (2 objets)', exact: true }).check();
  await button(page, 'Déverrouiller 2 objets').click();
  await expect.poll(flags).toEqual([false, false, false, false]);
});

test('la commande suit les changements d’un membre et seuls les propriétaires disposent du choix', async ({ page, browser, baseURL }) => {
  let received = 0;
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const frame = JSON.parse(String(payload));
    if ((frame.type === 'ops' ? frame.operations : [frame]).some(message => message.op?.kind === 'update')) received += 1;
  }));
  const { scene, id, commands } = await start(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Participant à l’atelier');
    await grantByApi(page, id, email, 'editor');
    await join(other, id, { owner: false });
    await expect(button(other, 'Partager')).toBeVisible();
    await expect(button(other, 'Animer')).toHaveCount(0);
    const lock = button(page, 'Verrouiller 3 objets');
    const target = await lock.boundingBox();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await page.mouse.down();
    const board = other.getByTestId('board-canvas');
    const box = await board.boundingBox();
    await board.click({ position: { x: box.width / 2 - 311, y: box.height / 2 - 16 } });
    await board.press('ArrowRight');
    await expect.poll(async () => (await scene()).objects[0].x).toBeGreaterThan(-380);
    // L’objet déplacé n’est plus celui de l’appui : le geste s’arrête et la fenêtre reste ouverte.
    await expect.poll(() => received).toBeGreaterThan(0);
    await page.mouse.up();
    await expect(locking(page).getByRole('status')).toHaveText('Le tableau vient de changer. Vérifiez le nombre d’objets, puis recommencez.');
    await expect(lock).toBeEnabled();
    await lock.focus();
    await page.keyboard.press('Delete');
    expect((await scene()).objects).toHaveLength(4);
    expect(commands).toHaveLength(0);
  } finally { await context.close(); }
});

test('un grand tableau se verrouille en entier et le filtre peut le réduire sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { commands, scene } = await start(page, [...Array(31).fill('sticky'), 'text', 'text', 'frame']);
  const locked = async () => (await scene()).objects.filter(item => item.locked).length;
  await expect(button(page, 'Verrouiller 33 objets')).toBeEnabled();
  await chooseLockTypes(locking(page), ['Textes']);
  await expect(button(page, 'Verrouiller 2 objets')).toBeVisible();
  await option(page, 'Post-it').check();
  await expect(button(page, 'Verrouiller 2 objets')).toHaveCount(0);
  expect(commands).toHaveLength(0);
  expect(await locked()).toBe(1);
  await locking(page).getByRole('radio', { name: 'Tous les objets du tableau', exact: true }).check();
  await button(page, 'Verrouiller 33 objets').click();
  await expect.poll(locked).toBe(34);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(locked).toBe(1);
});

test('un serveur sans la capacité de sélection verrouille par les écritures habituelles', async ({ page }) => {
  const { commands, scene } = await start(page, ['text', 'rect'], { legacy: true, lockedIndex: -1 });
  await button(page, 'Verrouiller 2 objets').click();
  await expect.poll(async () => (await scene()).objects.map(item => item.locked)).toEqual([true, true]);
  expect(commands).toHaveLength(0);
});

test('un verrou d’animation reste en place quand le reste du tableau se verrouille, puis se lève avec lui', async ({ page }) => {
  const { id, scene, commands } = await start(page, ['text', 'sticky', 'ellipse'], { lockedIndex: -1 });
  const before = await scene();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const path = '/api/boards/' + id + '/object-lock/' + before.objects[1].id;
  const headers = { 'X-Canevif-Account': user.id };
  const { generation, token } = await (await page.request.get(path, { headers })).json();
  expect((await page.request.put(path, { headers, data: {
    operationId: randomUUID(), draftScope: before.draftScope, expectedGeneration: generation, expectedToken: token, mode: 'facilitator',
  } })).status()).toBe(200);
  await button(page, 'Verrouiller 2 objets').click();
  await expect.poll(async () => (await scene()).objects.map(item => item.locked)).toEqual([true, true, true]);
  expect(commands).toHaveLength(1);
  expect(commands[0].items.map(item => item.objectId)).toEqual([before.objects[0].id, before.objects[2].id]);
  expect((await (await page.request.get(path, { headers })).json()).mode).toBe('facilitator');
  await openFacilitation(page, 'Déverrouiller des objets');
  await button(page, 'Déverrouiller 3 objets').click();
  await expect.poll(async () => (await scene()).objects.map(item => item.locked)).toEqual([false, false, false]);
  expect((await (await page.request.get(path, { headers })).json()).mode).toBe('open');
});

test('un ajout pendant l’appui demande de verrouiller à nouveau', async ({ page, browser, baseURL }) => {
  const { id, commands } = await start(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Ajout en parallèle');
    await grantByApi(page, id, email, 'editor');
    await join(other, id, { owner: false });
      const select = button(page, 'Verrouiller 3 objets');
    await select.scrollIntoViewIfNeeded();
    const box = await select.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await other.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 170 } });
    await expect(other.getByTestId('canvas-text-editor')).toBeFocused();
    await other.keyboard.press('Escape');
    await expect(button(page, 'Verrouiller 4 objets')).toBeVisible();
    await page.mouse.up();
    await expect(button(page, 'Verrouiller 4 objets')).toBeEnabled();
    expect(commands).toHaveLength(0);
  } finally { await context.close(); }
});

test('la création reçue avant le prochain dessin empêche de verrouiller un lot incomplet', async ({ page, browser, baseURL }) => {
  const opening = page.waitForEvent('websocket', socket => new URL(socket.url()).pathname.endsWith('/live'));
  const { id, commands, scene } = await start(page, undefined, { lockedIndex: -1 });
  const peer = await browser.newContext({ baseURL });
  try {
    const other = await peer.newPage();
    const email = await registerByApi(other, 'Ajout pendant la confirmation');
    await grantByApi(page, id, email, 'editor');
    await join(other, id, { owner: false });
      const lock = button(page, 'Verrouiller 4 objets');
    await lock.scrollIntoViewIfNeeded();
    const box = await lock.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const received = (await opening).waitForEvent('framereceived', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      const messages = frame.type === 'ops' ? frame.operations : [frame];
      return messages.some(message => message.op?.kind === 'create');
    });
    await page.evaluate(() => {
      const schedule = window.requestAnimationFrame;
      const queue = [];
      window.requestAnimationFrame = callback => -queue.push(callback);
      window.resumeWorkshopPainting = () => {
        window.requestAnimationFrame = schedule;
        for (const callback of queue) window.requestAnimationFrame(callback);
      };
    });
    try {
      await other.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 170 } });
      await expect(other.getByTestId('canvas-text-editor')).toBeFocused();
      await other.keyboard.press('Escape');
      await received;
      await page.mouse.up();
    } finally { await page.evaluate(() => window.resumeWorkshopPainting()); }
    await expect(button(page, 'Verrouiller 5 objets')).toBeEnabled();
    expect(commands).toHaveLength(0);
    expect((await scene()).objects.filter(item => item.locked)).toHaveLength(0);
  } finally { await peer.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openFacilitation, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const chooser = page => page.getByRole('group', { name: 'Objets à sélectionner', exact: true });
const option = (page, name) => chooser(page).getByRole('checkbox', { name, exact: true });

async function join(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openFacilitation(page, 'Verrouillage');
  await expect(page.getByRole('complementary', { name: 'Verrouillage', exact: true })).toBeVisible();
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
  await page.getByText('Verrouillage par type', { exact: true }).click();
  await option(page, 'Post-it').uncheck();
  await button(page, 'Sélectionner 3 objets').press('Enter');
  await page.keyboard.press('Delete');
  await expect(button(page, 'Verrouiller 2 objets')).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(button(page, 'Verrouiller 2 objets')).toBeVisible();
  expect(commands).toHaveLength(0);
  await page.screenshot({ path: test.info().outputPath('verrouillage-types.png') });
  await button(page, 'Verrouiller 2 objets').click();
  await expect.poll(flags).toEqual([false, true, true, true]);
  expect(commands).toHaveLength(1);
  expect(commands[0].items).toHaveLength(3);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(flags).toEqual([false, true, false, false]);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(flags).toEqual([false, true, true, true]);
  await button(page, 'Sélectionner 3 objets').click();
  await button(page, 'Déverrouiller 3 objets').click();
  await expect.poll(flags).toEqual([false, false, false, false]);
});

test('la préparation expire si un membre modifie un objet et seuls les propriétaires disposent du choix', async ({ page, browser, baseURL }) => {
  const { scene, id, commands } = await start(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Participant à l’atelier');
    await grantByApi(page, id, email, 'editor');
    await join(other, id);
    await expect(other.getByText('Verrouillage par type', { exact: true })).toHaveCount(0);
    await page.getByText('Verrouillage par type', { exact: true }).click();
    await button(page, 'Sélectionner 4 objets').click();
    await button(page, 'Verrouiller 3 objets').focus();
    const board = other.getByTestId('board-canvas');
    const box = await board.boundingBox();
    await board.click({ position: { x: box.width / 2 - 311, y: box.height / 2 - 16 } });
    await board.press('ArrowRight');
    await expect.poll(async () => (await scene()).objects[0].x).toBeGreaterThan(-380);
    await expect(button(page, 'Verrouiller 3 objets')).toHaveCount(0);
    await expect(button(page, 'Sélectionner 4 objets')).toBeFocused();
    await page.keyboard.press('Delete');
    expect((await scene()).objects).toHaveLength(4);
    expect(commands).toHaveLength(0);
  } finally { await context.close(); }
});

test('un lot trop grand reste entier et le filtre peut le réduire sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { commands } = await start(page, [...Array(31).fill('sticky'), 'text', 'text']);
  await page.getByText('Verrouillage par type', { exact: true }).click();
  await expect(button(page, 'Sélectionner 33 objets')).toBeDisabled();
  await expect(page.getByText(/32 objets maximum/)).toBeVisible();
  await option(page, 'Post-it').uncheck();
  await button(page, 'Sélectionner 2 objets').click();
  await expect(button(page, 'Verrouiller 2 objets')).toBeVisible();
  await option(page, 'Post-it').check();
  await expect(button(page, 'Verrouiller 2 objets')).toHaveCount(0);
  expect(commands).toHaveLength(0);
});

test('un serveur sans la capacité de sélection conserve les outils habituels', async ({ page }) => {
  await start(page, ['text', 'rect'], { legacy: true });
  await expect(page.getByText('Verrouillage par type', { exact: true })).toHaveCount(0);
});

test('un verrou d’animation empêche de verrouiller les autres objets du lot', async ({ page }) => {
  const { id, scene, commands } = await start(page, ['text', 'sticky', 'ellipse'], { lockedIndex: -1 });
  const before = await scene();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const path = '/api/boards/' + id + '/object-lock/' + before.objects[1].id;
  const headers = { 'X-MonApp-Account': user.id };
  const { generation, token } = await (await page.request.get(path, { headers })).json();
  expect((await page.request.put(path, { headers, data: {
    operationId: randomUUID(), draftScope: before.draftScope, expectedGeneration: generation, expectedToken: token, mode: 'facilitator',
  } })).status()).toBe(200);
  await page.getByText('Verrouillage par type', { exact: true }).click();
  await button(page, 'Sélectionner 3 objets').click();
  await button(page, 'Verrouiller 2 objets').click();
  await expect(page.getByText('Le propriétaire doit lever le verrou d’animation dans les propriétés de l’objet.', { exact: true })).toBeVisible();
  expect(commands).toHaveLength(1);
  expect((await scene()).objects.map(item => item.locked)).toEqual([false, true, false]);
  expect((await (await page.request.get(path, { headers })).json()).mode).toBe('facilitator');
});

test('un ajout pendant l’appui demande de sélectionner à nouveau le lot', async ({ page, browser, baseURL }) => {
  const { id, commands } = await start(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Ajout en parallèle');
    await grantByApi(page, id, email, 'editor');
    await join(other, id);
    await page.getByText('Verrouillage par type', { exact: true }).click();
    const select = button(page, 'Sélectionner 4 objets');
    await select.scrollIntoViewIfNeeded();
    const box = await select.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await other.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 170 } });
    await expect(other.getByTestId('canvas-text-editor')).toBeFocused();
    await other.keyboard.press('Escape');
    await expect(button(page, 'Sélectionner 5 objets')).toBeVisible();
    await page.mouse.up();
    await expect(button(page, 'Sélectionner 5 objets')).toBeEnabled();
    await expect(button(page, 'Verrouiller 4 objets')).toHaveCount(0);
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
    await join(other, id);
    await page.getByText('Verrouillage par type', { exact: true }).click();
    await button(page, 'Sélectionner 4 objets').click();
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
    await expect(button(page, 'Sélectionner 5 objets')).toBeEnabled();
    expect(commands).toHaveLength(0);
    expect((await scene()).objects.filter(item => item.locked)).toHaveLength(0);
  } finally { await peer.close(); }
});

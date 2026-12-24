import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { createMonAppServer } from '../../server/index.mjs';
import { migrateFacilitatorLockV3 } from '../../scripts/migrate-facilitator-lock-v3.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { chooseContextCommand, contextCommand, grantByApi, openFacilitation, registerByApi, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog', { name: 'Verrou d’animation', exact: true });
const animatorsOnly = 'Seuls les animateurs peuvent déverrouiller';
const levels = page => button(page, 'Options de verrouillage');
const rect = fields => ({ id: randomUUID(), type: 'rect', shape: 'diamond', text: 'Repère', x: -80, y: -70, w: 160, h: 140, ...fields });
const versioned = (url, objectId) => url.pathname.endsWith(`/object-lock/${objectId}`) && url.searchParams.get('v3') === '1';

async function service() {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  await migrateFacilitatorLockV3(database.path, join(dirname(database.path), 'before.sqlite'), { legacyDrained: true, rollbackReady: true });
  const app = createMonAppServer({ dbPath: database.path, authRateLimit: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, async close() { try { await app.close(); } finally { await database.close(); } } };
}

async function prepare(owner, objects) {
  await registerByApi(owner, 'Nora Animation');
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Protections V3', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => (await (await owner.request.get(path)).json());
  return { board, path, read };
}

async function open(page, id, object) {
  await page.goto(`/?board=${id}${object ? '#object=' + object.id : ''}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function chooseAt(page, object, mouseButton = 'left') {
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await canvas.click({ button: mouseButton, position: { x: box.width / 2 + object.x + object.w / 2, y: box.height / 2 + object.y + object.h / 2 } });
}

test('a V3 owner protects a rectangle from the floating control, context menu and keyboard; an editor cannot undo the protection', async ({ browser }) => {
  const app = await service();
  const ownerContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const editorContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const owner = await ownerContext.newPage();
    const editor = await editorContext.newPage();
    const shape = rect({ text: 'Losange' });
    const f = await prepare(owner, [shape]);
    const email = await registerByApi(editor, 'Sam Édition');
    await grantByApi(owner, f.board.id, email, 'editor');
    const calls = [];
    owner.on('request', request => {
      if (versioned(new URL(request.url()), shape.id) && request.method() === 'PUT') calls.push(request.postDataJSON());
    });
    await open(owner, f.board.id);
    const closePanel = button(owner, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    await chooseAt(owner, shape);
    const toolbar = owner.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await levels(toolbar).click();
    await owner.getByRole('menu', { name: 'Options de verrouillage', exact: true })
      .getByRole('menuitemradio', { name: animatorsOnly, exact: true }).click();
    await expect.poll(async () => (await f.read()).objects[0].locked).toBe(true);
    // Le serveur peut répondre avant que la requête du navigateur soit signalée à l’essai.
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0].mode).toBe('facilitator');
    await open(editor, f.board.id, shape);
    const props = await showObjectProperties(editor);
    await expect(props.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    await expect(props.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toBeDisabled();
    await expect(button(editor, 'Verrouiller pour l’animation')).toHaveCount(0);
    await expect(levels(editor)).toHaveCount(0);
    await button(editor, 'Vérifier le verrou de la forme').click();
    await expect(props.getByText('Déverrouillage ordinaire indisponible.', { exact: true })).toBeVisible();
    expect((await f.read()).objects[0].locked).toBe(true);

    const canvas = owner.getByTestId('board-canvas');
    await button(owner, 'Déverrouiller la forme').click();
    await expect.poll(async () => (await f.read()).objects[0].locked).toBe(false);
    // Le menu ouvert avant la réponse porterait encore sur une forme verrouillée.
    await expect(button(owner, 'Verrouiller la forme')).toBeVisible();
    await chooseAt(owner, shape, 'right');
    const menu = owner.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await chooseContextCommand(menu, animatorsOnly);
    await expect.poll(async () => (await f.read()).objects[0].locked).toBe(true);
    expect(calls.map(({ mode }) => mode)).toEqual(['facilitator', 'facilitator']);
    await button(owner, 'Déverrouiller la forme').click();
    await expect.poll(async () => (await f.read()).objects[0].locked).toBe(false);
    await expect(button(owner, 'Verrouiller la forme')).toBeVisible();
    await canvas.press('Control+Shift+s');
    await expect.poll(async () => (await f.read()).objects[0].locked).toBe(true);
    expect(calls.map(({ mode }) => mode)).toEqual(['facilitator', 'facilitator', 'facilitator']);
  } finally { try { await Promise.all([editorContext.close(), ownerContext.close()]); } finally { await app.close(); } }
});

test('V3 workshop families protect rectangle and note together and resume a lost confirmation without duplicate writes', async ({ browser }) => {
  const app = await service();
  const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const owner = await context.newPage();
    const shape = rect({ x: -230, text: 'Losange' });
    const note = { ...rect({ x: 0, text: 'Post-it' }), type: 'sticky' };
    delete note.shape;
    const ordinary = rect({ x: 230, locked: true });
    const f = await prepare(owner, [shape, note, ordinary]);
    const before = await f.read();
    const commands = [];
    await owner.route(url => url.pathname.endsWith('/object-lock') && url.searchParams.get('facilitator') === '3', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      const input = route.request().postDataJSON();
      commands.push(input);
      if (commands.length === 1) {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await route.abort();
      } else if (commands.length === 2) await route.fulfill({ status: 404, json: { code: 'not_found' } });
      else await route.continue();
    });
    await open(owner, f.board.id);
    await openFacilitation(owner, 'Verrouiller des objets');
    const card = owner.getByRole('dialog', { name: 'Verrouiller des objets', exact: true });
    await expect(card.getByText('1 objet déjà verrouillé, sans changement.', { exact: true })).toBeVisible();
    await card.getByRole('radio', { name: 'Seulement les animateurs', exact: true }).check();
    await button(card, 'Verrouiller 2 objets').click();
    const retry = button(dialog(owner), 'Reprendre la confirmation');
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(dialog(owner)).toHaveCount(0);
    expect(commands).toHaveLength(3);
    expect(commands[0]).toEqual(commands[1]);
    expect(commands[1]).toEqual(commands[2]);
    const placed = await f.read();
    expect(placed.revision).toBe(before.revision + 2);
    expect(placed.objects.every(item => item.locked)).toBe(true);
    const canvas = owner.getByTestId('board-canvas');
    await canvas.press('Control+Shift+a');
    await button(owner, 'Déverrouiller la sélection').press('Enter');
    await expect.poll(async () => (await f.read()).objects.map(item => Boolean(item.locked))).toEqual([false, false, true]);
    expect((await f.read()).revision).toBe(before.revision + 4);
  } finally { try { await context.close(); } finally { await app.close(); } }
});

test('a V2 board reserves a rectangle for facilitators without the V3 registry', async ({ page }) => {
  const shape = rect({});
  const f = await prepare(page, [shape]);
  await open(page, f.board.id);
  const closePanel = button(page, 'Fermer le volet');
  if (await closePanel.isVisible()) await closePanel.click();
  await chooseAt(page, shape);
  await expect(button(page, 'Verrouiller la forme')).toBeVisible();
  await expect(levels(page)).toBeVisible();
  await chooseAt(page, shape, 'right');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, animatorsOnly)).click();
  await expect.poll(async () => (await f.read()).objects[0].locked).toBe(true);
  // La même route sans « v3 » : la forme n’entre pas dans le registre éteint.
  const { mode } = await (await page.request.get(`/api/boards/${f.board.id}/object-lock/${shape.id}`, { headers: { 'X-MonApp-Account': (await (await page.request.get('/api/auth/me')).json()).user.id, 'X-MonApp-Draft-Scope': (await f.read()).draftScope } })).json();
  expect(mode).toBe('facilitator');
});


test('an unconfirmed V3 batch survives reconnection through a release-only bridge and resumes on a V3-capable socket', async ({ browser }) => {
  const app = await service();
  const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const owner = await context.newPage();
    const f = await prepare(owner, [rect({ x: -180 }), rect({ x: 180 })]);
    const before = await f.read();
    const sockets = [];
    const snapshots = [];
    await owner.routeWebSocket(url => url.pathname === f.path + '/live', socket => {
      const slot = sockets.push(socket);
      const server = socket.connectToServer();
      server.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (slot === 1 && (message.type === 'op' || message.type === 'ops')) return;
        if (message.type === 'snapshot') {
          if (slot === 2) delete message.facilitatorLockV3Placement;
          snapshots.push({ revision: message.revision, v3: message.facilitatorLockV3Placement === true });
        }
        socket.send(JSON.stringify(message));
      });
    });
    const commands = [];
    await owner.route(url => url.pathname.endsWith('/object-lock') && url.searchParams.get('facilitator') === '3', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      commands.push(route.request().postDataJSON());
      if (commands.length === 1) {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await sockets[0].close({ code: 4001, reason: 'Changement de version' });
        return route.abort();
      }
      await route.continue();
    });
    await open(owner, f.board.id);
    const canvas = owner.getByTestId('board-canvas');
    await canvas.press('Control+Shift+a');
    await canvas.press('Control+Shift+s');
    await expect.poll(() => snapshots.length).toBe(2);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    expect(snapshots[1]).toEqual({ revision: before.revision + 2, v3: false });
    await expect(dialog(owner)).toHaveCount(0);
    expect(commands).toHaveLength(1);
    await sockets[1].close({ code: 4001, reason: 'Retour sur version compatible' });
    await expect.poll(() => snapshots.length).toBe(3);
    expect(snapshots[2]).toEqual({ revision: before.revision + 2, v3: true });
    const retry = button(dialog(owner), 'Reprendre la confirmation');
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(dialog(owner)).toHaveCount(0);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toEqual(commands[1]);
    expect((await f.read()).revision).toBe(before.revision + 2);
  } finally { try { await context.close(); } finally { await app.close(); } }
});

for (const withNote of [false, true]) {
  test(`annuler rend son verrou ordinaire à un rectangle ${withNote ? 'choisi avec un post-it' : 'seul'}, rétablir le réserve de nouveau`, async ({ browser }) => {
    const app = await service();
    const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      const shape = rect({ text: 'Consigne', locked: true });
      const note = { id: randomUUID(), type: 'sticky', text: 'Libre', x: shape.x + shape.w + 40, y: shape.y, w: 138, h: 105 };
      const f = await prepare(page, withNote ? [shape, note] : [shape]);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const modes = async () => {
        const { objects, draftScope } = await f.read();
        return Promise.all(objects.map(async ({ id, type, locked }) => {
          const response = await page.request.get(`${f.path}/object-lock/${id}${type === 'rect' ? locked ? '?v3-release=1' : '?v3=1' : ''}`,
            { headers: { 'X-MonApp-Account': user.id, 'X-MonApp-Draft-Scope': draftScope } });
          expect(response.status()).toBe(200);
          return (await response.json()).mode;
        }));
      };
      await open(page, f.board.id);
      const canvas = page.getByTestId('board-canvas');
      if (withNote) await canvas.press('Control+Shift+a');
      else await chooseAt(page, shape);
      const before = withNote ? ['ordinary', 'open'] : ['ordinary'];
      const reserved = before.map(() => 'facilitator');
      expect(await modes()).toEqual(before);
      await canvas.press('Control+Shift+s');
      await expect.poll(modes).toEqual(reserved);
      const undo = button(page, 'Annuler (Ctrl+Z)');
      await expect(undo).toBeEnabled();
      await undo.click();
      await expect.poll(modes).toEqual(before);
      await expect(undo).toBeDisabled();
      await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
      await expect.poll(modes).toEqual(reserved);
    } finally { try { await context.close(); } finally { await app.close(); } }
  });
}

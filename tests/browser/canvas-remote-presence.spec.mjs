import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, leaveFullscreen, registerByApi, selectFromSearch, showBoardOptionsGroup } from './support.mjs';

test.use({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

function observeSceneClears() {
  window.__presenceSceneClears = 0;
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  prototype.clearRect = function (...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') window.__presenceSceneClears++;
    return Reflect.apply(clear, this, args);
  };
}

/** Le calque des curseurs ne couvre que ce qu’il montre, et disparaît quand il est vide : les places se comptent depuis tout le tableau. */
function sampleCursor(surface) {
  return surface.evaluate(canvas => {
    if (canvas.hidden) return [false, false];
    const { clientWidth, clientHeight } = canvas.parentElement;
    const context = canvas.getContext('2d');
    const ratio = canvas.width / canvas.clientWidth;
    const painted = dx => {
      const x = Math.floor((clientWidth / 2 + dx - canvas.offsetLeft) * ratio);
      const y = Math.floor((clientHeight / 2 + 4 - canvas.offsetTop) * ratio);
      const { data } = context.getImageData(x + 2, y, Math.ceil(8 * ratio), Math.ceil(8 * ratio));
      return data.some((value, index) => index % 4 === 3 && value >= 128);
    };
    return [painted(-150), painted(100)];
  });
}

async function setDisplayOption(page, name, shown) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  const option = (await showBoardOptionsGroup(page, 'Affichage')).getByRole('button', { name, exact: true });
  await expect(option).toHaveAttribute('aria-pressed', String(!shown));
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', String(shown));
  const options = page.locator('#board-options-panel, .board-settings');
  await page.keyboard.press('Escape');
  // Échap referme d’abord le groupe ouvert.
  if (await options.isVisible()) await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
}

async function settledPaint(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('remote cursor positions update only the cursor layer and keep the participant online', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1100, height: 800 },
    reducedMotion: 'reduce', serviceWorkers: 'block' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    await reader.addInitScript(observeSceneClears);
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Ada'), registerByApi(reader, 'Lou')]);
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Curseurs à caméra fixe',
      objects: [{ id: randomUUID(), type: 'sticky', text: 'Repère', x: -40, y: -70, w: 80, h: 60 }],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, session.name + '=' + session.value);
    await writer.open;
    await writer.next(message => message.type === 'snapshot');

    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    const roster = count => reader.getByRole('group', { name: `Présence : ${count} ${count === 1 ? 'personne' : 'personnes'}`, exact: true });
    const main = reader.getByTestId('board-canvas');
    const cursor = reader.locator('canvas.canevif-canvas__surface[aria-hidden="true"]');
    await expect(main).toBeVisible();
    await expect(roster(2)).toBeVisible();

    writer.send({ type: 'presence', x: -150, y: 0 });
    await expect.poll(() => sampleCursor(cursor)).toEqual([true, false]);
    await settledPaint(reader);
    const before = await reader.evaluate(() => ({ sceneClears: window.__presenceSceneClears, commits: window.__presenceBoardCommits }));
    if (process.env.CANEVIF_TEST_PRESENCE_COMMITS === '1') expect(before.commits).toBeGreaterThan(0);

    // Sans carte graphique, un calque plein écran coûte la moitié des images : il ne couvre que les environs du curseur.
    expect(await cursor.evaluate(canvas => canvas.clientWidth * canvas.clientHeight / canvas.parentElement.clientWidth / canvas.parentElement.clientHeight)).toBeLessThan(.4);

    writer.send({ type: 'presence', x: 100, y: 0 });
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    await settledPaint(reader);
    const after = await reader.evaluate(() => ({ sceneClears: window.__presenceSceneClears, commits: window.__presenceBoardCommits }));
    expect(after.sceneClears).toBe(before.sceneClears);
    await expect(roster(2)).toBeVisible();

    // Fenêtre redimensionnée, curseur immobile : son calque se vide, et doit se repeindre sans attendre un geste.
    for (const size of [{ width: 900, height: 700 }, { width: 1100, height: 800 }]) {
      await reader.setViewportSize(size);
      await expect.poll(() => cursor.evaluate(canvas => canvas.parentElement.clientWidth)).toBe(size.width);
      await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    }

    writer.send({ type: 'presence', active: false });
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);
    await expect(roster(2)).toBeVisible();

    writer.send({ type: 'presence', x: -150, y: 0, active: true });
    await expect.poll(() => sampleCursor(cursor)).toEqual([true, false]);
    const toggleCursors = shown => setDisplayOption(reader, 'Afficher les curseurs', shown);
    await toggleCursors(false);
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);
    writer.send({ type: 'presence', x: 100, y: 0, active: true });
    await toggleCursors(true);
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    await writer.close();
    writer = undefined;
    await expect(roster(1)).toBeVisible();
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);

    writer = connectBoard(baseURL, board.id, session.name + '=' + session.value);
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    writer.send({ type: 'presence', x: 100, y: 0, active: true });
    await expect(roster(2)).toBeVisible();
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    expect((await page.request.delete(path + '/share?email=' + encodeURIComponent(readerEmail))).status()).toBe(200);
    await expect(reader.getByRole('alert')).toHaveText('Vous n’avez plus accès à ce tableau.');
    await expect(cursor).toHaveCount(0);

    if (process.env.CANEVIF_TEST_PRESENCE_COMMITS === '1') {
      expect(after.commits, 'A remote pointer move should not commit BoardEditor').toBe(before.commits);
    }
  } finally {
    try { await writer?.close(); }
    finally { await readerContext.close(); }
  }
});

test('hiding my cursor clears its location and chat, survives reconnection and keeps the other participants visible', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1100, height: 800 },
    reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    await registerByApi(page, 'Anne Curseur masqué');
    const email = await registerByApi(reader, 'Camille Lecture du curseur');
    const created = await page.request.post('/api/boards/import', { data: {
      name: 'Curseur personnel', objects: [{ id: randomUUID(), type: 'sticky', text: 'Repère', x: -40, y: -70, w: 80, h: 60 }],
    } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await grantByApi(page, board.id, email, 'viewer');
    const before = await (await page.request.get(path)).json();
    const frames = [];
    const connections = [];
    await page.routeWebSocket(url => url.pathname === `${path}/live`, route => {
      connections.push(route);
      const peer = route.connectToServer();
      route.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'presence' || message.type === 'cursor-chat') frames.push(message);
        peer.send(raw);
      });
    });
    await Promise.all([page.goto(`/?board=${board.id}`), reader.goto(`/?board=${board.id}`)]);
    await Promise.all([expect(page.locator('#connection-status')).toContainText('En direct'), expect(reader.locator('#connection-status')).toContainText('En direct')]);
    const cursor = actor => actor.locator('canvas.canevif-canvas__surface[aria-hidden="true"]');
    const move = async (actor, offset) => {
      const surface = await actor.getByTestId('board-canvas').boundingBox();
      await actor.mouse.move(surface.x + surface.width / 2 + offset, surface.y + surface.height / 2);
      await settledPaint(actor);
    };
    const toggle = shared => setDisplayOption(page, 'Partager mon curseur', shared);
    const ownPresence = page.getByRole('menu', { name: 'Vos options de présence', exact: true });
    const openOwnPresence = async () => {
      await page.getByRole('button', { name: 'Anne Curseur masqué (vous)', exact: true }).click();
      await expect(ownPresence).toBeVisible();
    };
    const closeOwnPresence = async () => {
      await page.keyboard.press('Escape');
      await expect(ownPresence).toHaveCount(0);
    };
    await expect(reader.getByRole('group', { name: 'Présence : 2 personnes', exact: true })).toBeVisible();
    await move(page, -150);
    await expect.poll(() => sampleCursor(cursor(reader))).toEqual([true, false]);

    const chat = ownPresence.getByRole('menuitem', { name: 'Chat du curseur', exact: true });
    await openOwnPresence();
    await chat.click();
    const field = page.getByRole('textbox', { name: 'Message temporaire', exact: true });
    await field.fill('Message avant de masquer');
    await expect(reader.getByText('Message avant de masquer', { exact: true })).toBeVisible();
    await toggle(false);
    await expect.poll(() => sampleCursor(cursor(reader))).toEqual([false, false]);
    await expect(reader.getByText('Message avant de masquer', { exact: true })).toHaveCount(0);
    await expect(field).toHaveCount(0);
    await openOwnPresence();
    await expect(chat).toHaveCount(0);
    await closeOwnPresence();
    await expect.poll(() => frames.filter(item => item.type === 'presence').at(-1)).toMatchObject({ active: false, x: 0, y: 0 });
    expect(frames.filter(item => item.type === 'cursor-chat').at(-1)).toMatchObject({ text: '' });
    expect(frames.filter(item => item.type === 'cursor-chat').at(-1)).not.toHaveProperty('x');

    const hiddenFrom = frames.length;
    await move(page, 100);
    await move(page, -150);
    await page.getByTestId('board-canvas').press(',');
    await expect(field).toHaveCount(0);
    expect(frames.slice(hiddenFrom).filter(item => item.type === 'presence' && item.active)).toEqual([]);
    await expect.poll(() => sampleCursor(cursor(reader))).toEqual([false, false]);
    await move(reader, 100);
    await expect.poll(() => sampleCursor(cursor(page))).toEqual([false, true]);

    await connections.at(-1).close({ code: 1012, reason: 'Reconnect test' });
    await expect.poll(() => connections.length).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await move(page, -150);
    await expect.poll(() => sampleCursor(cursor(reader))).toEqual([false, false]);
    expect(frames.slice(hiddenFrom).filter(item => item.type === 'presence' && item.active)).toEqual([]);
    await expect(reader.getByRole('group', { name: 'Présence : 2 personnes', exact: true })).toBeVisible();

    await toggle(true);
    await openOwnPresence();
    await expect(chat).toBeVisible();
    await closeOwnPresence();
    await move(page, 100);
    await expect.poll(() => sampleCursor(cursor(reader))).toEqual([false, true]);
    expect(await (await page.request.get(path)).json()).toMatchObject({ revision: before.revision, objects: before.objects });
  } finally { await context.close(); }
});

/** Ouvre un tableau et relève chaque position envoyée aux autres. */
async function watchOwnPointer(page, objects) {
  const created = await page.request.post('/api/boards/import', { data: { name: 'Geste rapide', objects } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  const positions = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'presence') positions.push(message);
  }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const surface = await page.getByTestId('board-canvas').boundingBox();
  return { id: board.id, positions, middle: { x: surface.x + surface.width / 2, y: surface.y + surface.height / 2 } };
}

/** Posé après le minuteur de la page et pour plus longtemps, celui-ci ne se termine qu’après lui. */
const afterHeldPosition = page => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));

test('la dernière position d’un geste rapide est transmise, et quitter le tableau annule celle qui attend', async ({ page }) => {
  await registerByApi(page, 'Anne Geste rapide');
  const { positions, middle } = await watchOwnPointer(page, [{ id: randomUUID(), type: 'sticky', text: 'Repère', x: -40, y: -70, w: 80, h: 60 }]);
  const outside = await page.getByRole('button', { name: 'Options du tableau', exact: true }).boundingBox();

  await page.mouse.move(middle.x - 150, middle.y);
  await page.mouse.move(middle.x + 100, middle.y);
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: true, x: 100, y: 0 });

  await page.mouse.move(middle.x, middle.y);
  await page.mouse.move(middle.x - 150, middle.y);
  await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2);
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: false });
  await afterHeldPosition(page);
  expect(positions.at(-1)).toMatchObject({ active: false });

  // Envoi saturé : le retrait part quand même, une position attend.
  await page.mouse.move(middle.x, middle.y);
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: true, x: 0, y: 0 });
  await page.evaluate(() => {
    window.__buffered = 40_000;
    Object.defineProperty(WebSocket.prototype, 'bufferedAmount', { configurable: true, get: () => window.__buffered });
  });
  await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2);
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: false });
  await page.mouse.move(middle.x + 100, middle.y);
  await afterHeldPosition(page);
  expect(positions.at(-1)).toMatchObject({ active: false });
  await page.evaluate(() => { window.__buffered = 0; });
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: true, x: 100, y: 0 });
});

test('lancer une présentation retire le curseur des autres écrans, même si la souris bouge encore', async ({ page }) => {
  await registerByApi(page, 'Anne Présentation rapide');
  const { positions, middle } = await watchOwnPointer(page, [{ id: randomUUID(), type: 'frame', text: 'Ouverture', x: -200, y: -120, w: 400, h: 240 }]);
  await page.mouse.move(middle.x, middle.y);
  await expect.poll(() => positions.at(-1)).toMatchObject({ active: true });
  // Un mouvement à chaque tâche de la page : l’un d’eux tombe entre la demande et l’affichage.
  await page.getByTestId('board-canvas').evaluate((canvas, { x, y }) => {
    const { port1, port2 } = new MessageChannel();
    let step = 0;
    port1.onmessage = () => {
      if (document.querySelector('[aria-label="Zone présentée"]')) return;
      canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', clientX: x + step++ % 50, clientY: y }));
      port2.postMessage(null);
    };
    port2.postMessage(null);
  }, middle);
  await page.locator('#present-board').click();
  await expect(page.getByRole('combobox', { name: 'Zone présentée', exact: true })).toBeVisible();
  await afterHeldPosition(page);
  expect(positions.at(-1)).toMatchObject({ active: false });
});

test('un diagramme ou une présentation retire le curseur des autres écrans, et il revient à la fermeture', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Curseur'), registerByApi(reader, 'Lou Témoin')]);
    const { id, middle } = await watchOwnPointer(page, [{ id: randomUUID(), type: 'frame', text: 'Ouverture', x: -200, y: -120, w: 400, h: 240 }]);
    await grantByApi(page, id, email, 'viewer');
    await reader.goto('/?board=' + id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const cursorShown = () => reader.locator('canvas.canevif-canvas__surface[aria-hidden="true"]').evaluate(canvas => {
      if (canvas.hidden) return false;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value, index) => index % 4 === 3 && value >= 128);
    });
    // Tout se fait au clavier : la souris, posée sur le canevas, ne le quitte jamais.
    const back = page.getByRole('button', { name: 'Revenir au tableau', exact: true });
    await selectFromSearch(page, 'Ouverture', { properties: true, input: 'keyboard' });
    const diagram = page.getByRole('button', { name: 'Ouvrir le diagramme', exact: true });
    // En plein écran, le navigateur garde Échap pour lui.
    const present = async () => {
      await page.locator('#present-board').press('Enter');
      await leaveFullscreen(page, 'keyboard');
    };
    const activities = [
      { open: () => diagram.press('Enter'), shown: back },
      { open: present, shown: page.getByRole('combobox', { name: 'Zone présentée', exact: true }) },
    ];
    for (const [step, { open, shown }] of activities.entries()) {
      await page.mouse.move(middle.x + 10 * step, middle.y);
      await expect.poll(cursorShown).toBe(true);
      await open();
      await expect(shown).toBeVisible();
      await expect.poll(cursorShown, 'personne ne pointe plus le tableau').toBe(false);
      await page.keyboard.press('Escape');
      await expect(shown).toHaveCount(0);
      await page.mouse.move(middle.x + 10 * step, middle.y + 20);
      await expect.poll(cursorShown, 'le curseur revient au premier mouvement').toBe(true);
    }
  } finally { await context.close(); }
});

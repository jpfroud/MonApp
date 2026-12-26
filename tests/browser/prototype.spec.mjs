import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';
import { connectBoard } from '../product/support.mjs';

const dialogName = 'Prototype du tableau';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const player = view => view.getByRole('dialog', { name: dialogName, exact: true })
  .getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screenSelect = view => view.getByRole('combobox', { name: 'Écran du prototype', exact: true });
const screen = view => view.locator('.prototype-player__screen');

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function actualScreen(view, frame) {
  await expect(screenSelect(view)).toHaveValue(frame.id);
  await expect(view.getByRole('heading', { name: frame.text, exact: true })).toBeVisible();
  const image = view.getByRole('img', { name: `Aperçu de l’écran ${frame.text}`, exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/u);
  await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([frame.w * 2, frame.h * 2]);
  return image;
}

test('a board owner authors a prototype link and readers navigate without changing the board', async ({ page, browser, baseURL }) => {
  const [readerContext, strangerContext] = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }), browser.newContext({ baseURL }),
  ]);
  try {
    const [reader, stranger] = await Promise.all([readerContext.newPage(), strangerContext.newPage()]);
    const [, email] = await Promise.all([
      registerByApi(page, 'Noa Maquette'), registerByApi(reader, 'Lou Lecture'), registerByApi(stranger, 'Alix Hors tableau'),
    ]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 200, text: 'Accueil du parcours' };
    const last = { id: randomUUID(), type: 'frame', x: 550, y: 0, w: 300, h: 180, text: 'Confirmation' };
    const control = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 50, y: 50, w: 100, h: 70,
      frameParentId: first.id, text: 'Continuer <b>', fill: '#10c26f' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Parcours de recette', objects: [first, last, control] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const before = await snapshot(page, board.id);
    const location = `/?board=${board.id}`;
    const linkedObject = `${location}#object=${control.id}`;

    await page.goto(linkedObject);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(page);
    const target = page.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
    await expect(target).toHaveValue('');
    await expect(target.locator('option').filter({ hasText: last.text })).toHaveAttribute('value', last.id);
    await target.selectOption(last.id);
    const expected = { revision: before.revision + 1,
      objects: before.objects.map(object => object.id === control.id ? { ...object, prototypeTargetId: last.id } : object),
    };
    await expect.poll(() => snapshot(page, board.id)).toEqual(expected);

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Prévisualiser le prototype').click();
    await actualScreen(player(page), first);

    const deepLink = `${location}#prototype=${last.id}`;
    await Promise.all([reader.goto(deepLink), stranger.goto(deepLink)]);
    const readPlayer = player(reader);
    await actualScreen(readPlayer, last);
    const previous = button(readPlayer, 'Écran précédent');
    await expect(previous).toBeDisabled();
    await screenSelect(readPlayer).selectOption(first.id);
    const image = await actualScreen(readPlayer, first);
    const overlay = readPlayer.locator('.prototype-player__screen');
    const hotspot = button(overlay, control.text);
    await expect(hotspot).toBeVisible();
    const placement = await hotspot.evaluate(element => {
      const box = element.getBoundingClientRect();
      const container = element.parentElement.getBoundingClientRect();
      return [(box.left - container.left) / container.width * 100, (box.top - container.top) / container.height * 100,
        box.width / container.width * 100, box.height / container.height * 100];
    });
    for (const [index, value] of [12.5, 25, 25, 35].entries()) expect(placement[index]).toBeCloseTo(value, 1);
    // À côté du texte, dans le coin du bouton. A broad color range allows the JPEG encoder used by each browser to vary.
    const painted = await image.evaluate(element => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context.drawImage(element, element.naturalWidth * 0.14, element.naturalHeight * 0.28, 1, 1, 0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      return red < 65 && green > 145 && blue < 155 && alpha === 255;
    });
    expect(painted).toBe(true);
    await hotspot.click();
    await actualScreen(readPlayer, last);
    await previous.click();
    await actualScreen(readPlayer, first);

    await reader.goto(linkedObject);
    await showObjectProperties(reader);
    const readProperties = reader.getByRole('group', { name: 'Interaction du prototype', exact: true });
    await expect(readProperties.getByText(last.text, { exact: true })).toBeVisible();
    await expect(reader.getByRole('combobox', { name: 'Écran cible du prototype', exact: true })).toHaveCount(0);
    await expect(stranger.getByRole('alert').filter({ hasText: 'Tableau introuvable.' })).toBeVisible();
    await expect(player(stranger)).toHaveCount(0);
    expect((await stranger.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
    expect(await snapshot(page, board.id)).toEqual(expected);
  } finally {
    await Promise.all([readerContext.close(), strangerContext.close()]);
  }
});

test('a reader can toggle an authored checkbox in place using keyboard, click and touch', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Éditeur prototype'), registerByApi(reader, 'Lectrice prototype')]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 390, h: 640, text: 'Options de démonstration' };
    const last = { ...first, id: randomUUID(), x: 480, text: 'Confirmation' };
    const link = { id: randomUUID(), type: 'rect', x: 40, y: 70, w: 130, h: 54, text: 'Continuer', frameParentId: first.id,
      prototypeTargetId: last.id };
    const decorative = { id: randomUUID(), type: 'rect', x: 40, y: 150, w: 32, h: 32, text: 'Décorative', frameParentId: first.id };
    const opened = await page.request.post('/api/boards/import', { data: { name: 'Case de recette', objects: [first, last, link, decorative] } });
    expect(opened.status()).toBe(201);
    const { board } = await opened.json();
    await grantByApi(page, board.id, email, 'viewer');
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    const writes = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${path}/live`) return;
      socket.on('framesent', ({ payload }) => {
        const { type } = JSON.parse(String(payload));
        if (type === 'op' || type?.startsWith('op-batch')) writes.push(type);
      });
    });
    reader.on('request', request => {
      if (new URL(request.url()).pathname.startsWith(path) && !['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
    });

    await page.goto(`${url}#object=${first.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const above = await snapshot(page, board.id);
    await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Plus d’outils').click();
    await button(page.getByRole('group', { name: 'Plus d’outils', exact: true }), 'Composants de maquette').click();
    await button(page.getByRole('dialog', { name: 'Composants de maquette', exact: true }), 'Case à cocher interactive').click();
    await expect.poll(async () => (await snapshot(page, board.id)).revision).toBe(above.revision + 1);
    const { objects } = await snapshot(page, board.id);
    const control = objects.find(object => object.prototypeControl === 'checkbox');
    expect(control).toMatchObject({ type: 'rect', frameParentId: first.id, prototypeControl: 'checkbox' });

    const label = 'Activer les notifications';
    const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
    await showObjectProperties(page);
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(control.text);
    await page.getByTestId('board-canvas').press('Enter');
    const text = page.getByRole('textbox', { name: 'Texte de l’objet', exact: true });
    await expect(text).toBeFocused();
    await text.fill(label);
    await text.press('Control+Enter');
    await expect.poll(async () => (await snapshot(page, board.id)).objects.find(object => object.id === control.id)?.text).toBe(label);
    const before = await snapshot(page, board.id);

    await reader.goto(`${url}#prototype=${first.id}`);
    const readPlayer = player(reader);
    const image = await actualScreen(readPlayer, first);
    const raster = await image.getAttribute('src');
    const checkbox = screen(readPlayer).getByRole('checkbox', { name: label, exact: true });
    await expect(checkbox).not.toBeChecked();
    await expect(readPlayer.getByRole('checkbox', { name: decorative.text, exact: true })).toHaveCount(0);
    await checkbox.press('Space');
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeFocused();
    await checkbox.click();
    await expect(checkbox).not.toBeChecked();
    await checkbox.tap();
    await expect(checkbox).toBeChecked();
    await expect(screen(readPlayer).locator('.prototype-player__checkmark')).toHaveCSS('background-color', 'rgb(0, 91, 86)');
    const interactions = readPlayer.locator('.prototype-player__links');
    await interactions.getByText('Interactions de cet écran', { exact: true }).tap();
    const alternate = interactions.getByRole('checkbox', { name: label, exact: true });
    await expect(alternate).toBeChecked();
    await alternate.tap();
    await expect(checkbox).not.toBeChecked();
    await alternate.tap();
    await expect(checkbox).toBeChecked();
    await expect(screenSelect(readPlayer)).toHaveValue(first.id);
    await expect(image).toHaveAttribute('src', raster);
    const restart = button(readPlayer, 'Recommencer le prototype');
    await expect(restart).toBeEnabled();
    await restart.click();
    await expect(checkbox).not.toBeChecked();
    await button(screen(readPlayer), link.text).click();
    await actualScreen(readPlayer, last);
    expect(await snapshot(page, board.id)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('prototype readings isolate choices and a copied screen link starts a new reading', async ({ page, browser, baseURL }) => {
  const [contextA, contextB] = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  let writer;
  try {
    await contextA.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(value) { window.copiedPrototypeLink = value; },
      } });
    });
    const [readerA, readerB] = await Promise.all([contextA.newPage(), contextB.newPage()]);
    const [, emailA, emailB] = await Promise.all([
      registerByApi(page, 'Propriétaire de la maquette'),
      registerByApi(readerA, 'Premier lecteur'),
      registerByApi(readerB, 'Deuxième lecteur'),
    ]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 220, text: 'Préférences' };
    const second = { ...first, id: randomUUID(), x: 500, text: 'Confirmation' };
    const preference = { id: randomUUID(), type: 'rect', x: 50, y: 60, w: 175, h: 60,
      text: 'Recevoir un rappel', prototypeControl: 'checkbox', frameParentId: first.id };
    const confirmation = { ...preference, id: randomUUID(), x: 550, text: 'Valider le récapitulatif', frameParentId: second.id };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Lectures indépendantes', objects: [first, second, preference, confirmation] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, emailA, 'viewer');
    await grantByApi(page, board.id, emailB, 'viewer');
    const path = `/api/boards/${board.id}`;
    const location = `/?board=${board.id}`;
    const snapshotRevisions = [];
    let activeSocket;
    let pausedSocket;
    let pauseReconnect = false;
    function connectReader(socket) {
      activeSocket = socket;
      const upstream = socket.connectToServer();
      upstream.onMessage(message => {
        const event = JSON.parse(String(message));
        if (event.type === 'snapshot') snapshotRevisions.push(event.revision);
        socket.send(message);
      });
    }
    await readerB.routeWebSocket(url => url.pathname === `${path}/live`, socket => {
      if (pauseReconnect) pausedSocket = socket;
      else connectReader(socket);
    });
    const writes = [];
    for (const reader of [readerA, readerB]) {
      reader.on('websocket', socket => {
        if (new URL(socket.url()).pathname !== `${path}/live`) return;
        socket.on('framesent', ({ payload }) => {
          const { type } = JSON.parse(String(payload));
          if (type === 'op' || type?.startsWith('op-batch')) writes.push(type);
        });
      });
      reader.on('request', request => {
        if (new URL(request.url()).pathname.startsWith(path) && !['GET', 'HEAD'].includes(request.method())) {
          writes.push(request.method());
        }
      });
    }
    async function ownerState() {
      const history = await page.request.get(`${path}/history`);
      expect(history.status()).toBe(200);
      return { ...(await snapshot(page, board.id)), history: (await history.json()).history };
    }
    const checkbox = (view, name) => screen(view).getByRole('checkbox', { name, exact: true });
    const viewA = player(readerA);
    const viewB = player(readerB);
    const baseline = await ownerState();
    await Promise.all([readerA.goto(`${location}#object=${first.id}`), readerB.goto(`${location}#prototype=${first.id}`)]);
    await button(readerA, 'Options du tableau').click();
    await showBoardOptionsGroup(readerA, 'Vues et présentation');
    await button(readerA, 'Prévisualiser le prototype').click();
    await Promise.all([actualScreen(viewA, first), actualScreen(viewB, first)]);
    await checkbox(viewA, preference.text).press('Space');
    await expect(checkbox(viewA, preference.text)).toBeChecked();
    await expect(checkbox(viewB, preference.text)).not.toBeChecked();
    await Promise.all([viewA, viewB].map(async view => {
      await button(view, 'Écran suivant').click();
      await actualScreen(view, second);
    }));
    await checkbox(viewB, confirmation.text).click();
    await expect(checkbox(viewA, confirmation.text)).not.toBeChecked();
    await expect(checkbox(viewB, confirmation.text)).toBeChecked();
    await button(viewA, 'Copier le lien de cet écran').click();
    await expect(viewA.getByText('Lien copié.', { exact: true })).toBeVisible();
    const sharedSecond = new URL(await readerA.evaluate(() => window.copiedPrototypeLink));
    expect([...sharedSecond.searchParams]).toEqual([['board', board.id]]);
    expect([...new URLSearchParams(sharedSecond.hash.slice(1))]).toEqual([['prototype', second.id]]);
    await Promise.all([viewA, viewB].map(async view => {
      await button(view, 'Écran précédent').click();
      await actualScreen(view, first);
    }));
    await expect(checkbox(viewA, preference.text)).toBeChecked();
    await expect(checkbox(viewB, preference.text)).not.toBeChecked();

    await button(viewA, 'Copier le lien de cet écran').click();
    await expect(viewA.getByText('Lien copié.', { exact: true })).toBeVisible();
    const sharedFirst = new URL(await readerA.evaluate(() => window.copiedPrototypeLink));
    expect(sharedFirst.hash).toBe(`#prototype=${first.id}`);
    await readerA.evaluate(hash => { window.location.hash = hash; }, sharedFirst.hash);
    await expect(readerA).toHaveURL(sharedFirst.href);
    await actualScreen(viewA, first);
    await expect(checkbox(viewA, preference.text)).not.toBeChecked();
    await expect(button(viewA, 'Écran précédent')).toBeDisabled();

    await readerB.goto(sharedSecond.href);
    await actualScreen(viewB, second);
    await expect(checkbox(viewB, confirmation.text)).not.toBeChecked();
    await checkbox(viewB, confirmation.text).click();
    await readerB.reload();
    await actualScreen(viewB, second);
    await expect(checkbox(viewB, confirmation.text)).not.toBeChecked();
    await checkbox(viewB, confirmation.text).click();
    await button(viewB, 'Recommencer le prototype').click();
    await expect(checkbox(viewB, confirmation.text)).not.toBeChecked();
    expect(await ownerState()).toEqual(baseline);

    const renamed = 'Recevoir le nouveau rappel';
    const cookie = (await page.context().cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    writer = connectBoard(baseURL, board.id, cookie);
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    await checkbox(viewA, preference.text).click();
    async function renameObject(object, text) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch: { text } };
      writer.send({ type: 'op', op, draftScope });
      expect(await writer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({ type: 'op', op });
    }
    await renameObject(preference, renamed);
    await expect(checkbox(viewA, renamed)).toBeChecked();
    await button(viewA, 'Écran suivant').click();
    await actualScreen(viewA, second);
    await checkbox(viewA, confirmation.text).click();
    await checkbox(viewB, confirmation.text).click();
    const equalRevision = (await ownerState()).revision;
    expect(equalRevision).toBe(baseline.revision + 1);
    const previousSnapshots = snapshotRevisions.length;
    await activeSocket.close({ code: 4001, reason: 'Reconnecter le lecteur de recette' });
    await expect.poll(() => snapshotRevisions.slice(previousSnapshots)).toContain(equalRevision);
    await expect(readerB.locator('#connection-status')).toContainText('En direct');
    await expect(checkbox(viewB, confirmation.text)).toBeChecked();

    pauseReconnect = true;
    await activeSocket.close({ code: 4001, reason: 'Suspendre le lecteur de recette' });
    await expect.poll(() => Boolean(pausedSocket)).toBe(true);
    const finalLabel = 'Valider le nouveau récapitulatif';
    await renameObject(confirmation, finalLabel);
    await expect(checkbox(viewA, finalLabel)).toBeChecked();
    const afterRename = await ownerState();
    expect(afterRename.revision).toBe(equalRevision + 1);
    const snapshotsBeforeResume = snapshotRevisions.length;
    pauseReconnect = false;
    connectReader(pausedSocket);
    await expect.poll(() => snapshotRevisions.slice(snapshotsBeforeResume)).toContain(afterRename.revision);
    await expect(readerB.locator('#connection-status')).toContainText('En direct');
    await expect(checkbox(viewB, finalLabel)).not.toBeChecked();
    const revoked = await page.request.delete(`${path}/share`, { params: { email: emailA } });
    expect(revoked.status()).toBe(200);
    await expect(viewA).toHaveCount(0);
    expect((await readerA.request.get(path)).status()).toBe(404);
    await expect(checkbox(viewB, finalLabel)).not.toBeChecked();
    await checkbox(viewB, finalLabel).click();
    await expect(checkbox(viewB, finalLabel)).toBeChecked();
    expect(await ownerState()).toEqual(afterRename);
    expect(writes).toEqual([]);
  } finally {
    await writer?.close();
    await Promise.all([contextA.close(), contextB.close()]);
  }
});

test('a click draws the next screen at once, without waiting for the browser to be idle', async ({ page }) => {
  await registerByApi(page, 'Lectrice pressée');
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 220, text: 'Écran de départ' };
  const second = { ...first, id: randomUUID(), x: 500, text: 'Écran de confirmation' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Lecture rapide', objects: [first, second] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.addInitScript(() => {
    window.encodingTimes = [];
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      const started = performance.now();
      return encode.call(this, blob => {
        if (type === 'image/jpeg') window.encodingTimes.push(performance.now() - started);
        callback(blob);
      }, type, quality);
    };
  });
  await page.goto(`/?board=${board.id}#prototype=${first.id}`);
  const view = player(page);
  await actualScreen(view, first);
  await page.evaluate(() => { window.encodingTimes.length = 0; });
  for (const [command, frame] of [['Écran suivant', second], ['Écran précédent', first], ['Écran suivant', second]]) {
    await button(view, command).click();
    await actualScreen(view, frame);
  }
  // Entre deux écrans seulement, Chromium faisait attendre chaque image une seconde entière. La plus rapide des trois
  // suffit à le voir, même sur une machine chargée.
  const times = await page.evaluate(() => window.encodingTimes);
  expect(times).toHaveLength(3);
  expect(Math.min(...times)).toBeLessThan(900);
});

test('restarting clears a removed screen from the reading history even if it is restored', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let writer;
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire des écrans'), registerByApi(reader, 'Lecteur des écrans')]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 220, text: 'Écran de départ' };
    const second = { ...first, id: randomUUID(), x: 500, text: 'Écran de confirmation' };
    const control = { id: randomUUID(), type: 'rect', x: 550, y: 60, w: 175, h: 60,
      text: 'Accepter les notifications', prototypeControl: 'checkbox', frameParentId: second.id };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Historique de lecture', objects: [first, second, control] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const cookie = (await page.context().cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    writer = connectBoard(baseURL, board.id, cookie);
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    async function edit(change) {
      const op = { id: randomUUID(), ...change };
      writer.send({ type: 'op', op, draftScope });
      expect(await writer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({ type: 'op', op });
    }

    await reader.goto(`/?board=${board.id}#prototype=${first.id}`);
    const view = player(reader);
    await actualScreen(view, first);
    await button(view, 'Écran suivant').click();
    await actualScreen(view, second);
    const previous = button(view, 'Écran précédent');
    const restart = button(view, 'Recommencer le prototype');
    const checkbox = screen(view).getByRole('checkbox', { name: control.text, exact: true });
    await expect(previous).toBeEnabled();
    await checkbox.click();
    await edit({ kind: 'delete', objectId: first.id });
    await expect(previous).toBeDisabled();
    await restart.click();
    await expect(checkbox).not.toBeChecked();
    await edit({ kind: 'create', object: first });
    await expect(screenSelect(view).locator('option', { hasText: first.text })).toHaveCount(1);
    await expect(screenSelect(view)).toHaveValue(second.id);
    await expect(previous).toBeDisabled();
  } finally {
    await writer?.close();
    await context.close();
  }
});

test('a replaced reading keeps keyboard focus and waits for the earlier clipboard write', async ({ page }) => {
  await page.addInitScript(() => {
    const pending = [];
    window.prototypeClipboard = { pending, completed: [], release: () => pending.shift().resolve() };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText(value) {
        return new Promise(resolve => pending.push({ resolve: () => {
          window.prototypeClipboard.completed.push(value);
          resolve();
        } }));
      },
    } });
  });
  await registerByApi(page, 'Propriétaire du prototype');
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 220, text: 'Préférences' };
  const second = { ...first, id: randomUUID(), x: 500, text: 'Confirmation' };
  const preference = { id: randomUUID(), type: 'rect', x: 50, y: 60, w: 175, h: 60,
    text: 'Recevoir un rappel', prototypeControl: 'checkbox', frameParentId: first.id };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Changement de lecture', objects: [first, second, preference] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}#prototype=${first.id}`);
  const view = player(page);
  await actualScreen(view, first);
  const copy = button(view, 'Copier le lien de cet écran');
  await copy.click();
  await expect.poll(() => page.evaluate(() => window.prototypeClipboard.pending.length)).toBe(1);
  const preferenceControl = screen(view).getByRole('checkbox', { name: preference.text, exact: true });
  await preferenceControl.press('Space');
  await expect(preferenceControl).toBeFocused();
  const hash = `#prototype=${second.id}`;
  await page.evaluate(value => { window.location.hash = value; }, hash);
  await actualScreen(view, second);
  await expect.soft(view.getByRole('heading', { name: second.text, exact: true })).toBeFocused();
  await expect.soft(copy).toBeDisabled();
  await page.evaluate(() => window.prototypeClipboard.release());
  await expect(copy).toBeEnabled();
  await expect(view.getByText('Lien copié.', { exact: true })).toHaveCount(0);
  await copy.click();
  await expect.poll(() => page.evaluate(() => window.prototypeClipboard.pending.length)).toBe(1);
  await page.evaluate(() => window.prototypeClipboard.release());
  await expect(view.getByText('Lien copié.', { exact: true })).toBeVisible();
  const completed = await page.evaluate(() => window.prototypeClipboard.completed);
  expect(completed.map(value => new URL(value).hash)).toEqual([`#prototype=${first.id}`, hash]);
});

test('a delayed raster cannot reactivate a deleted checkbox recreated within one delivery', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let peer;
  try {
    await context.addInitScript(() => {
      const callbacks = [];
      const animationFrames = [];
      let held = 0;
      let holdFrames = false;
      const encode = HTMLCanvasElement.prototype.toBlob;
      const requestFrame = window.requestAnimationFrame;
      window.requestAnimationFrame = callback => requestFrame.call(window, time => {
        if (holdFrames) animationFrames.push(() => callback(time));
        else callback(time);
      });
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (type !== 'image/jpeg' || !held) return encode.call(this, callback, type, quality);
        held--;
        encode.call(this, blob => callbacks.push(() => callback(blob)), type, quality);
      };
      window.prototypeRasterFixture = {
        hold: amount => { held = amount; },
        waiting: () => callbacks.length,
        release: () => callbacks.shift()?.(),
        pauseFrames: () => { holdFrames = true; },
        resumeFrames: () => {
          holdFrames = false;
          animationFrames.splice(0).forEach(callback => callback());
        },
      };
    });
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Éditeur du rendu'), registerByApi(reader, 'Lectrice du rendu')]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 390, h: 450, text: 'Écran du rendu' };
    const control = { id: randomUUID(), type: 'rect', x: 40, y: 50, w: 220, h: 54, text: 'Confirmer', frameParentId: first.id, prototypeControl: 'checkbox' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Course du rendu', objects: [first, control] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const path = `/api/boards/${board.id}`;
    const lifecycle = [];
    await reader.routeWebSocket(url => url.pathname === `${path}/live`, downstream => {
      const upstream = downstream.connectToServer();
      upstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'op' && (message.op.kind === 'delete' && message.op.objectId === control.id
          || message.op.kind === 'create' && message.op.object.id === control.id)) {
          lifecycle.push(message);
          if (lifecycle.length === 2) downstream.send(JSON.stringify({ type: 'ops', operations: lifecycle }));
          return;
        }
        downstream.send(wire);
      });
    });

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    peer = connectBoard(baseURL, board.id, `canevif_session=${session.value}`);
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    async function write(body) {
      const op = { id: randomUUID(), ...body };
      peer.send({ type: 'op', op, draftScope });
      const receipt = await peer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(receipt).toMatchObject({ type: 'op', op });
    }

    await reader.goto(`/?board=${board.id}#prototype=${first.id}`);
    const readPlayer = player(reader);
    await actualScreen(readPlayer, first);
    const checkbox = name => screen(readPlayer).getByRole('checkbox', { name, exact: true });
    await checkbox(control.text).check();
    await expect(checkbox(control.text)).toBeChecked();
    await reader.evaluate(() => window.prototypeRasterFixture.hold(2));
    const intermediate = 'Rendu remplacé';
    await write({ kind: 'update', objectId: control.id, patch: { text: intermediate } });
    const waiting = () => reader.evaluate(() => window.prototypeRasterFixture.waiting());
    const release = () => reader.evaluate(() => window.prototypeRasterFixture.release());
    await expect.poll(waiting).toBe(1);
    await reader.evaluate(() => window.prototypeRasterFixture.pauseFrames());
    await write({ kind: 'delete', objectId: control.id });
    await write({ kind: 'create', object: control });
    await expect.poll(() => lifecycle.length).toBe(2);
    expect(lifecycle[1].revision).toBe(lifecycle[0].revision + 1);
    await expect(checkbox(control.text)).toHaveCount(0);
    await release();
    await expect.poll(waiting).toBe(1);
    await expect(checkbox(intermediate)).toHaveCount(0);
    await expect(checkbox(control.text)).toHaveCount(0);
    await release();
    await expect(checkbox(control.text)).toBeVisible();
    await expect(checkbox(control.text)).not.toBeChecked();
    await reader.evaluate(() => window.prototypeRasterFixture.resumeFrames());
  } finally {
    await peer?.close();
    await context.close();
  }
});

test('dragging a prototype link on the canvas saves only its destination and supports cancellation and undo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Noa Liaison');
  const first = { id: randomUUID(), type: 'frame', x: -380, y: -170, w: 340, h: 280, text: 'Départ du prototype' };
  const last = { id: randomUUID(), type: 'frame', x: 25, y: -170, w: 320, h: 280, layer: 5, text: 'Écran de confirmation' };
  // Elle dépasse de l’écran visé : une zone entourée passerait devant, quel que soit son calque.
  const behind = { id: randomUUID(), type: 'frame', x: 135, y: -60, w: 140, h: 190, layer: 2, text: 'Zone arrière plus petit' };
  const inside = { id: randomUUID(), type: 'frame', x: 40, y: 20, w: 70, h: 60, layer: 1, text: 'Zone entourée' };
  const control = { id: randomUUID(), type: 'rect', x: -310, y: -65, w: 130, h: 62, text: 'Continuer', frameParentId: first.id };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Liaison visuelle', objects: [first, last, control, behind, inside] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const view = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: view })).status()).toBe(200);
  let liveView;
  const sent = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') liveView = message.view;
      if (message.type === 'op' || message.type === 'op-batch') sent.push(message);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => liveView).toMatchObject(view);

  const canvas = page.getByTestId('board-canvas');
  async function point(object) {
    return canvas.evaluate((surface, { object, view }) => {
      const rect = surface.getBoundingClientRect();
      return {
        x: rect.left + surface.clientWidth / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
        y: rect.top + surface.clientHeight / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
      };
    }, { object, view });
  }
  const source = await point(control);
  await page.mouse.click(source.x, source.y);
  const panel = await showObjectProperties(page);
  const properties = panel.getByRole('group', { name: 'Interaction du prototype', exact: true });
  const choose = properties.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
  const arm = button(properties, 'Relier sur le canevas');
  const cancel = button(properties, 'Annuler la liaison');
  const changedNotice = page.getByText('Le contrôle ou l’écran a changé. Relancez la liaison.', { exact: true });
  await expect(choose).toHaveValue('');
  const initial = await snapshot(page, board.id);

  async function beginDrag(destination = last) {
    await arm.click();
    await expect(cancel).toBeVisible();
    const [from, to] = await Promise.all([point(control), point(destination)]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
  }

  await beginDrag();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(cancel).toHaveCount(0);
  await expect(changedNotice).toHaveCount(0);
  expect(await snapshot(page, board.id)).toEqual(initial);
  expect(sent).toHaveLength(0);

  const origin = new URL(page.url()).origin;
  const session = (await page.context().cookies(origin)).find(cookie => cookie.name === 'canevif_session');
  expect(Boolean(session)).toBe(true);
  const peer = connectBoard(origin, board.id, `canevif_session=${session.value}`);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    await beginDrag();
    last.text = 'Confirmation actualisée';
    const op = { id: randomUUID(), kind: 'update', objectId: last.id, patch: { text: last.text } };
    peer.send({ type: 'op', op, draftScope });
    const committed = await peer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(committed).toMatchObject({ type: 'op', revision: initial.revision + 1, op });
    await expect(choose.locator('option').filter({ hasText: last.text })).toHaveCount(1);
    await page.mouse.up();
    await expect(cancel).toHaveCount(0);
    await expect(changedNotice).toBeVisible();
    await expect(choose).toHaveValue('');
    expect(sent).toHaveLength(0);
  } finally { await peer.close(); }

  const before = await snapshot(page, board.id);
  expect(before).toEqual({ revision: initial.revision + 1,
    objects: initial.objects.map(object => object.id === last.id ? { ...object, text: last.text } : object) });

  await beginDrag();
  expect(await snapshot(page, board.id)).toEqual(before);
  await page.mouse.up();
  await expect(cancel).toHaveCount(0);
  await expect(choose).toHaveValue(last.id);
  const updated = before.objects.map(object => object.id === control.id ? { ...object, prototypeTargetId: last.id } : object);
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 1, objects: updated });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ type: 'op', op: { objectId: control.id, patch: { prototypeTargetId: last.id }, expectedPrototypeTargetId: null } });
  expect(liveView).toMatchObject(view);

  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Prévisualiser le prototype').click();
  await actualScreen(player(page), first);
  await button(player(page).locator('.prototype-player__screen'), control.text).click();
  await actualScreen(player(page), last);
  await page.keyboard.press('Escape');
  await expect(player(page)).toHaveCount(0);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await snapshot(page, board.id)).objects.find(object => object.id === control.id)?.prototypeTargetId).toBeNull();
  await expect.poll(async () => (await snapshot(page, board.id)).revision).toBe(before.revision + 2);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 3, objects: updated });

  await beginDrag(first);
  await page.mouse.up();
  await expect(choose).toHaveValue(first.id);
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 4,
    objects: updated.map(object => object.id === control.id ? { ...object, prototypeTargetId: first.id } : object) });

  // Une zone entourée se dessine devant celle qui l’entoure : c’est elle que l’on vise, même sur un calque inférieur.
  await beginDrag(inside);
  await page.mouse.up();
  await expect(choose).toHaveValue(inside.id);
  await expect.poll(() => snapshot(page, board.id)).toEqual({ revision: before.revision + 5,
    objects: updated.map(object => object.id === control.id ? { ...object, prototypeTargetId: inside.id } : object) });
});

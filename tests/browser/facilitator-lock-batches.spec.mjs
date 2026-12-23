import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseLockTypes, chooseContextCommand, contextCommand, grantByApi, openBoardHistory, openFacilitation, registerByApi as registerApiOnly, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const label = 'Verrou d’animation';
const reserved = card => card.getByRole('radio', { name: 'Seulement les animateurs', exact: true });
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog', { name: label, exact: true });
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const animatorsOnly = 'Seuls les animateurs peuvent déverrouiller';
const levels = page => button(page, 'Options de verrouillage');
const level = page => page.getByRole('menu', { name: 'Options de verrouillage', exact: true }).getByRole('menuitemradio', { name: animatorsOnly, exact: true });
const undo = page => button(page, 'Annuler (Ctrl+Z)');

async function fixture(page, types = ['sticky', 'text'], ordinary = -1) {
  await registerByApi(page, 'Animation des consignes');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id };
  const objects = types.map((type, i) => ({
    id: randomUUID(), type, text: 'Repère ' + (i + 1), locked: i === ordinary,
    x: -315 + (i % 5) * 156, y: -70 + Math.floor(i / 5) * 137, w: 138, h: 105,
  }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Préparer les supports', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => {
    const response = await page.request.get(path, { headers });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const before = await read();
  const isBatch = url => url.pathname === path + '/object-lock' && url.searchParams.get('facilitator') === '1';
  const calls = [];
  page.on('request', request => {
    if (isBatch(new URL(request.url()))) calls.push({ method: request.method(), data: request.postDataJSON() });
  });
  async function check(delta, modes) {
    await expect.poll(async () => (await read()).revision).toBe(before.revision + delta);
    const current = await read();
    expect(current.revision).toBe(before.revision + delta);
    expect(current.objects).toEqual(before.objects.map((object, i) => ({ ...object, locked: modes[i] !== 'open' })));
    for (const [i, object] of before.objects.entries()) {
      if (object.type === 'rect') continue;
      const response = await page.request.get(path + '/object-lock/' + object.id, { headers });
      expect(response.status()).toBe(200);
      expect((await response.json()).mode).toBe(modes[i]);
    }
  }
  return { id, path, headers, objects, before, read, isBatch, calls, check };
}

async function selectAll(page, { id, objects }) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+Shift+a');
  await canvas.press('Shift+F10');
  await chooseContextCommand(menu(page), 'Propriétés');
  await expect(page.getByRole('complementary', { name: 'Propriétés' })
    .getByText(objects.length + ' objets', { exact: true })).toBeVisible();
  return canvas;
}

async function clickFirst(canvas, board, button = 'left') {
  const box = await canvas.boundingBox();
  const { x, y, w, h } = board.objects[0];
  await canvas.click({ button, position: { x: box.width / 2 + x + w / 2, y: box.height / 2 + y + h / 2 } });
}

async function checkOrdinaryOnly(page, canvas) {
  await expect(button(page, 'Verrouiller la sélection')).toBeVisible();
  await expect(levels(page)).toHaveCount(0);
  await canvas.press('Shift+F10');
  await expect(await contextCommand(menu(page), 'Verrouiller')).toBeVisible();
  await expect(await contextCommand(menu(page), animatorsOnly)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await canvas.press('Control+Shift+s');
  await expect(dialog(page)).toHaveCount(0);
}

async function families(page) {
  await openFacilitation(page, 'Verrouiller des objets');
  return page.getByRole('dialog', { name: 'Verrouiller des objets', exact: true });
}

test('barre, menu et clavier réservent aux animateurs les verrous de trois types, verrou ordinaire compris', async ({ page, browser, baseURL }, testInfo) => {
  const board = await fixture(page, ['sticky', 'text', 'ellipse', 'sticky'], 3);
  const editor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await grantByApi(page, board.id, await registerByApi(editor, 'Édition des supports'), 'editor');
    const remote = await selectAll(editor, board);
    await checkOrdinaryOnly(editor, remote);
    await page.bringToFront();
    const canvas = await selectAll(page, board);
    const revision = async delta => {
      await expect.poll(async () => (await board.read()).revision).toBe(board.before.revision + delta);
    };
    const open = ['open', 'open', 'open', 'open'];
    const reserved = ['facilitator', 'facilitator', 'facilitator', 'facilitator'];
    await levels(page).click();
    await expect(level(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(level(page)).toHaveCount(0);
    await board.check(0, ['open', 'open', 'open', 'ordinary']);
    expect(board.calls).toEqual([]);

    await clickFirst(canvas, board, 'right');
    await expect(await contextCommand(menu(page), animatorsOnly)).toBeVisible();
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('protection-selection.png') });
    await (await contextCommand(menu(page), animatorsOnly)).press('Enter');
    await revision(5);
    const release = button(editor, 'Déverrouiller la sélection');
    await expect(release).toBeVisible();
    await expect(levels(editor)).toHaveCount(0);
    await release.click();
    await expect(editor.getByText('Le propriétaire doit lever le verrou d’animation dans les propriétés de l’objet.', { exact: true })).toBeVisible();
    await board.check(5, reserved);

    await button(page, 'Déverrouiller la sélection').click();
    await expect(button(editor, 'Verrouiller la sélection')).toBeVisible();
    await revision(9);
    await board.check(9, open);
    await canvas.press('Meta+Shift+s');
    await expect(button(page, 'Déverrouiller la sélection')).toBeVisible();
    await revision(13);
    await board.check(13, reserved);
    await button(page, 'Déverrouiller la sélection').click();
    await expect(button(page, 'Verrouiller la sélection')).toBeVisible();
    await revision(17);
    await levels(page).click();
    await level(page).click();
    await revision(21);
    await board.check(21, reserved);
    await expect(dialog(page)).toHaveCount(0);
    expect(board.calls.map(({ method, data }) => data.mode ?? method)).toEqual(['POST', 'POST', 'facilitator', 'POST', 'open',
      'POST', 'facilitator', 'POST', 'open', 'POST', 'facilitator']);
  } finally { await editor.close(); }
});

test('la famille complète exclut la commande si un rectangle reste sélectionné et garde les trois états après filtrage', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text', 'text', 'rect'], 1);
  const canvas = await selectAll(page, board);
  await checkOrdinaryOnly(page, canvas);
  await canvas.press('Escape');
  await clickFirst(canvas, board);
  await canvas.press('Control+Shift+s');
  await expect(button(page, 'Déverrouiller la note')).toBeVisible();

  const group = await families(page);
  await expect(button(group, 'Verrouiller 2 objets')).toBeVisible();
  await expect(reserved(group)).toBeDisabled();
  await expect(group.getByText(/À retirer du choix : Formes \(1\)/u)).toBeVisible();
  await chooseLockTypes(group, ['Post-it', 'Textes']);
  await expect(group.getByText('2 objets déjà verrouillés, sans changement.', { exact: true })).toBeVisible();
  await reserved(group).check();
  await button(group, 'Verrouiller 1 objet').press('Space');
  await expect(page.getByText('1 objet verrouillé.', { exact: true })).toBeVisible();
  await board.check(2, ['facilitator', 'ordinary', 'facilitator', 'open']);
  // Un objet seul passe par son propre verrou, jamais par un lot.
  expect(board.calls).toEqual([]);
});

test('un ajout dans la famille pendant l’appui oblige à relire la portée du verrou', async ({ page, browser, baseURL }) => {
  const board = await fixture(page);
  const editor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await grantByApi(page, board.id, await registerByApi(editor, 'Ajout en atelier'), 'editor');
    const remote = await selectAll(editor, board);
    await remote.press('Escape');
    await page.bringToFront();
    await selectAll(page, board);
    const group = await families(page);
    await reserved(group).check();
    await button(group, 'Verrouiller 2 objets').hover();
    await page.mouse.down();
    try {
      await remote.dblclick({ position: { x: 140, y: 120 } });
      await expect(editor.getByTestId('canvas-text-editor')).toBeFocused();
      await editor.keyboard.press('Escape');
      await expect(button(group, 'Verrouiller 3 objets')).toBeEnabled();
    } finally { await page.mouse.up(); }
    await expect(button(group, 'Verrouiller 3 objets')).toBeEnabled();
    expect(board.calls).toEqual([]);
    expect((await board.read()).objects.map(object => Boolean(object.locked))).toEqual([false, false, false]);
    await button(group, 'Verrouiller 3 objets').click();
    await expect.poll(async () => (await board.read()).objects.map(object => Boolean(object.locked))).toEqual([true, true, true]);
    expect(board.calls.map(call => call.method)).toEqual(['POST', 'PUT']);
    expect(board.calls[1].data).toMatchObject({ mode: 'facilitator' });
    expect(board.calls[1].data.objectIds).toHaveLength(3);
  } finally { await editor.close(); }
});

test('un serveur antérieur garde le verrou ordinaire dans la sélection et dans l’atelier', async ({ page }) => {
  const board = await fixture(page);
  let removed = false;
  await page.routeWebSocket(url => url.pathname === board.path + '/live', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const frame = JSON.parse(String(raw));
      if (frame.type !== 'snapshot') return socket.send(raw);
      removed = frame.facilitatorLockBatches === true;
      delete frame.facilitatorLockBatches;
      socket.send(JSON.stringify(frame));
    });
  });
  const canvas = await selectAll(page, board);
  expect(removed).toBe(true);
  await checkOrdinaryOnly(page, canvas);
  const group = await families(page);
  await expect(reserved(group)).toBeDisabled();
  await expect(group.getByText('Ce choix n’est pas disponible pour le moment.', { exact: true })).toBeVisible();
  await button(group, 'Verrouiller 2 objets').click();
  await expect.poll(async () => (await board.read()).revision).toBe(board.before.revision + 2);
  await board.check(2, ['ordinary', 'ordinary']);
  expect(board.calls).toEqual([]);
});

test('la sélection de 33 objets reste entière et le filtre permet de protéger les 32 textes', async ({ page }) => {
  const board = await fixture(page, ['sticky', ...Array(32).fill('text')]);
  const canvas = await selectAll(page, board);
  await expect(button(page, 'Verrouiller la sélection')).toBeVisible();
  await expect(levels(page)).toHaveCount(0);
  await canvas.press('Control+Shift+s');
  await expect(dialog(page)).toHaveCount(0);
  const group = await families(page);
  await expect(button(group, 'Verrouiller 33 objets')).toBeEnabled();
  await chooseLockTypes(group, ['Textes']);
  await reserved(group).check();
  await button(group, 'Verrouiller 32 objets').click();
  await expect(page.getByText('32 objets verrouillés.', { exact: true })).toBeVisible();
  expect(board.calls.map(call => call.method)).toEqual(['POST', 'PUT']);
  const { revision, objects } = await board.read();
  expect(revision).toBe(board.before.revision + 32);
  expect(objects).toEqual(board.before.objects.map(object => ({ ...object, locked: object.type === 'text' })));
});

async function prepareEditor(page, request, board) {
  await grantByApi(page, board.id, await registerApiOnly({ request }, 'Édition simultanée'), 'editor');
  const { user } = await (await request.get('/api/auth/me')).json();
  const { draftScope } = await (await request.get(board.path)).json();
  return async locked => {
    const { revision } = await board.read();
    const response = await request.post(board.path + '/object-lock', {
      headers: { 'X-MonApp-Account': user.id },
      data: { selection: true, requestId: randomUUID(), draftScope, observedRevision: revision,
        items: board.objects.map(object => ({ objectId: object.id, expectedLocked: !locked, locked })) },
    });
    expect(response.status()).toBe(201);
  };
}

for (const source of ['barre', 'menu']) {
  test(source + ' · poser puis lever les verrous pendant l’appui invalide le geste', async ({ page, request }) => {
    const board = await fixture(page);
    const change = await prepareEditor(page, request, board);
    const canvas = await selectAll(page, board);
    await openBoardHistory(page);
    const activity = delta => page.getByRole('heading', { name: 'Activité · Révision ' + (board.before.revision + delta), exact: true });
    await expect(activity(0)).toBeVisible();
    if (source === 'menu') await canvas.press('Shift+F10');
    else await levels(page).click();
    const control = source === 'menu' ? await contextCommand(menu(page), animatorsOnly) : level(page);
    await control.hover();
    await page.mouse.down();
    try {
      await change(true);
      await expect(activity(2)).toBeVisible();
      await change(false);
      await expect(activity(4)).toBeVisible();
      if (source === 'menu') await expect(control).toBeVisible();
      else {
        await expect(control).toHaveCount(0);
        await expect(levels(page)).toBeVisible();
      }
    } finally { await page.mouse.up(); }
    await expect(page.getByText('La sélection a changé. Rouvrez le verrou d’animation.', { exact: true })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(board.calls).toEqual([]);
    await board.check(4, ['open', 'open']);
    await canvas.press('Control+Shift+s');
    await expect.poll(async () => (await board.read()).revision).toBe(board.before.revision + 6);
    await board.check(6, ['facilitator', 'facilitator']);
    expect(board.calls[0].data.observedRevision).toBe(board.before.revision + 4);
  });
}

test('la confirmation refuse une cible modifiée puis rétablie après l’aperçu', async ({ page, request }) => {
  const board = await fixture(page);
  const change = await prepareEditor(page, request, board);
  const canvas = await selectAll(page, board);
  await page.route(board.isBatch, async route => {
    if (route.request().method() === 'PUT') {
      await change(true);
      await change(false);
    }
    await route.continue();
  });
  const result = page.waitForResponse(response => board.isBatch(new URL(response.url())) && response.request().method() === 'PUT');
  await canvas.press('Control+Shift+s');
  expect((await result).status()).toBe(409);
  expect(board.calls.map(call => call.method)).toEqual(['POST', 'PUT']);
  expect(board.calls[1].data.observedRevision).toBe(board.before.revision);
  await board.check(4, ['open', 'open']);
  await expect(button(page, 'Reprendre la confirmation')).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});

for (const disconnect of [false, true]) {
  const loss = disconnect ? 'réponse et connexion perdues' : 'réponse perdue';
  test(loss + ' · la reprise retrouve le reçu exact sans rejouer les opérations, puis s’annule', async ({ page }) => {
    const board = await fixture(page);
    const snapshots = [];
    let firstSocket;
    if (disconnect) {
      await page.routeWebSocket(url => url.pathname === board.path + '/live', socket => {
        firstSocket ??= socket;
        const server = socket.connectToServer();
        server.onMessage(raw => {
          const frame = JSON.parse(String(raw));
          // La mise à jour n’arrive que dans l’instantané de la nouvelle connexion.
          if (socket === firstSocket && (frame.type === 'op' || frame.type === 'ops')) return;
          if (frame.type === 'snapshot') snapshots.push({ revision: frame.revision, role: frame.board.role, scope: frame.draftScope });
          socket.send(raw);
        });
      });
    }
    const receipts = [];
    let resume = false;
    await page.route(board.isBatch, async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      receipts.push((await response.json()).receipt);
      if (firstSocket && receipts.length === 1) await firstSocket.close({ code: 4001, reason: 'Connexion interrompue' });
      if (!resume) return route.abort('failed');
      await route.fulfill({ response });
    });
    const canvas = await selectAll(page, board);
    await canvas.press('Control+Shift+s');
    if (disconnect) {
      await expect.poll(() => snapshots).toHaveLength(2);
      expect(snapshots[1]).toEqual({ revision: board.before.revision + 2, role: 'owner', scope: snapshots[0].scope });
      await expect(page.locator('#connection-status')).toContainText('En direct');
    }
    const retry = button(page, 'Reprendre la confirmation');
    await expect(retry).toBeEnabled();
    await board.check(2, ['facilitator', 'facilitator']);
    const lost = receipts.length;
    expect(lost).toBeGreaterThan(0);
    resume = true;
    await retry.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(receipts).toHaveLength(lost + 1);
    const [previewCall, written, ...retries] = board.calls;
    expect(previewCall.method).toBe('POST');
    expect(written.method).toBe('PUT');
    expect(written.data).toEqual({ ...previewCall.data, mode: 'facilitator', version: expect.stringMatching(/^[a-f0-9]{64}$/u),
      requestId: expect.any(String) });
    expect(retries).toEqual(Array(lost).fill(written));
    expect(receipts).toEqual(Array(lost + 1).fill({ requestId: written.data.requestId, changed: 2,
      firstRevision: board.before.revision + 1, lastRevision: board.before.revision + 2 }));
    await board.check(2, ['facilitator', 'facilitator']);
    await page.unroute(board.isBatch);
    await undo(page).click();
    await expect.poll(async () => (await board.read()).revision).toBe(board.before.revision + 4);
    await board.check(4, ['open', 'open']);
    await expect(undo(page)).toBeDisabled();
  });
}

test('annuler « Seuls les animateurs » rend les verrous ordinaires remplacés, puis rétablir les reprend', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text', 'ellipse', 'sticky'], 3);
  const canvas = await selectAll(page, board);
  const before = ['open', 'open', 'open', 'ordinary'];
  const reserved = ['facilitator', 'facilitator', 'facilitator', 'facilitator'];
  const modes = expected => expect.poll(async () => Promise.all(board.objects.map(async object => {
    const response = await page.request.get(board.path + '/object-lock/' + object.id, { headers: board.headers });
    return (await response.json()).mode;
  }))).toEqual(expected);
  await canvas.press('Control+Shift+s');
  await modes(reserved);
  await expect(dialog(page)).toHaveCount(0);
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await modes(before);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await modes(reserved);
});

for (const initial of ['ordinary', 'open']) {
  test(`annuler « Seuls les animateurs » sur un seul post-it rend son état ${initial === 'open' ? 'libre' : 'verrouillé'}`, async ({ page }) => {
    const board = await fixture(page, ['sticky'], initial === 'ordinary' ? 0 : -1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await clickFirst(page.getByTestId('board-canvas'), board);
    const mode = async () => (await (await page.request.get(board.path + '/object-lock/' + board.objects[0].id, { headers: board.headers })).json()).mode;
    await levels(page).click();
    await level(page).click();
    await expect.poll(mode).toBe('facilitator');
    await expect(undo(page)).toBeEnabled();
    await undo(page).click();
    await expect.poll(mode).toBe(initial);
    await expect(undo(page)).toBeDisabled();
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(mode).toBe('facilitator');
  });
}

test('annuler refuse de remplacer un verrou changé depuis par une autre session', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text'], 1);
  const canvas = await selectAll(page, board);
  await canvas.press('Control+Shift+s');
  await expect(undo(page)).toBeEnabled();
  const lockPath = board.path + '/object-lock/' + board.objects[0].id;
  const { generation, token } = await (await page.request.get(lockPath, { headers: board.headers })).json();
  const { draftScope } = await board.read();
  expect((await page.request.put(lockPath, { headers: board.headers, data: {
    operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: token, mode: 'open' } })).status()).toBe(200);
  const { revision } = await board.read();
  await undo(page).click();
  await expect(page.getByText('Les verrous ont changé depuis. Cette étape ne peut plus être reprise.', { exact: true })).toBeVisible();
  await expect(undo(page)).toBeDisabled();
  expect((await board.read()).revision).toBe(revision);
});

test('un lot de 33 objets se réserve aux animateurs en deux écritures et se libère d’un geste', async ({ page }) => {
  const board = await fixture(page, Array(33).fill('text'));
  const canvas = await selectAll(page, board);
  await canvas.press('Escape');
  const group = await families(page);
  await reserved(group).check();
  await button(group, 'Verrouiller 33 objets').click();
  await expect(page.getByText('33 objets verrouillés.', { exact: true })).toBeVisible();
  await board.check(33, Array(33).fill('facilitator'));
  expect(board.calls.filter(call => call.method === 'PUT').map(call => call.data.objectIds.length)).toEqual([31, 2]);
  await openFacilitation(page, 'Déverrouiller des objets');
  await button(page, 'Déverrouiller 33 objets').click();
  await expect(page.getByText('33 objets déverrouillés.', { exact: true })).toBeVisible();
  await board.check(66, Array(33).fill('open'));
});

test('une réponse perdue après le retrait d’un verrou ordinaire laisse une seule étape à annuler', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text'], 1);
  const canvas = await selectAll(page, board);
  await page.route(board.isBatch, async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    await route.fetch();
    await route.abort('failed');
  });
  await canvas.press('Control+Shift+s');
  await expect(button(page, 'Reprendre la confirmation')).toBeEnabled();
  await page.unroute(board.isBatch);
  await button(page, 'Reprendre la confirmation').click();
  await expect(dialog(page)).toHaveCount(0);
  await board.check(3, ['facilitator', 'facilitator']);
  await undo(page).click();
  await expect.poll(async () => (await board.read()).revision).toBe(board.before.revision + 6);
  await board.check(6, ['open', 'ordinary']);
  await expect(undo(page)).toBeDisabled();
});

test('annuler attend la fin d’un changement de niveau', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text'], 1);
  const canvas = await selectAll(page, board);
  const held = Promise.withResolvers(), release = Promise.withResolvers();
  await page.route(board.isBatch, async route => {
    if (route.request().method() === 'PUT') { held.resolve(); await release.promise; }
    await route.continue();
  });
  await canvas.press('Control+Shift+s');
  await held.promise;
  await expect(undo(page)).toBeDisabled();
  await canvas.press('Control+z');
  release.resolve();
  // L’annulation demandée pendant le changement part ensuite : chaque objet retrouve son niveau d’avant.
  await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();
  await board.check(6, ['open', 'ordinary']);
});

test('réserver puis libérer un seul objet n’empêche pas d’annuler le verrou du lot précédent', async ({ page }) => {
  const board = await fixture(page);
  const canvas = await selectAll(page, board);
  const mode = async index => (await (await page.request.get(board.path + '/object-lock/' + board.objects[index].id, { headers: board.headers })).json()).mode;
  await canvas.press('Control+Shift+l');
  await board.check(2, ['ordinary', 'ordinary']);
  await canvas.press('Escape');
  await clickFirst(canvas, board);
  await levels(page).click();
  await level(page).click();
  await expect.poll(() => mode(0)).toBe('facilitator');
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect.poll(() => mode(0)).toBe('ordinary');
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect.poll(async () => [await mode(0), await mode(1)]).toEqual(['open', 'open']);
});

const modesOf = async (page, board) => Promise.all(board.objects.map(async object =>
  (await (await page.request.get(board.path + '/object-lock/' + object.id, { headers: board.headers })).json()).mode));

test('après deux rétablissements, annuler reprend d’abord le dernier changement de verrou', async ({ page }) => {
  const board = await fixture(page);
  const canvas = await selectAll(page, board);
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  const expectModes = mode => expect.poll(() => modesOf(page, board)).toEqual([mode, mode]);
  const click = async (control, mode) => {
    await expect(control).toBeEnabled();
    await control.click();
    await expectModes(mode);
  };
  await canvas.press('Control+Shift+l');
  await expectModes('ordinary');
  // La page doit avoir traité la réponse : avant, elle refuse le niveau suivant et le dit.
  await expect(undo(page)).toBeEnabled();
  await canvas.press('Control+Shift+s');
  await expectModes('facilitator');
  await click(undo(page), 'ordinary');
  await click(undo(page), 'open');
  await click(redo, 'ordinary');
  await click(redo, 'facilitator');
  await expect(redo).toBeDisabled();
  await click(undo(page), 'ordinary');
  await click(undo(page), 'open');
  await expect(undo(page)).toBeDisabled();
});

test('un objet supprimé entre-temps retire l’étape de verrou sans bloquer la précédente', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text', 'sticky']);
  const canvas = await selectAll(page, board);
  await canvas.press('Escape');
  await clickFirst(canvas, board);
  await levels(page).click();
  await level(page).click();
  await expect.poll(() => modesOf(page, board)).toEqual(['facilitator', 'open', 'open']);
  await expect(undo(page)).toBeEnabled();
  await canvas.press('Control+Shift+a');
  await canvas.press('Control+Shift+s');
  await expect.poll(() => modesOf(page, board)).toEqual(['facilitator', 'facilitator', 'facilitator']);

  const lost = board.objects[1];
  const lockPath = board.path + '/object-lock/' + lost.id;
  const { generation, token } = await (await page.request.get(lockPath, { headers: board.headers })).json();
  const { draftScope } = await board.read();
  expect((await page.request.put(lockPath, { headers: board.headers, data: {
    operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: token, mode: 'open' } })).status()).toBe(200);
  const other = await page.context().newPage();
  await other.goto('/?board=' + board.id);
  await expect(other.locator('#connection-status')).toContainText('En direct');
  const surface = other.getByTestId('board-canvas');
  await clickFirst(surface, { objects: [lost] });
  await surface.press('Delete');
  await expect.poll(async () => (await board.read()).objects.some(({ id }) => id === lost.id)).toBe(false);
  await other.close();

  const { revision } = await board.read();
  await undo(page).click();
  await expect(undo(page)).toBeEnabled();
  expect((await board.read()).revision).toBe(revision);
  await undo(page).click();
  const first = board.path + '/object-lock/' + board.objects[0].id;
  await expect.poll(async () => (await (await page.request.get(first, { headers: board.headers })).json()).mode).toBe('open');
  await expect(undo(page)).toBeDisabled();
  // L’étape devenue impossible n’a rien changé au troisième objet.
  expect(await modesOf(page, { ...board, objects: [board.objects[0], board.objects[2]] })).toEqual(['open', 'facilitator']);
});

test('une annulation coupée au milieu garde son étape et reprend là où elle s’est arrêtée', async ({ page }) => {
  const board = await fixture(page, ['sticky', 'text', 'sticky'], 2);
  const canvas = await selectAll(page, board);
  await canvas.press('Control+Shift+s');
  await expect.poll(() => modesOf(page, board)).toEqual(['facilitator', 'facilitator', 'facilitator']);
  // Les protections sont levées, puis la remise du verrou ordinaire n’atteint pas le serveur.
  const ordinary = url => url.pathname === board.path + '/object-lock' && !url.search;
  let attempts = 0;
  await page.route(ordinary, route => { attempts++; return route.abort('failed'); });
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(page.getByText('Les verrous n’ont été repris qu’en partie. Vous pouvez réessayer.', { exact: true })).toBeVisible();
  expect(attempts).toBe(2);
  expect(await modesOf(page, board)).toEqual(['open', 'open', 'open']);
  await page.unroute(ordinary);
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect.poll(() => modesOf(page, board)).toEqual(['open', 'open', 'ordinary']);
  await expect(undo(page)).toBeDisabled();
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(() => modesOf(page, board)).toEqual(['facilitator', 'facilitator', 'facilitator']);
});

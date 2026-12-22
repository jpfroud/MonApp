import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';
import { connectBoard } from '../product/support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });
const outline = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
const action = view => button(properties(view), 'Insérer une étape');

function scene() {
  const from = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 40, y: 80, w: 100, h: 60, text: 'Départ' };
  const to = { ...from, id: randomUUID(), type: 'ellipse', shape: 'ellipse', x: 320, text: 'Arrivée' };
  const edge = { id: randomUUID(), type: 'connector', fromId: from.id, toId: to.id, x: 90, y: 110, w: 280, h: 0,
    lineAnchors: 'outline', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 280, y: 0 }] };
  return [from, to, edge];
}

async function install(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Diagramme de recette', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function open(page, id, object) {
  await page.goto('/?board=' + id + (object ? '#object=' + object : ''));
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (object) await showObjectProperties(page);
}

async function showOutline(page) {
  const plan = await openBoardSearch(page, 'keyboard');
  await plan.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill('');
  return plan;
}

async function selectConnectionFromPlan(page) {
  const plan = await showOutline(page);
  const query = plan.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await query.fill('Connecteur');
  await query.press('Enter');
  await expect(plan.getByRole('navigation', { name: 'Résultats de recherche', exact: true })).toContainText('Résultat 1 sur 1');
  await showObjectProperties(page);
  await expect(properties(page).getByRole('heading', { name: 'Propriétés', exact: true })).toBeFocused();
}

async function snapshot(page, id) {
  const response = await page.request.get('/api/boards/' + id);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

test('the editor inserts a native step from the keyboard, the reader sees one coherent graph, and history reverses it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Aline Liaison'), registerByApi(reader, 'Camille Lecture')]);
    const [from, to, edge] = scene();
    const id = await install(page, [from, to, edge]);
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([open(page, id), open(reader, id)]);
    await selectConnectionFromPlan(reader);
    await expect(action(reader)).toHaveCount(0);
    const readerOutline = await showOutline(reader);
    await page.bringToFront();
    await selectConnectionFromPlan(page);
    const before = await snapshot(reader, id);

    await action(page).focus();
    await expect(action(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await snapshot(reader, id)).revision).toBe(before.revision + 3);
    await expect(properties(page).getByRole('heading', { name: 'Propriétés', exact: true })).toBeFocused();
    await expect(properties(page).getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue('198');
    await expect(readerOutline.getByRole('button').filter({ hasText: 'Étape' })).toBeVisible();

    const after = await snapshot(reader, id);
    const step = after.objects.find(object => object.type === 'rect' && object.text === 'Étape');
    expect(step).toMatchObject({ x: 198, y: 88, w: 64, h: 44 });
    expect(after.objects.find(object => object.id === edge.id)).toMatchObject({
      fromId: step.id, toId: to.id, lineStartArrow: 'none', lineEndArrow: 'arrow', linePattern: 'dashed',
    });
    expect(after.objects.find(object => object.type === 'connector' && object.id !== edge.id)).toMatchObject({
      fromId: from.id, toId: step.id, lineStartArrow: 'arrow', lineEndArrow: 'none', linePattern: 'dashed',
    });

    await button(page, 'Annuler (Ctrl+Z)').press('Enter');
    await expect.poll(async () => (await snapshot(reader, id)).revision).toBe(before.revision + 6);
    expect((await snapshot(reader, id)).objects).toEqual(before.objects);
    await expect(readerOutline.getByRole('button').filter({ hasText: 'Étape' })).toHaveCount(0);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').press('Enter');
    await expect.poll(async () => (await snapshot(reader, id)).revision).toBe(before.revision + 9);
    const redone = (await snapshot(reader, id)).objects;
    expect(redone.find(object => object.id === edge.id).fromId).not.toBe(step.id);
    await expect(readerOutline.getByRole('button').filter({ hasText: 'Étape' })).toBeVisible();
  } finally { await context.close(); }
});

test('the properties panel explains an ineligible label or elbow and leaves the graph untouched', async ({ page }) => {
  await registerByApi(page, 'Sol Liaison');
  const [from, to, edge] = scene();
  for (const [properties, reason] of [[{ text: 'À vérifier' }, /étiquetés/u], [{ lineRoute: 'elbow' }, /sans coude/u]]) {
    const id = await install(page, [from, to, { ...edge, ...properties }]);
    await open(page, id, edge.id);
    await expect(action(page)).toBeDisabled();
    await expect(action(page)).toHaveAccessibleDescription(reason);
    const before = await snapshot(page, id);
    await action(page).press('Enter');
    expect(await snapshot(page, id)).toEqual(before);
  }
});

async function expectUnloadGuard(page, blocked) {
  expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(blocked);
}

test('a private workshop refusal keeps the original insertion nonce and protects navigation until confirmation', async ({ page }) => {
  await registerByApi(page, 'Sol Atelier');
  const [from, to, edge] = scene();
  const id = await install(page, [from, to, edge]);
  const path = '/api/boards/' + id;
  const command = path + '/connector-steps';
  const calls = [];
  const firstGate = Promise.withResolvers();
  await page.route(url => url.pathname === command, async route => {
    calls.push(route.request().postDataJSON());
    if (calls.length === 1) await firstGate.promise;
    await route.continue();
  });
  const putRound = async data => {
    const response = await page.request.post(path + '/private-workshop', { data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  await open(page, id, edge.id);
  const before = await snapshot(page, id);
  await action(page).press('Enter');
  try {
    await expect.poll(() => calls).toHaveLength(1);
    await expectUnloadGuard(page, true);
    await button(page, 'Mes tableaux').first().press('Enter');
    await expect(page.locator('#board-app')).toBeVisible();
    await expect(page.getByText('Confirmez la commande de connecteur avant de quitter le tableau.', { exact: true })).toBeVisible();
    const round = await putRound({ action: 'start', anonymous: true, allowOthersToClose: false });
    const refused = page.waitForResponse(response => new URL(response.url()).pathname === command && response.status() === 409);
    firstGate.resolve();
    expect((await (await refused).json()).code).toBe('connector_step_private_workshop');
    await expect(button(page, 'Confirmer la commande')).toBeDisabled();
    await expectUnloadGuard(page, true);
    expect(await snapshot(page, id)).toEqual(before);
    await putRound({ action: 'close', roundId: round.round.id });
    await expect(button(page, 'Confirmer la commande')).toBeEnabled();
    await button(page, 'Confirmer la commande').press('Enter');
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect((await snapshot(page, id)).revision).toBe(before.revision + 3);
    await expectUnloadGuard(page, false);
  } finally { firstGate.resolve(); }
});

async function installOrganizationBoard(page, baseURL, objects, beforeCreate) {
  async function post(url, data) {
    const response = await page.request.post(url, { data });
    expect(response.status()).toBe(201);
    return response.json();
  }
  const { organization } = await post('/api/organizations', { name: 'Organisation Reconnexion' });
  const { space } = await post('/api/organizations/' + organization.id + '/spaces', { name: 'Salle de recette' });
  await beforeCreate?.(organization, space);
  const { board } = await post('/api/boards', { name: 'Reconnexion du connecteur', spaceId: space.id });
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { name, value } = (await page.context().cookies()).find(cookie => cookie.name === 'monapp_session');
  const setup = connectBoard(baseURL, board.id, name + '=' + value, [['account', user.id]]);
  try {
    await setup.open;
    const { draftScope } = await setup.next(message => message.type === 'snapshot');
    for (const object of objects) {
      const op = { id: randomUUID(), kind: 'create', object };
      setup.send({ type: 'op', op, draftScope });
      await setup.next(message => message.op?.id === op.id);
    }
  } finally { await setup.close(); }
  return board.id;
}

test('a held receipt delivered after same-scope reconnection remains confirmable and restores undo', async ({ page, baseURL }) => {
  await registerByApi(page, 'Sol Reconnexion');
  const [from, to, edge] = scene();
  const id = await installOrganizationBoard(page, baseURL, [from, to, edge]);
  const path = '/api/boards/' + id;
  const command = path + '/connector-steps';
  const requests = [];
  const snapshots = [];
  let firstSocket;
  let receivedStatus;
  const firstGate = Promise.withResolvers();
  await page.routeWebSocket(url => url.pathname === path + '/live', downstream => {
    firstSocket ??= downstream;
    const upstream = downstream.connectToServer();
    upstream.onMessage(wire => {
      const frame = JSON.parse(String(wire));
      if (frame.type === 'snapshot') snapshots.push(frame.draftScope);
      downstream.send(wire);
    });
  });
  await page.route(url => url.pathname === command, async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length !== 1) return route.continue();
    const response = await route.fetch();
    receivedStatus = response.status();
    await firstGate.promise;
    await route.fulfill({ response });
  });

  await open(page, id, edge.id);
  const before = await snapshot(page, id);
  await action(page).press('Enter');
  try {
    await expect.poll(() => receivedStatus).toBe(201);
    const inserted = await snapshot(page, id);
    expect(inserted.revision).toBe(before.revision + 3);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await expectUnloadGuard(page, true);
    await firstSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
    await expect.poll(() => snapshots).toHaveLength(2);
    expect(snapshots[1]).toBe(snapshots[0]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    firstGate.resolve();
    await expect(button(page, 'Confirmer la commande')).toBeEnabled();
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await expectUnloadGuard(page, true);
    await button(page, 'Confirmer la commande').press('Enter');
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    expect(requests[1]).toEqual(requests[0]);
    expect(await snapshot(page, id)).toEqual(inserted);
    await expectUnloadGuard(page, false);
    await button(page, 'Annuler (Ctrl+Z)').press('Enter');
    await expect.poll(async () => (await snapshot(page, id)).revision).toBe(before.revision + 6);
    expect((await snapshot(page, id)).objects).toEqual(before.objects);
  } finally { firstGate.resolve(); }
});

async function holdCommittedConnectorStep(page, endpoint) {
  await page.evaluate(endpoint => {
    const nativeFetch = window.fetch.bind(window);
    const gate = Promise.withResolvers();
    const held = { status: 0, delivered: false, aborted: false, release: gate.resolve };
    window.heldConnectorStep = held;
    window.fetch = async (input, options) => {
      const response = await nativeFetch(input, options);
      if (held.status || new URL(input, location.href).pathname !== endpoint || options?.method !== 'POST') return response;
      // Buffer the real server receipt so it can still arrive after the transport is aborted.
      const body = await response.text();
      held.status = response.status;
      options.signal.addEventListener('abort', () => { held.aborted = true; }, { once: true });
      await gate.promise;
      held.delivered = true;
      return new Response(body, { status: response.status, headers: response.headers });
    };
  }, endpoint);
}

test('a connector-step receipt preserves newly chosen focus and keeps undo keyboard-accessible', async ({ page }) => {
  await registerByApi(page, 'Sol Focus');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const [from, to, edge] = scene();
  const id = await install(page, [from, to, edge]);
  const endpoint = '/api/boards/' + id + '/connector-steps';
  const requests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === endpoint && request.method() === 'POST') requests.push(request.postDataJSON().action);
  });
  await open(page, id, edge.id);
  await expect(action(page)).toBeEnabled();
  await holdCommittedConnectorStep(page, endpoint);
  const before = await snapshot(page, id);
  const keepFocus = button(page, 'Réduire le zoom');
  const undo = button(page, 'Annuler (Ctrl+Z)');
  try {
    await action(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.heldConnectorStep.status)).toBe(201);
    await expect(undo).toBeDisabled();
    await keepFocus.focus();
    await expect(keepFocus).toBeFocused();
    await page.evaluate(() => { window.heldConnectorStep.release(); });
    await expect(properties(page).getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue('198');
    // Let the centering effect run after the step's properties commit.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(keepFocus).toBeFocused();
    await expect(undo).toBeEnabled();
    expect(await snapshot(page, id)).toMatchObject({ revision: before.revision + 3 });
    await undo.focus();
    await expect(undo).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await snapshot(page, id)).revision).toBe(before.revision + 6);
    expect((await snapshot(page, id)).objects).toEqual(before.objects);
    expect(requests).toEqual(['insert', 'undo']);
  } finally { await page.evaluate(() => { window.heldConnectorStep.release(); }); }
});

for (const withdrawal of ['classification', 'viewer role']) {
  test('a held connector receipt stops blocking navigation after a durable ' + withdrawal + ' change', async ({ page: owner, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
    try {
      const editor = await context.newPage();
      await Promise.all([registerByApi(owner, 'Sol Classification'), registerByApi(editor, 'Claude Édition')]);
      const { user: ownerAccount } = await (await owner.request.get('/api/auth/me')).json();
      const { user: editorAccount } = await (await editor.request.get('/api/auth/me')).json();
      const headers = { 'X-MonApp-Account': ownerAccount.id };
      const label = { id: 'controlled', name: 'Diffusion ciblée', description: '', color: 'amber', guidelineUrl: null };
      let adminPath, memberPath, initialVersion;
      async function publishPolicy(expectedVersion, restrictReplication) {
        const draft = await owner.request.put(adminPath, {
          headers, data: { expectedVersion, catalog: { labels: [{ ...label, restrictReplication }], defaultId: label.id } },
        });
        expect(draft.status()).toBe(200);
        const { state } = await draft.json();
        const published = await owner.request.post(adminPath + '/publish', { headers, data: { expectedVersion: state.version } });
        expect(published.status()).toBe(200);
        return (await published.json()).state.version;
      }
      const objects = scene();
      const id = await installOrganizationBoard(owner, baseURL, objects, async (organization, space) => {
        const orgPath = '/api/organizations/' + organization.id;
        adminPath = orgPath + '/classification';
        memberPath = '/api/spaces/' + space.id + '/members/' + editorAccount.id;
        const invite = await owner.request.post(orgPath + '/invites', { headers });
        expect(invite.status()).toBe(201);
        const { token } = await invite.json();
        expect((await editor.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
        expect((await owner.request.put(memberPath, { headers, data: { role: 'editor' } })).status()).toBe(200);
        if (withdrawal === 'classification') initialVersion = await publishPolicy(0, false);
      });
      const endpoint = '/api/boards/' + id + '/connector-steps';
      const calls = [];
      editor.on('request', request => {
        if (new URL(request.url()).pathname === endpoint) calls.push(request.postDataJSON());
      });

      await open(editor, id, objects[2].id);
      await holdCommittedConnectorStep(editor, endpoint);
      const before = await snapshot(owner, id);
      await action(editor).press('Enter');
      await expect.poll(() => editor.evaluate(() => window.heldConnectorStep.status)).toBe(201);
      const inserted = await snapshot(owner, id);
      expect(inserted.revision).toBe(before.revision + 3);
      await expectUnloadGuard(editor, true);

      if (withdrawal === 'classification') {
        await publishPolicy(initialVersion, true);
        await expect(action(editor)).toBeDisabled();
        await expect(action(editor)).toHaveAccessibleDescription('La classification réserve cette action au propriétaire.');
      } else {
        expect((await owner.request.put(memberPath, { headers, data: { role: 'viewer' } })).status()).toBe(200);
        await expect(action(editor)).toHaveCount(0);
      }
      await expect(editor.getByText('Vos droits actuels ne permettent plus de confirmer la commande de connecteur.', { exact: true })).toBeVisible();
      await expect(button(editor, 'Confirmer la commande')).toHaveCount(0);
      await expectUnloadGuard(editor, false);
      expect(await editor.evaluate(() => window.heldConnectorStep.aborted)).toBe(true);
      await editor.evaluate(async () => {
        window.heldConnectorStep.release();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      expect(await editor.evaluate(() => window.heldConnectorStep.delivered)).toBe(true);
      if (withdrawal === 'classification') await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeDisabled();
      else {
        await expect(editor.locator('.board-access-mode')).toHaveText('Lecture seule');
        await expect(button(editor, 'Annuler (Ctrl+Z)')).toHaveCount(0);
      }
      await button(editor, 'Mes tableaux').first().press('Enter');
      await expect(editor.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
      expect(calls).toHaveLength(1);
      expect(await snapshot(owner, id)).toEqual(inserted);
    } finally { await context.close(); }
  });
}


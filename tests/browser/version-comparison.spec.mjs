import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, openBoardHistory, registerByApi, openBoardSearch, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const compareLabel = 'Comparer au tableau actuel';
const recomputeLabel = 'Recalculer la comparaison';

function sticky(text, x = 0) {
  return { id: randomUUID(), type: 'sticky', text, x, y: 0, w: 200, h: 140 };
}

test('the owner compares only the confirmed revision, pages changes and loses the preview on transfer', async ({ browser, baseURL, page }) => {
  const successorContext = await browser.newContext({ baseURL });
  let peer;
  try {
    const successor = await successorContext.newPage();
    const [, successorEmail] = await Promise.all([registerByApi(page, 'Ciel Historique'), registerByApi(successor, 'Léo Successeur')]);
    const { user: nextOwner } = await (await successor.request.get('/api/auth/me')).json();
    const changed = sticky('Dernier titre enregistré');
    const removed = sticky('Retrait confirmé', -260);
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Comparaison de révisions', objects: [changed, removed] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    await grantByApi(page, board.id, successorEmail, 'editor');
    const name = 'État enregistré';
    expect((await page.request.post(path + '/versions', { data: { name } })).status()).toBe(201);
    const { revision: baseRevision } = await (await page.request.get(path)).json();

    const literal = '<img src=x onerror=alert(1)>';
    let releaseEdit;
    await page.routeWebSocket(url => url.pathname === path + '/live', route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        const data = JSON.parse(String(message));
        if (!releaseEdit && data.type === 'op' && data.op?.patch?.text === literal) {
          releaseEdit = () => server.send(message);
          return;
        }
        server.send(message);
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^Dernier titre enregistré/u }).click();
    const input = page.getByRole('textbox', { name: 'Texte', exact: true });
    await showObjectProperties(page);
    await input.fill(literal);
    await input.blur();
    await expect.poll(() => Boolean(releaseEdit)).toBe(true);
    await expect(page.locator('#connection-status')).toContainText('Synchronisation');

    await openBoardHistory(page);
    const open = button(page, 'Aperçu de la version ' + name);
    await open.click();
    const preview = page.getByRole('dialog', { name, exact: true });
    const panel = preview.getByRole('region', { name: 'Comparaison avec le tableau actuel', exact: true });
    await expect(panel.getByText(literal, { exact: true })).toHaveCount(0);
    await button(panel, compareLabel).click();
    await expect(panel.getByText('Révision comparée ' + baseRevision, { exact: true })).toBeVisible();
    await expect(panel.getByText('Aucun changement d’objet.', { exact: true })).toBeVisible();

    releaseEdit();
    await expect(panel.getByText(/Le tableau a changé depuis cette comparaison/u)).toBeVisible();
    await expect(panel.getByText(literal, { exact: true })).toHaveCount(0);
    const cookie = (await successorContext.cookies(baseURL)).find(item => item.name === 'monapp_session');
    expect(cookie).toBeTruthy();
    peer = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value);
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    async function write(fields) {
      const op = { id: randomUUID(), ...fields };
      peer.send({ type: 'op', op, draftScope });
      const result = await peer.next(item => item.op?.id === op.id || item.opId === op.id);
      expect(result.type).toBe('op');
      return result.revision;
    }
    await write({ kind: 'delete', objectId: removed.id });
    let updatedRevision;
    for (let index = 0; index < 21; index++) updatedRevision = await write({ kind: 'create', object: sticky('Objet ajouté ' + (index + 1), index * 205) });
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(async () => (await (await page.request.get(path)).json()).revision).toBe(updatedRevision);
    // The full scene is delivered over WebSocket independently of the final receipt on the peer.
    await expect(async () => {
      await button(panel, recomputeLabel).click();
      await expect(panel.getByText('Révision comparée ' + updatedRevision, { exact: true })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 5_000 });
    const list = panel.getByRole('list', { name: 'Objets comparés', exact: true });
    await expect(button(panel, 'Ajoutés (21)')).toHaveAttribute('aria-pressed', 'true');
    await expect(list.getByRole('listitem')).toHaveCount(20);
    await button(panel, 'Suivant').click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByText('Objet ajouté 21', { exact: true })).toBeVisible();

    await button(panel, 'Modifiés (1)').click();
    await expect(list.getByText('Dernier titre enregistré', { exact: true })).toBeVisible();
    await expect(list.getByText(literal, { exact: true })).toBeVisible();
    await expect(list.locator('img')).toHaveCount(0);
    await button(panel, 'Retirés (1)').click();
    await expect(list.getByText('Retrait confirmé', { exact: true })).toBeVisible();
    await button(preview, 'Fermer').click();
    await expect(open).toBeFocused();
    await open.click();
    await expect(button(panel, compareLabel)).toBeVisible();
    await expect(list).toHaveCount(0);
    await button(panel, compareLabel).click();
    await expect(list.getByRole('listitem')).toHaveCount(20);

    expect((await page.request.post(path + '/ownership', { data: { userId: nextOwner.id } })).status()).toBe(200);
    await expect(preview).toHaveCount(0);
  } finally {
    await peer?.close();
    await successorContext.close();
  }
});

test('an expired organization proof removes an open comparison before a socket close', async ({ page }) => {
  await registerByApi(page, 'Noa Comparaison SSO');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const note = sticky('Note de recette sous preuve');
  const response = await page.request.post('/api/boards/import', {
    data: { name: 'Tableau de recette SSO', objects: [note] },
  });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = '/api/boards/' + board.id;
  const name = 'Version sous preuve';
  expect((await page.request.post(path + '/versions', { data: { name } })).status()).toBe(201);
  // A synthetic budget exercises the production dual-clock expiry with a connected socket.
  const budget = 30_000;
  await page.addInitScript(({ userId, boardId, organizationId, key, budget }) => {
    const network = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(String(input), location.origin);
      if (url.origin === location.origin && url.pathname === '/api/auth/oidc/config') {
        return Promise.resolve(Response.json({ enabled: true, linked: true }));
      }
      if (url.origin === location.origin && url.pathname === '/api/boards/' + boardId + '/local-data-key') {
        const { purpose, draftScope } = JSON.parse(init.body);
        if (purpose === 'outbox' && new Headers(init.headers).get('X-MonApp-Account') === userId) {
          return Promise.resolve(Response.json({ mode: 'sso', userId, boardId, organizationId, purpose, draftScope,
            keyId: 'clock-test-comparison-key', key, leaseMs: budget }));
        }
      }
      return network(input, init);
    };
  }, { userId: user.id, boardId: board.id, organizationId: randomUUID(), key: Buffer.alloc(32, 18).toString('base64url'), budget });
  await page.routeWebSocket(url => url.pathname === path + '/live', route => {
    const server = route.connectToServer();
    server.onMessage(message => {
      const data = JSON.parse(String(message));
      route.send(data.type === 'snapshot' ? JSON.stringify({ ...data, organizationProofRemainingMs: budget }) : message);
    });
  });
  await page.clock.install();
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openBoardHistory(page);
  await button(page, 'Aperçu de la version ' + name).click();
  const preview = page.getByRole('dialog', { name, exact: true });
  const panel = preview.getByRole('region', { name: 'Comparaison avec le tableau actuel', exact: true });
  await button(panel, compareLabel).click();
  await expect(panel.getByText('Aucun changement d’objet.', { exact: true })).toBeVisible();
  await page.clock.fastForward(budget + 500);
  await expect(preview).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toHaveCount(0);
});


test('the owner confirms restoring just the saved text of an existing note', async ({ page }) => {
  await registerByApi(page, 'Eli Rétablissement');
  const first = sticky('Note avant sauvegarde');
  const sibling = sticky('Autre note stable', 300);
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Rétablissement ciblé', objects: [first, sibling] },
  });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const path = '/api/boards/' + board.id;
  const saved = await page.request.post(path + '/versions', { data: { name: 'Texte sauvegardé' } });
  expect(saved.status()).toBe(201);
  await page.goto('/?board=' + board.id + '#object=' + first.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const note = page.getByRole('textbox', { name: 'Texte', exact: true });
  await showObjectProperties(page);
  await note.fill('Version courante de la note');
  await note.blur();
  const scene = async () => await (await page.request.get(path)).json();
  await expect.poll(async () => (await scene()).revision).toBe(1);

  await openBoardHistory(page);
  await button(page, 'Aperçu de la version Texte sauvegardé').click();
  const preview = page.getByRole('dialog', { name: 'Texte sauvegardé', exact: true });
  const comparison = preview.getByRole('region', { name: 'Comparaison avec le tableau actuel', exact: true });
  await button(comparison, compareLabel).click();
  const restore = button(comparison, 'Rétablir le texte');
  await expect(restore).toBeVisible();
  await restore.click();
  const choice = comparison.getByRole('group', { name: 'Confirmer le rétablissement du texte', exact: true });
  const cancel = button(choice, 'Annuler');
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(restore).toBeFocused();
  expect((await scene()).revision).toBe(1);

  await restore.click();
  await button(choice, 'Confirmer le rétablissement').click();
  await expect(comparison.getByText('Texte de la note rétabli.', { exact: true })).toBeVisible();
  await expect(button(comparison, compareLabel)).toBeFocused();
  const { revision, objects } = await scene();
  expect(revision).toBe(2);
  expect(objects.find(object => object.id === first.id)).toEqual(first);
  expect(objects.find(object => object.id === sibling.id)).toEqual(sibling);
});

import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { sealedName } from '../../server/former-name.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showObjectProperties } from './support.mjs';

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const selectView = view => view.getByRole('combobox', { name: 'Vue enregistrée', exact: true });
const search = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function viewRows(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open('canevif-table-views', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.transaction.abort();
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction('views').objectStore('views').getAll();
        request.onsuccess = () => resolve(request.result.map(row => ({
          id: row.id, scope: row.scope, iv: [...row.iv], ciphertext: [...new Uint8Array(row.ciphertext)],
        })));
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  });
}

test('migrates a saved Kanban view to protected storage and removes its projection on proof expiry', async ({ context, page, baseURL }) => {
  await registerByApi(page, 'Compte de recette vues');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Vues d’équipe de recette' } }), 201);
  const { space } = await json(await page.request.post('/api/organizations/' + organization.id + '/spaces', { data: { name: 'Espace privé de recette' } }), 201);
  const { board } = await json(await page.request.post('/api/boards', { data: { name: 'Recette grille locale', spaceId: space.id } }), 201);
  const table = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 500, h: 300,
    text: serializeTableText([['Equipe', 'Priorité'], ['Azur', '1'], ['Ocre', '2']]) };
  const cookie = (await context.cookies(baseURL)).find(item => item.name === 'canevif_session');
  const writer = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value);
  let generation;
  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    const operation = { id: randomUUID(), kind: 'create', object: table };
    writer.send({ type: 'op', draftScope, op: operation });
    ({ revision: generation } = await writer.next(message => message.type === 'op' && message.op.id === operation.id));
  } finally { await writer.close(); }

  const endpoint = '/api/boards/' + board.id + '/local-data-key';
  const address = '/?board=' + board.id + '#object=' + table.id;
  const keyId = randomBytes(24).toString('base64url');
  const key = randomBytes(32).toString('base64url');
  const name = 'Confidentiel de recette';
  const scope = [user.id, board.id, table.id, generation];
  const protectedScope = [...scope, 'sso', keyId];
  const requests = [];
  let mode = 'ordinary';
  let leaseMs = 3_000;
  await context.route(url => url.pathname === endpoint, async route => {
    const request = route.request();
    if (request.postDataJSON()?.purpose !== 'table-views') return route.fallback();
    requests.push({ method: request.method(), body: request.postDataJSON(), pin: await request.headerValue('x-canevif-account') });
    if (mode === 'ordinary') return route.fallback();
    if (mode === 'denied') return route.fulfill({ status: 403, json: { code: 'organization_sso_required' } });
    return route.fulfill({ json: { mode: 'sso', userId: user.id, boardId: board.id, organizationId: organization.id,
      purpose: 'table-views', keyId, key, leaseMs } });
  });

  async function openViews(tab) {
    if (tab.url() === new URL(address, baseURL).href) await tab.reload();
    else await tab.goto(address);
    await expect(tab.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(tab);
    const view = tab.getByRole('region', { name: 'Données du tableau', exact: true });
    await view.getByText('Vues sur cet appareil', { exact: true }).click();
    return view;
  }

  await page.clock.install();
  const ordinary = await openViews(page);
  await search(ordinary).fill('Azur');
  await button(ordinary, 'Kanban').click();
  await ordinary.getByRole('combobox', { name: 'Colonne de regroupement', exact: true }).selectOption({ label: 'Equipe' });
  await ordinary.getByRole('combobox', { name: 'Titre des cartes', exact: true }).selectOption({ label: 'Priorité' });
  await ordinary.getByLabel('Nom de la nouvelle vue').fill(name);
  await button(ordinary, 'Enregistrer la vue actuelle').click();
  await expect(ordinary.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
  const legacyRows = await viewRows(page);
  expect(legacyRows).toHaveLength(1);
  expect(legacyRows[0].scope).toEqual(scope);

  mode = 'denied';
  const denied = await openViews(page);
  await expect(denied.getByRole('alert')).toContainText('indisponibles');
  await expect(selectView(denied).getByRole('option', { name, exact: true })).toHaveCount(0);
  expect(await viewRows(page)).toEqual(legacyRows);

  await page.evaluate(sealed => {
    const gate = Promise.withResolvers();
    const encrypt = SubtleCrypto.prototype.encrypt;
    window.__viewMigration = { reached: false, release: gate.resolve };
    SubtleCrypto.prototype.encrypt = async function(algorithm, key, data) {
      const ciphertext = await encrypt.call(this, algorithm, key, data);
      if (algorithm.additionalData && new TextDecoder().decode(algorithm.additionalData).startsWith(`["${sealed}-table-view",2,`)) {
        window.__viewMigration.reached = true;
        await gate.promise;
      }
      return ciphertext;
    };
  }, sealedName);

  mode = 'protected';
  await button(denied, 'Réessayer').click();
  await expect.poll(() => page.evaluate(() => window.__viewMigration.reached)).toBe(true);
  await page.clock.fastForward(leaseMs + 200);
  await page.evaluate(() => window.__viewMigration.release());
  await expect(denied.getByRole('alert')).toContainText('indisponibles');
  await expect(selectView(denied).getByRole('option', { name, exact: true })).toHaveCount(0);
  expect(await viewRows(page)).toEqual(legacyRows);

  leaseMs = 30_000;
  const sibling = await context.newPage();
  const [fresh, peer] = await Promise.all([openViews(page), openViews(sibling)]);
  for (const view of [fresh, peer]) await expect(selectView(view).getByRole('option', { name, exact: true })).toHaveCount(1);
  const [migrated] = await viewRows(page);
  expect(await viewRows(page)).toHaveLength(1);
  expect(migrated.scope).toEqual(protectedScope);
  expect(migrated.id).toBe(legacyRows[0].id);
  expect(migrated.ciphertext).not.toEqual(legacyRows[0].ciphertext);
  const authentication = await page.evaluate(async ({ key, migrated, name, sealed }) => {
    const raw = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/') + '='), value => value.charCodeAt(0));
    const cryptoKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const unseal = scope => crypto.subtle.decrypt({
      name: 'AES-GCM', iv: Uint8Array.from(migrated.iv),
      additionalData: new TextEncoder().encode(JSON.stringify([`${sealed}-table-view`, 2, scope, migrated.id])),
    }, cryptoKey, Uint8Array.from(migrated.ciphertext));
    const plaintext = JSON.parse(new TextDecoder().decode(await unseal(migrated.scope)));
    const moved = [...migrated.scope];
    moved[3]++;
    return {
      expected: plaintext.name === name && plaintext.settings.query === 'Azur'
        && plaintext.settings.presentation?.mode === 'kanban'
        && plaintext.settings.presentation.group === 0 && plaintext.settings.presentation.title === 1,
      rejectedElsewhere: await unseal(moved).then(() => false, () => true),
    };
  }, { key, migrated, name, sealed: sealedName });
  expect(authentication).toEqual({ expected: true, rejectedElsewhere: true });

  await selectView(fresh).selectOption({ label: name });
  await button(fresh, 'Appliquer la vue').click();
  await expect(search(fresh)).toHaveValue('Azur');
  await expect(button(fresh, 'Kanban')).toHaveAttribute('aria-pressed', 'true');
  await fresh.getByLabel('Nom de la nouvelle vue').fill('Autre vue protégée');
  await button(fresh, 'Enregistrer la vue actuelle').click();
  await expect(fresh.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
  const protectedRows = await viewRows(page);
  expect(protectedRows).toHaveLength(2);
  expect(protectedRows.map(row => row.scope)).toEqual([protectedScope, protectedScope]);
  await button(fresh, 'Supprimer la vue').click();
  await expect(fresh.getByRole('status').filter({ hasText: 'Vue supprimée.' })).toBeVisible();
  expect(await viewRows(page)).toEqual([migrated]);

  expect(requests.length).toBeGreaterThanOrEqual(9);
  expect(requests.every(item => item.method === 'POST' && item.pin === user.id &&
    JSON.stringify(item.body) === JSON.stringify({ purpose: 'table-views' }))).toBe(true);

  mode = 'denied';
  await selectView(fresh).selectOption({ label: name });
  await button(fresh, 'Supprimer la vue').click();
  await expect(fresh.getByRole('alert')).toContainText('indisponibles');
  await expect(selectView(fresh).getByRole('option', { name, exact: true })).toHaveCount(0);
  await expect(search(fresh)).toHaveValue('');
  expect(await viewRows(page)).toEqual([migrated]);

  mode = 'protected';
  await button(fresh, 'Réessayer').click();
  await selectView(fresh).selectOption({ label: name });
  await button(fresh, 'Appliquer la vue').click();
  await expect(search(fresh)).toHaveValue('Azur');
  await expect(button(fresh, 'Kanban')).toHaveAttribute('aria-pressed', 'true');

  await page.clock.fastForward(leaseMs + 200);
  await expect(fresh.getByRole('alert')).toContainText('a expiré');
  await expect(selectView(fresh).getByRole('option', { name, exact: true })).toHaveCount(0);
  await expect(search(fresh)).toHaveValue('');
  await expect(button(fresh, 'Grille')).toHaveAttribute('aria-pressed', 'true');
  await expect(fresh.getByRole('region', { name: 'Colonnes Kanban', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  expect(await viewRows(page)).toEqual([migrated]);

  mode = 'denied';
  await button(fresh, 'Réessayer').click();
  await expect(fresh.getByRole('alert')).toContainText('indisponibles');
  await expect(selectView(fresh).getByRole('option', { name, exact: true })).toHaveCount(0);
  expect(await viewRows(page)).toEqual([migrated]);
});

test('personal saved grid views load and apply offline with the existing account key', async ({ context, page }) => {
  await registerByApi(page, 'Compte personnel de recette');
  const table = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 500, h: 300,
    text: serializeTableText([['Equipe'], ['Azur'], ['Ocre']]) };
  const { board } = await json(await page.request.post('/api/boards/import', {
    data: { name: 'Vues personnelles de recette', objects: [table] },
  }), 201);
  let scopedRequests = 0;
  let liveSocket;
  let offline = false;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/boards/' + board.id + '/local-data-key'
      && request.postDataJSON()?.purpose === 'table-views') scopedRequests++;
  });
  await page.routeWebSocket(url => url.pathname === '/api/boards/' + board.id + '/live', route => {
    if (offline) return;
    liveSocket = route;
    route.connectToServer();
  });

  await page.goto('/?board=' + board.id + '#object=' + table.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  const summary = view.getByText('Vues sur cet appareil', { exact: true });
  const name = 'Filtre personnel de recette';
  await summary.click();
  await search(view).fill('Azur');
  await view.getByLabel('Nom de la nouvelle vue').fill(name);
  await button(view, 'Enregistrer la vue actuelle').click();
  await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
  await summary.click();

  offline = true;
  await context.setOffline(true);
  await liveSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
  await expect(page.locator('#connection-status')).toContainText('Hors ligne');
  await search(view).fill('');
  await summary.click();
  await selectView(view).selectOption({ label: name });
  await button(view, 'Appliquer la vue').click();
  await expect(search(view)).toHaveValue('Azur');
  expect(scopedRequests).toBe(0);
});

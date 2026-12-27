import { randomBytes, randomUUID, webcrypto } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const formulaPrefix = '\u0000canevif-sso-formulas:';
const ssoPrefix = '\u0000canevif-sso:';
const personalFormulaPrefix = '\u0000canevif-table-formulas:';

async function responseJson(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function savedDrafts(page, filters, additions = []) {
  return page.evaluate(async ({ filters, additions }) => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open('canevif-drafts', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.transaction.abort();
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('operations', additions.length ? 'readwrite' : 'readonly');
        const operations = transaction.objectStore('operations');
        for (const record of additions) operations.add({ ...record, iv: Uint8Array.from(record.iv),
          ciphertext: Uint8Array.from(record.ciphertext).buffer });
        const read = operations.getAll();
        transaction.oncomplete = () => resolve(read.result.filter(row =>
          row.userId === filters.userId && row.boardId === filters.boardId).map(row => ({
            id: row.id, scope: row.scope, sequence: row.sequence, quarantined: row.quarantined ?? false,
            iv: [...row.iv], ciphertext: [...new Uint8Array(row.ciphertext)],
          })));
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { database.close(); }
  }, { filters, additions });
}

async function seed(owner, baseURL, relations) {
  await registerByApi(owner, 'Propriétaire de recette');
  const { organization } = await responseJson(await owner.request.post('/api/organizations', { data: { name: 'Formules internes' } }), 201);
  const orgPath = '/api/organizations/' + organization.id;
  const { space } = await responseJson(await owner.request.post(orgPath + '/spaces', { data: { name: 'Espace privé' } }), 201);
  const { board } = await responseJson(await owner.request.post('/api/boards', { data: { name: 'Vérification des formules', spaceId: space.id } }), 201);
  const text = serializeTableText([['Montant', 'Calcul'], ['2', ''], ...(relations ? [['5', '']] : [])]);
  const table = { id: randomUUID(), type: 'table', x: 40, y: 55, w: 500, h: 310, text };
  const notes = ['Note A', 'Note B', 'Note C'].map((text, index) => ({
    id: randomUUID(), type: 'sticky', text, x: 610, y: 60 + index * 150, w: 150, h: 110,
  }));
  const cookie = (await owner.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
  const socket = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value);
  const fields = [0, 1].map(() => ({ id: randomUUID(), kind: 'decimal' }));
  try {
    await socket.open;
    const { draftScope } = await socket.next(message => message.type === 'snapshot');
    async function apply(input) {
      const op = { id: randomUUID(), ...input };
      socket.send({ type: 'op', op, draftScope });
      return socket.next(message => message.type === 'op' && message.op.id === op.id);
    }
    const { revision: generation } = await apply({ kind: 'create', object: table });
    for (const note of notes) await apply({ kind: 'create', object: note });
    await apply({ kind: 'update', objectId: table.id, expectedText: text,
      expectedTableFields: { generation, fields: null }, patch: { text, tableFields: fields } });
  } finally { await socket.close(); }
  return { board, orgPath, table, notes };
}

async function rename(page, { text }, value) {
  await openBoardSearch(page);
  await page.locator('.outline-list').getByRole('button', { name: text + ' Post-it', exact: true }).click();
  await showObjectProperties(page);
  const input = page.getByRole('textbox', { name: 'Texte', exact: true });
  await expect(input).toHaveValue(text);
  await input.fill(value);
  await input.press('Tab');
}

function draftAad(version, userId, boardId, scope, keyId, id) {
  return new TextEncoder().encode(JSON.stringify([version, 'board-outbox', userId, boardId, scope, keyId, id]));
}

test('migrates a protected row formula and its suffix, waits through rollback and clears only a revoked draft scope',
  ({ browser, page, baseURL }) => verifyProtectedRecovery({ browser, owner: page, baseURL }, false));
test('migrates a protected row relation and its suffix past the formula lane without exposing drafts',
  ({ browser, page, baseURL }) => verifyProtectedRecovery({ browser, owner: page, baseURL }, true));

async function verifyProtectedRecovery({ browser, owner, baseURL }, relations) {
  test.setTimeout(110_000);
  const { board, orgPath, table, notes } = await seed(owner, baseURL, relations);
  const protectedPrefix = relations ? '\u0000canevif-sso-relations:' : formulaPrefix;
  const personalPrefix = relations ? '\u0000canevif-table-relations:' : personalFormulaPrefix;
  const olderVersion = relations ? 5 : 3;
  const olderPrefix = relations ? formulaPrefix : ssoPrefix;

  async function changeGrid(grid, expression, target) {
    if (relations) {
      await grid.getByText('Dépendances entre les lignes', { exact: true }).click();
      if (target === 'remove') {
        await grid.getByRole('button', { name: /Retirer la dépendance/u }).click();
      } else {
        await grid.getByRole('combobox', { name: 'Autre ligne', exact: true }).selectOption({ label: 'Ligne 2 · 5' });
        await button(grid, 'Ajouter la dépendance').click();
      }
    } else {
      await grid.getByText('Modifier les colonnes du tableau', { exact: true }).click();
      await grid.getByRole('combobox', { name: 'Colonne à modifier dans le tableau' }).selectOption('1');
      await grid.getByRole('textbox', { name: 'Formule par ligne' }).fill(expression);
      await button(grid, 'Appliquer au brouillon').click();
    }
    await button(grid, 'Enregistrer les cellules').click();
  }
  const path = '/api/boards/' + board.id;
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const first = await context.newPage();
    const email = await registerByApi(first, 'Éditeur des formules');
    const { user } = await responseJson(await first.request.get('/api/auth/me'));
    const { token } = await responseJson(await owner.request.post(orgPath + '/invites'), 201);
    await responseJson(await first.request.post('/api/organization-invites/redeem', { data: { token } }));
    const share = role => owner.request.post(path + '/share', { data: { email, role } });
    await responseJson(await share('editor'));
    const initial = await responseJson(await first.request.get(path, { headers: { 'X-Canevif-Account': user.id } }));
    const draftScope = initial.draftScope;
    expect(draftScope).toBeTruthy();
    const keyId = randomBytes(24).toString('base64url');
    const key = randomBytes(32).toString('base64url');
    const { key: accountKey } = await responseJson(await first.request.post('/api/auth/draft-key'));
    const filters = { userId: user.id, boardId: board.id };
    const address = '/?board=' + board.id + '#object=' + table.id;
    const grants = [];
    let mode = 'ordinary';
    let holdFreshOps = false;

    await context.route(url => url.pathname === path + '/local-data-key', async route => {
      const request = route.request();
      const input = request.postDataJSON();
      if (input.purpose !== 'outbox' || mode === 'ordinary') return route.fallback();
      grants.push({ input, pin: await request.headerValue('x-canevif-account') });
      if (mode === 'denied') return route.fulfill({ status: 403, json: { code: 'organization_sso_required' } });
      return route.fulfill({ json: { mode: 'sso', userId: user.id, boardId: board.id, organizationId: board.organizationId,
        purpose: 'outbox', draftScope, keyId, key, leaseMs: 120_000 } });
    });

    async function connect(page, { proofs = false, capable = true, forward = false } = {}) {
      const sent = [];
      await page.routeWebSocket(url => url.pathname === path + '/live', route => {
        const peer = route.connectToServer();
        route.onMessage(message => {
          const parsed = JSON.parse(message.toString('utf8'));
          if (parsed.type === 'op') {
            sent.push(parsed);
            if (!forward || holdFreshOps) return;
          }
          peer.send(message);
        });
        peer.onMessage(message => {
          const parsed = JSON.parse(message.toString('utf8'));
          if (parsed.type === 'snapshot') {
            if (proofs) parsed.organizationProofRemainingMs = 180_000;
            if (!capable) delete parsed[relations ? 'tableRowRelations' : 'tableRowFormulas'];
            route.send(JSON.stringify(parsed));
          } else route.send(message);
        });
      });
      return sent;
    }

    const initialSent = await connect(first);
    await first.goto(address);
    await expect(first.locator('#connection-status')).toContainText('En direct');
    await rename(first, notes[0], 'Avant formule');
    await expect.poll(() => initialSent.length).toBe(1);
    await openBoardSearch(first);
    await first.locator('.outline-list').getByRole('button', { name: /^Tableau(?:\s+Tableau)?$/u }).click();
    await showObjectProperties(first);
    const grid = first.getByRole('region', { name: 'Données du tableau', exact: true });
    await changeGrid(grid, 'A * 3');
    await expect.poll(async () => (await savedDrafts(first, filters)).length).toBe(2);
    await rename(first, notes[1], 'Après formule');
    await expect.poll(async () => (await savedDrafts(first, filters)).length).toBe(3);
    const personal = await savedDrafts(first, filters);
    expect(personal.map(row => row.scope)).toEqual([draftScope, personalPrefix + draftScope, personalPrefix + draftScope]);
    await first.close();

    mode = 'denied';
    const denied = await context.newPage();
    const deniedSent = await connect(denied, { proofs: true });
    await denied.goto(address);
    await expect.poll(() => grants.length).toBe(1);
    await expect(denied.getByTestId('board-canvas')).toHaveCount(0);
    expect(deniedSent).toEqual([]);
    expect(await savedDrafts(denied, filters)).toEqual(personal);

    // Account for a suffix written by the previous protected client.
    const ssoKey = await webcrypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const old = { id: randomUUID(), kind: 'update', objectId: notes[2].id, patch: { x: 700 } };
    const iv = randomBytes(12);
    const preimage = JSON.stringify({ atomic: false, operations: [old] });
    const cipher = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: draftAad(olderVersion, user.id, board.id, draftScope, keyId, old.id) },
      ssoKey, new TextEncoder().encode(preimage));
    const withOld = await savedDrafts(denied, filters, [{ ...filters, id: old.id, scope: olderPrefix + JSON.stringify([draftScope, keyId]),
      iv: [...iv], ciphertext: [...new Uint8Array(cipher)] }]);
    await denied.close();

    mode = 'verified';
    const rollback = await context.newPage();
    const rollbackSent = await connect(rollback, { proofs: true, capable: false });
    await rollback.clock.install();
    await rollback.goto(address);
    await expect(rollback.getByText('Les modifications de grille en attente reprendront avec une version du serveur compatible.', { exact: true })).toBeVisible();
    await expect.poll(() => rollbackSent.map(frame => frame.op.id)).toEqual([personal[0].id]);
    const protectedRows = await savedDrafts(rollback, filters);
    expect(protectedRows.map(({ id, sequence }) => ({ id, sequence }))).toEqual(withOld.map(({ id, sequence }) => ({ id, sequence })));
    expect(protectedRows.map(row => row.scope)).toEqual([ssoPrefix, protectedPrefix, protectedPrefix, protectedPrefix]
      .map(prefix => prefix + JSON.stringify([draftScope, keyId])));
    expect(protectedRows.every(row => !row.quarantined)).toBe(true);
    const protectedSuffix = protectedRows.slice(1);
    const version = relations ? 7 : 5;
    const activeAccountKey = await webcrypto.subtle.importKey('raw', Buffer.from(accountKey, 'base64url'), 'AES-GCM', false, ['decrypt']);
    for (const row of protectedSuffix) {
      const open = (version, material) => webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(row.iv),
        additionalData: draftAad(version, user.id, board.id, draftScope, keyId, row.id) }, material, Uint8Array.from(row.ciphertext));
      expect(JSON.parse(new TextDecoder().decode(await open(version, ssoKey))).operations[0].id).toBe(row.id);
      await expect(open(olderVersion, ssoKey)).rejects.toThrow();
      await expect(open(version, activeAccountKey)).rejects.toThrow();
    }
    mode = 'denied';
    await rollback.clock.fastForward(181_000);
    await expect(rollback.getByTestId('board-canvas')).toHaveCount(0);
    expect(await savedDrafts(rollback, filters)).toEqual(protectedRows);
    await rollback.close();

    mode = 'verified';
    const renewed = await context.newPage();
    const replay = await connect(renewed, { proofs: true, forward: true });
    await renewed.goto(address);
    await expect.poll(() => replay.map(frame => frame.op.id)).toEqual(withOld.map(row => row.id));
    await expect.poll(() => savedDrafts(renewed, filters)).toEqual([]);
    const current = await responseJson(await renewed.request.get(path, { headers: { 'X-Canevif-Account': user.id } }));
    expect(current.revision).toBe(initial.revision + withOld.length);
    expect(current.objects.find(object => object.id === table.id).text).toBe(relations ? table.text
      : serializeTableText([['Montant', 'Calcul'], ['2', '6']]));
    if (relations) {
      const fieldResponse = await renewed.request.get(path + '/table-fields/' + table.id, { headers: { 'X-Canevif-Table-Relations': '1' } });
      const { rowLayout } = await responseJson(fieldResponse);
      expect(rowLayout.edges).toEqual([[rowLayout.ids[1], rowLayout.ids[0]]]);
    }

    holdFreshOps = true;
    await showObjectProperties(renewed);
    const newGrid = renewed.getByRole('region', { name: 'Données du tableau', exact: true });
    await changeGrid(newGrid, 'A * 4', 'remove');
    await expect.poll(async () => (await savedDrafts(renewed, filters)).length).toBe(1);
    await rename(renewed, { ...notes[1], text: 'Après formule' }, 'Après nouvelle formule');
    await expect.poll(async () => (await savedDrafts(renewed, filters)).map(row => row.scope)).toEqual(
      Array(2).fill(protectedPrefix + JSON.stringify([draftScope, keyId])));

    const unrelated = { ...filters, id: randomUUID(), scope: protectedPrefix + JSON.stringify([randomUUID(), keyId]),
      iv: Array(12).fill(0), ciphertext: Array(32).fill(0) };
    const expiredScope = { ...unrelated, id: randomUUID(), scope: protectedPrefix + JSON.stringify([draftScope, randomUUID()]) };
    await savedDrafts(renewed, filters, [expiredScope, unrelated]);
    await responseJson(await share('viewer'));
    await expect.poll(async () => (await savedDrafts(renewed, filters)).map(row => row.id)).toEqual([unrelated.id]);
    expect(grants.every(({ input, pin }) => pin === user.id && input.draftScope === draftScope)).toBe(true);
  } finally { await context.close(); }
}

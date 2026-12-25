import { randomBytes, randomUUID, webcrypto } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

const noteTool = page => page.getByRole('button', { name: 'Post-it (N)', exact: true });
const canvas = page => page.getByTestId('board-canvas');
const status = page => page.locator('#connection-status');
const ssoLane = (scope, keyId) => '\u0000canevif-sso:' + JSON.stringify([scope, keyId]);

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function makeBoard(owner) {
  await registerByApi(owner, 'Recette des brouillons');
  const { organization } = await json(await owner.request.post('/api/organizations', {
    data: { name: 'Organisation de recette des brouillons' },
  }), 201);
  const orgPath = '/api/organizations/' + organization.id;
  const { space } = await json(await owner.request.post(orgPath + '/spaces', { data: { name: 'Espace privé de recette' } }), 201);
  const { board } = await json(await owner.request.post('/api/boards', { data: { name: 'Tableau de recette', spaceId: space.id } }), 201);
  return { board, orgPath };
}

async function localRows(page, additions = []) {
  return page.evaluate(async rows => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open('canevif-drafts', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.transaction.abort();
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('operations', rows.length ? 'readwrite' : 'readonly');
        const operations = transaction.objectStore('operations');
        for (const row of rows) operations.add({ ...row, iv: new Uint8Array(12), ciphertext: new ArrayBuffer(32) });
        const read = operations.getAll();
        transaction.oncomplete = () => resolve(read.result.map(({ id, userId, boardId, scope, iv, ciphertext }) => ({
          id, userId, boardId, scope, iv: [...iv], ciphertext: [...new Uint8Array(ciphertext)],
        })));
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { database.close(); }
  }, additions);
}

async function writeNote(page, label, offset = 0) {
  await armTool(page, 'n');
  await canvas(page).click({ position: { x: 350 + offset, y: 230 } });
  const input = page.getByTestId('canvas-text-editor');
  await input.fill(label);
  await input.press('Control+Enter');
}

async function holdFirstProtectedEncryption(page) {
  await page.evaluate(() => {
    const gate = Promise.withResolvers();
    const encrypt = SubtleCrypto.prototype.encrypt;
    window.__pendingDraft = { reached: false, release: gate.resolve };
    SubtleCrypto.prototype.encrypt = async function(algorithm, key, data) {
      const ciphertext = await encrypt.call(this, algorithm, key, data);
      const pending = window.__pendingDraft;
      if (!pending.reached && algorithm.additionalData &&
        new TextDecoder().decode(algorithm.additionalData).startsWith('[3,"board-outbox",')) {
        pending.reached = true;
        await gate.promise;
      }
      return ciphertext;
    };
  });
  return {
    entered: () => expect.poll(() => page.evaluate(() => window.__pendingDraft.reached)).toBe(true),
    release: () => page.evaluate(() => window.__pendingDraft.release()),
  };
}

async function protectedEditor(page, board, { firstLeaseMs = 30_000, nextLeaseMs = 120_000 } = {}) {
  const { user } = await json(await page.request.get('/api/auth/me'));
  const material = { key: randomBytes(32).toString('base64url'), keyId: randomBytes(24).toString('base64url') };
  const path = '/api/boards/' + board.id;
  const attempts = [];
  let bridge;
  let offline = false;
  await page.addInitScript(config => {
    const fetchNetwork = window.fetch.bind(window);
    const grants = { requests: [], holdNext: false };
    window.__protectedDraftGrants = grants;
    window.fetch = async (input, init) => {
      const url = new URL(String(input), location.origin);
      if (url.origin !== location.origin || url.pathname !== config.path + '/local-data-key') return fetchNetwork(input, init);
      const { purpose, draftScope } = JSON.parse(init.body);
      const pin = new Headers(init.headers).get('X-Canevif-Account');
      const leaseMs = grants.requests.length ? config.nextLeaseMs : config.firstLeaseMs;
      grants.requests.push({ method: init.method, pin, body: JSON.parse(init.body), leaseMs });
      if (grants.holdNext) {
        const barrier = Promise.withResolvers();
        grants.release = barrier.resolve;
        await barrier.promise;
      }
      if (purpose !== 'outbox' || pin !== config.userId) return Response.json({ code: 'bad_fixture_pin' }, { status: 403 });
      return Response.json({ mode: 'sso', userId: config.userId, boardId: config.boardId, organizationId: config.organizationId,
        purpose, draftScope, keyId: config.keyId, key: config.key, leaseMs });
    };
  }, { path, userId: user.id, boardId: board.id, organizationId: board.organizationId, ...material, firstLeaseMs, nextLeaseMs });

  const handshakes = [];
  await page.routeWebSocket(url => url.pathname === path + '/live', route => {
    if (offline) return;
    bridge = route;
    const upstream = route.connectToServer();
    route.onMessage(message => {
      const parsed = JSON.parse(String(message));
      if (parsed.type === 'op' || parsed.type === 'op-batch') {
        attempts.push(parsed);
        return;
      }
      upstream.send(message);
    });
    upstream.onMessage(message => {
      const parsed = JSON.parse(String(message));
      if (parsed.type === 'snapshot') {
        const budget = handshakes.length ? 180_000 : 60_000;
        handshakes.push({ draftScope: parsed.draftScope, budget, role: parsed.board.role });
        route.send(JSON.stringify({ ...parsed, organizationProofRemainingMs: budget }));
      } else route.send(message);
    });
  });
  await page.clock.install();
  await page.goto('/?board=' + board.id);
  await expect(status(page)).toContainText('En direct');
  await expect(noteTool(page)).toBeEnabled();
  expect(handshakes[0].draftScope).toBeTruthy();

  return {
    user, material, handshakes, attempts,
    requests: () => page.evaluate(() => window.__protectedDraftGrants.requests),
    closeRenewed: () => bridge.close({ code: 1008, reason: 'Session renewed' }),
    async disconnect() {
      offline = true;
      await page.context().setOffline(true);
      await bridge.close({ code: 4001, reason: 'Lien de recette interrompu' });
      await expect(status(page)).toContainText('Hors ligne');
    },
  };
}

async function decryptedNotes(rows, { key, keyId }, scope) {
  const aes = await webcrypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['decrypt']);
  return Promise.all(rows.map(async row => {
    expect(row.scope).toBe(ssoLane(scope, keyId));
    const additionalData = new TextEncoder().encode(JSON.stringify([3, 'board-outbox', row.userId, row.boardId, scope, keyId, row.id]));
    const text = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(row.iv), additionalData },
      aes, Uint8Array.from(row.ciphertext));
    return JSON.parse(new TextDecoder().decode(text)).operations[0];
  }));
}

test('renews the outbox grant for the same account and keeps interrupted and later offline drafts', async ({ page }) => {
  const { board } = await makeBoard(page);
  const editor = await protectedEditor(page, board);
  const [{ draftScope }] = editor.handshakes;
  const firstDraft = 'Saisie interrompue de recette';
  const afterExpiry = 'Saisie hors ligne après renouvellement';
  const held = await holdFirstProtectedEncryption(page);
  try {
    await writeNote(page, firstDraft);
    await held.entered();
    expect(await localRows(page)).toEqual([]);
    expect(editor.attempts).toEqual([]);
    await editor.closeRenewed();
    await expect.poll(() => editor.handshakes.length).toBe(2);
    await expect.poll(editor.requests).toEqual([30_000, 120_000].map(leaseMs => ({
      method: 'POST', pin: editor.user.id, body: { purpose: 'outbox', draftScope }, leaseMs,
    })));
    expect(editor.handshakes[1]).toMatchObject({ draftScope, role: 'owner' });
    await expect(noteTool(page)).toBeEnabled();
    await expect.poll(async () => (await localRows(page)).length).toBe(2);
    const recovered = await decryptedNotes(await localRows(page), editor.material, draftScope);
    expect(recovered.map(operation => operation.kind)).toEqual(['create', 'update']);
    expect(recovered[1].patch.text).toBe(firstDraft);
    await expect.poll(() => editor.attempts.map(message => message.op?.id)).toEqual(recovered.map(operation => operation.id));

    await editor.disconnect();
    await page.clock.fastForward(30_500);
    await expect(canvas(page)).toBeVisible();
    await expect(noteTool(page)).toBeEnabled();
    await writeNote(page, afterExpiry, 180);
    await expect.poll(async () => (await localRows(page)).length).toBe(4);
    const all = await decryptedNotes(await localRows(page), editor.material, draftScope);
    expect(all.map(operation => operation.kind)).toEqual(['create', 'update', 'create', 'update']);
    expect(all.filter(operation => operation.kind === 'update').map(operation => operation.patch.text)).toEqual([firstDraft, afterExpiry]);
  } finally { await held.release().catch(() => {}); }
});

test('suspends editing when only the outbox key expires and resumes after fetching it again', async ({ page }) => {
  const { board } = await makeBoard(page);
  const editor = await protectedEditor(page, board);
  await page.evaluate(() => { window.__protectedDraftGrants.holdNext = true; });
  try {
    await page.clock.fastForward(30_500);
    await expect.poll(async () => (await editor.requests()).length).toBe(2);
    await expect(canvas(page)).toBeVisible();
    await expect(noteTool(page)).toHaveCount(0);
    expect(await localRows(page)).toEqual([]);
  } finally {
    await page.evaluate(() => {
      const grants = window.__protectedDraftGrants;
      grants.holdNext = false;
      grants.release?.();
    });
  }
  await expect(noteTool(page)).toBeEnabled();
  await writeNote(page, 'Saisie avec la nouvelle clé');
  await expect.poll(async () => (await localRows(page)).length).toBe(2);
});

test('a live editor downgrade purges all ciphertext for the revoked draft scope only', async ({ browser, page: owner, baseURL }) => {
  const { board, orgPath } = await makeBoard(owner);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const email = await registerByApi(page, 'Éditeur rétrogradé de recette');
    const { token } = await json(await owner.request.post(orgPath + '/invites'), 201);
    await json(await page.request.post('/api/organization-invites/redeem', { data: { token } }));
    const path = '/api/boards/' + board.id;
    const share = role => owner.request.post(path + '/share', { data: { email, role } });
    await json(await share('editor'));

    const editor = await protectedEditor(page, board);
    const [{ draftScope }] = editor.handshakes;
    await writeNote(page, 'Brouillon à purger');
    await expect.poll(async () => (await localRows(page)).length).toBe(2);

    const scope = { userId: editor.user.id, boardId: board.id };
    const obsoleteLanes = [
      { ...scope, id: randomUUID(), scope: draftScope },
      { ...scope, id: randomUUID(), scope: '\u0000canevif-table-fields:' + draftScope },
      { ...scope, id: randomUUID(), scope: ssoLane(draftScope, 'historical-revoked-key') },
    ];
    const retained = [
      { ...scope, id: randomUUID(), scope: ssoLane(randomUUID(), editor.material.keyId) },
      { ...scope, boardId: randomUUID(), id: randomUUID(), scope: ssoLane(draftScope, editor.material.keyId) },
      { ...scope, userId: randomUUID(), id: randomUUID(), scope: ssoLane(draftScope, editor.material.keyId) },
    ];
    const before = await localRows(page, [...obsoleteLanes, ...retained]);
    expect(before).toHaveLength(2 + obsoleteLanes.length + retained.length);
    const kept = before.filter(row => retained.some(witness => witness.id === row.id));
    const held = await holdFirstProtectedEncryption(page);
    try {
      await writeNote(page, 'Écriture interrompue par le retrait', 180);
      await held.entered();
      await json(await share('viewer'));
      await expect(noteTool(page)).toHaveCount(0);
      await expect(canvas(page)).toBeVisible();
      const sessionBoard = await json(await page.request.get(path, { headers: { 'X-Canevif-Account': editor.user.id } }));
      expect(sessionBoard.board.role).toBe('viewer');
      expect(sessionBoard.draftScope).toBeUndefined();
      expect(sessionBoard.revision).toBe(0);
      const denied = await json(await page.request.post(path + '/local-data-key', {
        headers: { 'X-Canevif-Account': editor.user.id }, data: { purpose: 'outbox', draftScope },
      }), 403);
      expect(denied).toMatchObject({ code: 'forbidden' });
      expect(denied).not.toHaveProperty('key');
    } finally { await held.release(); }
    await expect.poll(() => localRows(page)).toEqual(kept);
  } finally { await context.close(); }
});

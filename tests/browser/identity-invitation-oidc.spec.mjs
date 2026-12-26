import { randomUUID, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../server/organization-sso-proof.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { armTool, showObjectProperties } from './support.mjs';
import { showHome } from './home-support.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const organizationRedemption = '/api/organization-invites/redeem';
const boardRedemption = '/api/invites/redeem';
const verifyPath = '/api/auth/oidc/verify';
const completePath = '/api/auth/oidc/complete-verification';
const intentKey = 'canevif-oidc-invitation';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

function startApp(dbPath, env, allowPolicy) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  try {
    const issuer = new URL(env.CANEVIF_OIDC_ISSUER);
    return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false, oidcTest: {
      env, allowOrganizationSsoPolicySlice: allowPolicy, fetch(input, options) {
        const target = new URL(input);
        if (target.origin !== issuer.origin || !target.pathname.startsWith(issuer.pathname + '/') || options.redirect !== 'error') {
          throw new Error('OIDC request outside the permitted fixture');
        }
        return fetch(target, options);
      },
    } });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
}

function invitationUrl(origin, kind, token) {
  const destination = new URL('/', origin);
  destination.hash = new URLSearchParams({ [kind === 'organization' ? 'organization-invite' : 'invite']: token }).toString();
  return destination;
}

test('protected organization and board invitations resume once through real loopback OIDC', async ({ browser }) => {
  test.skip(!certificates, 'Requires short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const invitations = [];
  const redeems = [];
  const providerRequests = [];
  let app;
  let provider;
  const tls = { key, cert };
  const appTls = createServer(tls, (request, response) => {
    if (request.url === organizationRedemption || request.url === boardRedemption) {
      response.once('finish', () => redeems.push({ path: request.url, status: response.statusCode, account: request.headers['x-canevif-account'] }));
    }
    app.server.emit('request', request, response);
  });
  const providerTls = createServer(tls, (request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    response.once('finish', () => {
      const requestParts = [request.url, ...request.rawHeaders, Buffer.concat(chunks).toString('utf8')];
      providerRequests.push({ path: request.url.split('?')[0], method: request.method, status: response.statusCode,
        containsInvitation: invitations.some(token => requestParts.some(part => part.includes(token))) });
    });
    void provider.handleRequest(request, response);
  });

  try {
    const [appPort, providerPort] = await Promise.all([listen(appTls), listen(providerTls)]);
    const origin = `https://127.0.0.1:${appPort}`;
    const issuer = `https://127.0.0.1:${providerPort}/mock`;
    const clientId = `canevif-${randomUUID()}`;
    const clientSecret = randomUUID();
    const env = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer,
      CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: clientSecret };
    provider = createOidcTestProvider({ issuer, clientId, clientSecret,
      redirectUri: origin + '/api/auth/oidc/callback', subject: 'recette-invitation-meme-compte' });
    app = startApp(database.path, env, false);
    appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));

    async function context() {
      const next = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
      contexts.push(next);
      return next;
    }
    const ownership = await context();
    const recipient = await context();
    const password = `Qa-${randomUUID()}`;
    const credentials = { email: `${randomUUID()}@example.test`, password };
    async function post(actor, path, data, status, accountId) {
      const sent = await actor.request.post(path, { data, headers: { Origin: origin, ...(accountId && { 'X-Canevif-Account': accountId }) } });
      expect(sent.status()).toBe(status);
      return sent.json();
    }
    const { user: owner } = await post(ownership, '/api/auth/register', { name: 'Propriétaire de recette',
      email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` }, 201);
    const { user: invitee } = await post(recipient, '/api/auth/register', { name: 'Compte invité de recette', ...credentials }, 201);
    const { organization } = await post(ownership, '/api/organizations', { name: 'Organisation privée de recette' }, 201, owner.id);
    const orgPath = `/api/organizations/${organization.id}`;
    const { space } = await post(ownership, `${orgPath}/spaces`, { name: 'Espace privé de recette' }, 201, owner.id);
    const { board } = await post(ownership, '/api/boards', { name: 'Tableau privé de recette', spaceId: space.id }, 201, owner.id);
    const boardPath = `/api/boards/${board.id}`;
    const { token: orgToken } = await post(ownership, `${orgPath}/invites`, {}, 201, owner.id);
    const { token: boardToken } = await post(ownership, `${boardPath}/invite`, { role: 'editor' }, 201, owner.id);
    invitations.push(orgToken, boardToken);

    function sql(read) {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try { return read(db); } finally { db.close(); }
    }
    function activeLinks() {
      return sql(db => ({
        organization: db.prepare('SELECT count(*) AS total FROM organization_invites WHERE organization_id = ?').get(organization.id).total,
        board: db.prepare('SELECT count(*) AS total FROM board_invites WHERE board_id = ?').get(board.id).total,
      }));
    }
    expect(activeLinks()).toEqual({ organization: 1, board: 1 });
    await app.close();
    app = null;
    const db = new DatabaseSync(database.path);
    try {
      db.exec(organizationSsoPolicySchema);
      db.prepare(`INSERT INTO organization_sso_policies
        (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
        VALUES (?, 1, ?, ?, ?, 120)`).run(organization.id, issuer,
        organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), Math.floor(Date.now() / 1000) - 5);
    } finally { db.close(); }
    app = startApp(database.path, env, true);

    const pin = { 'X-Canevif-Account': invitee.id };
    async function sessionMethod(actor, expected) {
      const read = await actor.request.get('/api/auth/sessions');
      expect(read.status()).toBe(200);
      const { sessions } = await read.json();
      expect(sessions.filter(session => session.current).map(session => session.authMethod)).toEqual([expected]);
      expect((await (await actor.request.get('/api/auth/me')).json()).user.id).toBe(invitee.id);
    }
    async function openInvitation(page, url, path) {
      const denial = page.waitForResponse(item => new URL(item.url()).pathname === path);
      await page.goto(url.href);
      const response = await denial;
      expect(response.status()).toBe(403);
      expect(response.headers()['cache-control']).toBe('no-store');
      const payload = await response.json();
      expect(Object.keys(payload).sort()).toEqual(['code', 'message']);
      expect(payload.code).toBe('organization_sso_required');
      await expect(page.getByRole('heading', { name: 'Vérifier l’identité pour cette invitation' })).toBeVisible();
      await expect(page.getByText(organization.name, { exact: true })).toHaveCount(0);
      await expect(page.getByText(board.name, { exact: true })).toHaveCount(0);
      expect(new URL(page.url()).hash === url.hash).toBe(true);
    }
    const verification = page => page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true });
    async function verifyAndRedeem(page, path, token) {
      const [begun, providerNavigation, completed, granted] = await Promise.all([
        page.waitForResponse(response => response.url() === origin + verifyPath),
        page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`)),
        page.waitForResponse(response => response.url() === origin + completePath),
        page.waitForResponse(response => new URL(response.url()).pathname === path),
        verification(page).click(),
      ]);
      for (const response of [begun, completed, granted]) {
        expect(response.status()).toBe(200);
        expect(await response.request().headerValue('x-canevif-account')).toBe(invitee.id);
      }
      expect(begun.request().postDataJSON()).toEqual({});
      expect(completed.request().postDataJSON()).toEqual({});
      expect(granted.request().postDataJSON()?.token === token).toBe(true);
      const query = new URL(providerNavigation.url()).searchParams;
      expect(query.get('prompt')).toBe('login');
      expect(query.get('code_challenge_method')).toBe('S256');
      const { user } = await completed.json();
      expect(user.id).toBe(invitee.id);
      return granted.json();
    }

    await sessionMethod(recipient, 'password');
    const orgPage = await recipient.newPage();
    const orgLink = invitationUrl(origin, 'organization', orgToken);
    await openInvitation(orgPage, orgLink, organizationRedemption);
    expect(activeLinks()).toEqual({ organization: 1, board: 1 });
    expect((await recipient.request.get(`${orgPath}/spaces`, { headers: pin })).status()).toBe(404);
    await orgPage.getByLabel('Mot de passe actuel').fill(password);
    await orgPage.getByRole('button', { name: 'Associer mon identité', exact: true }).click();
    await expect(verification(orgPage)).toBeVisible();
    expect(new URL(orgPage.url()).hash === orgLink.hash).toBe(true);
    expect(redeems.map(entry => entry.status)).toEqual([403]);
    expect(activeLinks()).toEqual({ organization: 1, board: 1 });
    const admitted = await verifyAndRedeem(orgPage, organizationRedemption, orgToken);
    expect(admitted.organization.id).toBe(organization.id);
    await showHome(orgPage, 'Salons');
    expect(await orgPage.evaluate(key => sessionStorage.getItem(key) === null, intentKey)).toBe(true);
    expect(activeLinks()).toEqual({ organization: 0, board: 1 });
    expect((await recipient.request.get(boardPath, { headers: pin })).status()).toBe(404);
    await sessionMethod(recipient, 'oidc');

    const contributor = await context();
    expect((await post(contributor, '/api/auth/login', credentials, 200)).user.id).toBe(invitee.id);
    await sessionMethod(contributor, 'password');
    const boardPage = await contributor.newPage();
    const boardLink = invitationUrl(origin, 'board', boardToken);
    await openInvitation(boardPage, boardLink, boardRedemption);
    expect(activeLinks()).toEqual({ organization: 0, board: 1 });
    const joined = await verifyAndRedeem(boardPage, boardRedemption, boardToken);
    expect(joined.board.id).toBe(board.id);
    expect(joined.board.role).toBe('editor');
    await expect(boardPage.locator('#board-app')).toBeVisible();
    await expect(boardPage.locator('#connection-status')).toContainText('En direct');
    await expect(boardPage).toHaveURL(`${origin}/?board=${board.id}`);
    expect(await boardPage.evaluate(key => sessionStorage.getItem(key) === null, intentKey)).toBe(true);
    await sessionMethod(contributor, 'oidc');
    expect(activeLinks()).toEqual({ organization: 0, board: 0 });
    expect(redeems).toEqual([
      { path: organizationRedemption, status: 403, account: invitee.id },
      { path: organizationRedemption, status: 200, account: invitee.id },
      { path: boardRedemption, status: 403, account: invitee.id },
      { path: boardRedemption, status: 200, account: invitee.id },
    ]);
    expect(providerRequests.some(request => request.containsInvitation)).toBe(false);
    expect(providerRequests.filter(request => request.path === '/mock/authorize')).toHaveLength(3);
    expect(providerRequests.filter(request => request.path === '/mock/token' && request.method === 'POST' && request.status === 200)).toHaveLength(3);
    expect(providerRequests.some(request => request.path === '/mock/jwks' && request.status === 200)).toBe(true);


    await test.step('offline drafts remain encrypted across expiry and replay only after fresh proof on the same board', async () => {
      const boardUrl = origin + '/?board=' + board.id;
      const livePath = boardPath + '/live';
      const firstSnapshot = Promise.withResolvers();
      const legacyText = 'Brouillon V1 ' + randomUUID();
      const legacyId = randomUUID();
      const draftText = 'Brouillon privé ' + randomUUID();
      const passwordActor = await context();
      expect((await post(passwordActor, '/api/auth/login', credentials, 200)).user.id).toBe(invitee.id);
      const { key: accountKey } = await post(passwordActor, '/api/auth/draft-key', {}, 200, invitee.id);
      let networkLost = false;
      let holdLegacy = true;
      let browserSocket;
      const socketAccounts = [];
      await boardPage.routeWebSocket(url => url.pathname === livePath, route => {
        if (networkLost) return;
        browserSocket = route;
        socketAccounts.push(new URL(route.url()).searchParams.get('account'));
        const upstream = route.connectToServer();
        route.onMessage(message => {
          const data = JSON.parse(String(message));
          if (holdLegacy && data.type === 'op' && data.op.id === legacyId) return;
          upstream.send(message);
        });
        upstream.onMessage(message => {
          const data = JSON.parse(String(message));
          if (data.type === 'snapshot') firstSnapshot.resolve(data);
          route.send(message);
        });
      });
      await boardPage.clock.install();
      await boardPage.reload();
      await expect(boardPage.locator('#connection-status')).toContainText('En direct');
      const snapshot = await firstSnapshot.promise;
      expect(socketAccounts[0]).toBe(invitee.id);
      expect(snapshot.board.id).toBe(board.id);
      expect(snapshot.organizationProofRemainingMs).toBeGreaterThan(0);
      expect(snapshot.organizationProofRemainingMs).toBeLessThanOrEqual(120_000);
      const draftScope = snapshot.draftScope;
      expect(typeof draftScope).toBe('string');
      const denied = await post(passwordActor, boardPath + '/local-data-key', { purpose: 'outbox', draftScope }, 403, invitee.id);
      expect(denied).toHaveProperty('code', 'organization_sso_required');
      expect(denied).not.toHaveProperty('key');
      const keyReceipt = await post(contributor, boardPath + '/local-data-key', { purpose: 'outbox', draftScope }, 200, invitee.id);
      expect(keyReceipt.mode).toBe('sso');
      expect(keyReceipt.key).not.toEqual(accountKey);
      const localDrafts = () => boardPage.evaluate(async ({ userId, boardId }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('canevif-drafts', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const rows = await new Promise((resolve, reject) => {
            const request = db.transaction('operations').objectStore('operations').getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          return rows.filter(row => row.userId === userId && row.boardId === boardId).map(row => ({
            id: row.id, scope: row.scope, sequence: row.sequence, iv: [...row.iv], ciphertext: [...new Uint8Array(row.ciphertext)],
          }));
        } finally { db.close(); }
      }, { userId: invitee.id, boardId: board.id });

      const legacyKey = await webcrypto.subtle.importKey('raw', Buffer.from(accountKey, 'base64url'), 'AES-GCM', false, ['encrypt']);
      const legacyIv = webcrypto.getRandomValues(new Uint8Array(12));
      const encoder = new TextEncoder();
      const legacyOperation = { id: legacyId, kind: 'create', object: { id: randomUUID(), type: 'sticky',
        x: 800, y: 460, w: 180, h: 100, text: legacyText } };
      const legacyCiphertext = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: legacyIv,
        additionalData: encoder.encode(JSON.stringify([1, invitee.id, board.id, draftScope, legacyId])) },
      legacyKey, encoder.encode(JSON.stringify({ atomic: false, operations: [legacyOperation] })));
      const legacySequence = await boardPage.evaluate(async ({ iv, ciphertext, ...row }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('canevif-drafts', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise((resolve, reject) => {
            const transaction = db.transaction('operations', 'readwrite');
            const request = transaction.objectStore('operations').add({ ...row, iv: Uint8Array.from(iv),
              ciphertext: Uint8Array.from(ciphertext).buffer });
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
          });
        } finally { db.close(); }
      }, { userId: invitee.id, boardId: board.id, scope: draftScope, id: legacyId,
        iv: [...legacyIv], ciphertext: [...new Uint8Array(legacyCiphertext)] });

      await boardPage.reload();
      await expect(boardPage.locator('#connection-status')).toContainText('Synchronisation');
      const protectedScope = '\u0000canevif-sso:' + JSON.stringify([draftScope, keyReceipt.keyId]);
      await expect.poll(async () => (await localDrafts()).map(({ id, scope, sequence }) => ({ id, scope, sequence })))
        .toEqual([{ id: legacyId, scope: protectedScope, sequence: legacySequence }]);

      networkLost = true;
      await contributor.setOffline(true);
      await browserSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
      await expect(boardPage.locator('#connection-status')).toContainText('Hors ligne');
      const canvas = boardPage.getByTestId('board-canvas');
      await expect(canvas).toBeVisible();
      await armTool(boardPage, 'n');
      await canvas.click({ position: { x: 350, y: 230 } });
      const text = boardPage.getByTestId('canvas-text-editor');
      await expect(text).toBeVisible();
      await text.fill(draftText);
      await text.press('Control+Enter');
      await expect.poll(async () => (await localDrafts()).length).toBe(3);
      const decrypted = [];
      for (const sealed of await localDrafts()) {
        expect(sealed.scope).toBe(protectedScope);
        const additionalData = new TextEncoder().encode(JSON.stringify(
          [3, 'board-outbox', invitee.id, board.id, draftScope, keyReceipt.keyId, sealed.id]));
        const decrypt = async raw => webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(sealed.iv), additionalData },
          await webcrypto.subtle.importKey('raw', Buffer.from(raw, 'base64url'), 'AES-GCM', false, ['decrypt']), Uint8Array.from(sealed.ciphertext));
        await expect(decrypt(accountKey)).rejects.toHaveProperty('name', 'OperationError');
        decrypted.push(JSON.parse(new TextDecoder().decode(await decrypt(keyReceipt.key))).operations[0]);
      }
      expect(decrypted.map(operation => operation.kind)).toEqual(['create', 'create', 'update']);
      expect(decrypted[0]).toEqual(legacyOperation);
      expect(decrypted[2].patch.text).toBe(draftText);
      await boardPage.clock.fastForward(snapshot.organizationProofRemainingMs + 500);
      await expect(boardPage.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
      await expect(boardPage.getByTestId('board-canvas')).toHaveCount(0);
      await expect(boardPage).toHaveURL(boardUrl);

      holdLegacy = false;
      networkLost = false;
      await contributor.setOffline(false);
      const [renewed, reopened] = await Promise.all([
        boardPage.waitForResponse(response => response.url() === origin + completePath),
        boardPage.waitForEvent('websocket', socket => new URL(socket.url()).pathname === livePath),
        verification(boardPage).click(),
      ]);
      expect(renewed.status()).toBe(200);
      expect(await renewed.request().headerValue('x-canevif-account')).toBe(invitee.id);
      expect((await renewed.json()).user.id).toBe(invitee.id);
      expect(new URL(reopened.url()).searchParams.get('account')).toBe(invitee.id);
      await expect(boardPage).toHaveURL(boardUrl);
      await expect(boardPage.getByTestId('board-canvas')).toBeVisible();
      await expect(boardPage.locator('#connection-status')).toContainText('En direct');
      await expect.poll(async () => {
        const response = await contributor.request.get(boardPath, { headers: pin });
        expect(response.status()).toBe(200);
        return (await response.json()).objects.map(item => item.text).sort();
      }).toEqual([draftText, legacyText].sort());
      await expect.poll(async () => (await localDrafts()).length).toBe(0);
      expect(activeLinks()).toEqual({ organization: 0, board: 0 });
    });

    await test.step('the existing grid editor saves and reads a view with the real scoped key endpoint', async () => {
      const canvas = boardPage.getByTestId('board-canvas');
      await canvas.press('Control+k');
      const palette = boardPage.getByRole('dialog', { name: 'Actions', exact: true });
      await palette.getByRole('searchbox', { name: 'Rechercher une action', exact: true }).fill('Tableau');
      await palette.getByRole('button', { name: 'Tableau', exact: true }).click();
      await canvas.click({ position: { x: 290, y: 170 } });
      let tableId;
      await expect.poll(async () => {
        const response = await contributor.request.get(boardPath, { headers: pin });
        expect(response.status()).toBe(200);
        tableId = (await response.json()).objects.find(item => item.type === 'table')?.id;
        return Boolean(tableId);
      }).toBe(true);
      await boardPage.goto(origin + '/?board=' + board.id + '#object=' + tableId);
      await showObjectProperties(boardPage);
      const panel = boardPage.getByRole('region', { name: 'Données du tableau', exact: true });
      const summary = panel.getByText('Vues sur cet appareil', { exact: true });
      const viewName = 'Vue vérifiée ' + randomUUID();
      const issuing = boardPage.waitForResponse(item => item.url() === origin + boardPath + '/local-data-key'
        && item.request().postDataJSON().purpose === 'table-views');
      await summary.click();
      const issued = await issuing;
      expect(issued.status()).toBe(200);
      expect(await issued.request().headerValue('x-canevif-account')).toBe(invitee.id);
      expect(await issued.json()).toMatchObject({ mode: 'sso', purpose: 'table-views', userId: invitee.id, boardId: board.id });
      await panel.getByLabel('Nom de la nouvelle vue', { exact: true }).fill(viewName);
      await panel.getByRole('button', { name: 'Enregistrer la vue actuelle', exact: true }).click();
      await expect(panel.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
      await boardPage.reload();
      await showObjectProperties(boardPage);
      await summary.click();
      const saved = panel.getByRole('combobox', { name: 'Vue enregistrée', exact: true });
      await expect(saved.locator('option').filter({ hasText: viewName })).toHaveCount(1);
    });
  } finally {
    try { await Promise.all(contexts.map(item => item.close())); }
    finally {
      try { await Promise.all([close(appTls), close(providerTls), app?.close()]); }
      finally { await database.close(); }
    }
  }
});

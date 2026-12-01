import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('an account change between board metadata and the WebSocket transfers no scene', async ({ browser }) => {
  const database = await temporaryDatabase();
  const app = createMonAppServer({ dbPath: database.path, secureCookies: false, authRateLimit: false });
  let boardPath;
  let ownerId;
  let replacementCookie;
  const upgrade = Promise.withResolvers();
  let switched = false;
  const edge = createServer((request, response) => {
    if (!switched && replacementCookie && request.url === boardPath + '?metadata=1'
      && request.headers['x-monapp-account'] === ownerId) {
      response.setHeader('Set-Cookie', replacementCookie + '; Path=/; HttpOnly; SameSite=Strict');
      switched = true;
    }
    app.server.emit('request', request, response);
  });
  edge.on('upgrade', (request, socket, head) => {
    const target = new URL(request.url, 'http://127.0.0.1');
    if (target.pathname === boardPath + '/live') {
      upgrade.resolve({ account: target.searchParams.get('account'),
        replaced: request.headers.cookie?.split(/;\s*/u).includes(replacementCookie) === true });
    }
    app.server.emit('upgrade', request, socket, head);
  });

  const contexts = [];
  try {
    const listening = once(edge, 'listening');
    edge.listen(0, '127.0.0.1');
    await listening;
    const origin = 'http://127.0.0.1:' + edge.address().port;
    async function openUser(name) {
      const context = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' });
      contexts.push(context);
      const page = await context.newPage();
      const email = await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { context, page, user, email };
    }
    const owner = await openUser('Compte propriétaire de recette');
    const reader = await openUser('Compte lecteur de recette');
    ownerId = owner.user.id;
    const marker = 'Note privée ' + randomUUID();
    const response = await owner.page.request.post('/api/boards/import', { data: {
      name: 'Tableau de changement de session',
      objects: [{ id: randomUUID(), type: 'sticky', text: marker, x: 10, y: 10, w: 200, h: 110 }],
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    boardPath = '/api/boards/' + board.id;
    expect((await owner.page.request.post(boardPath + '/share', { data: { email: reader.email, role: 'viewer' } })).status()).toBe(200);
    expect((await reader.page.request.get(boardPath)).status()).toBe(200);
    const cookie = (await reader.context.cookies(origin)).find(item => item.name === 'monapp_session');
    expect(Boolean(cookie)).toBe(true);
    replacementCookie = cookie.name + '=' + cookie.value;

    let snapshots = 0;
    owner.page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== boardPath + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        if (JSON.parse(payload.toString()).type === 'snapshot') snapshots++;
      });
    });
    await owner.page.goto('/?board=' + board.id);
    expect(await upgrade.promise).toEqual({ account: owner.user.id, replaced: true });
    await expect(owner.page.getByRole('heading', { name: 'Ouvrez votre espace', exact: true })).toBeVisible();
    await expect(owner.page.getByTestId('board-canvas')).toHaveCount(0);
    expect(snapshots).toBe(0);
    const denied = await reader.page.request.get(boardPath, { headers: { 'X-MonApp-Account': owner.user.id } });
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'board_account_changed' });
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      edge.closeAllConnections();
      try { await Promise.all([app.close(), new Promise(resolve => edge.close(resolve))]); }
      finally { await database.close(); }
    }
  }
});

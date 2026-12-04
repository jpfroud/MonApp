import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const commentsPath = '/api/visitors/comments';
const visitorBoard = '/api/visitors/board';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
test.use({ trace: 'off', screenshot: 'off' });

function visitorApp(origin, dbPath) {
  const options = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_TRUSTED_PROXY_IPS: undefined, MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const previous = Object.fromEntries(Object.keys(options).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try { apply(options); return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally { apply(previous); }
}

test('visitors comment from the canvas and open threads catch up after a lost receipt and a burst', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  let holdNextRead = false;
  let releaseRead;
  let loseNextReceipt = true;
  let boardReads = 0;
  let commentReads = 0;
  let committedComment;
  let releaseLimitedRead;
  let readerScope;
  let memberCommentsPath;
  let recordBurstPages = false;
  let failMemberBridge = true;
  let bufferNotices = false;
  const bufferedNotices = new Map();
  const readerPages = [];
  const memberBridgeCursors = [];
  const tls = createServer({ key, cert }, (request, response) => {
    const { pathname: path, searchParams } = new URL(request.url, 'https://localhost');
    if (path === visitorBoard && request.method === 'GET') boardReads++;
    if (path === commentsPath && request.method === 'GET') {
      commentReads++;
      if (holdNextRead) {
        holdNextRead = false;
        readerScope = request.headers['x-monapp-visit-scope'];
        const end = response.end;
        response.end = function (...args) {
          releaseRead = () => { if (!response.destroyed) end.apply(response, args); };
          return response;
        };
      }
      if (recordBurstPages && request.headers['x-monapp-visit-scope'] === readerScope) {
        const cursor = searchParams.get('cursor');
        readerPages.push({ cursor, at: Date.now() });
        if (cursor && !releaseLimitedRead) {
          releaseLimitedRead = () => {
            if (response.destroyed || response.writableEnded) return;
            response.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'application/json' });
            response.end('{"code":"rate_limited"}');
          };
          return;
        }
      }
    }
    if (recordBurstPages && path === memberCommentsPath && request.method === 'GET') {
      const cursor = searchParams.get('cursor');
      if (cursor) {
        memberBridgeCursors.push(cursor);
        if (failMemberBridge) {
          failMemberBridge = false;
          response.writeHead(503, { 'Content-Type': 'application/json' });
          response.end('{"code":"fixture_unavailable"}');
          return;
        }
      }
    }
    if (path === commentsPath && request.method === 'POST' && loseNextReceipt) {
      const { writeHead, end } = response;
      let lost = false;
      response.writeHead = function (status, ...args) {
        if (status === 201) { lost = true; loseNextReceipt = false; }
        return writeHead.call(this, lost ? 503 : status, ...args);
      };
      response.end = function (body, ...args) {
        if (!lost) return end.call(this, body, ...args);
        committedComment = JSON.parse(String(body)).comment;
        return end.call(this, '{"code":"fixture_unconfirmed_comment"}', ...args);
      };
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = visitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 3; index++) contexts.push(await browser.newContext(options));
    const [owner, writer, reader] = await Promise.all(contexts.map(context => context.newPage()));
    async function controlNotices(page, url) {
      await page.routeWebSocket(url, socket => {
        const upstream = socket.connectToServer();
        upstream.onMessage(message => {
          if (bufferNotices && JSON.parse(message.toString()).type === 'visitor-comments-changed') {
            bufferedNotices.set(page, () => socket.send(message));
          } else socket.send(message);
        });
      });
    }
    await controlNotices(owner, /\/api\/boards\/[^/]+\/live\?/u);
    await controlNotices(reader, '**/api/visitors/live');
    function deliverBufferedNotices() {
      for (const deliver of bufferedNotices.values()) deliver();
      bufferedNotices.clear();
    }
    await registerByApi(owner, 'Lou Recette commentaires');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const note = { id: randomUUID(), type: 'sticky', text: 'Prochaine étape', x: -180, y: -115, w: 240, h: 150 };
    const name = 'Une note à commenter';
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    memberCommentsPath = `${path}/visitor-comments`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    expect((await owner.request.get(`${path}/visitor-link`, { headers: { 'X-MonApp-Visitor-Note-Comments': '1' } })).status()).toBe(403);
    expect((await owner.request.post(`${path}/visitor-link`, {
      headers: { ...account, 'X-MonApp-Account': randomUUID() }, data: { durationHours: 1, role: 'contribute', noteComments: true },
    })).status()).toBe(403);
    expect((await owner.request.get(`${path}/visitor-comments?objectId=${note.id}`)).status()).toBe(403);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.locator('#share-board').click();
    const share = owner.getByRole('dialog', { name: 'Partager le tableau', exact: true });
    const links = share.getByRole('region', { name: 'Lien visiteur sans compte', exact: true });
    await links.getByRole('combobox', { name: 'Droit du lien visiteur', exact: true }).selectOption({ label: 'Peut contribuer' });
    const option = links.getByRole('checkbox', { name: 'Autoriser les commentaires visiteurs', exact: true });
    await expect(option).not.toBeChecked();
    await option.check();
    await button(links, 'Créer un lien visiteur').click();
    const linkInput = links.getByRole('textbox', { name: 'Lien de contribution', exact: true });
    await expect(linkInput).toBeVisible();
    const link = await linkInput.inputValue();
    await owner.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    async function openGuest(page) {
      await page.goto(link);
      await button(page, 'Ouvrir pour contribuer').click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(button(page, 'Post-it')).toBeEnabled();
      expect(await (await page.request.get('/api/auth/me')).json()).toEqual({ user: null });
    }

    async function openNoteMenu(page, horizontal = note.x) {
      await page.bringToFront();
      const canvas = page.getByTestId('board-canvas');
      const bounds = await canvas.boundingBox();
      expect(bounds).toBeTruthy();
      await canvas.click({ button: 'right', position: { x: bounds.width / 2 + horizontal + note.w / 2,
        y: bounds.height / 2 + note.y + note.h / 2 } });
      return page.getByRole('menu');
    }

    async function openThread(page, member = false, horizontal = note.x) {
      const menu = await openNoteMenu(page, horizontal);
      await menu.getByRole('menuitem', { name: member ? 'Commentaires des invités' : 'Commenter la note', exact: true }).click();
      const thread = page.getByRole('dialog', { name: member ? 'Commentaires des invités' : 'Commentaires de la note', exact: true });
      await expect(thread).toBeVisible();
      return thread;
    }

    await openGuest(writer);
    await openGuest(reader);
    const ownerThread = await openThread(owner, true);
    await expect(ownerThread.getByText('Aucun commentaire invité.', { exact: true })).toBeVisible();
    const writerThread = await openThread(writer);
    const composer = writerThread.getByRole('textbox', { name: 'Votre commentaire', exact: true });
    await expect(composer).toBeFocused();
    await expect(writerThread.getByText('Aucun commentaire.', { exact: true })).toBeVisible();
    holdNextRead = true;
    const readerThread = await openThread(reader);
    await expect.poll(() => typeof releaseRead).toBe('function');
    expect(typeof readerScope).toBe('string');
    const sceneReads = boardReads;
    const before = commentReads;
    const attempts = [];
    writer.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === commentsPath) attempts.push(request.postDataJSON());
    });
    const text = 'Je valide cette étape <à garder>.';
    await composer.fill(text);
    const sent = writer.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === commentsPath);
    await button(writerThread, 'Publier').click();
    const originalHeaders = (await sent).headers();
    const retry = button(writerThread, 'Réessayer l’envoi');
    await expect(retry).toBeEnabled();
    await expect.poll(() => committedComment?.objectId).toBe(note.id);
    const authorName = committedComment.authorName;
    expect(authorName).toMatch(/^Visiteur/u);
    expect(committedComment).toMatchObject({ objectId: note.id, text, createdRevision: expect.any(Number) });
    expect(Object.keys(committedComment).sort()).toEqual(['authorName', 'createdAt', 'createdRevision', 'id', 'objectId', 'text']);
    const held = releaseRead;
    releaseRead = undefined;
    held();
    for (const thread of [readerThread, ownerThread]) {
      await expect(thread.getByText(text, { exact: true })).toHaveCount(1);
      await expect(thread.getByText(authorName, { exact: true })).toBeVisible();
    }
    expect(commentReads).toBeGreaterThan(before);
    expect(boardReads).toBe(sceneReads);
    await button(writerThread, 'Réessayer l’envoi').click();
    await expect(writerThread.getByText(text, { exact: true })).toHaveCount(1);
    await expect(retry).toHaveCount(0);
    expect(attempts).toEqual([attempts[0], attempts[0]]);
    await expect(readerThread.getByText(text, { exact: true })).toHaveCount(1);
    await expect(ownerThread.getByText(text, { exact: true })).toHaveCount(1);

    await button(writerThread, 'Fermer les commentaires').click();
    await expect(writer.getByTestId('board-canvas')).toBeFocused();
    await writer.getByTestId('board-canvas').press('Shift+F10');
    await writer.getByRole('menu').getByRole('menuitem', { name: 'Commenter la note', exact: true }).click();
    await expect(writerThread.getByText(text, { exact: true })).toBeVisible();

    recordBurstPages = true;
    const beforeBurstSceneReads = boardReads;
    const batch = Array.from({ length: 41 }, (_, index) => `Commentaire de la rafale ${index + 1}`);
    async function addComment(message) {
      const response = await writer.request.post(commentsPath, {
        headers: { Origin: origin, 'X-MonApp-Visit': originalHeaders['x-monapp-visit'],
          'X-MonApp-Visit-Scope': originalHeaders['x-monapp-visit-scope'] },
        data: { id: randomUUID(), objectId: note.id, expectedCreatedRevision: committedComment.createdRevision, text: message },
      });
      expect(response.status()).toBe(201);
    }
    bufferNotices = true;
    for (const message of batch) await addComment(message);
    await expect.poll(() => bufferedNotices.size).toBe(2);
    await reader.bringToFront();
    deliverBufferedNotices();
    await expect.poll(() => typeof releaseLimitedRead).toBe('function');
    const firstBridgeCursor = readerPages.find(({ cursor }) => cursor).cursor;
    const late = 'Commentaire pendant le rattrapage';
    await addComment(late);
    await expect.poll(() => bufferedNotices.size).toBe(2);
    const notifyMember = bufferedNotices.get(owner);
    bufferedNotices.get(reader)();
    bufferedNotices.clear();
    bufferNotices = false;
    const releasedAt = Date.now();
    releaseLimitedRead();

    const memberRetry = button(ownerThread, 'Réessayer la lecture');
    await owner.bringToFront();
    await expect(memberRetry).toBeEnabled();
    await memberRetry.click();
    await expect.poll(() => memberBridgeCursors.length).toBeGreaterThanOrEqual(2);
    expect(memberBridgeCursors[1]).toBe(memberBridgeCursors[0]);
    notifyMember();
    await reader.bringToFront();
    const chronological = [text, ...batch, late];
    await expect(readerThread.getByRole('listitem').locator('p')).toHaveText(chronological);
    await expect(ownerThread.getByRole('listitem').locator('p')).toHaveText(chronological.slice().reverse());
    const bridgeRetries = readerPages.filter(({ cursor }) => cursor === firstBridgeCursor);
    expect(bridgeRetries).toHaveLength(2);
    expect(bridgeRetries[1].at - releasedAt).toBeGreaterThanOrEqual(950);
    expect(readerPages.slice(0, 3).map(({ cursor }) => cursor)).toEqual([null, firstBridgeCursor, firstBridgeCursor]);
    expect(boardReads).toBe(beforeBurstSceneReads);

    const movedX = note.x + 37;
    await button(ownerThread, 'Fermer').click();
    await (await openNoteMenu(owner)).getByRole('menuitem', { name: 'Propriétés', exact: true }).click();
    const position = owner.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await position.fill(String(movedX));
    await position.press('Tab');
    await expect.poll(async () => (await (await owner.request.get(path, { headers: account })).json()).objects[0].x).toBe(movedX);
    await openThread(owner, true, movedX);
    await writer.reload();
    await expect(button(writer, 'Post-it')).toBeEnabled();
    const afterReload = await openThread(writer, false, movedX);
    await expect(afterReload.getByText(late, { exact: true })).toHaveCount(1);
    const older = button(afterReload, 'Voir les commentaires précédents');
    await older.click();
    await expect(afterReload.getByRole('listitem')).toHaveCount(40);
    await older.click();
    await expect(afterReload.getByRole('listitem').locator('p')).toHaveText(chronological);
    await expect(older).toHaveCount(0);
    const current = await (await owner.request.get(`${path}/visitor-link`, { headers: account })).json();
    expect((await owner.request.delete(`${path}/visitor-link/${current.link.id}`, { headers: account })).status()).toBe(200);
    await expect(writer.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    await expect(reader.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    await expect(ownerThread.getByText(late, { exact: true })).toHaveCount(1);
  } finally {
    releaseRead?.();
    releaseLimitedRead?.();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

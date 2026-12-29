import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { planBoard } from './planned-board.mjs';
import { chooseContextCommand, expectBoardFocused, registerByApi, showObjectProperties, sharingView, visitorAddress } from './support.mjs';
import { visitorTool } from './visitor-board.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const commentsPath = '/api/visitors/comments';
const visitorBoard = '/api/visitors/board';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
test.use({ trace: 'off', screenshot: 'off' });

function visitorApp(origin, dbPath) {
  const options = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
    CANEVIF_TRUSTED_PROXY_IPS: undefined, CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined };
  const previous = Object.fromEntries(Object.keys(options).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try { apply(options); return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally { apply(previous); }
}

test('a guest reconnects to an open thread and a delayed page cannot survive loss of its anchor', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const guestSockets = [];
  const readyMessages = [];
  const threadWatches = [];
  let app;
  let holdNextThreadRead = false;
  let heldRead;
  const tls = createServer({ key, cert }, (request, response) => {
    const url = new URL(request.url, 'https://localhost');
    if (holdNextThreadRead && url.pathname === commentsPath && request.method === 'GET') {
      holdNextThreadRead = false;
      const { writeHead, end } = response;
      let head;
      response.writeHead = function (...args) {
        head = args;
        return response;
      };
      response.end = function (body, ...args) {
        heldRead = {
          status: head[0],
          data: JSON.parse(String(body)),
          release() {
            if (response.destroyed || response.writableEnded) return;
            writeHead.apply(response, head);
            end.call(response, body, ...args);
          },
        };
        return response;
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
    tls.on('upgrade', (request, socket, head) => {
      if (request.url === '/api/visitors/live') guestSockets.push(socket);
      app.server.emit('upgrade', request, socket, head);
    });
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    owner.setDefaultTimeout(8000);
    guest.setDefaultTimeout(8000);
    guest.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== '/api/visitors/live') return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(payload.toString());
        if (message.type === 'ready') readyMessages.push(message);
      });
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(payload.toString());
        if (message.type === 'visitor-comments-watch') threadWatches.push(message);
      });
    });

    await registerByApi(owner, 'Lou Recette reconnexion');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-Canevif-Account': user.id, Origin: origin };
    const note = { id: randomUUID(), type: 'sticky', text: 'Post-it témoin', x: -180, y: -115, w: 240, h: 150 };
    const name = 'Fil visiteur après reconnexion';
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const issued = await owner.request.post(`${path}/visitor-link`, {
      headers: account, data: { role: 'contribute', durationHours: 1, noteComments: true },
    });
    expect(issued.status()).toBe(201);
    const { token } = await issued.json();
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await guest.goto(`/visiteur#visiteur=${token}`);
    await guest.bringToFront();
    await button(guest, 'Entrer en visiteur').click();
    await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    expect(await (await guest.request.get('/api/auth/me')).json()).toEqual({ user: null });

    async function openNoteMenu(page) {
      const canvas = page.getByTestId('board-canvas');
      await expect(canvas).toBeVisible();
      const bounds = await canvas.boundingBox();
      expect(bounds).toBeTruthy();
      await page.mouse.click(bounds.x + bounds.width / 2 + note.x + note.w / 2,
        bounds.y + bounds.height / 2 + note.y + note.h / 2, { button: 'right' });
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      return menu;
    }

    const canvas = guest.getByTestId('board-canvas');
    const thread = guest.getByRole('dialog', { name: 'Commentaires du post-it', exact: true });
    const composer = thread.getByRole('textbox', { name: 'Votre commentaire', exact: true });
    const saved = 'Commentaire confirmé avant la reconnexion.';
    const draft = 'Brouillon à conserver si la note est verrouillée.';
    await (await openNoteMenu(guest)).getByRole('menuitem', { name: 'Commenter le post-it', exact: true }).click();
    await expect(composer).toBeFocused();
    // Un champ de Canevif, pas celui du navigateur : son cadre actif ne mord pas l’étiquette.
    expect(await composer.evaluate(field => { const { borderRadius, paddingLeft } = getComputedStyle(field); return [borderRadius, paddingLeft]; })).toEqual(['8px', '11px']);
    await expect(thread.getByText('Aucun commentaire.', { exact: true })).toBeVisible();
    await composer.fill(saved);
    await button(thread, 'Publier').click();
    await expect(thread.getByText(saved, { exact: true })).toBeVisible();
    await expect(composer).toHaveValue('');
    await composer.press('Escape');
    await expect(thread).toHaveCount(0);
    await expectBoardFocused(guest);
    await canvas.press('Shift+F10');
    await guest.getByRole('menu').getByRole('menuitem', { name: 'Commenter le post-it', exact: true }).click();
    await expect(thread.getByText(saved, { exact: true })).toBeVisible();
    await composer.fill(draft);

    await expect.poll(() => readyMessages.length).toBe(1);
    await expect.poll(() => threadWatches.length).toBe(2);
    const oldWatch = threadWatches.at(-1);
    holdNextThreadRead = true;
    guestSockets[0].destroy();
    await expect.poll(() => guestSockets.length).toBe(2);
    await expect.poll(() => readyMessages.length).toBe(2);
    expect(readyMessages[1].scope).toBe(readyMessages[0].scope);
    expect(readyMessages[1].projectionChannel).not.toBe(readyMessages[0].projectionChannel);
    await expect.poll(() => threadWatches.length).toBe(3);
    const renewedWatch = threadWatches.at(-1);
    expect(renewedWatch).toMatchObject({ objectId: note.id, createdRevision: oldWatch.createdRevision });
    expect(renewedWatch.watchId).not.toBe(oldWatch.watchId);
    await expect.poll(() => heldRead?.status).toBe(200);
    expect(heldRead.data.comments).toMatchObject([{ objectId: note.id, text: saved, createdRevision: oldWatch.createdRevision }]);
    await expect(thread).toBeVisible();
    await expect(thread.getByText(saved, { exact: true })).toHaveCount(0);
    await expect(composer).toHaveValue(draft);

    // Sample all DOM updates while the old authorized page is delayed.
    await guest.evaluate(text => {
      const trace = { paints: 0 };
      const collect = () => {
        const dialog = document.querySelector('dialog.visitor-note-comments[open]');
        if (dialog?.textContent.includes(text)) trace.paints++;
      };
      const observer = new MutationObserver(collect);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      window.noteCommentObservation = { trace, observer };
    }, saved);
    await owner.bringToFront();
    await chooseContextCommand(await openNoteMenu(owner), 'Tout membre peut déverrouiller');
    await expect.poll(async () => (await (await owner.request.get(path, { headers: account })).json()).objects[0].locked).toBe(true);
    await guest.bringToFront();
    await expect(thread).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await expect(guest.getByRole('textbox', { name: 'Commentaire non publié', exact: true })).toHaveValue(draft);
    heldRead.release();
    await canvas.press('Shift+F10');
    await expect(guest.getByRole('menuitem', { name: 'Commenter le post-it', exact: true })).toHaveCount(0);
    await expect(guest.getByText(saved, { exact: true })).toHaveCount(0);
    const stalePaints = await guest.evaluate(() => {
      const { trace, observer } = window.noteCommentObservation;
      observer.disconnect();
      return trace.paints;
    });
    expect(stalePaints).toBe(0);
  } finally {
    heldRead?.release();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

for (const memberRecovery of ['button', 'notification']) test(`visitors comment from the canvas and open threads catch up after a lost receipt and a burst (member recovery by ${memberRecovery})`, async ({ browser }) => {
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
  const bufferedPages = new Set();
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
        readerScope = request.headers['x-canevif-visit-scope'];
        const end = response.end;
        response.end = function (...args) {
          releaseRead = () => { if (!response.destroyed) end.apply(response, args); };
          return response;
        };
      }
      if (recordBurstPages && request.headers['x-canevif-visit-scope'] === readerScope) {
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
    await reader.clock.install();
    async function controlNotices(page, url) {
      await page.routeWebSocket(url, socket => {
        const upstream = socket.connectToServer();
        upstream.onMessage(message => {
          if (bufferedPages.has(page) && JSON.parse(message.toString()).type === 'visitor-comments-changed') {
            bufferedNotices.set(page, () => socket.send(message));
          } else socket.send(message);
        });
      });
    }
    await controlNotices(owner, /\/api\/boards\/[^/]+\/live\?/u);
    await controlNotices(reader, '**/api/visitors/live');
    function deliverBufferedNotice(page) {
      const deliver = bufferedNotices.get(page);
      bufferedNotices.delete(page);
      deliver();
    }
    await registerByApi(owner, 'Lou Recette commentaires');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-Canevif-Account': user.id, Origin: origin };
    const note = { id: randomUUID(), type: 'sticky', text: 'Prochaine étape', x: -180, y: -115, w: 240, h: 150 };
    const name = 'Une note à commenter';
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    memberCommentsPath = `${path}/visitor-comments`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    expect((await owner.request.get(`${path}/visitor-link`, { headers: { 'X-Canevif-Visitor-Note-Comments': '1' } })).status()).toBe(403);
    expect((await owner.request.post(`${path}/visitor-link`, {
      headers: { ...account, 'X-Canevif-Account': randomUUID() }, data: { durationHours: 1, role: 'contribute', noteComments: true },
    })).status()).toBe(403);
    expect((await owner.request.get(`${path}/visitor-comments?objectId=${note.id}`)).status()).toBe(403);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.locator('#share-board').click();
    const share = owner.getByRole('dialog', { name: /^Partager « /u });
    const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await sharingView(share, 'advanced');
    const option = share.getByRole('checkbox', { name: 'Autoriser les commentaires visiteurs', exact: true });
    await expect(option).not.toBeChecked();
    await option.check();
    await sharingView(share, 'share');
    await links.getByRole('combobox').selectOption({ label: 'Peut modifier' });
    const linkInput = visitorAddress(share, 'Lien de contribution');
    await expect(linkInput).toHaveValue(/#visiteur=/u);
    const link = await linkInput.inputValue();
    await owner.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    async function openGuest(page) {
      await page.goto(link);
      await button(page, 'Entrer en visiteur').click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(visitorTool(page, 'sticky')).toBeEnabled();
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
      await chooseContextCommand(menu, member ? 'Commentaires des invités' : 'Commenter le post-it');
      const thread = page.getByRole('dialog', { name: member ? 'Commentaires des invités' : 'Commentaires du post-it', exact: true });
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
    await expectBoardFocused(writer);
    await writer.getByTestId('board-canvas').press('Shift+F10');
    await writer.getByRole('menu').getByRole('menuitem', { name: 'Commenter le post-it', exact: true }).click();
    await expect(writerThread.getByText(text, { exact: true })).toBeVisible();

    recordBurstPages = true;
    const beforeBurstSceneReads = boardReads;
    const batch = Array.from({ length: 41 }, (_, index) => `Commentaire de la rafale ${index + 1}`);
    async function addComment(message) {
      const response = await writer.request.post(commentsPath, {
        headers: { Origin: origin, 'X-Canevif-Visit': originalHeaders['x-canevif-visit'],
          'X-Canevif-Visit-Scope': originalHeaders['x-canevif-visit-scope'] },
        data: { id: randomUUID(), objectId: note.id, expectedCreatedRevision: committedComment.createdRevision, text: message },
      });
      expect(response.status()).toBe(201);
    }
    bufferedPages.add(owner).add(reader);
    for (const message of batch) await addComment(message);
    await expect.poll(() => bufferedNotices.size).toBe(2);
    await reader.bringToFront();
    deliverBufferedNotice(owner);
    deliverBufferedNotice(reader);
    await expect.poll(() => typeof releaseLimitedRead).toBe('function');
    const firstBridgeCursor = readerPages.find(({ cursor }) => cursor).cursor;
    const late = 'Commentaire pendant le rattrapage';
    await addComment(late);
    await expect.poll(() => bufferedNotices.size).toBe(2);
    deliverBufferedNotice(reader);
    bufferedPages.delete(reader);
    const releasedAt = Date.now();
    releaseLimitedRead();

    const memberRetry = button(ownerThread, 'Réessayer la lecture');
    await owner.bringToFront();
    await expect(memberRetry).toBeEnabled();
    // A changed notice can retry the failed cursor by itself. Keep owner notices held
    // until the chosen recovery action so the manual click cannot race a live refresh.
    expect(memberBridgeCursors).toHaveLength(1);
    if (memberRecovery === 'button') await memberRetry.click();
    else deliverBufferedNotice(owner);
    await expect.poll(() => memberBridgeCursors.length).toBeGreaterThanOrEqual(2);
    expect(memberBridgeCursors[1]).toBe(memberBridgeCursors[0]);
    await expect(memberRetry).toHaveCount(0);
    if (bufferedNotices.has(owner)) deliverBufferedNotice(owner);
    bufferedPages.delete(owner);
    await reader.bringToFront();
    const chronological = [text, ...batch, late];
    await expect(readerThread.getByRole('listitem').locator('p')).toHaveText(chronological);
    await expect(ownerThread.getByRole('listitem').locator('p')).toHaveText(chronological.slice().reverse());
    const bridgeRetries = readerPages.filter(({ cursor }) => cursor === firstBridgeCursor);
    expect(bridgeRetries).toHaveLength(2);
    expect(bridgeRetries[1].at - releasedAt).toBeGreaterThanOrEqual(950);
    expect(readerPages.slice(0, 3).map(({ cursor }) => cursor)).toEqual([null, firstBridgeCursor, firstBridgeCursor]);
    expect(boardReads).toBe(beforeBurstSceneReads);
    const readsBeforeIdle = readerPages.length;
    await reader.clock.fastForward(30_000);
    await expect(readerThread.getByText(late, { exact: true })).toHaveCount(1);
    expect(readerPages).toHaveLength(readsBeforeIdle);
    expect(boardReads).toBe(beforeBurstSceneReads);

    const movedX = note.x + 37;
    await button(ownerThread, 'Fermer').click();
    await chooseContextCommand(await openNoteMenu(owner), 'Propriétés');
    const properties = await showObjectProperties(owner, 'Disposition et position');
    const position = properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await position.fill(String(movedX));
    await position.press('Tab');
    await expect.poll(async () => (await (await owner.request.get(path, { headers: account })).json()).objects[0].x).toBe(movedX);
    await openThread(owner, true, movedX);
    await writer.reload();
    await expect(visitorTool(writer, 'sticky')).toBeEnabled();
    const afterReload = await openThread(writer, false, movedX);
    await expect(afterReload.getByText(late, { exact: true })).toHaveCount(1);
    const older = button(afterReload, 'Voir les commentaires précédents');
    await older.click();
    await expect(afterReload.getByRole('listitem')).toHaveCount(40);
    await older.click();
    await expect(afterReload.getByRole('listitem').locator('p')).toHaveText(chronological);
    await expect(older).toHaveCount(0);

    // Masquer l’étape du post-it ferme ses commentaires, chez les membres comme chez l’invité.
    const { cover } = await planBoard(owner, board.id, [note]);
    await expect(ownerThread).toBeVisible();
    await cover('hide', note);
    for (const [page, open] of [[owner, ownerThread], [writer, afterReload]]) {
      await expect(open).toHaveCount(0);
      await expectBoardFocused(page);
    }
    await cover('reveal', note);
    await openThread(owner, true, movedX);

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

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { connectBoard, temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, openFacilitation, registerByApi } from './support.mjs';
import { manageOrganization } from './home-support.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
test.use({ trace: 'off', screenshot: 'off' });

function application(origin, dbPath) {
  const previous = { CANEVIF_PUBLIC_ORIGIN: process.env.CANEVIF_PUBLIC_ORIGIN, CANEVIF_ACTIVITY_AUDIENCE: process.env.CANEVIF_ACTIVITY_AUDIENCE };
  process.env.CANEVIF_PUBLIC_ORIGIN = origin;
  process.env.CANEVIF_ACTIVITY_AUDIENCE = '1';
  try { return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const button = (container, name) => container.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('region', { name: 'Activités', exact: true });

function hasHeader(request, name, expected) {
  const values = request.headersDistinct[name];
  return Boolean(expected) && values?.length === 1 && values[0] === expected;
}

test('a temporary HTTPS invitation lets a mobile guest vote across activities until the owner revokes it', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let ownerContext;
  let guestContext;
  let origin;
  let ownerId;
  let guestScope;
  const mutationOrigins = new Map();
  const roundReads = [];
  const roundVotes = [];
  const advances = [];
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'POST' && (request.url.startsWith('/api/audience/') || request.url.endsWith('/activities/audience'))) {
      mutationOrigins.set(request.url, request.headers.origin);
    }
    if (request.method === 'PUT' && request.url.endsWith('/activities/audience')) {
      const canonicalOrigin = hasHeader(request, 'origin', origin);
      const accountPinned = hasHeader(request, 'x-canevif-account', ownerId);
      response.once('finish', () => advances.push({ status: response.statusCode, canonicalOrigin, accountPinned }));
    }
    if (request.method === 'POST' && request.url === '/api/audience/round') {
      const canonicalOrigin = hasHeader(request, 'origin', origin);
      const originalScope = hasHeader(request, 'x-canevif-activity-session', guestScope);
      response.once('finish', () => roundVotes.push({ status: response.statusCode, canonicalOrigin, originalScope }));
    }
    if (request.method === 'GET' && request.url === '/api/audience/round') {
      const conditions = request.headersDistinct['if-none-match'];
      response.once('finish', () => {
        roundReads.push({
          status: response.statusCode,
          conditional: conditions?.length === 1,
          matchingTag: conditions?.length === 1 && response.getHeader('etag') === conditions[0],
        });
      });
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    ownerContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, viewport: { width: 360, height: 760 }, hasTouch: true });
    const [owner, guest] = await Promise.all([ownerContext.newPage(), guestContext.newPage()]);
    await registerByApi(owner, 'Équipe Animation');
    const ownerSession = await owner.request.get('/api/auth/me');
    expect(ownerSession.status()).toBe(200);
    ownerId = (await ownerSession.json()).user.id;
    const boardId = await createBoardByApi(owner, 'Atelier sur invitation');
    await owner.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(text) { window.copiedAudienceLink = text; },
      } });
    });
    await owner.goto(`/?board=${boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(owner, 'Activités');
    const ownerActivity = panel(owner);
    await button(ownerActivity, 'Créer une activité').click();
    await ownerActivity.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('quiz');
    const question = 'Quel créneau est retenu ?';
    await ownerActivity.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(question);
    await ownerActivity.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Matin');
    await ownerActivity.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Après-midi');
    await ownerActivity.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('2');
    await button(ownerActivity, 'Démarrer l’activité').click();

    const invitationPath = `/api/boards/${boardId}/activities/audience`;
    await ownerActivity.getByText('Participation sans compte', { exact: true }).click();
    const issue = owner.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === invitationPath);
    await button(ownerActivity, 'Créer une invitation').click();
    const issued = await issue;
    expect(issued.status()).toBe(201);
    expect(mutationOrigins.get(invitationPath)).toBe(origin);
    const privateInvite = await issued.json();
    const expiry = ownerActivity.locator('.activity-audience-controls time');
    await expect(expiry).toHaveAttribute('datetime', privateInvite.audience.expiresAt);
    await expect(ownerActivity.getByRole('img', { name: 'Code QR de participation', exact: true })).toBeVisible();
    await button(ownerActivity, 'Copier le lien').click();
    const link = new URL(await owner.evaluate(() => window.copiedAudienceLink));
    expect(link.origin).toBe(origin);
    expect(link.pathname).toBe('/participer');
    expect(link.search).toBe('');
    expect(new URLSearchParams(link.hash.slice(1)).get('code') === privateInvite.code).toBe(true);

    const boardRequests = [];
    const sockets = [];
    guest.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/') && !path.startsWith('/api/audience/')) boardRequests.push(path);
    });
    guest.on('websocket', socket => sockets.push(socket.url()));
    await guest.clock.install();
    await guest.goto(link.href);
    await expect(guest.getByRole('heading', { name: 'Participer sans compte', exact: true })).toBeVisible();
    expect(new URL(guest.url()).hash).toBe('');
    const joinResponse = guest.waitForResponse(response => new URL(response.url()).pathname === '/api/audience/join');
    await button(guest, 'Rejoindre l’activité').click();
    const joined = await joinResponse;
    expect(joined.status()).toBe(200);
    expect(mutationOrigins.get('/api/audience/join')).toBe(origin);
    guestScope = (await joined.json()).scope;
    const guestCookie = (await joined.headerValues('set-cookie')).find(cookie => cookie.startsWith('__Host-canevif_activity='));
    const cookieAttributes = guestCookie?.split(';').slice(1).map(attribute => attribute.trim().toLowerCase()) ?? [];
    expect(cookieAttributes).toEqual(expect.arrayContaining(['secure', 'httponly', 'samesite=strict', 'path=/']));
    expect(cookieAttributes.some(attribute => attribute.startsWith('domain='))).toBe(false);
    const guestCookies = await guestContext.cookies(origin);
    expect(guestCookies.some(cookie => cookie.name === '__Host-canevif_session')).toBe(false);
    const originalCookie = guestCookies.find(cookie => cookie.name === '__Host-canevif_activity');
    expect(Boolean(originalCookie)).toBe(true);
    const guestActivity = panel(guest);
    await expect(guestActivity.getByText(question, { exact: true })).toBeVisible();
    await expect(guest.locator('canvas')).toHaveCount(0);
    await expect(guestActivity.getByText(/^Bonne réponse/u)).toHaveCount(0);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await guestActivity.getByRole('radio', { name: 'Après-midi', exact: true }).check();
    const voteResponse = guest.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/audience/round');
    await button(guestActivity, 'Envoyer ma réponse').click();
    const vote = await voteResponse;
    expect(vote.status()).toBe(200);
    expect(mutationOrigins.get('/api/audience/round')).toBe(origin);
    const pinnedVote = { status: 200, canonicalOrigin: true, originalScope: true };
    await expect.poll(() => roundVotes).toEqual([pinnedVote]);
    await expect(guestActivity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    await guest.reload();
    await expect(guestActivity.getByRole('radio', { name: 'Après-midi', exact: true })).toBeChecked();
    await button(ownerActivity, 'Clore l’activité').click();
    const results = guestActivity.getByRole('region', { name: 'Résultats de l’activité', exact: true });
    await expect(results.getByText(/Bonne réponse · Après-midi \(1\/1\)/u)).toBeVisible();
    const expired = guestActivity.getByText('Cette participation a expiré ou a été fermée.', { exact: true });
    async function refreshGuest() {
      await guest.bringToFront();
      await guest.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    async function expectUnchangedResults() {
      const firstRead = roundReads.length;
      await refreshGuest();
      await expect.poll(() => roundReads.slice(firstRead), { timeout: 8_000 }).toContainEqual({
        status: 304,
        conditional: true,
        matchingTag: true,
      });
      await expect(results.getByText(/Bonne réponse · Après-midi \(1\/1\)/u)).toBeVisible();
    }
    await test.step('Relire les résultats sur le serveur HTTPS avec un ETag', expectUnchangedResults, { timeout: 12_000 });

    await test.step('Masquer les résultats expirés hors ligne puis revenir en ligne', async () => {
      await guestContext.setOffline(true);
      await guest.clock.fastForward(61 * 60_000);
      await expect(expired).toBeVisible();
      await expect(results).toHaveCount(0);
      await guestContext.setOffline(false);
      await guest.reload();
      await expect(results).toBeVisible();
    }, { timeout: 15_000 });

    const nextQuestion = 'Ce créneau convient-il à votre équipe ?';
    await test.step('Ouvrir une autre activité sans modifier l’accès invité', async () => {
      await button(ownerActivity, 'Créer une activité').click();
      await ownerActivity.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('scale');
      await ownerActivity.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(nextQuestion);
      await button(ownerActivity, 'Démarrer l’activité').click();
      await expect(ownerActivity.getByText(nextQuestion, { exact: true })).toBeVisible();
      await expect(button(ownerActivity, 'Partager l’activité suivante')).toBeEnabled();
      await expectUnchangedResults();
      await expect(guestActivity.getByText(nextQuestion, { exact: true })).toHaveCount(0);
      expect(advances).toEqual([]);
    }, { timeout: 16_000 });

    await test.step('Partager la nouvelle activité avec la même invitation et voter', async () => {
      await owner.bringToFront();
      await button(ownerActivity, 'Partager l’activité suivante').click();
      const confirmation = ownerActivity.getByRole('group', { name: 'Confirmation du passage', exact: true });
      await expect(confirmation).toBeVisible();
      expect(advances).toEqual([]);
      const firstRead = roundReads.length;
      const [advanced] = await Promise.all([
        owner.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname === invitationPath, { timeout: 8_000 }),
        button(confirmation, 'Confirmer le passage').click(),
      ]);
      expect(advanced.status()).toBe(200);
      await expect.poll(() => advances).toEqual([{ status: 200, canonicalOrigin: true, accountPinned: true }]);
      const current = (await advanced.json()).audience;
      expect(current.id === privateInvite.audience.id && current.activityId !== privateInvite.audience.activityId).toBe(true);
      expect(current.expiresAt).toBe(privateInvite.audience.expiresAt);
      await expect(expiry).toHaveAttribute('datetime', privateInvite.audience.expiresAt);
      const codeField = ownerActivity.getByRole('textbox', { name: 'Code de participation', exact: true });
      const copyLink = button(ownerActivity, 'Copier le lien');
      await expect(copyLink).toBeEnabled();
      expect(await codeField.inputValue() === privateInvite.code).toBe(true);
      await owner.evaluate(() => { window.copiedAudienceLink = ''; });
      await copyLink.click();
      expect(await owner.evaluate(expected => window.copiedAudienceLink === expected, link.href)).toBe(true);

      await refreshGuest();
      await expect(guestActivity.getByText(nextQuestion, { exact: true })).toBeVisible();
      expect(roundReads.slice(firstRead)).toContainEqual({ status: 200, conditional: true, matchingTag: false });
      await expect(results).toHaveCount(0);
      const currentCookie = (await guestContext.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_activity');
      expect(currentCookie?.value === originalCookie?.value).toBe(true);
      const rating = guestActivity.getByRole('radio', { name: '4', exact: true });
      await expect(rating).not.toBeChecked();
      await rating.check();
      const [nextVote] = await Promise.all([
        guest.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/audience/round', { timeout: 8_000 }),
        button(guestActivity, 'Envoyer ma réponse').click(),
      ]);
      expect(nextVote.status()).toBe(200);
      await expect.poll(() => roundVotes).toEqual([pinnedVote, pinnedVote]);
      const response = (await nextVote.json()).activity;
      expect(response.id === current.activityId).toBe(true);
      expect(response.myResponse).toEqual({ version: 1, value: 4 });
      await expect(guestActivity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    }, { timeout: 25_000 });

    await test.step('Retirer l’accès invité depuis le tableau', async () => {
      await button(ownerActivity, 'Retirer l’invitation').click();
      const [revoked] = await Promise.all([
        owner.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === invitationPath, { timeout: 8_000 }),
        button(ownerActivity, 'Confirmer le retrait').click(),
      ]);
      expect(revoked.status()).toBe(200);
      await refreshGuest();
      await expect(expired).toBeVisible();
      await expect(guestActivity.getByText(question, { exact: true })).toHaveCount(0);
      await expect(guestActivity.getByText(nextQuestion, { exact: true })).toHaveCount(0);
    }, { timeout: 15_000 });
    expect(boardRequests).toEqual([]);
    expect(sockets).toEqual([]);
  } finally {
    await Promise.all([ownerContext?.close(), guestContext?.close()]);
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

async function prepareTimedPresentation(moderator, origin) {
  const { user } = await (await moderator.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, Origin: origin };
  const objects = ['Quiz des parcours', 'Quiz de décision', 'Résultats'].map((text, index) => ({
    id: randomUUID(), text, type: 'frame', x: index * 480, y: 0, w: 420, h: 270,
  }));
  const imported = await moderator.request.post('/api/boards/import', { data: {
    name: 'Présentation sur invitation', objects, presentationSequence: objects.map(({ id }) => ({ id, omitted: false })),
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const session = (await moderator.context().cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session');
  expect(Boolean(session)).toBe(true);
  const socket = connectBoard(origin, board.id, `__Host-canevif_session=${session.value}`, [['presentationVeil', '1']]);
  try {
    await socket.open;
    const { draftScope } = await socket.next(message => message.type === 'snapshot');
    socket.send({ type: 'shared-presentation-start', draftScope });
    const { presentation } = await socket.next(message => message.type === 'shared-presentation' && message.presentation?.step === 0);
    expect(presentation.frameId).toBe(objects[0].id);
    const quizPath = `${path}/presentation-quiz?${new URLSearchParams({
      presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
    })}`;
    const run = randomUUID();
    const configured = await moderator.request.post(quizPath, { headers, data: {
      action: 'create', id: run, frames: [objects[0].id, objects[1].id], finalFrame: objects[2].id,
    } });
    expect(configured.status()).toBe(200);
    return { board, headers, path, quizPath, run, socket, draftScope, presentation, frames: objects };
  } catch (error) {
    await socket.close();
    throw error;
  }
}

test('a guest invited over HTTPS can answer a timed presentation quiz only before its deadline', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let moderatorContext;
  let guestContext;
  let socket;
  let origin;
  let guestScope;
  const votes = [];
  const pathsOutsideAudience = [];
  const guestSockets = [];
  const round = '/api/audience/round';
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'POST' && request.url === round) {
      const encrypted = Boolean(request.socket.encrypted && request.socket.getProtocol());
      const pinned = hasHeader(request, 'x-canevif-activity-session', guestScope);
      const canonicalOrigin = hasHeader(request, 'origin', origin);
      response.once('finish', () => votes.push({ status: response.statusCode, encrypted, pinned, canonicalOrigin }));
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, connection, head) => app.server.emit('upgrade', request, connection, head));
    moderatorContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, viewport: { width: 360, height: 760 }, hasTouch: true });
    const [moderator, guest] = await Promise.all([moderatorContext.newPage(), guestContext.newPage()]);
    await registerByApi(moderator, 'Animation chronométrée');
    const quiz = await prepareTimedPresentation(moderator, origin);
    const { headers, path, quizPath, run } = quiz;
    socket = quiz.socket;

    guest.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.startsWith('/api/') && !pathname.startsWith('/api/audience/')) pathsOutsideAudience.push(pathname);
    });
    guest.on('websocket', websocket => guestSockets.push(websocket.url()));
    const activityId = randomUUID();
    const opened = await moderator.request.post(quizPath, { headers, data: {
      action: 'open', id: run, durationSeconds: 15,
      activity: { action: 'start', id: activityId, kind: 'quiz', prompt: 'Quelle direction choisissons-nous ?',
        settings: { options: ['Atlas', 'Rivage'], correctOption: 2 } },
    } });
    expect(opened.status()).toBe(200);
    const { endsAt } = (await opened.json()).frame.activity.timing;
    const invitation = await moderator.request.post(`${path}/activities/audience`, { headers, data: { activityId, lifetimeMinutes: 5 } });
    expect(invitation.status()).toBe(201);
    const { code } = await invitation.json();
    const link = new URL('/participer', origin);
    link.hash = new URLSearchParams({ code }).toString();
    await guest.goto(link.href);
    await expect(guest.getByRole('heading', { name: 'Participer sans compte', exact: true })).toBeVisible();
    expect(new URL(guest.url()).protocol).toBe('https:');
    expect(new URL(guest.url()).hash).toBe('');
    const [joined] = await Promise.all([
      guest.waitForResponse(response => new URL(response.url()).pathname === '/api/audience/join'),
      button(guest, 'Rejoindre l’activité').click(),
    ]);
    expect(joined.status()).toBe(200);
    guestScope = (await joined.json()).scope;
    const guestCookies = await guestContext.cookies(origin);
    expect(guestCookies.some(cookie => cookie.name === '__Host-canevif_activity' && cookie.secure && cookie.httpOnly)).toBe(true);
    expect(guestCookies.some(cookie => cookie.name === '__Host-canevif_session')).toBe(false);

    const activity = panel(guest);
    const timer = activity.getByRole('timer', { name: 'Temps restant pour répondre' });
    const expired = activity.getByRole('status').filter({ hasText: 'Temps écoulé. Les réponses sont arrêtées.' });
    const choice = activity.getByRole('radio', { name: 'Rivage', exact: true });
    const otherChoice = activity.getByRole('radio', { name: 'Atlas', exact: true });
    const submit = button(activity, 'Envoyer ma réponse');
    const results = activity.getByRole('region', { name: 'Résultats de l’activité', exact: true });
    await expect(timer).toBeVisible();
    await expect(timer).not.toHaveText('0:00');
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(results).toHaveCount(0);
    await choice.check();
    const [accepted] = await Promise.all([
      guest.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === round),
      submit.click(),
    ]);
    expect(accepted.status()).toBe(200);
    const { activity: confirmed } = await accepted.json();
    expect(confirmed.timing.endsAt).toBe(endsAt);
    expect(confirmed.timing.serverNow).toBeLessThan(endsAt);
    expect(confirmed).toMatchObject({ active: true, myResponse: { value: 2, version: 1 }, results: null });
    await expect(activity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    await choice.focus();
    await expect(expired).toBeVisible({ timeout: 18_000 });
    await expect(expired).toHaveCount(1);
    await expect(timer).toHaveText('0:00');
    await expect(choice).toBeFocused();
    await expect(otherChoice).toBeDisabled();
    await expect(submit).toBeDisabled();
    await expect(results).toHaveCount(0);

    await guest.reload();
    await expect(timer).toHaveText('0:00');
    await expect(expired).toBeVisible();
    await expect(choice).toBeChecked();
    await expect(submit).toBeDisabled();
    await expect(results).toHaveCount(0);
    const pinned = { 'X-Canevif-Activity-Session': guestScope, Origin: origin };
    const readGuestRound = () => guest.request.get(round, { headers: pinned });
    await expect.poll(async () => {
      const reopened = await readGuestRound();
      return reopened.status() === 200 && (await reopened.json()).activity.timing.serverNow >= endsAt;
    }).toBe(true);
    const late = await guest.request.post(round, { headers: pinned, data: {
      action: 'answer', id: confirmed.id, value: 1, expectedResponseVersion: confirmed.myResponse.version,
    } });
    expect(late.status()).toBe(409);
    expect((await late.json()).code).toBe('activity_deadline_reached');
    const preserved = await readGuestRound();
    expect(preserved.status()).toBe(200);
    expect((await preserved.json()).activity).toMatchObject({
      active: true, myResponse: confirmed.myResponse, results: null, timing: { endsAt },
    });
    await expect(results).toHaveCount(0);
    expect(votes).toEqual([200, 409].map(status => ({ status, encrypted: true, pinned: true, canonicalOrigin: true })));
    expect(pathsOutsideAudience).toEqual([]);
    expect(guestSockets).toEqual([]);

    const closed = await moderator.request.post(`${path}/activities`, { headers, data: { action: 'close', id: activityId } });
    expect(closed.status()).toBe(200);
    await expect(timer).toHaveCount(0);
    await expect(results.getByText(/Bonne réponse · Rivage \(1\/1\)/u)).toBeVisible();
  } finally {
    await Promise.allSettled([socket?.close(), moderatorContext?.close(), guestContext?.close()]);
    try { await app?.close(); }
    finally {
      tls.closeAllConnections();
      try { await new Promise(resolve => tls.close(resolve)); }
      finally { await database.close(); }
    }
  }
});

test('a guest invited over HTTPS can answer a speed quiz without joining its leaderboard', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let moderatorContext;
  let memberContext;
  let guestContext;
  let socket;
  let origin;
  let guestScope;
  const votes = [];
  const round = '/api/audience/round';
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'POST' && request.url === round) {
      const encrypted = Boolean(request.socket.encrypted && request.socket.getProtocol());
      const pinned = hasHeader(request, 'x-canevif-activity-session', guestScope);
      const canonicalOrigin = hasHeader(request, 'origin', origin);
      response.once('finish', () => votes.push({ status: response.statusCode, encrypted, pinned, canonicalOrigin }));
    }
    app.server.emit('request', request, response);
  });
  const expectNoRanking = snapshot => {
    expect(JSON.stringify(snapshot)).not.toMatch(/"(?:speedBonus|points|rank|pseudonym|consent)":/u);
  };

  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, connection, head) => app.server.emit('upgrade', request, connection, head));
    moderatorContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    memberContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, viewport: { width: 360, height: 760 }, hasTouch: true });
    const [moderator, member, guest] = await Promise.all([moderatorContext.newPage(), memberContext.newPage(), guestContext.newPage()]);
    await Promise.all([registerByApi(moderator, 'Animation vitesse'), registerByApi(member, 'Membre classement')]);
    const quiz = await prepareTimedPresentation(moderator, origin);
    socket = quiz.socket;
    const { user } = await (await member.request.get('/api/auth/me')).json();
    const memberHeaders = { 'X-Canevif-Account': user.id, Origin: origin };
    const invite = await moderator.request.post(`${quiz.path}/invite`, { headers: quiz.headers, data: { role: 'viewer' } });
    expect(invite.status()).toBe(201);
    const { token } = await invite.json();
    const admitted = await member.request.post('/api/invites/redeem', { headers: memberHeaders, data: { token } });
    expect(admitted.status()).toBe(200);
    expect((await admitted.json()).board.role).toBe('viewer');

    let presentation = quiz.presentation;
    async function selectFrame(frame) {
      const previous = presentation.step;
      socket.send({ type: 'shared-presentation-frame', id: presentation.id, step: previous, draftScope: quiz.draftScope, frameId: frame.id });
      ({ presentation } = await socket.next(message => message.type === 'shared-presentation'
        && message.presentation?.step > previous && message.presentation.frameId === frame.id));
      return `${quiz.path}/presentation-quiz?${new URLSearchParams({
        presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
      })}`;
    }

    const question = 'Quel parcours choisissez-vous ?';
    const activityId = randomUUID();
    const opened = await moderator.request.post(quiz.quizPath, { headers: quiz.headers, data: {
      action: 'open', id: quiz.run, durationSeconds: 120, speedBonus: true,
      activity: { action: 'start', id: activityId, kind: 'quiz', prompt: question,
        settings: { options: ['Atlas', 'Rivage'], correctOption: 2 } },
    } });
    expect(opened.status()).toBe(200);
    expect((await opened.json()).frame.activity).toMatchObject({ id: activityId, speedBonus: true });
    const memberFrame = await member.request.get(quiz.quizPath, { headers: memberHeaders });
    expect(memberFrame.status()).toBe(200);
    expect((await memberFrame.json()).frame).toMatchObject({ status: 'open', activity: { id: activityId, speedBonus: true, results: null } });
    const enrollment = await member.request.post(quiz.quizPath, { headers: memberHeaders, data: { action: 'join', id: quiz.run } });
    expect(enrollment.status()).toBe(200);
    await member.goto(`/?atelier=${quiz.board.id}`);
    const memberActivity = panel(member);
    await expect(memberActivity.getByRole('heading', { name: question, exact: true })).toBeVisible();
    await expect(memberActivity.getByText(/Bonus de vitesse.*500 à 1\s000 points par bonne réponse/u)).toBeVisible();

    const invitation = await moderator.request.post(`${quiz.path}/activities/audience`, {
      headers: quiz.headers, data: { activityId, lifetimeMinutes: 5 },
    });
    expect(invitation.status()).toBe(201);
    const { code } = await invitation.json();
    const link = new URL('/participer', origin);
    link.hash = new URLSearchParams({ code }).toString();
    await guest.goto(link.href);
    const [joined] = await Promise.all([
      guest.waitForResponse(response => new URL(response.url()).pathname === '/api/audience/join'),
      button(guest, 'Rejoindre l’activité').click(),
    ]);
    expect(joined.status()).toBe(200);
    expect(new URL(guest.url()).protocol).toBe('https:');
    const joinedData = await joined.json();
    guestScope = joinedData.scope;
    expect(typeof guestScope).toBe('string');
    expectNoRanking(joinedData);
    const cookies = await guestContext.cookies(origin);
    expect(cookies.some(cookie => cookie.name === '__Host-canevif_activity' && cookie.secure && cookie.httpOnly)).toBe(true);
    expect(cookies.some(cookie => cookie.name === '__Host-canevif_session')).toBe(false);

    const guestActivity = panel(guest);
    await expect(guestActivity.getByRole('heading', { name: question, exact: true })).toBeVisible();
    await expect(guestActivity.getByRole('timer', { name: 'Temps restant pour répondre' })).toBeVisible();
    await expect(guestActivity.getByText(/Bonus de vitesse|Barème fixe|points par bonne réponse/u)).toHaveCount(0);
    await expect(button(guestActivity, 'Participer au classement')).toHaveCount(0);
    const audienceHeaders = { 'X-Canevif-Activity-Session': guestScope, Origin: origin };
    const readGuestRound = () => guest.request.get(round, { headers: audienceHeaders });
    const currentRound = await readGuestRound();
    expect(currentRound.status()).toBe(200);
    const current = await currentRound.json();
    expect(current.activity).toMatchObject({ id: activityId, active: true, results: null });
    expectNoRanking(current);

    await guestActivity.getByRole('radio', { name: 'Rivage', exact: true }).check();
    const [accepted] = await Promise.all([
      guest.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === round),
      button(guestActivity, 'Envoyer ma réponse').click(),
    ]);
    expect(accepted.status()).toBe(200);
    const confirmed = await accepted.json();
    expect(confirmed.activity).toMatchObject({ id: activityId, myResponse: { value: 2, version: 1 }, results: null });
    expectNoRanking(confirmed);
    await expect(guestActivity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    expect(votes).toEqual([{ status: 200, encrypted: true, pinned: true, canonicalOrigin: true }]);

    await memberActivity.getByRole('radio', { name: 'Rivage', exact: true }).check();
    await button(memberActivity, 'Envoyer ma réponse').click();
    await expect(memberActivity.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    const close = id => moderator.request.post(`${quiz.path}/activities`, { headers: quiz.headers, data: { action: 'close', id } });
    expect((await close(activityId)).status()).toBe(200);
    await expect(guestActivity.getByText(/Bonne réponse · Rivage \(2\/2\)/u)).toBeVisible();

    const secondPath = await selectFrame(quiz.frames[1]);
    const second = randomUUID();
    const secondOpened = await moderator.request.post(secondPath, { headers: quiz.headers, data: {
      action: 'open', id: quiz.run, activity: { action: 'start', id: second, kind: 'quiz', prompt: 'Question de clôture',
        settings: { options: ['Oui', 'Non'], correctOption: 1 } },
    } });
    expect(secondOpened.status()).toBe(200);
    expect((await close(second)).status()).toBe(200);
    const finalPath = await selectFrame(quiz.frames[2]);
    const beforePublication = await member.request.get(finalPath, { headers: memberHeaders });
    expect(beforePublication.status()).toBe(200);
    expect((await beforePublication.json()).frame).toEqual({ kind: 'results', results: null });
    const published = await moderator.request.post(finalPath, { headers: quiz.headers, data: { action: 'publish', id: quiz.run } });
    expect(published.status()).toBe(200);
    const memberResults = await member.request.get(finalPath, { headers: memberHeaders });
    expect(memberResults.status()).toBe(200);
    const { entries, mine } = (await memberResults.json()).frame.results;
    expect(entries).toEqual([mine]);
    expect(mine).toEqual({ rank: 1, pseudonym: expect.stringMatching(/^Joueur [a-f0-9]{16}$/u), points: expect.any(Number) });
    expect(mine.points).toBeGreaterThanOrEqual(500);
    expect(mine.points).toBeLessThanOrEqual(1000);
    expect((await guest.request.get(finalPath)).status()).toBe(401);
    const guestAfterPublication = await readGuestRound();
    expect(guestAfterPublication.status()).toBe(200);
    const closedGuestRound = await guestAfterPublication.json();
    expect(closedGuestRound.activity).toMatchObject({ id: activityId, active: false, results: { responseCount: 2, correctCount: 2 } });
    expectNoRanking(closedGuestRound);
  } finally {
    await Promise.allSettled([socket?.close(), moderatorContext?.close(), memberContext?.close(), guestContext?.close()]);
    try { await app?.close(); }
    finally {
      tls.closeAllConnections();
      try { await new Promise(resolve => tls.close(resolve)); }
      finally { await database.close(); }
    }
  }
});

test('a member offline before a timed quiz expires keeps the accepted ballot after reconnecting over HTTPS', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  test.setTimeout(60_000);
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let moderatorContext;
  let memberContext;
  let socket;
  let origin;
  let activityPath;
  let memberId;
  const voteStatuses = [];
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'POST' && request.url === activityPath && hasHeader(request, 'x-canevif-account', memberId)) {
      response.once('finish', () => voteStatuses.push(response.statusCode));
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, connection, head) => app.server.emit('upgrade', request, connection, head));
    moderatorContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    memberContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    const [moderator, member] = await Promise.all([moderatorContext.newPage(), memberContext.newPage()]);
    await Promise.all([registerByApi(moderator, 'Animation chronométrée'), registerByApi(member, 'Membre de recette')]);
    const quiz = await prepareTimedPresentation(moderator, origin);
    socket = quiz.socket;
    activityPath = `${quiz.path}/activities`;
    const identity = await member.request.get('/api/auth/me');
    expect(identity.status()).toBe(200);
    memberId = (await identity.json()).user.id;
    const memberHeaders = { 'X-Canevif-Account': memberId, Origin: origin };
    const invite = await moderator.request.post(`${quiz.path}/invite`, { headers: quiz.headers, data: { role: 'viewer' } });
    expect(invite.status()).toBe(201);
    const { token } = await invite.json();
    const admitted = await member.request.post('/api/invites/redeem', { headers: memberHeaders, data: { token } });
    expect(admitted.status()).toBe(200);
    expect((await admitted.json()).board.role).toBe('viewer');

    await member.goto(`/?atelier=${quiz.board.id}`);
    const scope = panel(member);
    await expect(scope.getByText('Aucune activité ouverte.', { exact: true })).toBeVisible();
    const id = randomUUID();
    const opened = await moderator.request.post(quiz.quizPath, { headers: quiz.headers, data: {
      action: 'open', id: quiz.run, durationSeconds: 15,
      activity: { action: 'start', id, kind: 'quiz', prompt: 'Quelle direction choisissons-nous ?',
        settings: { options: ['Atlas', 'Rivage'], correctOption: 2 } },
    } });
    expect(opened.status()).toBe(200);
    const { endsAt } = (await opened.json()).frame.activity.timing;

    const timer = scope.getByRole('timer', { name: 'Temps restant pour répondre' });
    const result = scope.getByRole('region', { name: 'Résultats de l’activité', exact: true });
    const firstOption = scope.getByRole('radio', { name: 'Rivage', exact: true });
    const otherOption = scope.getByRole('radio', { name: 'Atlas', exact: true });
    const submit = button(scope, 'Envoyer ma réponse');
    const activityRequest = (request, method) => request.method() === method && new URL(request.url()).pathname === activityPath;

    await firstOption.check();
    const [accepted] = await Promise.all([
      member.waitForResponse(response => activityRequest(response.request(), 'POST')),
      submit.click(),
    ]);
    expect(accepted.status()).toBe(200);
    const { activity: confirmed } = await accepted.json();
    expect(confirmed).toMatchObject({ active: true, myResponse: { value: 2, version: 1 }, results: null, timing: { endsAt } });
    expect(confirmed.timing.serverNow).toBeLessThan(endsAt);
    await expect(scope.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    await expect.poll(() => voteStatuses).toEqual([200]);

    await memberContext.setOffline(true);
    expect(await member.evaluate(() => navigator.onLine)).toBe(false);
    const readHostRound = async () => {
      const response = await moderator.request.get(activityPath, { headers: quiz.headers });
      expect(response.status()).toBe(200);
      return (await response.json()).activity;
    };
    expect((await readHostRound()).timing.serverNow).toBeLessThan(endsAt);
    await otherOption.check();
    const [failed] = await Promise.all([
      member.waitForEvent('requestfailed', request => activityRequest(request, 'POST')),
      submit.click(),
    ]);
    expect(failed.failure()).not.toBeNull();
    await expect(scope.getByRole('alert')).toHaveText('L’action a été interrompue. Réessayez.');
    await expect(otherOption).toBeChecked();
    expect(voteStatuses).toEqual([200]);

    await expect.poll(async () => (await readHostRound()).timing.serverNow, { timeout: 20_000 })
      .toBeGreaterThanOrEqual(endsAt);
    expect(await member.evaluate(() => navigator.onLine)).toBe(false);
    await expect(timer).toHaveText('0:00');
    await expect(submit).toBeDisabled();
    await expect(result).toHaveCount(0);

    const refreshed = member.waitForResponse(response => response.status() === 200 && activityRequest(response.request(), 'GET'));
    await memberContext.setOffline(false);
    expect(await member.evaluate(() => navigator.onLine)).toBe(true);
    const resumed = (await (await refreshed).json()).activity;
    expect(resumed).toMatchObject({ active: true, myResponse: confirmed.myResponse, results: null, timing: { endsAt } });
    expect(resumed.timing.serverNow).toBeGreaterThanOrEqual(endsAt);
    expect(voteStatuses).toEqual([200]);

    await member.reload();
    await expect(timer).toHaveText('0:00');
    await expect(firstOption).toBeChecked();
    await expect(otherOption).toBeDisabled();
    await expect(submit).toBeDisabled();
    await expect(result).toHaveCount(0);

    const ballot = { action: 'answer', id };
    const late = await member.request.post(activityPath, { headers: memberHeaders, data: {
      ...ballot, value: 1, expectedResponseVersion: confirmed.myResponse.version,
    } });
    expect(late.status()).toBe(409);
    expect((await late.json()).code).toBe('activity_deadline_reached');
    const replay = await member.request.post(activityPath, { headers: memberHeaders, data: {
      ...ballot, value: 2, expectedResponseVersion: 0,
    } });
    expect(replay.status()).toBe(200);
    expect((await replay.json()).activity).toMatchObject({ active: true, myResponse: confirmed.myResponse, results: null });
    await expect.poll(() => voteStatuses).toEqual([200, 409, 200]);
  } finally {
    await Promise.allSettled([socket?.close(), moderatorContext?.close(), memberContext?.close()]);
    try { await app?.close(); }
    finally {
      tls.closeAllConnections();
      try { await new Promise(resolve => tls.close(resolve)); }
      finally { await database.close(); }
    }
  }
});

test('an organization owner enables activity invitations and retracts the mobile guest’s access', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let ownerContext;
  let guestContext;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = application(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    ownerContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, viewport: { width: 360, height: 760 }, hasTouch: true });
    const [owner, guest] = await Promise.all([ownerContext.newPage(), guestContext.newPage()]);
    await registerByApi(owner, 'Animatrice d’organisation');
    const ownerId = (await (await owner.request.get('/api/auth/me')).json()).user.id;
    const organizationResponse = await owner.request.post('/api/organizations', { data: { name: 'Équipe de recette' } });
    expect(organizationResponse.status()).toBe(201);
    const organization = (await organizationResponse.json()).organization.id;
    const orgPath = `/api/organizations/${organization}`;
    const spaceResponse = await owner.request.post(`${orgPath}/spaces`, { data: { name: 'Espace de recette' } });
    expect(spaceResponse.status()).toBe(201);
    const spaceId = (await spaceResponse.json()).space.id;
    const boardResponse = await owner.request.post('/api/boards', { data: { name: 'Atelier d’organisation', spaceId } });
    expect(boardResponse.status()).toBe(201);
    const boardId = (await boardResponse.json()).board.id;
    const boardPath = `/api/boards/${boardId}`;
    const policyPath = `${orgPath}/activity-audience-policy`;
    const headers = { 'X-Canevif-Account': ownerId, Origin: origin };
    const round = await owner.request.post(`${boardPath}/activities`, { headers,
      data: { action: 'start', id: crypto.randomUUID(), kind: 'text', prompt: 'Quelle préparation vous aide ?', settings: {} } });
    expect(round.status()).toBe(200);

    await owner.goto('/');
    await manageOrganization(owner, organization, 'Partage et visiteurs');
    const policy = owner.getByRole('checkbox', { name: 'Autoriser les invitations à une activité', exact: true });
    await expect(policy).not.toBeChecked();
    await policy.check();
    await button(owner, 'Enregistrer la politique').click();
    await expect(owner.getByText('Les invitations à une activité sont autorisées.', { exact: true })).toBeVisible();

    await owner.goto(`/?board=${boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(owner, 'Activités');
    const ownerActivity = panel(owner);
    await ownerActivity.getByText('Participation sans compte', { exact: true }).click();
    await button(ownerActivity, 'Créer une invitation').click();
    const qr = ownerActivity.getByRole('img', { name: 'Code QR de participation', exact: true });
    await expect(qr).toBeVisible();
    const link = await ownerActivity.getByRole('textbox', { name: 'Lien de participation', exact: true }).inputValue();
    expect(new URL(link).pathname).toBe('/participer');
    expect(new URL(link).search).toBe('');

    const unrelated = [];
    guest.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/') && !path.startsWith('/api/audience/')) unrelated.push(path);
    });
    await guest.goto(link);
    await expect(guest.getByRole('heading', { name: 'Participer sans compte', exact: true })).toBeVisible();
    await button(guest, 'Rejoindre l’activité').click();
    await expect(panel(guest).getByText('Quelle préparation vous aide ?', { exact: true })).toBeVisible();
    await expect(guest.locator('canvas')).toHaveCount(0);
    const answer = panel(guest).getByRole('textbox').first();
    await answer.fill('Une revue de groupe');
    await button(panel(guest), 'Envoyer ma réponse').click();
    await expect(panel(guest).getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    expect(unrelated).toEqual([]);
    const cookies = await guestContext.cookies(origin);
    expect(cookies.some(cookie => cookie.name === '__Host-canevif_activity' && cookie.secure && cookie.httpOnly)).toBe(true);
    expect(cookies.some(cookie => cookie.name === '__Host-canevif_session')).toBe(false);

    const revoked = await owner.request.put(policyPath, { headers, data: { enabled: false, expectedVersion: 1 } });
    expect(revoked.status()).toBe(200);
    await guest.bringToFront();
    await guest.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(panel(guest).getByText('Cette participation a expiré ou a été fermée.', { exact: true })).toBeVisible();
    await expect(panel(guest).getByText('Quelle préparation vous aide ?', { exact: true })).toHaveCount(0);
    await owner.bringToFront();
    await owner.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(qr).toHaveCount(0);
    await expect(ownerActivity.getByText('La politique, la classification ou les réglages SSO ne permettent pas d’inviter ici.', { exact: true })).toBeVisible();
  } finally {
    await Promise.allSettled([ownerContext?.close(), guestContext?.close()]);
    try { await app?.close(); }
    finally {
      try { await new Promise(resolve => tls.close(resolve)); }
      finally { await database.close(); }
    }
  }
});

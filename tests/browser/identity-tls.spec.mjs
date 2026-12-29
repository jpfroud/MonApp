import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { armTool, makeBoard } from './support.mjs';
import { chooseAccountCommand } from './home-support.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const participationIntentKey = 'canevif-activity-sign-in';
const replayIntentKey = 'canevif-replay-sign-in';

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

function withEnvironment(values, create) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { return create(); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function expectCurrentSessionMethod(page, method, label) {
  const listing = await page.request.get('/api/auth/sessions');
  expect(listing.status()).toBe(200);
  const { sessions } = await listing.json();
  expect(sessions.filter(session => session.current).map(session => session.authMethod)).toEqual([method]);

  await chooseAccountCommand(page, 'Gérer mes sessions');
  const dialog = page.getByRole('dialog', { name: 'Sessions du compte', exact: true });
  const row = dialog.getByRole('listitem').filter({ hasText: 'Session actuelle' });
  await expect(row.getByText(label, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
}

test('cross-site HTTPS identity proof links and signs in to the normal board session', async ({ browser, browserName }, testInfo) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([
    readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem')),
  ]);
  const database = await temporaryDatabase();
  let app;
  let provider;
  let context;
  let appOrigin;
  let emittedStrictCookie = false;
  let denyNextAuthorization = false;
  let observeReplayAuthorization = false;
  let receivedReplayReferer;
  const appTls = createServer({ key, cert }, (request, response) => {
    if (request.url === '/recette-cookie') {
      const received = (request.headers.cookie ?? '').split(';').some(cookie => cookie.trim().startsWith('__Host-canevif_session='));
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(received ? 'Session présente' : 'Session absente');
    } else {
      if (request.url.startsWith('/api/auth/oidc/callback?')) response.on('finish', () => {
        const value = response.getHeader('set-cookie');
        const cookies = Array.isArray(value) ? value : [value];
        emittedStrictCookie ||= cookies.some(cookie => typeof cookie === 'string' && cookie.startsWith('__Host-canevif_session=')
          && /; HttpOnly; SameSite=Strict;.*; Secure$/.test(cookie));
      });
      app.server.emit('request', request, response);
    }
  });
  const providerTls = createServer({ key, cert }, (request, response) => {
    if (observeReplayAuthorization && request.method === 'GET' && request.url?.startsWith('/mock/authorize?')) {
      receivedReplayReferer = request.headers.referer ?? '';
    }
    if (request.url === '/recette-origine') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<a href="${appOrigin}/recette-cookie">Vérifier la navigation</a><form method="post" action="${appOrigin}/api/auth/logout"><button>Vérifier la déconnexion intersite</button></form>`);
    } else if (denyNextAuthorization && request.method === 'GET' && request.url?.startsWith('/mock/authorize?')) {
      denyNextAuthorization = false;
      const requestUrl = new URL(request.url, appOrigin);
      const denied = new URL('/api/auth/oidc/callback', appOrigin);
      denied.searchParams.set('state', requestUrl.searchParams.get('state') ?? '');
      denied.searchParams.set('error', 'access_denied');
      response.writeHead(303, { Location: denied.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end();
    } else void provider.handleRequest(request, response);
  });
  try {
    const [appPort, providerPort] = await Promise.all([listen(appTls), listen(providerTls)]);
    const origin = `https://127.0.0.1:${appPort}`;
    appOrigin = origin;
    const issuer = `https://localhost:${providerPort}/mock`;
    const callback = `${origin}/api/auth/oidc/callback`;
    const clientId = `canevif-${randomUUID()}`;
    const clientSecret = randomUUID();
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, redirectUri: callback, subject: 'browser-account' });
    app = withEnvironment({
      CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer,
      CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: clientSecret,
    }, () => createCanevifServer({ dbPath: database.path, secureCookies: true, authRateLimit: false }));
    appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));

    context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const signIn = page.getByRole('button', { name: 'Se connecter avec mon organisation' });
    await page.goto('/');
    await signIn.click();
    await expect(page.getByRole('alert')).toHaveText('La connexion avec votre organisation n’a pas pu être confirmée.');
    await expect(page.getByText(/donnez-lui ce code : [0-9A-F]{6}\./u)).toBeVisible();
    expect((await context.cookies(origin)).map(({ name }) => name)).toEqual([]);

    const password = `Qa-${randomUUID()}`;
    await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
    await page.getByLabel('Nom', { exact: true }).fill('Ariane Fontaine');
    await page.getByLabel('Adresse e-mail').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Mot de passe', { exact: false }).fill(password);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await chooseAccountCommand(page, 'Associer une identité d’organisation');
    const dialog = page.getByRole('dialog', { name: 'Associer une identité d’organisation' });
    await dialog.getByLabel('Mot de passe actuel').fill(password);
    const authorizationRequest = page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`));
    const callbackResponse = page.waitForResponse(response => response.url().startsWith(`${callback}?`));
    await dialog.getByRole('button', { name: 'Associer mon identité' }).click();
    const { searchParams } = new URL((await authorizationRequest).url());
    expect(searchParams.get('prompt')).toBe('login');
    expect(searchParams.get('max_age')).toBe('0');
    expect(searchParams.get('code_challenge_method')).toBe('S256');
    const outcome = await callbackResponse;
    expect(outcome.status()).toBe(303);
    expect(await outcome.headerValue('location')).toBe('/?oidc=linked');
    await expect(page.getByText('Votre identité d’organisation est associée à ce compte.', { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    await expectCurrentSessionMethod(page, 'password', 'Mot de passe');

    await chooseAccountCommand(page, 'Se déconnecter');
    await signIn.click();
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    expect(emittedStrictCookie).toBeTruthy();
    expect((await context.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session')).toMatchObject({ secure: true, httpOnly: true });
    expect((await context.cookies(origin)).some(cookie => cookie.name === '__Host-canevif-oidc')).toBeFalsy();
    await expectCurrentSessionMethod(page, 'oidc', 'Identité d’organisation');
    const live = page.waitForEvent('websocket', socket => socket.url().startsWith('wss://'));
    const boardId = await makeBoard(page, 'Recette de l’identité');
    expect(new URL((await live).url()).hostname).toBe('127.0.0.1');
    await page.goto(new URL('/recette-origine', issuer).href);
    await page.getByRole('link', { name: 'Vérifier la navigation' }).click();
    const cookieObservation = await page.locator('body').innerText();
    if (browserName === 'webkit') {
      expect(cookieObservation).toMatch(/^Session (absente|présente)$/);
      testInfo.annotations.push({ type: 'cookie-navigation-webkit', description: cookieObservation });
    } else expect(cookieObservation).toBe('Session absente');
    await page.goto(new URL('/recette-origine', issuer).href);
    const rejected = page.waitForResponse(response => response.url() === `${origin}/api/auth/logout`);
    await page.getByRole('button', { name: 'Vérifier la déconnexion intersite' }).click();
    expect((await rejected).status()).toBe(403);
    await expect(page.locator('body')).toContainText('invalid_origin');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();

    const session = await page.request.get('/api/auth/me');
    expect(session.status()).toBe(200);
    const { user } = await session.json();
    const boardPath = `/api/boards/${boardId}`;
    const activityPath = `${boardPath}/activities`;
    const activityId = randomUUID();
    const prompt = 'Le prochain jalon est-il clair ?';
    const started = await page.request.post(activityPath, {
      headers: { 'X-Canevif-Account': user.id },
      data: { action: 'start', id: activityId, kind: 'scale', prompt, settings: { minLabel: 'Pas du tout', maxLabel: 'Tout à fait', steps: 5 } },
    });
    expect(started.status()).toBe(200);

    // L’accueil lit un tableau pour dessiner sa tuile ; la page de participation, elle, n’en lit jamais aucun.
    const participating = () => new URL(page.url()).searchParams.has('atelier');
    let boardSnapshots = 0;
    let boardSockets = 0;
    page.on('request', request => { if (participating() && new URL(request.url()).pathname === boardPath) boardSnapshots++; });
    page.on('websocket', socket => { if (new URL(socket.url()).pathname === `${boardPath}/live`) boardSockets++; });
    await page.setViewportSize({ width: 390, height: 844 });
    const destination = `${origin}/?atelier=${boardId}`;
    const companion = page.getByRole('main', { name: 'Participer à l’atelier', exact: true });
    const activities = companion.getByRole('region', { name: 'Activités', exact: true });
    await page.goto(destination);
    await expect(activities.getByText(prompt, { exact: true })).toBeVisible();
    await expect(page.getByTestId('board-canvas')).toHaveCount(0);
    await expect(activities.getByRole('button', { name: 'Clore l’activité', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.isSecureContext && window.location.protocol === 'https:' &&
      document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    await companion.getByRole('link', { name: 'Mes tableaux', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(signIn).toBeVisible();
    await page.goto(destination);
    const workshopLogin = page.getByText('Identifiez-vous pour participer à l’atelier.', { exact: true });
    await expect(workshopLogin).toBeVisible();

    await page.addInitScript(({ appOrigin, key, target }) => {
      if (window.location.origin !== appOrigin) return;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      try {
        const value = JSON.parse(raw);
        window.__observedParticipationIntent = Object.keys(value).sort().join(',') === 'boardId,expiresAt' &&
          value.boardId === target && Number.isSafeInteger(value.expiresAt) &&
          value.expiresAt > Date.now() && value.expiresAt <= Date.now() + 300_000;
      } catch { window.__observedParticipationIntent = false; }
    }, { appOrigin: origin, key: participationIntentKey, target: boardId });

    async function signInForWorkshop(location) {
      const [redirect, authorization] = await Promise.all([
        page.waitForResponse(response => response.url().startsWith(`${callback}?`)),
        page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`)),
        signIn.click(),
      ]);
      expect(redirect.status()).toBe(303);
      expect(await redirect.headerValue('location')).toBe(location);
      const providerUrl = new URL(authorization.url());
      expect(providerUrl.searchParams.has('atelier') || providerUrl.href.includes(boardId)).toBe(false);
      if (location === '/?oidc=error') {
        await expect(page.getByRole('alert')).toHaveText('La connexion avec votre organisation n’a pas pu être confirmée.');
      } else await expect(activities.getByText(prompt, { exact: true })).toBeVisible();
      await expect(page).toHaveURL(destination);
      expect(await page.evaluate(key => ({ priorIntentSafe: window.__observedParticipationIntent === true,
        sessionIntent: sessionStorage.getItem(key) !== null, permanentIntent: localStorage.getItem(key) !== null }), participationIntentKey))
        .toEqual({ priorIntentSafe: true, sessionIntent: false, permanentIntent: false });
      expect((await context.cookies(origin)).some(cookie => cookie.name === '__Host-canevif-oidc')).toBe(false);
    }

    denyNextAuthorization = true;
    await signInForWorkshop('/?oidc=error');
    await expect(workshopLogin).toBeVisible();
    expect((await context.cookies(origin)).some(cookie => cookie.name === '__Host-canevif_session')).toBe(false);
    await signInForWorkshop('/?oidc=signed');
    await expect(page.getByTestId('board-canvas')).toHaveCount(0);

    const rating = activities.getByRole('radio', { name: '4', exact: true });
    await rating.check();
    const [answer] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === activityPath && response.request().method() === 'POST'),
      activities.getByRole('button', { name: 'Envoyer ma réponse', exact: true }).click(),
    ]);
    expect(answer.status()).toBe(200);
    expect(new URL(answer.url()).origin).toBe(origin);
    const answerHeaders = await answer.request().allHeaders();
    expect(answerHeaders.origin).toBe(origin);
    expect(answerHeaders['x-canevif-account']).toBe(user.id);
    expect(answer.request().postDataJSON()).toEqual({ action: 'answer', id: activityId, expectedResponseVersion: 0, value: 4 });
    await expect(activities.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
    expect([boardSnapshots, boardSockets]).toEqual([0, 0]);

    const frameTitle = 'Zone de la relecture SSO';
    const pinned = { 'X-Canevif-Account': user.id, Origin: origin };
    const imported = await page.request.post('/api/boards/import', { headers: pinned, data: {
      name: 'Parcours de recette SSO',
      objects: [{ id: randomUUID(), type: 'frame', x: 0, y: 0, w: 480, h: 320, text: frameTitle }],
    } });
    expect(imported.status()).toBe(201);
    const replayBoardId = (await imported.json()).board.id;
    const replayBoardPath = `/api/boards/${replayBoardId}`;
    const saved = await page.request.post(`${replayBoardPath}/versions`, { headers: pinned, data: { name: 'Étape figée' } });
    expect(saved.status()).toBe(201);
    const versionId = (await saved.json()).version.id;
    const published = await page.request.post(`${replayBoardPath}/replays`, { headers: pinned, data: { versionId } });
    expect(published.status()).toBe(201);
    const { replay, created } = await published.json();
    expect(created).toBe(true);
    expect(replay).toMatchObject({ versionId, frameCount: 1 });

    await companion.getByRole('link', { name: 'Mes tableaux', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(signIn).toBeVisible();
    const replayDestination = `${origin}/?board=${replayBoardId}#replay=${replay.id}`;
    await page.goto(replayDestination);
    await expect(page.getByText('Identifiez-vous pour lire le parcours partagé.', { exact: true })).toBeVisible();

    await page.addInitScript(({ appOrigin, key, boardId, replayId }) => {
      if (window.location.origin !== appOrigin) return;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      try {
        const value = JSON.parse(raw);
        window.__observedReplayIntent = Object.keys(value).sort().join(',') === 'boardId,expiresAt,replayId' &&
          value.boardId === boardId && value.replayId === replayId && Number.isSafeInteger(value.expiresAt) &&
          value.expiresAt > Date.now() && value.expiresAt <= Date.now() + 300_000;
      } catch { window.__observedReplayIntent = false; }
    }, { appOrigin: origin, key: replayIntentKey, boardId: replayBoardId, replayId: replay.id });
    observeReplayAuthorization = true;
    const [replayRedirect, replayAuthorization, replayStart, replayRead] = await Promise.all([
      page.waitForResponse(response => response.url().startsWith(`${callback}?`)),
      page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`)),
      page.waitForRequest(request => request.url() === `${origin}/api/auth/oidc/start` && request.method() === 'POST'),
      page.waitForRequest(request => request.url() === `${origin}${replayBoardPath}/replays/${replay.id}` && request.method() === 'GET'),
      signIn.click(),
    ]);
    expect(replayRedirect.status()).toBe(303);
    expect(await replayRedirect.headerValue('location')).toBe('/?oidc=signed');
    expect(replayStart.postDataJSON()).toEqual({});
    expect((await replayRead.allHeaders())['x-canevif-account']).toBe(user.id);
    const authorizationUrl = new URL(replayAuthorization.url());
    expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(callback);
    expect(authorizationUrl.searchParams.has('board') || authorizationUrl.searchParams.has('replay')).toBe(false);
    // The provider observes the actual header even when WebKit does not expose it after the redirect.
    expect(receivedReplayReferer, 'The provider received the replay authorization request').toBeDefined();
    for (const localId of [replayBoardId, replay.id]) {
      expect(authorizationUrl.href.includes(localId)).toBe(false);
      expect(receivedReplayReferer.includes(localId)).toBe(false);
    }

    const replayDialog = page.getByRole('dialog', { name: 'Parcours partagé', exact: true });
    const playback = replayDialog.getByRole('group', { name: 'Lecture de la version', exact: true });
    await expect(page).toHaveURL(replayDestination);
    await expect(playback.getByRole('button', { name: 'Lire les zones', exact: true })).toBeVisible();
    expect(await page.evaluate(key => ({ priorIntentSafe: window.__observedReplayIntent === true,
      sessionIntent: sessionStorage.getItem(key) !== null, permanentIntent: localStorage.getItem(key) !== null }), replayIntentKey))
      .toEqual({ priorIntentSafe: true, sessionIntent: false, permanentIntent: false });
    await playback.getByRole('button', { name: 'Lire les zones', exact: true }).click();
    await expect(playback.getByRole('status')).toHaveText(`Zone 1 sur 1 · ${frameTitle}`);

    // Un simple lien de tableau survit lui aussi à la connexion d’entreprise, sans partir chez le fournisseur.
    observeReplayAuthorization = false;
    await page.goto('/');
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(signIn).toBeVisible();
    await page.goto(`/?board=${replayBoardId}`);
    await expect(page.getByText('Identifiez-vous pour ouvrir ce tableau.', { exact: false })).toBeVisible();
    const [boardAuthorization] = await Promise.all([
      page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`)), signIn.click(),
    ]);
    expect(boardAuthorization.url().includes(replayBoardId)).toBe(false);
    await expect(page).toHaveURL(`${origin}/?board=${replayBoardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await page.evaluate(() => sessionStorage.getItem('canevif-board-sign-in'))).toBeNull();
    expect((await context.cookies(origin)).some(cookie => cookie.name === '__Host-canevif-oidc')).toBe(false);
  } finally {
    await context?.close();
    await Promise.all([close(appTls), close(providerTls), app?.close()]);
    await database.close();
  }
});

test.describe('same-account identity verification', () => {

  for (const mode of ['library', 'board']) test(mode === 'library'
    ? 'verifies a linked identity over HTTPS and rotates only the originating session'
    : 'renews the same identity from a restricted board and opens the pinned original board', async ({ browser }) => {
    test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const [key, cert] = await Promise.all([
      readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem')),
    ]);
    const database = await temporaryDatabase();
    const verifyPath = '/api/auth/oidc/verify';
    const completionPath = '/api/auth/oidc/complete-verification';
    const finalizations = [];
    const callbackRotations = [];
    const resumedPins = [];
    let previousSessionCookie;
    let restrictedBoardMetadata;
    let app;
    let provider;
    let context;
    let otherContext;
    const appTls = createServer({ key, cert }, (request, response) => {
      if (request.url === restrictedBoardMetadata) {
        if (!finalizations.some(result => result.status === 200)) {
          response.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify({ code: 'organization_sso_required', message: 'Vérification exigée.' }));
          return;
        }
        resumedPins.push(request.headers['x-canevif-account']);
      }
      if (request.url?.startsWith('/api/auth/oidc/callback?') || request.url === completionPath) {
        const cookies = (request.headers.cookie ?? '').split(';').map(cookie => cookie.trim());
        const sentOriginalSession = cookies.includes(previousSessionCookie);
        const sentFlowCookie = cookies.some(cookie => cookie.startsWith('__Host-canevif-oidc='));
        response.once('finish', () => {
          const cookies = [response.getHeader('set-cookie')].flat().filter(value => typeof value === 'string');
          const rotated = cookies.filter(cookie => cookie.startsWith('__Host-canevif_session='));
          if (request.url === completionPath) {
            finalizations.push({ status: response.statusCode, sentOriginalSession, sentFlowCookie, rotations: rotated.length,
              strict: rotated.some(cookie => /; HttpOnly; SameSite=Strict;.*; Secure$/.test(cookie)) });
          } else callbackRotations.push(rotated.length);
        });
      }
      app.server.emit('request', request, response);
    });
    const providerTls = createServer({ key, cert }, (request, response) => void provider.handleRequest(request, response));
    try {
      const [appPort, providerPort] = await Promise.all([listen(appTls), listen(providerTls)]);
      const origin = `https://127.0.0.1:${appPort}`;
      const issuer = `https://localhost:${providerPort}/mock`;
      const callback = `${origin}/api/auth/oidc/callback`;
      const clientId = `canevif-${randomUUID()}`;
      const clientSecret = randomUUID();
      const subject = 'browser-verification-account';
      provider = createOidcTestProvider({ issuer, clientId, clientSecret, redirectUri: callback, subject });
      app = withEnvironment({
        CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer,
        CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: clientSecret,
      }, () => createCanevifServer({ dbPath: database.path, secureCookies: true, authRateLimit: false }));
      appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));

      context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      otherContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const password = `Qa-${randomUUID()}`;
      const credentials = { email: `${randomUUID()}@example.test`, password };
      const registered = await context.request.post('/api/auth/register', { data: { name: 'Gaëlle Sorel', ...credentials } });
      expect(registered.status()).toBe(201);
      const { user } = await registered.json();
      expect((await otherContext.request.post('/api/auth/login', { data: credentials })).status()).toBe(200);
      const created = await context.request.post('/api/boards', { data: { name: 'Atelier après vérification' } });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      const boardPath = `/api/boards/${board.id}`;
      const boardUrl = `/?board=${board.id}`;
      const boardSocket = socket => new URL(socket.url()).pathname === `${boardPath}/live`;
      const readSessions = async () => {
        const response = await page.request.get('/api/auth/sessions');
        expect(response.status()).toBe(200);
        return (await response.json()).sessions;
      };
      const browserSession = async () => (await context.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session');

      await page.goto('/');
      await chooseAccountCommand(page, 'Associer une identité d’organisation');
      const link = page.getByRole('dialog', { name: 'Associer une identité d’organisation', exact: true });
      await link.getByLabel('Mot de passe actuel').fill(password);
      await link.getByRole('button', { name: 'Associer mon identité', exact: true }).click();
      await expect(page.getByText('Votre identité d’organisation est associée à ce compte.', { exact: true })).toBeVisible();
      const startingSessions = await readSessions();
      const [retired] = startingSessions.filter(session => session.current);
      const [untouched] = startingSessions.filter(session => !session.current);
      expect(startingSessions).toHaveLength(2);
      expect(retired.authMethod).toBe('password');
      const originalCookie = await browserSession();
      expect(Boolean(originalCookie?.value)).toBe(true);
      previousSessionCookie = `__Host-canevif_session=${originalCookie.value}`;

      const sibling = await context.newPage();
      const [originalSocket] = await Promise.all([sibling.waitForEvent('websocket', boardSocket), sibling.goto(boardUrl)]);
      await expect(sibling.locator('#connection-status')).toContainText('En direct');
      await page.bringToFront();
      const storageKeys = { verification: 'canevif-oidc-verification', writeBlocked: 'recette-verification-write-blocked' };
      let scope;
      if (mode === 'library') {
        await page.evaluate(({ verification, writeBlocked }) => {
          const setItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (this === sessionStorage && key === verification) {
              setItem.call(this, writeBlocked, '1');
              throw new DOMException('Écriture indisponible', 'QuotaExceededError');
            }
            return setItem.call(this, key, value);
          };
        }, storageKeys);
        await chooseAccountCommand(page, 'Vérifier mon identité d’organisation');
        scope = page.getByRole('dialog', { name: 'Vérifier l’identité d’organisation', exact: true });
      } else {
        restrictedBoardMetadata = boardPath + '?metadata=1&members=0';
        const [denial] = await Promise.all([
          page.waitForResponse(response => response.url() === origin + restrictedBoardMetadata),
          page.goto(boardUrl),
        ]);
        expect(denial.status()).toBe(403);
        scope = page.getByRole('main');
        await expect(scope.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
        await expect(page.getByTestId('board-canvas')).toHaveCount(0);
      }
      const [begin, authorization, redirect, completion] = await Promise.all([
        page.waitForResponse(response => response.url() === `${origin}${verifyPath}`),
        page.waitForRequest(request => request.url().startsWith(`${issuer}/authorize?`)),
        page.waitForResponse(response => response.url().startsWith(`${callback}?`)),
        page.waitForResponse(response => response.url() === `${origin}${completionPath}`),
        originalSocket.waitForEvent('close'),
        sibling.waitForEvent('websocket', boardSocket),
        scope.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click(),
      ]);
      expect(begin.status()).toBe(200);
      const { searchParams } = new URL(authorization.url());
      expect(searchParams.get('prompt')).toBe('login');
      expect(searchParams.get('max_age')).toBe('0');
      expect(searchParams.get('code_challenge_method')).toBe('S256');
      expect(redirect.status()).toBe(303);
      expect(await redirect.headerValue('location')).toBe('/?oidc=verify');
      expect(completion.status()).toBe(200);
      for (const phase of [begin, completion]) {
        const request = phase.request();
        expect(request.method()).toBe('POST');
        expect(request.postDataJSON()).toEqual({});
        expect(await request.headerValue('origin')).toBe(origin);
        expect(await request.headerValue('x-canevif-account')).toBe(user.id);
      }
      expect(await completion.json()).toEqual({ user });

      if (mode === 'library') {
        await expect(page.getByRole('status').filter({ hasText: 'Votre identité d’organisation a été vérifiée pour cette session.' })).toBeVisible();
        await expect(page).toHaveURL(origin + '/');
        await expect(page.getByRole('button', { name: 'Mon compte', exact: true })).toHaveAttribute('title', user.name);
        expect(await page.evaluate(({ verification, writeBlocked }) =>
          sessionStorage.getItem(writeBlocked) === '1' && sessionStorage.getItem(verification) === null, storageKeys)).toBe(true);
      } else {
        await expect(page).toHaveURL(origin + boardUrl);
        await expect(page.locator('#connection-status')).toContainText('En direct');
        expect(resumedPins).toEqual([user.id]);
        expect(await page.evaluate(key => sessionStorage.getItem(key), storageKeys.verification)).toBe(null);
      }
      const pageText = await page.locator('body').innerText();
      for (const privateValue of [password, clientSecret, subject, 'fixture-code-', 'fixture-access-token']) {
        expect(pageText.includes(privateValue)).toBe(false);
      }
      const rotatedCookie = await browserSession();
      expect(Boolean(rotatedCookie?.value && rotatedCookie.value !== originalCookie.value)).toBe(true);
      expect((await context.cookies(origin)).some(cookie => cookie.name === '__Host-canevif-oidc')).toBe(false);
      const sessions = await readSessions();
      expect(sessions).toHaveLength(2);
      expect(sessions.some(session => session.id === retired.id)).toBe(false);
      expect(sessions.find(session => !session.current)).toMatchObject({ id: untouched.id, authMethod: 'password' });
      expect(await (await otherContext.request.get('/api/auth/me')).json()).toMatchObject({ user });
      if (mode === 'library') await expectCurrentSessionMethod(page, 'oidc', 'Identité d’organisation');
      else expect(sessions.find(session => session.current)?.authMethod).toBe('oidc');

      await expect(sibling).toHaveURL(`${origin}${boardUrl}`);
      await expect(sibling.locator('#connection-status')).toContainText('En direct');
      expect(await (await sibling.request.get('/api/auth/me')).json()).toMatchObject({ user });
      await sibling.bringToFront();
      await armTool(sibling, 'n');
      await sibling.getByTestId('board-canvas').click({ position: { x: 350, y: 230 } });
      const editor = sibling.getByTestId('canvas-text-editor');
      const persistedText = 'Modification après la rotation de session';
      await editor.fill(persistedText);
      await editor.press('Control+Enter');
      await expect.poll(async () => {
        const snapshot = await otherContext.request.get(boardPath);
        expect(snapshot.status()).toBe(200);
        return (await snapshot.json()).objects.map(object => object.text);
      }).toContain(persistedText);

      const connected = page.waitForEvent('websocket', boardSocket);
      await page.goto(boardUrl);
      expect((await connected).url().startsWith('wss://')).toBe(true);
      await expect(page.getByRole('main', { name: 'Tableau Atelier après vérification', exact: true })).toBeVisible();
      await expect(page.locator('#connection-status')).toContainText('En direct');
      expect(callbackRotations).toEqual([0, 0]);
      expect(finalizations).toEqual([{ status: 200, sentOriginalSession: true, sentFlowCookie: true, rotations: 1, strict: true }]);
    } finally {
      await Promise.all([context?.close(), otherContext?.close()]);
      await Promise.all([close(appTls), close(providerTls), app?.close()]);
      await database.close();
    }
  });
});

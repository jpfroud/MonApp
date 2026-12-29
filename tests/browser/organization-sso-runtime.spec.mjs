import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { installContractsAt } from '../support/contracts.mjs';
import { prepareOrganizationSsoDatabase } from '../../scripts/prepare-organization-sso.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { connectBoard, request, temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { chooseAccountCommand } from './home-support.mjs';
import { armTool, presentTogether } from './support.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;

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

function startCanevif(dbPath, settings) {
  const keys = new Set([...Object.keys(process.env).filter(key => key.startsWith('CANEVIF_')), 'NODE_ENV', ...Object.keys(settings)]);
  const previous = new Map([...keys].map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env, settings, { NODE_ENV: 'production' });
    return createCanevifServer({ dbPath });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function deniedUpgrade(endpoint, origin, cookie) {
  const socket = new WebSocket(endpoint, { origin, headers: { Cookie: cookie }, handshakeTimeout: 7500 });
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('open', () => {
      socket.terminate();
      reject(new Error('La connexion de recette sans preuve SSO a été admise.'));
    });
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
      socket.terminate();
    });
  });
}

async function exerciseOrganizationSso(browser, verifyTimedQuiz, mountedSecret = false, renewWhilePresenting = false, hiddenText = false) {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let provider;
  let app;
  let peer;
  const appTls = createServer({ key, cert }, (request, response) => {
    // The HTTPS listener also spans the handover between the two app instances.
    if (!app) {
      response.writeHead(503, { Connection: 'close' }).end();
      return;
    }
    app.server.emit('request', request, response);
  });
  appTls.on('upgrade', (request, socket, head) => {
    if (!app) {
      socket.destroy();
      return;
    }
    app.server.emit('upgrade', request, socket, head);
  });
  const providerTls = createServer({ key, cert }, (request, response) => void provider.handleRequest(request, response));

  try {
    const [appPort, providerPort] = await Promise.all([listen(appTls), listen(providerTls)]);
    const origin = 'https://127.0.0.1:' + appPort;
    const issuer = 'https://localhost:' + providerPort + '/mock';
    const callback = origin + '/api/auth/oidc/callback';
    const clientId = 'canevif-' + randomUUID();
    const clientSecret = randomUUID();
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, redirectUri: callback });
    const secretPath = join(dirname(database.path), 'client-secret');
    if (mountedSecret) await writeFile(secretPath, clientSecret + '\n', { mode: 0o600, flag: 'wx' });
    const settings = { CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: origin,
      CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId,
      ...(mountedSecret ? { CANEVIF_OIDC_CLIENT_SECRET_FILE: secretPath } : { CANEVIF_OIDC_CLIENT_SECRET: clientSecret }) };
    app = startCanevif(database.path, settings);
    const newContext = async () => {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      contexts.push(context);
      return context;
    };
    const credentials = { email: randomUUID() + '@example.test', password: 'Qa-' + randomUUID() };
    const seed = await newContext();
    const registered = await seed.request.post('/api/auth/register', {
      data: { name: 'Propriétaire de recette', ...credentials }, headers: { Origin: origin },
    });
    expect(registered.status()).toBe(201);
    const { user: owner } = await registered.json();
    const pin = { 'X-Canevif-Account': owner.id };
    const create = async (path, data) => {
      const response = await seed.request.post(path, { data, headers: { Origin: origin, ...pin } });
      expect(response.status()).toBe(201);
      return response.json();
    };
    const { organization } = await create('/api/organizations', { name: 'Organisation SSO de recette' });
    const { space } = await create('/api/organizations/' + organization.id + '/spaces', { name: 'Espace de recette' });
    const { board } = await create('/api/boards', { name: 'Tableau SSO de recette', spaceId: space.id });

    const linking = await seed.newPage();
    await linking.goto('/');
    await chooseAccountCommand(linking, 'Associer une identité d’organisation');
    const linkForm = linking.getByRole('dialog', { name: 'Associer une identité d’organisation', exact: true });
    await linkForm.getByLabel('Mot de passe actuel').fill(credentials.password);
    await linkForm.getByRole('button', { name: 'Associer mon identité', exact: true }).click();
    await expect(linking.getByText('Votre identité d’organisation est associée à ce compte.', { exact: true })).toBeVisible();
    await seed.close();
    contexts.pop();
    await app.close();
    app = undefined;

    installContractsAt(database.path, 'organization-sso');
    const prepared = prepareOrganizationSsoDatabase({
      database: database.path, apply: true, organizationId: organization.id, ownerId: owner.id,
      expectedVersion: 0, maxAuthAgeSeconds: 300,
    }, settings);
    expect(prepared).toMatchObject({ prepared: true, policyVersion: 1, startupPolicyChecksPassed: true });
    app = startCanevif(database.path, { ...settings, CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' });

    const browserContext = await newContext();
    const login = await browserContext.request.post('/api/auth/login', { data: credentials, headers: { Origin: origin } });
    expect(login.status()).toBe(200);
    expect((await login.json()).user.id).toBe(owner.id);
    const page = await browserContext.newPage();
    const boardPath = '/api/boards/' + board.id;
    const boardUrl = origin + '/?board=' + board.id;
    const livePath = boardPath + '/live';
    const noteText = 'Écriture après vérification ' + randomUUID();
    const boardSockets = [];
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname === livePath) boardSockets.push(socket);
    });

    const [denial] = await Promise.all([
      page.waitForResponse(response => response.url() === origin + boardPath + '?metadata=1&members=0'),
      page.goto(boardUrl),
    ]);
    expect(denial.status()).toBe(403);
    expect(await denial.json()).toMatchObject({ code: 'organization_sso_required' });
    await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
    const canvas = page.getByTestId('board-canvas');
    await expect(canvas).toHaveCount(0);
    expect(boardSockets).toHaveLength(0);

    const auditPath = '/api/organizations/' + organization.id + '/audit/changes';
    const deniedAudit = await browserContext.request.get(auditPath, { headers: pin });
    expect(deniedAudit.status()).toBe(403);
    expect(deniedAudit.headers()['cache-control']).toBe('no-store');
    expect(await deniedAudit.json()).toMatchObject({ code: 'organization_sso_required' });

    const session = (await browserContext.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session');
    expect(Boolean(session)).toBe(true);
    const endpoint = new URL(livePath, origin);
    endpoint.protocol = 'wss:';
    endpoint.searchParams.set('account', owner.id);
    expect(await deniedUpgrade(endpoint, origin, session.name + '=' + session.value)).toBe(403);

    const [authorization, verification] = await Promise.all([
      page.waitForRequest(request => request.url().startsWith(issuer + '/authorize?')),
      page.waitForResponse(response => response.url() === origin + '/api/auth/oidc/complete-verification'),
      page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click(),
    ]);
    const providerQuery = new URL(authorization.url()).searchParams;
    expect(providerQuery.get('max_age')).toBe('0');
    expect(verification.status()).toBe(200);
    expect((await verification.json()).user.id).toBe(owner.id);
    await expect(page).toHaveURL(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(canvas).toBeVisible();
    expect(boardSockets.some(socket => {
      const url = new URL(socket.url());
      return url.protocol === 'wss:' && url.searchParams.get('account') === owner.id;
    })).toBe(true);

    const verifiedSession = (await browserContext.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session');
    expect(verifiedSession).toBeDefined();
    expect(verifiedSession.value === session.value).toBe(false);
    const auditWindow = await browserContext.request.get(auditPath, { headers: pin });
    expect(auditWindow.status()).toBe(200);
    expect(auditWindow.headers()['cache-control']).toBe('no-store');
    const { start, through } = await auditWindow.json();
    const auditPage = auditPath + '?' + new URLSearchParams({ start, through });
    const readAudit = await browserContext.request.get(auditPage, { headers: pin });
    expect(readAudit.status()).toBe(200);
    const audit = await readAudit.json();
    expect(audit.events.map(event => event.type)).toEqual(['organization.created', 'space.created', 'board.created']);
    expect(audit.events.at(-1)).toMatchObject({ id: through, boardId: board.id });
    expect(audit.nextAfter).toBeNull();

    peer = connectBoard(origin, board.id, verifiedSession.name + '=' + verifiedSession.value, [['account', owner.id]]);
    await peer.open;
    const snapshot = await peer.next(message => message.type === 'snapshot');
    expect(snapshot).toMatchObject({ board: { id: board.id }, revision: 0 });

    const note = page.getByRole('button', { name: 'Post-it (N)', exact: true });
    await expect(note).toBeEnabled();
    await armTool(page, 'n');
    await canvas.click({ position: { x: 350, y: 230 } });
    const text = page.getByTestId('canvas-text-editor');
    await text.fill(noteText);
    await expect(text).toHaveValue(noteText);
    await text.press('Control+Enter');
    await expect(text).toHaveCount(0);
    const commit = await peer.next(message => message.type === 'op' && message.op?.kind === 'update'
      && message.op.patch?.text === noteText, 7500);
    const { revision, userId, op: { objectId: noteId } } = commit;
    expect(revision).toBeGreaterThan(snapshot.revision);
    expect(userId).toBe(owner.id);
    const persisted = await page.request.get(boardPath, { headers: pin });
    expect(persisted.status()).toBe(200);
    expect(await persisted.json()).toMatchObject({
      revision, objects: expect.arrayContaining([expect.objectContaining({ id: noteId, type: 'sticky', text: noteText })]),
    });

    if (hiddenText) {
      const typed = 'Phrase commencée ' + randomUUID();
      const heading = page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true });
      const waiting = page.getByText('Il attend dans cet onglet, sans s’afficher.');
      /** La preuve expire pendant une coupure, une saisie commencée. */
      const hide = async () => {
        await expect(page.locator('#connection-status')).toContainText('En direct');
        await canvas.dblclick({ position: { x: 350, y: 230 } });
        await text.fill(typed);
        await page.evaluate(() => {
          const now = Date.now;
          Date.now = () => now() + 86_400_000;
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
          Date.now = now;
        });
        await expect(heading).toBeVisible();
        await expect(waiting).toBeVisible();
        await expect(page.locator('body')).not.toContainText(typed);
        // Ni sur l’appareil, ni dans l’adresse.
        expect(await page.evaluate(async phrase => {
          const stored = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), location.href];
          for (const { name } of await indexedDB.databases()) {
            const base = await new Promise((done, fail) => { const open = indexedDB.open(name); open.onsuccess = () => done(open.result); open.onerror = () => fail(open.error); });
            for (const store of base.objectStoreNames) stored.push(await new Promise((done, fail) => {
              // Chiffrée, une saisie ne se lirait pas : la base de la frappe n’en garde aucune.
              const read = base.transaction(store).objectStore(store).getAll();
              read.onsuccess = () => done(name === 'canevif-typing' && store === 'texts' && read.result.length ? phrase : JSON.stringify(read.result)); read.onerror = () => fail(read.error);
            }));
            base.close();
          }
          return stored.some(content => content.includes(phrase));
        }, typed)).toBe(false);
      };
      await hide();
      const [tab] = await Promise.all([page.waitForEvent('popup'),
        page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click()]);
      // L’autre onglet prouve l’identité et ouvre le tableau, sans le texte ; celui-ci le rend de lui-même.
      await expect(tab).toHaveURL(boardUrl);
      await expect(tab.locator('#connection-status')).toContainText('En direct');
      await expect(page.locator('#connection-status')).toContainText('En direct');
      await expect(page.locator('body')).toContainText(typed);
      await expect(tab.locator('body')).not.toContainText(typed);
      expect(await tab.evaluate(() => window.opener)).toBeNull();
      await tab.close();
      // Rendu, puis de nouveau caché : la déconnexion l’efface, même pour le même compte.
      await page.reload();
      await hide();
      await page.getByRole('button', { name: 'Mes tableaux', exact: true }).click();
      await expect(page.locator('body')).not.toContainText(typed);
      await chooseAccountCommand(page, 'Se déconnecter');
      await page.getByLabel('Adresse e-mail').fill(credentials.email);
      await page.getByLabel('Mot de passe').fill(credentials.password);
      await page.locator('form').getByRole('button', { name: 'Se connecter', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toHaveCount(0);
      // Sans recharger : une page neuve n’aurait rien à montrer de toute façon.
      await page.evaluate(address => { history.pushState(null, '', address); window.dispatchEvent(new PopStateEvent('popstate')); }, boardUrl);
      await expect(heading).toBeVisible();
      await expect(waiting).toHaveCount(0);
      return;
    }
    if (renewWhilePresenting) {
      const { draftScope } = snapshot;
      const operations = ['Accueil', 'Budget'].map((text, index) => ({ id: randomUUID(), kind: 'create',
        object: { id: randomUUID(), text, type: 'frame', x: index * 480, y: 430, w: 420, h: 270 } }));
      peer.send({ type: 'op-batch-create', id: randomUUID(), draftScope, operations });
      await peer.next(message => message.type === 'op' && message.op?.id === operations.at(-1).id, 7500);
      // Une autre session, vérifiée de son côté, suit la présentation.
      const watching = await newContext();
      expect((await watching.request.post('/api/auth/login', { data: credentials, headers: { Origin: origin } })).status()).toBe(200);
      const watcher = await watching.newPage();
      await watcher.goto(boardUrl);
      await watcher.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click();
      await expect(watcher.locator('#connection-status')).toContainText('En direct');
      await presentTogether(page);
      await watcher.getByRole('button', { name: 'Rejoindre la présentation', exact: true }).click();
      const controls = view => view.getByRole('region', { name: 'Commandes de présentation', exact: true });
      const shown = view => controls(view).getByRole('combobox', { name: 'Zone présentée', exact: true });
      await expect(shown(watcher)).toBeDisabled();
      const kept = await Promise.all([page, watcher].map(view => view.evaluateHandle(() => {
        const seen = { gone: 0 };
        const look = () => { if (!document.querySelector('[aria-label="Commandes de présentation"]')) seen.gone++; };
        new MutationObserver(look).observe(document.body, { subtree: true, childList: true });
        return seen;
      })));
      const [before, opened] = [(await browserContext.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session').value, boardSockets.length];

      const other = await browserContext.newPage();
      await other.goto('/');
      const target = await other.evaluate(async account => {
        const response = await fetch('/api/auth/oidc/verify', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': account } });
        return (await response.json()).authorizationUrl;
      }, owner.id);
      await Promise.all([other.waitForResponse(response => response.url() === origin + '/api/auth/oidc/complete-verification' && response.ok()), other.goto(target)]);
      expect((await browserContext.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session').value === before).toBe(false);
      await expect.poll(() => boardSockets.length).toBeGreaterThan(opened);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      // La même présentation, encore commandée par le même onglet.
      const next = operations[1].object.id;
      await expect(shown(page)).toBeEnabled();
      await shown(page).selectOption(next);
      await expect(shown(watcher)).toHaveValue(next);
      for (const seen of kept) expect((await seen.jsonValue()).gone, 'la présentation s’est arrêtée').toBe(0);
      return;
    }
    if (!verifyTimedQuiz) return;
    await test.step('retiring the verified session stops access before the quiz deadline', async () => {
      const frames = ['Quiz des parcours', 'Quiz de décision', 'Résultats'].map((text, index) => ({
        id: randomUUID(), text, type: 'frame', x: index * 480, y: 430, w: 420, h: 270,
      }));
      const { draftScope } = snapshot;
      const operations = frames.map(object => ({ id: randomUUID(), kind: 'create', object }));
      peer.send({ type: 'op-batch-create', id: randomUUID(), draftScope, operations });
      await peer.next(message => message.type === 'op' && message.op?.id === operations.at(-1).id, 7500);

      const headers = { ...pin, Origin: origin };
      const sequencePath = `${boardPath}/presentation-sequence`;
      const prior = await browserContext.request.get(sequencePath, { headers });
      expect(prior.status()).toBe(200);
      const { sequence } = await prior.json();
      const ordered = await browserContext.request.patch(sequencePath, { headers, data: {
        draftScope, expectedVersion: sequence.version, frames: frames.map(({ id }) => ({ id, omitted: false })),
      } });
      expect(ordered.status()).toBe(200);
      peer.send({ type: 'shared-presentation-start', draftScope });
      const { presentation } = await peer.next(message => message.type === 'shared-presentation' && message.presentation?.step === 0, 7500);
      expect(presentation.frameId).toBe(frames[0].id);
      const quizPath = `${boardPath}/presentation-quiz?${new URLSearchParams({
        presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
      })}`;
      const run = randomUUID();
      const configured = await browserContext.request.post(quizPath, { headers, data: {
        action: 'create', id: run, frames: frames.slice(0, 2).map(({ id }) => id), finalFrame: frames[2].id,
      } });
      expect(configured.status()).toBe(200);
      const activityId = randomUUID();
      const opened = await browserContext.request.post(quizPath, { headers, data: {
        action: 'open', id: run, durationSeconds: 120,
        activity: { action: 'start', id: activityId, kind: 'quiz', prompt: 'Quelle direction choisissons-nous ?',
          settings: { options: ['Atlas', 'Rivage'], correctOption: 1 } },
      } });
      expect(opened.status()).toBe(200);
      const { endsAt, serverNow } = (await opened.json()).frame.activity.timing;
      expect(endsAt).toBeGreaterThan(serverNow);
      const activityPath = `${boardPath}/activities`;
      const ballot = { action: 'answer', id: activityId, expectedResponseVersion: 0, value: 1 };
      const confirmed = await browserContext.request.post(activityPath, { headers, data: ballot });
      expect(confirmed.status()).toBe(200);
      const readConfirmed = await browserContext.request.get(activityPath, { headers });
      expect(readConfirmed.status()).toBe(200);
      expect(await readConfirmed.json()).toMatchObject({ activity: {
        id: activityId, active: true, myResponse: { version: 1, value: 1 }, results: null, timing: { endsAt },
      } });

      const sessionList = await browserContext.request.get('/api/auth/sessions', { headers });
      expect(sessionList.status()).toBe(200);
      const { sessions } = await sessionList.json();
      const proofSession = sessions.find(candidate => candidate.current);
      expect(proofSession).toMatchObject({ current: true, authMethod: 'oidc', id: expect.any(String) });
      const other = await newContext();
      expect((await other.request.post('/api/auth/login', { data: credentials, headers: { Origin: origin } })).status()).toBe(200);
      const renewed = (await other.cookies(origin)).find(cookie => cookie.name === '__Host-canevif_session');
      expect(renewed).toBeDefined();
      expect(renewed.value === verifiedSession.value).toBe(false);

      const revoked = await other.request.delete(`/api/auth/sessions/${proofSession.id}`, { headers });
      expect(revoked.status()).toBe(200);
      expect(await revoked.json()).toEqual({ endedCount: 1 });
      await expect.poll(() => peer.socket.readyState).toBe(WebSocket.CLOSED);
      expect(Date.now()).toBeLessThan(endsAt);

      const retiredCookie = `${verifiedSession.name}=${verifiedSession.value}`;
      const changed = { ...ballot, expectedResponseVersion: 1, value: 2 };
      expect((await request(origin, activityPath, { cookie: retiredCookie, headers })).status).toBe(401);
      expect((await request(origin, activityPath, { cookie: retiredCookie, headers, method: 'POST', body: changed })).status).toBe(401);
      expect(await deniedUpgrade(endpoint, origin, retiredCookie)).toBe(401);
      const withoutProof = await other.request.get(activityPath, { headers });
      expect(withoutProof.status()).toBe(403);
      expect(await withoutProof.json()).toMatchObject({ code: 'organization_sso_required' });
      const deniedAnswer = await other.request.post(activityPath, { headers, data: changed });
      expect(deniedAnswer.status()).toBe(403);
      expect(await deniedAnswer.json()).toMatchObject({ code: 'organization_sso_required' });
      expect(await deniedUpgrade(endpoint, origin, `${renewed.name}=${renewed.value}`)).toBe(403);

      const sql = new DatabaseSync(database.path, { readOnly: true });
      try {
        const rows = sql.prepare('SELECT version, value FROM board_activity_responses WHERE board_id = ? AND activity_id = ?')
          .all(board.id, activityId).map(({ version, value }) => ({ version, value }));
        expect(rows).toEqual([{ version: 1, value: '1' }]);
      } finally { sql.close(); }
    });
  } finally {
    peer?.socket.terminate();
    await Promise.all(contexts.map(context => context.close()));
    await Promise.all([app?.close(), close(appTls), close(providerTls)]);
    await database.close();
  }
}

test('the browser requires fresh proof on an explicitly enabled SSO runtime', async ({ browser }) => {
  await exerciseOrganizationSso(browser, false);
});

test('un secret OIDC monté permet la liaison et la préparation de la politique puis exige une preuve sur HTTPS et WSS', async ({ browser }) => {
  await exerciseOrganizationSso(browser, false, true);
});

test('un texte commencé attend sans se montrer, et revient une fois l’identité prouvée dans un autre onglet', async ({ browser }) => {
  await exerciseOrganizationSso(browser, false, false, false, true);
});

test('a timed organization quiz loses read, answer and live access when its verified session is retired', async ({ browser }) => {
  await exerciseOrganizationSso(browser, true);
});

test('renewing the proof from another tab keeps the presentation for the presenter and for those who follow', async ({ browser }) => {
  await exerciseOrganizationSso(browser, false, false, true);
});

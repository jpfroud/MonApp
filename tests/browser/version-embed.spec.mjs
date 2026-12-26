import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, get } from 'node:https';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi, showBoardOptionsGroup, showObjectProperties, openVersionDetails, sharingView } from './support.mjs';

const certificates = process.env.CANEVIF_EMBED_BROWSER_CERTS ?? process.env.CANEVIF_OIDC_BROWSER_CERTS;
const address = '127.0.0.1';
const markerCookie = 'canevif_embed_recipe_cookie';
const unavailable = 'Cette publication n’est plus accessible.';
const historical = 'Zone publiée · Améthyste';
const privateLive = 'Zone courante · Silex';
const privateNote = 'Note personnelle · AigretteViolette';
const externalLink = 'https://example.test/adresse-privee-recette';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const frame = page => page.frameLocator('iframe[title="Tableau Canevif"]');

function startEmbedApp(dbPath, publicOrigin, live = false) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('CANEVIF_')));
  const settings = { CANEVIF_PUBLIC_ORIGIN: publicOrigin, CANEVIF_VERSION_EMBEDS: '1',
    ...(live && { CANEVIF_LIVE_BOARD_EMBEDS: '1' }) };
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    Object.assign(process.env, settings);
    return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false });
  } finally {
    for (const key of Object.keys(settings)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}
test.use({ trace: 'off', screenshot: 'off' });

async function listen(server) {
  const ready = once(server, 'listening');
  server.listen(0, address);
  await ready;
  return `https://${address}:${server.address().port}`;
}

function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

function partner(tls) {
  let html = '';
  const server = createServer(tls, (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    response.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Site de recette</title>
      <script>document.addEventListener('load', event => {
        if (event.target instanceof HTMLIFrameElement) document.body.dataset.fixtureLoaded = 'true';
      }, true);</script></head><body>${html}</body></html>`);
  });
  return { server, setEmbed(snippet) { html = snippet; } };
}

function verifyTls(url, ca) {
  return new Promise((finish, fail) => {
    const request = get(url, { ca, rejectUnauthorized: true, signal: AbortSignal.timeout(5_000) }, response => {
      const valid = response.statusCode === 200 && response.socket.authorized && /^TLSv1\.[23]$/u.test(response.socket.getProtocol());
      response.resume();
      response.once('end', () => valid ? finish() : fail(new Error('Transport TLS local non validé.')));
      response.once('error', fail);
    });
    request.once('error', fail);
  });
}

function observeEmbedFetch() {
  const fetch = window.fetch;
  window.canevifEmbedRecipeFetches = [];
  window.fetch = function (input, init) {
    const request = new Request(input, init);
    if (new URL(request.url).pathname.startsWith('/api/embeds/')) {
      window.canevifEmbedRecipeFetches.push({ method: request.method, omit: request.credentials === 'omit' });
    }
    return fetch.call(this, input, init);
  };
}

async function issue(preview, owner, origin, appOrigin, live = false) {
  await preview.getByRole('textbox', { name: 'Origine du site', exact: true }).fill(origin);
  await preview.getByRole('combobox', { name: 'Durée de publication', exact: true }).selectOption('1');
  await button(preview, live ? 'Publier le tableau en direct' : 'Créer la publication').click();
  const output = preview.getByRole('textbox', { name: 'Code d’intégration', exact: true });
  await expect(output).toBeVisible();
  const snippet = await output.inputValue();
  const embedded = await owner.evaluate(({ source, live }) => {
    const template = document.createElement('template');
    template.innerHTML = source;
    const nodes = template.content.children;
    const entry = nodes.item(0);
    if (nodes.length !== (live ? 2 : 1) || entry?.tagName !== 'IFRAME') return null;
    if (live) {
      // Sous le cadre, l’adresse du tableau et rien d’autre : ni jeton, ni fragment.
      const link = new URL(nodes.item(1).querySelector('a').getAttribute('href'));
      if (link.origin !== location.origin || link.pathname !== '/' || link.hash || [...link.searchParams.keys()].join() !== 'board') return null;
    }
    const attributes = entry.getAttributeNames().sort();
    if (attributes.join(',') !== 'height,loading,referrerpolicy,sandbox,src,title,width') return null;
    if (entry.title !== 'Tableau Canevif' || entry.getAttribute('sandbox') !== 'allow-scripts allow-same-origin'
      || entry.getAttribute('referrerpolicy') !== 'no-referrer' || entry.getAttribute('loading') !== 'lazy') return null;
    return entry.getAttribute('src');
  }, { source: snippet, live });
  expect(typeof embedded === 'string').toBe(true);
  const target = new URL(embedded);
  const prefix = live ? '/embed/live/' : '/embed/';
  const id = target.pathname.slice(prefix.length);
  expect(target.origin === appOrigin && !target.search && target.pathname.startsWith(prefix)
    && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)).toBe(true);
  const tokens = new URLSearchParams(target.hash.slice(1));
  expect(tokens.size === 1 && /^[A-Za-z0-9_-]{43}$/u.test(tokens.get('publication') ?? '')).toBe(true);
  // The only HTML inserted in either local site has the exact attributes and the loopback URL above.
  const safe = `<iframe src="${target.href}" title="Tableau Canevif" width="100%" height="480" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"></iframe>`;
  return { id: target.pathname.split('/').at(-1), htmlPath: target.pathname, readPath: target.pathname.replace('/embed/', '/api/embeds/'),
    token: tokens.get('publication'), snippet: safe };
}

test('a frozen publication can be framed only by its chosen HTTPS site and closes after revocation', async ({ browser, browserName }, testInfo) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert, ca] = await Promise.all(['server.key', 'server.pem', 'ca.pem'].map(file => readFile(join(certificates, file))));
  const tls = { key, cert };
  const database = await temporaryDatabase();
  const siteA = partner(tls);
  const siteB = partner(tls);
  const documentRequests = [];
  const readRequests = [];
  const transportChecks = [];
  let app;
  let ownerContext;
  let publicContext;
  let markerContext;
  const appTls = createServer(tls, (request, response) => {
    const url = new URL(request.url, 'https://fixture.invalid');
    // Un navigateur peut couper la réponse dès l’en-tête qui interdit le cadre : elle se ferme alors sans être finie.
    if (url.pathname.startsWith('/embed/')) response.once('close', () => {
      documentRequests.push({ path: url.pathname, carriesQueryOrFragment: Boolean(url.search || url.hash),
        hasBearer: Boolean(request.headers.authorization), hasReferrer: Boolean(request.headers.referer),
        status: response.statusCode, policy: String(response.getHeader('Content-Security-Policy') ?? ''),
        xfo: response.hasHeader('X-Frame-Options'), privateCache: response.getHeader('Cache-Control') === 'no-store',
        noReferrer: response.getHeader('Referrer-Policy') === 'no-referrer' });
    });
    if (url.pathname.startsWith('/api/embeds/')) response.once('finish', () => {
      const cookies = (request.headers.cookie ?? '').split(';').map(value => value.trimStart()).filter(Boolean);
      readRequests.push({ path: url.pathname, method: request.method, hasBearer: Boolean(request.headers.authorization),
        hasCookie: Boolean(request.headers.cookie), hasMarkerCookie: cookies.some(value => value.startsWith(`${markerCookie}=`)),
        hasOtherCookie: cookies.some(value => !value.startsWith(`${markerCookie}=`)),
        isBrowserFetch: request.headers['sec-fetch-dest'] === 'empty', setsCookie: response.hasHeader('Set-Cookie'), status: response.statusCode });
    });
    app.server.emit('request', request, response);
  });

  try {
    const [appOrigin, originA, originB] = await Promise.all([appTls, siteA.server, siteB.server].map(listen));
    app = startEmbedApp(database.path, appOrigin);
    appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    await Promise.all([`${appOrigin}/api/health`, originA, originB].map(url => verifyTls(url, ca)));
    ownerContext = await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    publicContext = await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    markerContext = await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    await Promise.all([publicContext.addInitScript(observeEmbedFetch), markerContext.addInitScript(observeEmbedFetch)]);
    await markerContext.addCookies([{ name: markerCookie, value: 'fixture', url: appOrigin, httpOnly: true, secure: true, sameSite: 'None' }]);
    expect((await markerContext.cookies(appOrigin)).some(cookie => cookie.name === markerCookie)).toBe(true);
    expect((await publicContext.cookies(appOrigin)).length).toBe(0);
    const [owner, visitorA, visitorB] = await Promise.all([ownerContext.newPage(), markerContext.newPage(), publicContext.newPage()]);

    await registerByApi(owner, 'Lou Propriétaire');
    const shape = { id: randomUUID(), type: 'frame', x: 20, y: 20, w: 520, h: 365, text: historical };
    const card = { id: randomUUID(), type: 'document', x: 80, y: 110, w: 310, h: 230, linkUrl: externalLink,
      text: encodeBoardDocument({ title: 'Document publié', blocks: [{ id: 'detail', kind: 'paragraph', text: 'Contenu figé · PlumeBleue' }] }) };
    const seeded = await owner.request.post('/api/boards/import', { data: { name: 'Plan de publication', objects: [shape, card] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = `/api/boards/${board.id}`;
    const name = 'Version publique de recette';
    const pin = { 'X-Canevif-Account': board.ownerId };
    const notePath = `${boardPath}/presenter-notes/${shape.id}`;
    const proofNote = await owner.request.get(notePath, { headers: pin });
    expect(proofNote.status()).toBe(200);
    const { note } = await proofNote.json();
    const written = await owner.request.put(notePath, { headers: pin,
      data: { text: privateNote, expectedVersion: note.version, frameRevision: note.frameRevision } });
    expect(written.status()).toBe(200);
    expect((await written.json()).note.text).toBe(privateNote);
    const saved = await owner.request.post(`${boardPath}/versions`, { data: { name } });
    expect(saved.status()).toBe(201);
    const { version } = await saved.json();

    await owner.bringToFront();
    await owner.goto(`/?board=${board.id}#object=${shape.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const properties = await showObjectProperties(owner);
    const field = properties.getByRole('textbox', { name: 'Texte', exact: true });
    await field.fill(privateLive);
    await field.blur();
    await expect.poll(async () => (await (await owner.request.get(boardPath)).json()).objects.find(object => object.id === shape.id)?.text).toBe(privateLive);
    const before = await (await owner.request.get(boardPath)).json();

    const preview = await openVersionDetails(owner, name);
    await preview.getByText('Intégrer sur un site', { exact: true }).click();
    const first = await issue(preview, owner, originA, appOrigin);
    const management = await owner.request.get(`${boardPath}/version-embed`, { headers: pin });
    expect(management.status()).toBe(200);
    const { embed } = await management.json();
    expect(embed).toMatchObject({ id: first.id, versionId: version.id, parentOrigin: originA });
    expect('token' in embed || 'digest' in embed).toBe(false);
    siteA.setEmbed(first.snippet);
    siteB.setEmbed(first.snippet);

    async function verifyTransport(publication, element, method, status, withMarkerCookie) {
      const actual = readRequests.find(item => item.path === publication.readPath && item.method === method && item.status === status);
      const nativeFetch = await element.evaluate(() => window.canevifEmbedRecipeFetches);
      const { path: _path, ...wire } = actual ?? {};
      transportChecks.push({ method, status, withMarkerCookie, nativeFetch, wire });
      expect(nativeFetch).toContainEqual({ method, omit: true });
      expect(actual).toMatchObject({ hasBearer: true, hasOtherCookie: false, setsCookie: false });
      // Windows Playwright WebKit 27.2 can send the witness despite Request.credentials === 'omit'.
      if (browserName === 'webkit' && withMarkerCookie) expect(actual.hasCookie).toBe(actual.hasMarkerCookie);
      else expect(actual.hasCookie).toBe(false);
    }

    async function open(publication, page, origin, withMarkerCookie = false) {
      await page.bringToFront();
      const [response] = await Promise.all([page.waitForResponse(candidate => new URL(candidate.url()).pathname === publication.readPath
        && candidate.request().method() === 'GET' && candidate.status() === 200), page.goto(origin)]);
      const snapshot = await response.json();
      await expect(frame(page).getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(frame(page).getByRole('main', { name: historical, exact: true }).getByTestId('board-canvas')).toBeVisible();
      await expect(frame(page).getByText('Lecture seule', { exact: true })).toBeVisible();
      expect(snapshot.objects.find(object => object.id === shape.id)?.text).toBe(historical);
      expect(snapshot.objects.find(object => object.id === card.id)?.text).toBe(card.text);
      const serialized = JSON.stringify(snapshot);
      expect([privateLive, privateNote, externalLink, board.ownerId].some(value => serialized.includes(value))).toBe(false);
      const html = documentRequests.find(item => item.path === publication.htmlPath && item.status === 200);
      expect(html).toMatchObject({ carriesQueryOrFragment: false, hasBearer: false, hasReferrer: false, xfo: false, privateCache: true, noReferrer: true });
      expect(html.policy.split(';').map(directive => directive.trim()).filter(directive => directive.startsWith('frame-ancestors ')))
        .toEqual([`frame-ancestors ${origin}`]);
      await verifyTransport(publication, frame(page).getByRole('heading', { name, exact: true }), 'GET', 200, withMarkerCookie);
      const shell = await frame(page).getByRole('heading', { name, exact: true }).evaluate(() => ({
        hashRedacted: window.location.hash === '', serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller),
      }));
      expect(shell).toEqual({ hashRedacted: true, serviceWorkerControlled: false });
    }

    async function blocked(publication, page, origin) {
      const before = readRequests.length;
      const navigations = documentRequests.length;
      await page.bringToFront();
      const unexpectedRead = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname === publication.readPath,
        { timeout: 5_000 }).then(() => true, error => { if (error.name === 'TimeoutError') return false; throw error; });
      await page.goto(origin);
      await expect(page.locator('body')).toHaveAttribute('data-fixture-loaded', 'true');
      await expect.poll(() => documentRequests.slice(navigations).some(item => item.path === publication.htmlPath && item.status === 200)).toBe(true);
      expect(await unexpectedRead).toBe(false);
      expect(readRequests.slice(before).some(item => item.path === publication.readPath && item.method === 'GET')).toBe(false);
    }

    await open(first, visitorA, originA, true);
    await blocked(first, visitorB, originB);
    expect((await visitorB.request.get(first.readPath)).status()).toBe(404);
    expect((await owner.request.get(first.readPath)).status()).toBe(404);
    expect((await visitorB.request.get(boardPath)).status()).toBe(401);
    const normal = await owner.request.get('/');
    expect(normal.headers()['x-frame-options']).toBe('DENY');
    expect(normal.headers()['content-security-policy']).toContain("frame-ancestors 'none'");

    await owner.bringToFront();
    await button(preview, 'Retirer la publication').click();
    await button(preview, 'Confirmer le retrait').click();
    await expect(preview.getByText('Publication retirée.', { exact: true })).toBeVisible();
    await visitorA.bringToFront();
    await frame(visitorA).getByTestId('board-canvas').evaluate(() => window.dispatchEvent(new Event('focus'))).catch(() => {});
    await expect(frame(visitorA).getByRole('alert')).toHaveText(unavailable, { timeout: 15_000 });
    await expect(frame(visitorA).getByTestId('board-canvas')).toHaveCount(0);
    await verifyTransport(first, frame(visitorA).getByRole('alert'), 'HEAD', 404, true);
    expect((await visitorA.request.get(first.readPath, { headers: { Authorization: `Bearer ${first.token}` } })).status()).toBe(404);

    await owner.bringToFront();
    const second = await issue(preview, owner, originB, appOrigin);
    expect(second.id !== first.id && second.token !== first.token).toBe(true);
    expect((await visitorA.request.get(second.readPath, { headers: { Authorization: `Bearer ${first.token}` } })).status()).toBe(404);
    siteA.setEmbed(second.snippet);
    siteB.setEmbed(second.snippet);
    await blocked(second, visitorA, originA);
    await open(second, visitorB, originB);
    const after = await (await owner.request.get(boardPath)).json();
    expect({ revision: after.revision, objects: after.objects }).toEqual({ revision: before.revision, objects: before.objects });
  } finally {
    try {
      const output = testInfo.outputPath('embed-transport.json');
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, JSON.stringify({ browser: browserName, checks: transportChecks }, null, 2));
    }
    finally {
      try { await Promise.all([ownerContext?.close(), publicContext?.close(), markerContext?.close()]); }
      finally {
        try { await app?.close(); }
        finally {
          await Promise.all([appTls, siteA.server, siteB.server].map(close));
          await database.close();
        }
      }
    }
  }
});

test('a live board embed refreshes through its authorized HTTPS parent and removes the scene after withdrawal', async ({ browser, browserName }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert, ca] = await Promise.all(['server.key', 'server.pem', 'ca.pem'].map(file => readFile(join(certificates, file))));
  const tls = { key, cert };
  const database = await temporaryDatabase();
  const allowedSite = partner(tls);
  const otherSite = partner(tls);
  const reads = [];
  const shells = [];
  let app;
  let ownerContext;
  let viewerContext;
  const appTls = createServer(tls, (request, response) => {
    const path = new URL(request.url, 'https://fixture.invalid').pathname;
    // WebKit coupe parfois la réponse dès qu’il lit l’interdiction de cadre : elle compte dès sa fermeture, envoyée en entier ou non.
    if (path.startsWith('/embed/live/')) response.once('close', () => shells.push({ path, status: response.statusCode }));
    if (path.startsWith('/api/embeds/live/')) response.once('finish', () => {
      const cookies = (request.headers.cookie ?? '').split(';').map(value => value.trimStart()).filter(Boolean);
      reads.push({ status: response.statusCode, method: request.method, conditional: Boolean(request.headers['if-none-match']),
        hasBearer: Boolean(request.headers.authorization), setsCookie: response.hasHeader('Set-Cookie'),
        marker: cookies.some(cookie => cookie.startsWith(markerCookie + '=')),
        otherCookie: cookies.some(cookie => !cookie.startsWith(markerCookie + '=')) });
    });
    app.server.emit('request', request, response);
  });
  appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  try {
    const [appOrigin, allowedOrigin, otherOrigin] = await Promise.all([appTls, allowedSite.server, otherSite.server].map(listen));
    app = startEmbedApp(database.path, appOrigin, true);
    await Promise.all([appOrigin + '/api/health', allowedOrigin, otherOrigin].map(url => verifyTls(url, ca)));
    ownerContext = await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true });
    viewerContext = await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    await viewerContext.addInitScript(observeEmbedFetch);
    await viewerContext.addCookies([{ name: markerCookie, value: 'fixture', url: appOrigin, httpOnly: true, secure: true, sameSite: 'None' }]);
    expect((await viewerContext.cookies(appOrigin)).some(cookie => cookie.name === markerCookie)).toBe(true);
    const [owner, viewer] = await Promise.all([ownerContext.newPage(), viewerContext.newPage()]);
    await registerByApi(owner, 'Propriétaire de recette en direct');
    const original = 'Zone actuel';
    const amended = 'Zone édité en direct';
    const shape = { id: randomUUID(), type: 'frame', x: 20, y: 20, w: 520, h: 365, text: original };
    const seeded = await owner.request.post('/api/boards/import', { data: { name: 'Tableau publié en direct', objects: [shape] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = '/api/boards/' + board.id;
    await owner.goto('/?board=' + board.id + '#object=' + shape.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');

    async function manage() {
      await button(owner, 'Options du tableau').click();
      await showBoardOptionsGroup(owner, 'Accès et collaboration');
      await button(owner, 'Intégrer le tableau en direct').click();
      return owner.getByRole('dialog', { name: 'Intégrer le tableau en direct', exact: true });
    }
    // Le même réglage s’ouvre depuis Partager.
    await owner.locator('#share-board').click();
    const sharing = owner.getByRole('dialog', { name: /^Partager « /u });
    await sharingView(sharing, 'board');
    await button(sharing, 'Intégrer le tableau').click();
    const dialog = owner.getByRole('dialog', { name: 'Intégrer le tableau en direct', exact: true });
    const publication = await issue(dialog, owner, allowedOrigin, appOrigin, true);
    allowedSite.setEmbed(publication.snippet);
    otherSite.setEmbed(publication.snippet);
    await viewer.bringToFront();
    await viewer.goto(allowedOrigin);
    const embedded = frame(viewer);
    await expect(embedded.getByRole('heading', { name: board.name, exact: true })).toBeVisible();
    await expect(embedded.getByText('En direct · Lecture seule', { exact: true })).toBeVisible();
    await expect(embedded.getByRole('main', { name: original, exact: true })).toBeVisible();
    await expect(embedded.getByTestId('board-canvas')).toBeVisible();
    const embeddedPath = await embedded.getByRole('heading', { name: board.name, exact: true })
      .evaluate(() => ({ hash: location.hash, search: location.search, pathname: location.pathname }));
    expect(embeddedPath).toEqual({ hash: '', search: '', pathname: publication.htmlPath });
    await expect.poll(() => reads.some(entry => entry.status === 304 && entry.conditional)).toBe(true);

    const blocked = await viewerContext.newPage();
    await blocked.bringToFront();
    const navigations = shells.length;
    const unexpected = blocked.waitForRequest(request => new URL(request.url()).pathname === publication.readPath, { timeout: 5_000 })
      .then(() => true, error => { if (error.name === 'TimeoutError') return false; throw error; });
    await blocked.goto(otherOrigin);
    await expect(blocked.locator('body')).toHaveAttribute('data-fixture-loaded', 'true');
    expect(shells.slice(navigations)).toContainEqual({ path: publication.htmlPath, status: 200 });
    expect(await unexpected).toBe(false);
    await blocked.close();
    await viewer.bringToFront();

    await button(dialog, 'Fermer').click();
    const props = await showObjectProperties(owner);
    const text = props.getByRole('textbox', { name: 'Texte', exact: true });
    await text.fill(amended);
    await text.blur();
    await expect.poll(async () => (await (await owner.request.get(boardPath)).json()).objects[0].text).toBe(amended);
    await expect(embedded.getByRole('main', { name: amended, exact: true })).toBeVisible();
    await expect(embedded.getByRole('main', { name: original, exact: true })).toHaveCount(0);
    await expect.poll(() => reads.filter(entry => entry.status === 200 && entry.conditional).length).toBeGreaterThan(0);

    const published = await manage();
    await button(published, 'Retirer la publication').click();
    await button(published, 'Confirmer le retrait').click();
    await expect(published.getByRole('status')).toContainText('Publication retirée.');
    await expect(embedded.getByRole('alert')).toHaveText(unavailable);
    await expect(embedded.getByTestId('board-canvas')).toHaveCount(0);
    expect(reads.some(entry => entry.status === 404)).toBe(true);
    const nativeFetch = await embedded.getByRole('alert').evaluate(() => window.canevifEmbedRecipeFetches);
    expect(nativeFetch.length).toBeGreaterThan(0);
    expect(nativeFetch.every(entry => entry.method === 'GET' && entry.omit)).toBe(true);
    expect(reads.every(entry => entry.method === 'GET' && entry.hasBearer && !entry.otherCookie && !entry.setsCookie)).toBe(true);
    // Windows Playwright WebKit can forward the synthetic witness despite Request.credentials === 'omit'.
    if (browserName !== 'webkit') expect(reads.every(entry => !entry.marker)).toBe(true);
  } finally {
    try { await Promise.all([ownerContext?.close(), viewerContext?.close()]); }
    finally {
      try { await Promise.all([close(appTls), close(allowedSite.server), close(otherSite.server), app?.close()]); }
      finally { await database.close(); }
    }
  }
});

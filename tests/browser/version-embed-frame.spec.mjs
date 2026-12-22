import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, get } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { openBoardHistory, registerByApi } from './support.mjs';

const certificates = process.env.MONAPP_EMBED_BROWSER_CERTS ?? process.env.MONAPP_OIDC_BROWSER_CERTS;
const address = '127.0.0.1';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const view = page => page.frameLocator('iframe[title="Tableau Canevif"]');

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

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

function startEmbedApp(dbPath, publicOrigin) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('MONAPP_')));
  const settings = { MONAPP_PUBLIC_ORIGIN: publicOrigin, MONAPP_VERSION_EMBEDS: '1' };
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    Object.assign(process.env, settings);
    return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false });
  } finally {
    for (const key of Object.keys(settings)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}

function verifyTls(url, ca) {
  return new Promise((resolve, reject) => {
    const request = get(url, { ca, rejectUnauthorized: true, signal: AbortSignal.timeout(5000) }, response => {
      const valid = response.statusCode === 200 && response.socket.authorized && /^TLSv1\.[23]$/u.test(response.socket.getProtocol());
      response.resume();
      response.once('end', () => valid ? resolve() : reject(new Error('Transport TLS de recette non validé.')));
      response.once('error', reject);
    });
    request.once('error', reject);
  });
}

function scene() {
  const root = { id: randomUUID(), type: 'frame', x: 20, y: 20, w: 640, h: 420, text: 'Zone public · Cobalt' };
  const child = { id: randomUUID(), type: 'frame', x: 56, y: 88, w: 250, h: 236, text: 'Sous-zone autorisé', frameParentId: root.id };
  const leaf = { id: randomUUID(), type: 'sticky', x: 84, y: 149, w: 145, h: 85, text: 'Contenu publié · Roitelet', frameParentId: child.id };
  const hidden = { id: randomUUID(), type: 'sticky', x: 350, y: 160, w: 120, h: 85, text: 'Note libre privée · Calcite' };
  const sibling = { id: randomUUID(), type: 'frame', x: 760, y: 20, w: 540, h: 420, text: 'Zone frère · Ambre' };
  const siblingLeaf = { id: randomUUID(), type: 'sticky', x: 806, y: 150, w: 120, h: 80, text: 'Note de la zone frère · Opale', frameParentId: sibling.id };
  const crossing = { id: randomUUID(), type: 'connector', x: 157, y: 192, w: 709, h: 0,
    fromId: leaf.id, toId: siblingLeaf.id, text: 'Connecteur sortant · Quartz', frameParentId: root.id };
  const published = [root, child, leaf];
  const excluded = [hidden, sibling, siblingLeaf, crossing];
  return { root, child, leaf, published, excluded, objects: [...published, ...excluded] };
}

async function readPublicationUrl(owner, preview, origin) {
  const output = preview.getByRole('textbox', { name: 'Code d’intégration', exact: true });
  await expect(output).toBeVisible();
  const source = await owner.evaluate(markup => {
    const template = document.createElement('template');
    template.innerHTML = markup;
    const iframe = template.content.children.item(0);
    return template.content.children.length === 1 && iframe?.tagName === 'IFRAME' ? iframe.getAttribute('src') : null;
  }, await output.inputValue());
  const url = new URL(source ?? '/', origin);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const token = fragment.get('publication');
  expect(url.origin === origin && !url.search && /^\/embed\/[a-f0-9-]{36}$/u.test(url.pathname)
    && fragment.size === 1 && /^[A-Za-z0-9_-]{43}$/u.test(token ?? '')).toBe(true);
  return { url, token, apiPath: url.pathname.replace('/embed/', '/api/embeds/') };
}

test('a scoped HTTPS iframe publishes the saved frame tree and withdraws access without exposing neighboring objects', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert, ca] = await Promise.all(['server.key', 'server.pem', 'ca.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  let embed = '';
  const publicReads = [];
  const shells = [];
  const appTls = createServer({ key, cert }, (request, response) => {
    const pathname = new URL(request.url, 'https://fixture.invalid').pathname;
    if (pathname.startsWith('/api/embeds/')) response.once('finish', () => {
      if (publicReads.length === 32) publicReads.shift();
      publicReads.push({ method: request.method, status: response.statusCode, bearer: !!request.headers.authorization,
        cookie: !!request.headers.cookie, setsCookie: response.hasHeader('Set-Cookie') });
    });
    if (pathname.startsWith('/embed/')) response.once('finish', () => shells.push({
      status: response.statusCode, hiddenToken: !request.url.includes('#') && !request.url.includes('?') && !request.headers.authorization,
      policy: String(response.getHeader('Content-Security-Policy') ?? ''),
    }));
    app.server.emit('request', request, response);
  });
  const partner = createServer({ key, cert }, (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    response.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Site de recette</title></head><body>${embed}</body></html>`);
  });
  try {
    const [appOrigin, partnerOrigin] = await Promise.all([appTls, partner].map(listen));
    app = startEmbedApp(database.path, appOrigin);
    appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    await Promise.all([`${appOrigin}/api/health`, partnerOrigin].map(url => verifyTls(url, ca)));
    for (let index = 0; index < 3; index += 1) {
      contexts.push(await browser.newContext({ baseURL: appOrigin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', serviceWorkers: 'block' }));
    }
    const [owner, reader, visitor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([registerByApi(owner, 'Lou Propriétaire'), registerByApi(reader, 'Sol Lectrice')]);
    const { root, child, leaf, published, excluded, objects } = scene();
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Tableau privé · Basalte', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const boardPath = `/api/boards/${board.id}`;
    const managePath = `${boardPath}/version-embed`;
    const ownerPin = { 'X-MonApp-Account': board.ownerId };
    const invitation = await owner.request.post(`${boardPath}/invite`, { headers: { Origin: appOrigin }, data: { role: 'viewer' } });
    expect(invitation.status()).toBe(201);
    const { token: invitationToken } = await invitation.json();
    const joined = await reader.request.post('/api/invites/redeem', { headers: { Origin: appOrigin }, data: { token: invitationToken } });
    expect(joined.status()).toBe(200);
    const { user: readerUser } = await (await reader.request.get('/api/auth/me')).json();
    const readerPin = { 'X-MonApp-Account': readerUser.id };
    const privateScene = await reader.request.get(boardPath);
    expect(privateScene.status()).toBe(200);
    expect((await privateScene.json()).objects.map(object => object.id).sort()).toEqual(objects.map(object => object.id).sort());
    expect((await reader.request.get(managePath, { headers: readerPin })).status()).toBe(403);

    const versionName = 'Version privée · Jaspe';
    const saved = await owner.request.post(`${boardPath}/versions`, { data: { name: versionName } });
    expect(saved.status()).toBe(201);
    const { version } = await saved.json();
    const existing = await owner.request.get(managePath, { headers: ownerPin });
    expect(existing.status()).toBe(200);
    expect((await existing.json()).embed).toBeNull();
    expect((await visitor.request.get(boardPath)).status()).toBe(401);

    await owner.bringToFront();
    await owner.goto(`/?board=${board.id}#object=${leaf.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const liveText = 'Contenu courant privé · Calcaire';
    const liveField = owner.getByRole('complementary', { name: 'Propriétés', exact: true }).getByRole('textbox', { name: 'Texte', exact: true });
    await liveField.fill(liveText);
    await liveField.blur();
    await expect.poll(async () => (await (await owner.request.get(boardPath)).json()).objects.find(object => object.id === leaf.id)?.text).toBe(liveText);

    await openBoardHistory(owner);
    await button(owner, `Aperçu de la version ${versionName}`).click();
    const preview = owner.getByRole('dialog', { name: versionName, exact: true });
    await preview.getByText('Intégrer sur un site', { exact: true }).click();
    await preview.getByRole('textbox', { name: 'Origine du site', exact: true }).fill(partnerOrigin);
    const scope = preview.getByRole('checkbox', { name: 'Publier uniquement cette zone', exact: true });
    const create = button(preview, 'Créer la publication');
    await expect(scope).not.toBeChecked();
    await scope.check();
    const select = preview.getByRole('combobox', { name: 'Zone de la version', exact: true });
    await expect(create).toBeDisabled();
    await expect(preview.getByRole('textbox', { name: 'Code d’intégration', exact: true })).toHaveCount(0);
    await select.selectOption(root.id);
    const [issued] = await Promise.all([
      owner.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === managePath),
      create.click(),
    ]);
    expect(issued.status()).toBe(201);
    const payload = issued.request().postDataJSON();
    expect(payload.frameId).toBe(root.id);
    const { embed: management } = await issued.json();
    expect(management).toMatchObject({ versionId: version.id, frameId: root.id, parentOrigin: partnerOrigin });
    expect((await reader.request.post(managePath, { headers: { ...readerPin, Origin: appOrigin }, data: payload })).status()).toBe(403);
    const publication = await readPublicationUrl(owner, preview, appOrigin);

    expect((await owner.request.get(publication.apiPath)).status()).toBe(404);
    expect((await visitor.context().cookies(appOrigin)).length).toBe(0);
    // Only a validated loopback URL and fragment are inserted into the HTTPS fixture's iframe.
    embed = `<iframe src="${publication.url.href}" title="Tableau Canevif" width="100%" height="480" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe>`;
    await visitor.bringToFront();
    const [publicGet] = await Promise.all([
      visitor.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === publication.apiPath),
      visitor.goto(partnerOrigin),
    ]);
    expect(publicGet.status()).toBe(200);
    const snapshot = await publicGet.json();
    expect(snapshot).toMatchObject({ title: root.text, frameId: root.id, frameIds: [root.id] });
    expect(snapshot).not.toHaveProperty('background');
    expect(snapshot.objects.map(object => object.id).sort()).toEqual(published.map(object => object.id).sort());
    expect(snapshot.objects.find(object => object.id === child.id)).toMatchObject({ frameParentId: root.id, type: 'frame' });
    expect(snapshot.objects.find(object => object.id === leaf.id)).toMatchObject({ frameParentId: child.id, text: leaf.text });
    const body = JSON.stringify(snapshot);
    expect([...excluded.flatMap(object => [object.id, object.text]), liveText, versionName, board.ownerId]
      .some(value => body.includes(value))).toBe(false);
    await expect(view(visitor).getByRole('heading', { name: root.text, exact: true })).toBeVisible();
    expect(await view(visitor).locator('head > title').textContent()).toBe('Publication Canevif');
    await expect(view(visitor).getByRole('main', { name: root.text, exact: true }).getByTestId('board-canvas')).toBeVisible();
    await expect(view(visitor).getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(button(view(visitor), 'Vue d’ensemble')).toHaveCount(0);
    expect(shells.some(shell => shell.status === 200 && shell.hiddenToken
      && shell.policy.split(';').map(directive => directive.trim()).includes(`frame-ancestors ${partnerOrigin}`))).toBe(true);
    expect(publicReads).toContainEqual({ method: 'GET', status: 200, bearer: true, cookie: false, setsCookie: false });

    await owner.bringToFront();
    await button(preview, 'Retirer la publication').click();
    await button(preview, 'Confirmer le retrait').click();
    await expect(preview.getByText('Publication retirée.', { exact: true })).toBeVisible();
    await visitor.bringToFront();
    const embedded = visitor.frames().find(frame => new URL(frame.url(), appOrigin).pathname === publication.url.pathname);
    expect(!!embedded).toBe(true);
    await embedded.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(view(visitor).getByRole('alert')).toHaveText('Cette publication n’est plus accessible.', { timeout: 15_000 });
    await expect(view(visitor).getByTestId('board-canvas')).toHaveCount(0);
    expect((await visitor.request.get(publication.apiPath, { headers: { Authorization: `Bearer ${publication.token}` } })).status()).toBe(404);
    expect((await reader.request.get(boardPath)).status()).toBe(200);
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      try { await app?.close(); }
      finally {
        await Promise.all([appTls, partner].map(close));
        await database.close();
      }
    }
  }
});

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const boardRead = '/api/visitors/board';
const commandsPath = '/api/visitors/notes';
const connectorsHeader = 'X-MonApp-Visitor-Connectors';
const capabilities = { [connectorsHeader]: '1', 'X-MonApp-Visitor-Basic-Shapes': '1' };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const point = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
const midpoint = (first, last) => ({ x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 });
const connected = snapshot => snapshot.objects.filter(object => object.type === 'connector');

test.use({ trace: 'off', screenshot: 'off' });

function visitorApp(origin, dbPath) {
  const settings = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_TRUSTED_PROXY_IPS: undefined, MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try { apply(settings); return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally { apply(previous); }
}

function observeGuest(page) {
  const frames = [];
  const sent = [];
  const writes = [];
  const reads = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/visitors/live') return;
    socket.on('framereceived', ({ payload }) => frames.push(JSON.parse(payload.toString())));
    socket.on('framesent', ({ payload }) => sent.push(JSON.parse(payload.toString())));
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === boardRead && request.method() === 'GET') reads.push(request);
    if (path === commandsPath && request.method() === 'POST') writes.push(request.postDataJSON());
  });
  return { frames, sent, writes, reads };
}

async function fixture(browser, cleanup) {
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const visitorSockets = [];
  const memberSockets = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  cleanup.push(async () => {
    for (const socket of memberSockets) socket.terminate();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  });
  const listening = once(tls, 'listening');
  tls.listen(0, '127.0.0.1');
  await listening;
  const origin = `https://127.0.0.1:${tls.address().port}`;
  app = visitorApp(origin, database.path);
  tls.on('upgrade', (request, socket, head) => {
    if (request.url === '/api/visitors/live') visitorSockets.push(socket);
    app.server.emit('upgrade', request, socket, head);
  });

  async function page() {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1100, height: 820 },
      ignoreHTTPSErrors: true, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    contexts.push(context);
    return context.newPage();
  }

  const owner = await page();
  await registerByApi(owner, 'Lou Recette connecteurs');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const account = { 'X-MonApp-Account': user.id, Origin: origin };
  const first = { id: randomUUID(), type: 'sticky', text: 'Préparer', x: -285, y: -143, w: 150, h: 130 };
  const second = { id: randomUUID(), type: 'rect', text: 'Vérifier', x: 150, y: -143, w: 155, h: 130,
    fill: '#f5ead9', stroke: '#bd8a57' };
  const third = { id: randomUUID(), type: 'ellipse', text: 'Livrer', x: 150, y: 145, w: 155, h: 130,
    fill: '#edf4dd', stroke: '#789144' };
  const name = 'Carte de processus sans compte';
  const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [first, second, third] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await owner.request.put(path + '/start-view', { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await owner.goto(`/?board=${board.id}`);
  await expect(owner.locator('#connection-status')).toContainText('En direct');

  async function issue(role) {
    const response = await owner.request.post(path + '/visitor-link', { headers: account, data: { role, durationHours: 1 } });
    expect(response.status()).toBe(201);
    return response.json();
  }

  async function openGuest(grant, role = 'contribute') {
    const visitor = await page();
    const observer = observeGuest(visitor);
    await visitor.goto(`/visiteur#visiteur=${grant.token}${role === 'contribute' ? '&contribution=1' : ''}`);
    await visitor.bringToFront();
    await button(visitor, role === 'contribute' ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(canvas(visitor)).toBeVisible();
    expect(await (await visitor.request.get('/api/auth/me')).json()).toEqual({ user: null });
    if (role === 'contribute') {
      await expect(button(visitor, 'Connecteur')).toBeEnabled();
      await expect.poll(() => observer.sent.some(frame => frame.type === 'projection-base')).toBe(true);
    }
    return { visitor, observer };
  }

  async function snapshot() {
    const response = await owner.request.get(path, { headers: account });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function guestSnapshot(visitor, grant, negotiated = true) {
    const response = await visitor.request.get(boardRead, { headers: { 'X-MonApp-Visit': grant.link.id, ...(negotiated && capabilities) } });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function memberCommands() {
    const cookie = (await owner.context().cookies(origin)).map(item => item.name + '=' + item.value).join('; ');
    const endpoint = `${origin.replace(/^https/u, 'wss')}${path}/live?account=${user.id}`;
    const socket = new WebSocket(endpoint, { origin, headers: { Cookie: cookie }, rejectUnauthorized: false });
    memberSockets.push(socket);
    const frames = [];
    socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    socket.on('error', () => {});
    await once(socket, 'open');
    await expect.poll(() => frames.find(message => message.type === 'snapshot')).toBeTruthy();
    const initial = frames.find(message => message.type === 'snapshot');
    return operation => socket.send(JSON.stringify({ type: 'op', draftScope: initial.draftScope,
      op: { id: randomUUID(), ...operation } }));
  }

  return { owner, origin, path, account, first, second, third, issue, openGuest, snapshot, guestSnapshot, memberCommands, visitorSockets };
}

async function screenPoint(page, world) {
  const bounds = await canvas(page).boundingBox();
  expect(bounds).toBeTruthy();
  return { x: bounds.x + bounds.width / 2 + world.x, y: bounds.y + bounds.height / 2 + world.y };
}

async function drag(page, from, to) {
  const start = await screenPoint(page, from);
  const end = await screenPoint(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
}

function commandResponse(page, accepts) {
  return page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === commandsPath && request.method() === 'POST' && accepts(request.postDataJSON());
  });
}

function paintedStroke(page, position, color, tolerance = 35) {
  expect(color).toMatch(/^#[0-9a-f]{6}$/iu);
  return canvas(page).evaluate((surface, { color, position, tolerance }) => {
    const style = surface.getBoundingClientRect();
    const x = Math.round((style.width / 2 + position.x) * surface.width / style.width);
    const y = Math.round((style.height / 2 + position.y) * surface.height / style.height);
    const channels = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
    const pixels = surface.getContext('2d').getImageData(x - 6, y - 6, 13, 13).data;
    for (let index = 0; index < pixels.length; index += 4) {
      if (channels.every((channel, offset) => Math.abs(pixels[index + offset] - channel) <= tolerance) && pixels[index + 3] > 170) return true;
    }
    return false;
  }, { color, position, tolerance });
}

test('a guest draws a native pen stroke and can undo and redo it', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { visitor: writer, observer } = await f.openGuest(grant);
    const { visitor: peer } = await f.openGuest(grant);
    await writer.bringToFront();
    const pen = button(writer, 'Stylo');
    await expect(pen).toBeEnabled();
    await expect(pen).toHaveAttribute('aria-keyshortcuts', 'D');
    await canvas(writer).press('d');
    await expect(pen).toHaveAttribute('aria-pressed', 'true');
    await canvas(writer).press('d');
    await expect(button(writer, 'Sélection')).toHaveAttribute('aria-pressed', 'true');
    await canvas(writer).press('d');

    const start = { x: -80, y: 30 };
    const end = { x: 85, y: 86 };
    const center = midpoint(start, end);
    const createdResponse = commandResponse(writer, command => command.kind === 'create' && command.object.type === 'pen');
    await drag(writer, start, end);
    const created = await createdResponse;
    expect(created.status()).toBe(200);
    const { object: stroke } = created.request().postDataJSON();
    expect(stroke.points.length).toBeGreaterThan(1);
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === stroke.id)).toEqual(stroke);
    await expect.poll(() => paintedStroke(peer, center, stroke.color)).toBe(true);
    expect((await f.guestSnapshot(peer, grant, false)).objects).toContainEqual(stroke);
    await expect(button(peer, 'Annuler')).toBeDisabled();

    await writer.bringToFront();
    const undoneResponse = commandResponse(writer, command => command.kind === 'undo' && command.objectType === 'pen');
    await button(writer, 'Annuler').click();
    expect((await undoneResponse).status()).toBe(200);
    await expect.poll(() => paintedStroke(peer, center, stroke.color)).toBe(false);
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === stroke.id)).toBeUndefined();

    const restoredResponse = commandResponse(writer, command => command.kind === 'redo' && command.objectType === 'pen');
    await button(writer, 'Rétablir').click();
    expect((await restoredResponse).status()).toBe(200);
    await expect.poll(() => paintedStroke(peer, center, stroke.color)).toBe(true);
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === stroke.id)).toEqual(stroke);

    const { draftScope, revision } = await f.snapshot();
    const policy = await f.owner.request.patch(f.path + '/workshop/tools', { headers: f.account,
      data: { active: true, images: true, drawing: false, expectedVersion: 0, draftScope } });
    expect(policy.status()).toBe(200);
    await expect(pen).toBeDisabled();
    await button(writer, 'Sélection').click();
    await canvas(writer).press('d');
    await expect(button(writer, 'Sélection')).toHaveAttribute('aria-pressed', 'true');
    expect(observer.writes).toHaveLength(3);
    expect((await f.snapshot()).revision).toBe(revision);
  } finally { await Promise.all(cleanup.map(callback => callback())); }
});

test('a guest connects published objects, sees native anchors follow a move and can undo and redo', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { visitor: writer, observer: writerObserver } = await f.openGuest(grant);
    const { visitor: observer, observer: peerEvents } = await f.openGuest(grant);
    const initial = await f.guestSnapshot(writer, grant);
    const from = initial.contribution.notes.find(item => item.id === f.first.id);
    const to = initial.contribution.basicShapes.objects.find(item => item.id === f.second.id);
    expect(from).toMatchObject({ connectorAnchor: true, createdRevision: expect.any(Number) });
    expect(to).toMatchObject({ connectorAnchor: true, createdRevision: expect.any(Number) });

    await writer.bringToFront();
    const contributionTools = writer.getByRole('toolbar', { name: 'Outils de contribution' });
    const navigationTools = writer.getByRole('toolbar', { name: 'Navigation du tableau' });
    await expect.poll(async () => {
      const [tools, navigation] = await Promise.all([contributionTools.boundingBox(), navigationTools.boundingBox()]);
      if (!tools || !navigation) return false;
      return tools.x + tools.width <= navigation.x || tools.y + tools.height <= navigation.y;
    }).toBe(true);
    await button(writer, 'Connecteur').click();
    const initialMiddle = midpoint(point(f.first), point(f.second));
    const start = await screenPoint(writer, point(f.first));
    const end = await screenPoint(writer, point(f.second));
    await writer.mouse.move(start.x, start.y);
    await writer.mouse.down();
    await writer.mouse.move(end.x, end.y, { steps: 10 });
    for (const pointOnPreview of [initialMiddle, { x: f.first.x + f.first.w, y: initialMiddle.y }, { x: f.second.x, y: initialMiddle.y }]) {
      await expect.poll(() => paintedStroke(writer, pointOnPreview, '#33404b', 65)).toBe(true);
    }
    expect(connected(await f.snapshot())).toEqual([]);
    const written = commandResponse(writer, command => command.kind === 'connect');
    await writer.mouse.up();
    const response = await written;
    expect(response.status()).toBe(200);
    const body = response.request().postDataJSON();
    expect(body).toEqual({ id: expect.any(String), kind: 'connect', connectorId: expect.any(String),
      from: { objectId: f.first.id, createdRevision: from.createdRevision },
      to: { objectId: f.second.id, createdRevision: to.createdRevision } });
    const receipt = await response.json();
    expect(receipt).toMatchObject({ operationId: body.id, objectId: body.connectorId, revision: initial.revision + 1, duplicate: false });
    await expect.poll(async () => connected(await f.snapshot())).toEqual([expect.objectContaining({ id: body.connectorId,
      fromId: f.first.id, toId: f.second.id, lineAnchors: 'outline', lineEndArrow: 'arrow', points: expect.any(Array) })]);
    const firstLine = connected(await f.snapshot())[0];
    const stroke = firstLine.stroke ?? firstLine.color;
    for (const page of [writer, observer, f.owner]) {
      await page.bringToFront();
      await expect.poll(() => paintedStroke(page, initialMiddle, stroke)).toBe(true);
    }
    await expect.poll(() => peerEvents.frames.some(frame => frame.type === 'projection-refresh')).toBe(true);

    // A previous client view still displays the native object, without the connector commands/history capability.
    const legacy = await f.guestSnapshot(observer, grant, false);
    expect(legacy.contribution.connectors).toBeUndefined();
    expect(connected(legacy)).toEqual([firstLine]);
    expect(firstLine).not.toHaveProperty('fromGeneration');
    expect(firstLine).not.toHaveProperty('toGeneration');
    const headers = { ...capabilities, Origin: f.origin, 'X-MonApp-Visit': grant.link.id,
      'X-MonApp-Visit-Scope': response.request().headers()['x-monapp-visit-scope'] };
    const replay = await writer.request.post(commandsPath, { headers, data: body });
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toEqual({ ...receipt, duplicate: true });
    const unnegotiated = await writer.request.post(commandsPath, { headers: { ...headers, [connectorsHeader]: '0' }, data: body });
    expect(unnegotiated.ok()).toBe(false);
    expect((await f.snapshot()).revision).toBe(receipt.revision);

    await observer.bringToFront();
    const nextPosition = { ...f.second, y: f.second.y + 85 };
    const moved = commandResponse(observer, command => command.kind === 'update' && command.objectId === f.second.id);
    const observerReadCount = peerEvents.reads.length;
    await drag(observer, point(f.second), point(nextPosition));
    const movedResponse = await moved;
    expect(movedResponse.status()).toBe(200);
    const movedReceipt = await movedResponse.json();
    await expect.poll(() => peerEvents.frames.some(frame => frame.type === 'projection-delta' && frame.revision === movedReceipt.revision
      && frame.objects.some(object => object.id === f.second.id && object.y === nextPosition.y))).toBe(true);
    expect(peerEvents.reads).toHaveLength(observerReadCount);
    const movedMiddle = midpoint(point(f.first), point(nextPosition));
    for (const page of [writer, observer, f.owner]) {
      await page.bringToFront();
      await expect.poll(() => paintedStroke(page, movedMiddle, stroke)).toBe(true);
      await expect.poll(() => paintedStroke(page, initialMiddle, stroke)).toBe(false);
    }

    await writer.bringToFront();
    await button(writer, 'Relier au clavier').press('Enter');
    const picker = writer.getByRole('dialog', { name: 'Relier au clavier', exact: true });
    const departure = picker.getByRole('combobox', { name: 'Départ', exact: true });
    const destination = picker.getByRole('combobox', { name: 'Arrivée', exact: true });
    await expect(departure).toBeFocused();
    await departure.selectOption({ label: `${f.first.text} · Post-it` });
    await expect(destination.locator(`option[value="${f.first.id}"]`)).toHaveCount(0);
    await destination.selectOption({ label: `${f.third.text} · Ellipse` });
    const keyboardConnection = commandResponse(writer, command => command.kind === 'connect' && command.to.objectId === f.third.id);
    await button(picker, 'Relier').press('Enter');
    const keyboardResponse = await keyboardConnection;
    expect(keyboardResponse.status()).toBe(200);
    const keyboardReceipt = await keyboardResponse.json();
    expect(keyboardResponse.request().postDataJSON().from).toEqual(body.from);
    await expect.poll(async () => connected(await f.snapshot()).length).toBe(2);
    const keyboardMiddle = midpoint(point(f.first), point(f.third));
    await expect.poll(() => paintedStroke(writer, keyboardMiddle, stroke)).toBe(true);

    for (const [kind, label, count] of [['undo', 'Annuler', 1], ['redo', 'Rétablir', 2]]) {
      const step = commandResponse(writer, command => command.kind === kind && command.objectType === 'connector');
      await button(writer, label).click();
      expect((await step).status()).toBe(200);
      await expect.poll(async () => connected(await f.snapshot()).length).toBe(count);
      await expect.poll(() => paintedStroke(writer, keyboardMiddle, stroke)).toBe(count === 2);
      await expect.poll(() => paintedStroke(writer, movedMiddle, stroke)).toBe(true);
    }
    await writer.reload();
    await expect(button(writer, 'Connecteur')).toBeEnabled();
    await expect.poll(() => paintedStroke(writer, movedMiddle, stroke)).toBe(true);
    const expectedConnectors = [body.connectorId, keyboardReceipt.objectId].sort();
    expect(connected(await f.snapshot()).map(line => line.id).sort()).toEqual(expectedConnectors);

    expect((await f.owner.request.delete(`${f.path}/visitor-link/${grant.link.id}`, { headers: f.account })).status()).toBe(200);
    await expect(writer.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    expect((await writer.request.post(commandsPath, { headers, data: body })).status()).toBe(401);
    const readOnly = await f.issue('read');
    const { visitor: reader } = await f.openGuest(readOnly, 'read');
    await expect(button(reader, 'Connecteur')).toHaveCount(0);
    await expect.poll(() => paintedStroke(reader, movedMiddle, stroke)).toBe(true);
    await expect.poll(() => paintedStroke(reader, keyboardMiddle, stroke)).toBe(true);
    expect(connected(await f.guestSnapshot(reader, readOnly)).map(line => line.id).sort()).toEqual(expectedConnectors);
    expect(writerObserver.writes.map(command => command.kind)).toEqual(['connect', 'connect', 'undo', 'redo']);
  } finally { await Promise.all(cleanup.map(callback => callback())); }
});

test('a guest discards a connector gesture when its source is recreated or its socket is replaced', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { visitor: writer, observer } = await f.openGuest(grant);
    const initial = await f.guestSnapshot(writer, grant);
    const member = await f.memberCommands();

    async function begin() {
      await writer.bringToFront();
      const tool = button(writer, 'Connecteur');
      if (await tool.getAttribute('aria-pressed') !== 'true') await tool.click();
      const start = await screenPoint(writer, point(f.first));
      await writer.mouse.move(start.x, start.y);
      await writer.mouse.down();
      await writer.mouse.move(start.x + 45, start.y, { steps: 4 });
    }

    async function release() {
      const end = await screenPoint(writer, point(f.second));
      await writer.mouse.move(end.x, end.y, { steps: 8 });
      await writer.mouse.up();
    }

    async function readySnapshot(revision) {
      const baseCount = observer.sent.filter(frame => frame.type === 'projection-base').length;
      await writer.waitForResponse(async response => new URL(response.url()).pathname === boardRead && response.ok()
        && (await response.json()).revision === revision);
      await expect.poll(() => observer.sent.filter(frame => frame.type === 'projection-base').length).toBeGreaterThan(baseCount);
      await expect(button(writer, 'Connecteur')).toBeEnabled();
    }

    await begin();
    const afterReplace = readySnapshot(initial.revision + 2);
    member({ kind: 'delete', objectId: f.first.id });
    member({ kind: 'create', object: f.first });
    await afterReplace;
    const fresh = await f.guestSnapshot(writer, grant);
    expect(fresh.contribution.notes.find(item => item.id === f.first.id).createdRevision)
      .not.toBe(initial.contribution.notes.find(item => item.id === f.first.id).createdRevision);
    await release();
    expect(connected(await f.snapshot())).toEqual([]);

    await begin();
    const afterReconnect = readySnapshot(fresh.revision);
    f.visitorSockets[0].destroy();
    await expect.poll(() => observer.frames.filter(frame => frame.type === 'ready').length).toBe(2);
    const opens = observer.frames.filter(frame => frame.type === 'ready');
    expect(opens[1].scope).toBe(opens[0].scope);
    expect(opens[1].projectionChannel).not.toBe(opens[0].projectionChannel);
    await afterReconnect;
    await release();
    expect((await f.snapshot()).revision).toBe(fresh.revision);

    await begin();
    await writer.keyboard.press('Escape');
    await release();
    expect((await f.snapshot()).revision).toBe(fresh.revision);

    // The following fresh gesture proves the transport is open and distinguishes each canceled gesture from a slow receipt.
    const accepted = commandResponse(writer, command => command.kind === 'connect');
    await begin();
    await release();
    expect((await accepted).status()).toBe(200);
    await expect.poll(async () => connected(await f.snapshot()).length).toBe(1);
    expect(observer.writes).toHaveLength(1);
    expect((await f.snapshot()).revision).toBe(fresh.revision + 1);
  } finally { await Promise.all(cleanup.map(callback => callback())); }
});

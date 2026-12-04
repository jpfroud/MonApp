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
const notesPath = '/api/visitors/notes';
const boardPath = '/api/visitors/board';
const capabilities = { 'X-MonApp-Visitor-Basic-Shapes': '1', 'X-MonApp-Visitor-Connectors': '1', 'X-MonApp-Visitor-Connector-Styles': '1' };
const editedStroke = '#ba241d';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const labelEditor = page => page.getByRole('textbox', { name: 'Libellé de la ligne', exact: true });

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });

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

async function observePaint(page) {
  await page.addInitScript(() => {
    const surface = context => context.canvas.dataset?.testid === 'board-canvas';
    const context = CanvasRenderingContext2D.prototype;
    const paths = new WeakMap();
    const paint = { labels: [], strokes: [] };
    window.visitorConnectorPaint = paint;
    const { beginPath, clearRect, fillText, stroke } = context;
    context.clearRect = function (...args) {
      if (surface(this)) { paint.labels = []; paint.strokes = []; }
      return Reflect.apply(clearRect, this, args);
    };
    context.beginPath = function (...args) {
      if (surface(this)) paths.set(this, { moves: 0, lines: 0, curves: 0 });
      return Reflect.apply(beginPath, this, args);
    };
    for (const [method, key] of [['moveTo', 'moves'], ['lineTo', 'lines'], ['bezierCurveTo', 'curves']]) {
      const original = context[method];
      context[method] = function (...args) {
        const path = paths.get(this);
        if (path) path[key]++;
        return Reflect.apply(original, this, args);
      };
    }
    context.stroke = function (...args) {
      const path = paths.get(this);
      if (path && surface(this)) paint.strokes.push({ ...path, color: String(this.strokeStyle), width: this.lineWidth, dash: this.getLineDash() });
      return Reflect.apply(stroke, this, args);
    };
    context.fillText = function (text, ...args) {
      if (surface(this)) paint.labels.push(text);
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  });
}

async function expectLabel(page, label) {
  await expect.poll(() => page.evaluate(() => (window.visitorConnectorPaint?.labels ?? []).join(' ').replace(/\s+/gu, ' ')))
    .toContain(label);
}

async function expectStyledLine(page, label) {
  await page.bringToFront();
  await expectLabel(page, label);
  await expect.poll(() => page.evaluate(color => window.visitorConnectorPaint.strokes.filter(stroke => stroke.color === color), editedStroke))
    .toEqual(expect.arrayContaining([
      expect.objectContaining({ width: 5, dash: [20, 15], moves: 1, curves: 1 }),
      expect.objectContaining({ width: 5, dash: [], moves: 1, lines: 2, curves: 0 }),
    ]));
}

async function fixture(browser, cleanup) {
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const memberSockets = [];
  let app;
  let loseNextReceipt = false;
  let lostReceipt;
  const tls = createServer({ key, cert }, (request, response) => {
    if (loseNextReceipt && request.method === 'POST' && request.url === notesPath) {
      const { writeHead, end } = response;
      let lost = false;
      response.writeHead = function (status, ...args) {
        if (status === 200) { lost = true; loseNextReceipt = false; }
        return writeHead.call(this, lost ? 503 : status, ...args);
      };
      response.end = function (body, ...args) {
        if (!lost) return end.call(this, body, ...args);
        lostReceipt = JSON.parse(String(body));
        return end.call(this, '{"code":"fixture_unconfirmed_connector_style"}', ...args);
      };
    }
    app.server.emit('request', request, response);
  });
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
  tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));

  async function page(viewport = { width: 1100, height: 820 }) {
    const context = await browser.newContext({ baseURL: origin, viewport, ignoreHTTPSErrors: true,
      deviceScaleFactor: 1, reducedMotion: 'reduce' });
    contexts.push(context);
    const tab = await context.newPage();
    await observePaint(tab);
    return tab;
  }

  const owner = await page();
  await registerByApi(owner, 'Lou Recette style de connexion');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const account = { 'X-MonApp-Account': user.id, Origin: origin };
  const first = { id: randomUUID(), type: 'sticky', text: 'Préparer', x: -174, y: -72, w: 118, h: 72 };
  const second = { id: randomUUID(), type: 'rect', text: 'Vérifier', x: 52, y: -24, w: 123, h: 72, fill: '#f5ead9', stroke: '#bd8a57' };
  const connector = { id: randomUUID(), type: 'connector', text: 'Relié', fromId: first.id, toId: second.id,
    x: -115, y: -36, w: 228.5, h: 48, stroke: '#7051a7', lineAnchors: 'outline', lineEndArrow: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 228.5, y: 48 }] };
  const name = 'Atelier de style sans compte';
  const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [first, second, connector] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await owner.request.put(path + '/start-view', { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await owner.goto(`/?board=${board.id}`);
  await expect(owner.locator('#connection-status')).toContainText('En direct');

  async function snapshot() {
    const response = await owner.request.get(path, { headers: account });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function issue(role) {
    const response = await owner.request.post(path + '/visitor-link', { headers: account, data: { role, durationHours: 1 } });
    expect(response.status()).toBe(201);
    return response.json();
  }

  async function openGuest(grant, role = 'contribute', viewport) {
    const visitor = await page(viewport);
    await visitor.goto(`/visiteur#visiteur=${grant.token}${role === 'contribute' ? '&contribution=1' : ''}`);
    await visitor.bringToFront();
    await button(visitor, role === 'contribute' ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(await (await visitor.request.get('/api/auth/me')).json()).toEqual({ user: null });
    await expectLabel(visitor, (await snapshot()).objects.find(item => item.id === connector.id).text);
    return visitor;
  }

  async function guestSnapshot(visitor, grant) {
    const response = await visitor.request.get(boardPath, { headers: { ...capabilities, 'X-MonApp-Visit': grant.link.id } });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function memberCommands() {
    const cookie = (await owner.context().cookies(origin)).map(item => item.name + '=' + item.value).join('; ');
    const socket = new WebSocket(`${origin.replace(/^https/u, 'wss')}${path}/live?account=${user.id}`, {
      origin, headers: { Cookie: cookie }, rejectUnauthorized: false,
    });
    memberSockets.push(socket);
    const frames = [];
    socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    socket.on('error', () => {});
    await once(socket, 'open');
    await expect.poll(() => frames.find(message => message.type === 'snapshot')).toBeTruthy();
    const { draftScope } = frames.find(message => message.type === 'snapshot');
    return operation => socket.send(JSON.stringify({ type: 'op', draftScope, op: { id: randomUUID(), ...operation } }));
  }

  return { owner, path, account, first, second, connector, issue, openGuest, snapshot, guestSnapshot, memberCommands,
    loseNextReceipt() { loseNextReceipt = true; }, lostReceipt: () => lostReceipt };
}

async function selectLine(page, connector, clicks = 1) {
  const bounds = await canvas(page).boundingBox();
  expect(bounds).toBeTruthy();
  await canvas(page).click({ clickCount: clicks, position: {
    x: bounds.width / 2 + connector.x + connector.w / 2,
    y: bounds.height / 2 + connector.y + connector.h / 2,
  } });
}

function styleResponse(page, field) {
  return page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === notesPath && request.method() === 'POST'
      && request.postDataJSON()?.connectorField === field;
  }, { timeout: 10_000 });
}

async function changeStyle(page, field, action) {
  const pending = styleResponse(page, field);
  await action();
  const response = await pending;
  expect(response.status()).toBe(200);
  return response;
}

function confirmColor(input, color) {
  // Headless WebKit does not reliably send these events through fill() for a native color input.
  return input.evaluate((element, value) => {
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, color);
}

test('a guest color picker keeps its observed stroke after a second activation without losing focus', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const writer = await f.openGuest(grant);
    await selectLine(writer, f.connector);
    await button(writer, 'Apparence du connecteur').click();
    const colorInput = writer.getByLabel('Couleur du trait', { exact: true });
    await colorInput.focus();
    // Deliver the input's click without leaving an OS-native dialog open in the test.
    const activate = () => colorInput.evaluate(input => {
      input.addEventListener('click', event => event.preventDefault(), { once: true });
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await activate();
    await changeStyle(writer, 'stroke', () => confirmColor(colorInput, editedStroke));
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === f.connector.id).stroke).toBe(editedStroke);
    await expect(colorInput).toBeFocused();

    await activate();
    const writes = [];
    writer.on('request', request => {
      if (new URL(request.url()).pathname === notesPath && request.method() === 'POST') writes.push(request.postDataJSON());
    });
    const peerStroke = '#00765d';
    const member = await f.memberCommands();
    member({ kind: 'update', objectId: f.connector.id, patch: { stroke: peerStroke } });
    await expect(colorInput).toHaveValue(peerStroke);
    await expect(colorInput).toBeFocused();
    const before = await f.snapshot();

    const outcome = Promise.race([
      expect(writer.getByRole('alert')).toHaveText('Ce réglage a changé. Vérifiez la valeur actuelle.')
        .then(() => ({ kind: 'local-conflict' })),
      styleResponse(writer, 'stroke').then(response => ({ kind: 'network-write', status: response.status(),
        expected: response.request().postDataJSON().expected.stroke })),
    ]);
    await confirmColor(colorInput, '#053771');
    expect(await outcome).toEqual({ kind: 'local-conflict' });
    expect(writes).toEqual([]);
    const after = await f.snapshot();
    expect(after.revision).toBe(before.revision);
    expect(after.objects.find(item => item.id === f.connector.id).stroke).toBe(peerStroke);
  } finally {
    await Promise.all(cleanup.map(callback => callback()));
  }
});

test('a guest edits the label and all native line styles, and other visitors render the confirmed connector', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const writer = await f.openGuest(grant);
    const observer = await f.openGuest(grant);
    await writer.bringToFront();
    const initial = await f.guestSnapshot(writer, grant);
    const expectedGeneration = initial.contribution.connectorStyles.objects.find(item => item.id === f.connector.id).createdRevision;
    const sourceGeneration = initial.contribution.notes.find(item => item.id === f.first.id).createdRevision;
    const targetGeneration = initial.contribution.basicShapes.objects.find(item => item.id === f.second.id).createdRevision;
    await selectLine(writer, f.connector, 2);
    await expect(labelEditor(writer)).toBeFocused();
    await labelEditor(writer).fill('À revoir');
    const labelChange = await changeStyle(writer, 'text', () => labelEditor(writer).press('Enter'));
    expect(labelChange.request().postDataJSON()).toEqual({ id: expect.any(String), kind: 'update', objectType: 'connector',
      objectId: f.connector.id, expectedCreatedRevision: expectedGeneration, connectorField: 'text',
      from: { objectId: f.first.id, createdRevision: sourceGeneration }, to: { objectId: f.second.id, createdRevision: targetGeneration },
      expected: { text: f.connector.text }, patch: { text: 'À revoir' } });
    await expectLabel(writer, 'À revoir');

    await selectLine(writer, f.connector);
    await canvas(writer).press('Enter');
    await expect(labelEditor(writer)).toBeFocused();
    await expect(labelEditor(writer)).toHaveValue('À revoir');
    const finalLabel = 'Validé';
    await labelEditor(writer).fill(finalLabel);
    f.loseNextReceipt();
    const firstAttempt = styleResponse(writer, 'text');
    await labelEditor(writer).press('Enter');
    const lost = await firstAttempt;
    expect(lost.status()).toBe(503);
    const committed = f.lostReceipt();
    expect(committed).toMatchObject({ objectId: f.connector.id, duplicate: false });
    const retry = button(writer, 'Réessayer l’enregistrement');
    await expect(retry).toBeEnabled();
    const repeated = await changeStyle(writer, 'text', () => retry.click());
    expect(repeated.request().postDataJSON()).toEqual(lost.request().postDataJSON());
    expect(await repeated.json()).toEqual({ ...committed, duplicate: true });
    expect((await f.snapshot()).revision).toBe(committed.revision);
    await expectLabel(writer, finalLabel);

    await button(writer, 'Apparence du connecteur').press('Enter');
    for (const [field, label, value] of [['lineRoute', 'Trajet', 'curve'], ['linePattern', 'Trait', 'dashed'],
      ['lineStartArrow', 'Flèche au départ', 'arrow'], ['lineEndArrow', 'Flèche à l’arrivée', 'none']]) {
      const control = writer.getByRole('combobox', { name: label, exact: true });
      await changeStyle(writer, field, () => control.selectOption(value));
      await expect(control).toHaveValue(value);
    }
    const colorInput = writer.getByLabel('Couleur du trait', { exact: true });
    await changeStyle(writer, 'stroke', () => confirmColor(colorInput, editedStroke));
    const thickness = writer.getByRole('spinbutton', { name: 'Épaisseur du trait', exact: true });
    await thickness.fill('5');
    await changeStyle(writer, 'strokeWidth', () => thickness.press('Enter'));

    const styled = (await f.snapshot()).objects.find(item => item.id === f.connector.id);
    expect(styled).toMatchObject({ fromId: f.first.id, toId: f.second.id, text: finalLabel, lineRoute: 'curve', linePattern: 'dashed',
      lineStartArrow: 'arrow', lineEndArrow: 'none', stroke: editedStroke, strokeWidth: 5 });
    for (const page of [writer, observer, f.owner]) await expectStyledLine(page, finalLabel);
    await writer.reload();
    await expectStyledLine(writer, finalLabel);

    expect((await f.owner.request.delete(`${f.path}/visitor-link/${grant.link.id}`, { headers: f.account })).status()).toBe(200);
    await expect(writer.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    const readOnly = await f.issue('read');
    const reader = await f.openGuest(readOnly, 'read');
    await reader.reload();
    await expectStyledLine(reader, finalLabel);
    await expect(reader.getByText('Lecture seule', { exact: true })).toBeVisible();
    expect((await f.guestSnapshot(reader, readOnly)).objects.find(item => item.id === f.connector.id)).toEqual(styled);
    await expect(button(reader, 'Apparence du connecteur')).toHaveCount(0);
  } finally { await Promise.all(cleanup.map(callback => callback())); }
});

test('guest connector controls fit a short mobile viewport and preserve a draft after the connector is locked', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const writer = await f.openGuest(grant, 'contribute', { width: 414, height: 320 });
    await selectLine(writer, f.connector);
    const appearance = button(writer, 'Apparence du connecteur');
    await expect(appearance).toBeVisible();
    await canvas(writer).press('Tab');
    await expect(button(writer, 'Modifier le libellé')).toBeFocused();
    await writer.keyboard.press('Tab');
    await expect(appearance).toBeFocused();
    await writer.keyboard.press('Enter');
    const route = writer.getByRole('combobox', { name: 'Trajet', exact: true });
    await expect(route).toBeInViewport();
    const thickness = writer.getByRole('spinbutton', { name: 'Épaisseur du trait', exact: true });
    await thickness.scrollIntoViewIfNeeded();
    await expect(thickness).toBeInViewport();
    await thickness.fill('6');
    await changeStyle(writer, 'strokeWidth', () => thickness.press('Enter'));
    await writer.keyboard.press('Escape');
    await expect(route).toHaveCount(0);
    await expect(appearance).toBeFocused();

    const labelWrites = [];
    writer.on('request', request => {
      if (new URL(request.url()).pathname === notesPath && request.method() === 'POST' && request.postDataJSON()?.connectorField === 'text') {
        labelWrites.push(request.postDataJSON());
      }
    });
    await button(writer, 'Modifier le libellé').press('Enter');
    const draft = 'Libellé local à récupérer';
    await labelEditor(writer).fill(draft);
    const locked = writer.waitForResponse(async response => new URL(response.url()).pathname === boardPath && response.ok()
      && (await response.json()).objects?.some(object => object.id === f.connector.id && object.locked), { timeout: 12_000 });
    const member = await f.memberCommands();
    member({ kind: 'update', objectId: f.connector.id, patch: { locked: true } });
    await expect.poll(async () => (await f.snapshot()).objects.find(item => item.id === f.connector.id)?.locked).toBe(true);
    await locked;
    await expect(labelEditor(writer)).toHaveCount(0);
    await expect(writer.getByRole('textbox', { name: 'Texte non enregistré', exact: true })).toHaveValue(draft);
    expect((await f.snapshot()).objects.find(item => item.id === f.connector.id)).toMatchObject({ text: f.connector.text, locked: true, strokeWidth: 6 });
    expect(labelWrites).toEqual([]);
  } finally { await Promise.all(cleanup.map(callback => callback())); }
});

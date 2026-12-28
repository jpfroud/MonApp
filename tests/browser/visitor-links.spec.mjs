import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, registerByApi, showObjectProperties, sharingView, visitorAddress } from './support.mjs';
import { leaveVisit, visitorTool } from './visitor-board.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const guestCookie = '__Host-canevif_visitor';
const publicBoard = '/api/visitors/board';
const redeemPath = '/api/visitors/redeem';
const otherSitePath = '/recette-visiteur-intersite';

test.use({ trace: 'off', screenshot: 'off' });

async function expectStrictVisitorCookie(response) {
  const cookies = (await response.headerValues('set-cookie')).filter(value => value.startsWith(`${guestCookie}=`));
  expect(cookies.length).toBe(1);
  const attributes = cookies[0].split(';').slice(1).map(value => value.trim().toLowerCase());
  expect(attributes.filter(value => value.startsWith('samesite='))).toEqual(['samesite=strict']);
  for (const attribute of ['secure', 'httponly', 'path=/']) expect(attributes.includes(attribute)).toBe(true);
  expect(attributes.some(value => value.startsWith('domain='))).toBe(false);
}

function makeVisitorApp(origin, dbPath, { contribution = false } = {}) {
  const settings = {
    CANEVIF_PUBLIC_ORIGIN: origin,
    CANEVIF_VISITOR_LINKS: '1',
    ...(contribution && { CANEVIF_VISITOR_CONTRIBUTION: '1' }),
    CANEVIF_TRUSTED_PROXY_IPS: undefined,
    CANEVIF_OIDC_ISSUER: undefined,
    CANEVIF_OIDC_CLIENT_ID: undefined,
    CANEVIF_OIDC_CLIENT_SECRET: undefined,
  };
  const before = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try {
    apply(settings);
    return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false });
  } finally {
    apply(before);
  }
}

test('a loopback HTTPS visitor link gives a separate read-only session and revokes it live', async ({ browser, browserName }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([
    readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem')),
  ]);
  const database = await temporaryDatabase();
  let app;
  let ownerContext;
  let guestContext;
  const tls = createServer({ key, cert }, (request, response) => {
    const { port } = tls.address();
    if (request.headers.host === `localhost:${port}` && request.url === otherSitePath) {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return response.end(`<form method="post" action="https://127.0.0.1:${port}${redeemPath}"><button>Ouvrir depuis un autre site</button></form>`);
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    ownerContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    const [owner, guest] = await Promise.all([ownerContext.newPage(), guestContext.newPage()]);

    await registerByApi(owner, 'Lou Propriétaire');
    const name = 'Compte rendu de visite';
    const card = { id: randomUUID(), type: 'card', x: 20, y: 40, w: 220, h: 120, text: 'Synthèse de l’atelier' };
    const code = { id: randomUUID(), type: 'code', x: 440, y: 50, w: 410, h: 160, text: '  exemple\n\t<texte>&\n\n    fin' };
    const sharedDocument = {
      title: 'Décisions de l’atelier', blocks: [
        { id: randomUUID(), kind: 'heading', text: 'Plan de travail' },
        { id: randomUUID(), kind: 'paragraph', text: 'Texte <balise>& à conserver.' },
        { id: randomUUID(), kind: 'checklist', text: 'Relire la synthèse', checked: true },
      ],
    };
    const documentObject = { id: randomUUID(), type: 'document', x: 175, y: 232, w: 520, h: 250, text: encodeBoardDocument(sharedDocument) };
    const sharedChart = { kind: 'line', title: 'Écarts des essais', series: 'Écart', unit: '€', rows: [
      { label: 'Avant <balise>', value: -3.5 }, { label: 'Après', value: 7.125 },
    ] };
    const chartObject = { id: randomUUID(), type: 'chart', x: 770, y: 240, w: 460, h: 242, text: encodeBoardChart(sharedChart) };
    const objects = [card, code, documentObject, chartObject];
    const privateLink = 'https://notes.example.test/#fixture-privee';
    const imported = await owner.request.post('/api/boards/import', { data: { name, objects: [{ ...card, linkUrl: privateLink }, code, documentObject, chartObject] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const memberPath = `/api/boards/${board.id}`;
    const memberBoard = async () => {
      const response = await owner.request.get(memberPath);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await owner.goto(`/?board=${board.id}#object=${card.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const properties = await showObjectProperties(owner);
    await properties.getByRole('combobox', { name: 'Responsable', exact: true }).selectOption(board.ownerId);
    await expect.poll(async () => (await memberBoard()).objects).toMatchObject([
      { ...card, linkUrl: privateLink, cardAssigneeId: board.ownerId }, code, documentObject, chartObject,
    ]);
    const before = await memberBoard();

    await owner.locator('#share-board').click();
    const share = owner.getByRole('dialog', { name: /^Partager « /u });
    const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await expect(links).toBeVisible();
    await links.getByRole('combobox').selectOption({ label: 'Peut voir' });
    const link = visitorAddress(share);
    await sharingView(share, 'advanced');
    await expect(link).toBeVisible();
    await expect(link).not.toBeEditable();
    await sharingView(share, 'share');
    let address = await link.inputValue();
    if (browserName === 'chromium') {
      await ownerContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      await owner.bringToFront();
      await share.getByRole('button', { name: 'Copier le lien', exact: true }).click();
      await expect(share.getByRole('button', { name: 'Lien copié', exact: true })).toBeVisible();
      const copiedAddress = await owner.evaluate(() => navigator.clipboard.readText());
      expect(copiedAddress === address).toBe(true);
      address = copiedAddress;
    }
    const destination = new URL(address);
    expect(destination.origin).toBe(origin);
    expect(destination.pathname).toBe('/visiteur');
    expect(destination.search).toBe('');
    expect(destination.hash).toMatch(/^#visiteur=[\w-]{43}&tableau=[\da-f-]{36}$/u);

    let redemptions = 0;
    guest.on('request', request => { if (new URL(request.url()).pathname === redeemPath) redemptions += 1; });
    await guest.goto(destination.href);
    const open = guest.getByRole('button', { name: 'Entrer en visiteur', exact: true });
    await expect(open).toBeVisible();
    await expect(guest).toHaveURL(`${origin}/visiteur`);
    expect(redemptions).toBe(0);
    expect((await guest.request.get(publicBoard)).status()).toBe(401);

    const [redeemed] = await Promise.all([
      guest.waitForResponse(response => new URL(response.url()).pathname === redeemPath && response.request().method() === 'POST'),
      open.click(),
    ]);
    expect(redeemed.status()).toBe(200);
    await expectStrictVisitorCookie(redeemed);
    const canvas = guest.getByTestId('board-canvas');
    await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(canvas).toBeVisible();
    await expect(guest.getByRole('group', { name: 'Navigation dans le tableau', exact: true })).toBeVisible();
    await expect(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button')).toHaveCount(2);
    for (const tool of ['sticky', 'shapes']) await expect(visitorTool(guest, tool)).toHaveCount(0);
    await canvas.press('Control+a');
    await canvas.press('Delete');
    expect((await memberBoard()).revision).toBe(before.revision);

    const cookies = await guestContext.cookies(origin);
    const visitor = cookies.find(cookie => cookie.name === guestCookie);
    expect({ secure: visitor?.secure, httpOnly: visitor?.httpOnly, path: visitor?.path }).toEqual({ secure: true, httpOnly: true, path: '/' });
    expect(cookies.map(cookie => cookie.name)).not.toContain('__Host-canevif_session');
    expect((await ownerContext.cookies(origin)).map(cookie => cookie.name)).not.toContain(guestCookie);
    expect((await guest.request.get(memberPath)).status()).toBe(401);
    const me = await guest.request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    expect(await me.json()).toEqual({ user: null });
    const visible = await guest.request.get(publicBoard);
    expect(visible.status()).toBe(200);
    const projection = await visible.json();
    expect(projection).toMatchObject({ board: { id: board.id, name }, revision: before.revision, objects });
    expect(projection).not.toHaveProperty('members');
    expect(projection.objects[0]).not.toHaveProperty('linkUrl');
    expect(projection.objects[0]).not.toHaveProperty('cardAssigneeId');

    async function openVisitorObject(view, target, openName, dialogName) {
      const surface = view.getByTestId('board-canvas');
      const selection = visitorTool(view, 'select');
      await expect(selection).toBeVisible();
      if (await selection.getAttribute('aria-pressed') !== 'true') await selection.click();
      await expect(selection).toHaveAttribute('aria-pressed', 'true');
      // The reader's Delete command retains the selection from the Ctrl+A check above.
      await surface.press('Escape');
      await view.getByRole('button', { name: 'Tout afficher (0)', exact: true }).click();
      const viewport = await surface.boundingBox();
      expect(viewport).toBeTruthy();
      const { width, height } = viewport;
      const left = Math.min(...objects.map(object => object.x));
      const right = Math.max(...objects.map(object => object.x + object.w));
      const top = Math.min(...objects.map(object => object.y));
      const bottom = Math.max(...objects.map(object => object.y + object.h));
      const zoom = Math.min(1, (width - 160) / (right - left), (height - 150) / (bottom - top));
      await surface.click({ position: {
        x: width / 2 + (target.x + target.w / 2 - (left + right) / 2) * zoom,
        y: height / 2 + (target.y + target.h / 2 - (top + bottom) / 2) * zoom,
      } });
      const opener = view.getByRole('button', { name: openName, exact: true });
      await expect(opener).toBeVisible();
      await opener.press('Enter');
      const dialog = view.getByRole('dialog', { name: dialogName, exact: true });
      await expect(dialog).toBeVisible();
      return { dialog, opener };
    }

    async function readVisitorCode() {
      const { dialog, opener } = await openVisitorObject(guest, code, 'Lire le code', 'Bloc de code');
      const field = dialog.getByRole('textbox', { name: 'Code', exact: true });
      await expect(field).toHaveValue(code.text);
      await expect(field).not.toBeEditable();
      await expect(dialog.getByRole('button', { name: 'Enregistrer le code', exact: true })).toHaveCount(0);
      return { dialog, opener };
    }

    async function readVisitorDocument(view) {
      const { dialog, opener } = await openVisitorObject(view, documentObject, 'Lire le document', 'Document');
      const article = dialog.getByRole('article', { name: sharedDocument.title, exact: true });
      await expect(article.getByRole('heading', { name: sharedDocument.blocks[0].text, exact: true })).toBeVisible();
      await expect(article.getByText(sharedDocument.blocks[1].text, { exact: true })).toBeVisible();
      await expect(article.locator('balise')).toHaveCount(0);
      const task = article.getByRole('checkbox', { name: sharedDocument.blocks[2].text, exact: true });
      await expect(task).toBeChecked();
      await expect(task).toBeDisabled();
      await expect(dialog.getByRole('textbox')).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'Enregistrer le document', exact: true })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'Exporter le document publié en PDF', exact: true })).toHaveCount(0);
      return { dialog, opener };
    }

    const openedCode = await readVisitorCode();
    await openedCode.dialog.getByRole('button', { name: 'Fermer le bloc de code', exact: true }).click();
    await expect(openedCode.opener).toBeFocused();
    const openedDocument = await readVisitorDocument(guest);
    await expect(openedDocument.dialog.getByRole('button', { name: 'Fermer le document', exact: true })).toBeFocused();
    await guest.keyboard.press('Enter');
    await expect(openedDocument.dialog).toHaveCount(0);
    await expect(openedDocument.opener).toBeFocused();

    const openedChart = await openVisitorObject(guest, chartObject, 'Lire le graphique', 'Graphique');
    const chartPreview = openedChart.dialog.getByRole('region', { name: 'Aperçu du graphique', exact: true });
    await expect(chartPreview.getByRole('img', { name: `Aperçu du graphique ${sharedChart.title}`, exact: true })).toBeVisible();
    const chartData = openedChart.dialog.getByRole('table', { name: 'Données du graphique', exact: true });
    await expect(chartData.getByRole('cell', { name: 'Avant <balise>', exact: true })).toBeVisible();
    await expect(chartData.getByRole('cell', { name: '-3,5', exact: true })).toBeVisible();
    await expect(chartData.getByRole('cell', { name: '7,125', exact: true })).toBeVisible();
    await expect(openedChart.dialog.getByRole('textbox')).toHaveCount(0);
    await expect(openedChart.dialog.getByRole('button', { name: 'Enregistrer le graphique', exact: true })).toHaveCount(0);
    await openedChart.dialog.getByRole('button', { name: 'Fermer le graphique', exact: true }).press('Enter');
    await expect(openedChart.dialog).toHaveCount(0);
    await expect(openedChart.opener).toBeFocused();

    const otherSite = await guestContext.newPage();
    try {
      await otherSite.goto(`https://localhost:${tls.address().port}${otherSitePath}`);
      const [rejected] = await Promise.all([
        otherSite.waitForResponse(response => response.url() === `${origin}${redeemPath}` && response.request().method() === 'POST'),
        otherSite.getByRole('button', { name: 'Ouvrir depuis un autre site', exact: true }).click(),
      ]);
      expect(rejected.status()).toBe(403);
      expect(await rejected.json()).toMatchObject({ code: 'invalid_origin' });
    } finally {
      await otherSite.close();
    }

    await guest.reload();
    await expect(canvas).toBeVisible();
    await expect(guest).toHaveURL(`${origin}/visiteur`);
    expect(redemptions).toBe(1);
    const codeAtRevocation = await readVisitorCode();
    const documentTab = await guestContext.newPage();
    await documentTab.goto('/visiteur');
    const documentAtRevocation = await readVisitorDocument(documentTab);
    await links.getByRole('combobox').selectOption({ label: 'Aucun accès' });
    await expect(links.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await guest.bringToFront();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 13_000 });
    await expect(canvas).toHaveCount(0);
    await expect(codeAtRevocation.dialog).toHaveCount(0);
    await documentTab.bringToFront();
    await expect(documentTab.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 13_000 });
    await expect(documentAtRevocation.dialog).toHaveCount(0);
    expect((await guest.request.get(publicBoard)).status()).toBe(401);
  } finally {
    await Promise.all([ownerContext?.close(), guestContext?.close()]);
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest reads a member grid over HTTPS without a writable session', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let ownerContext;
  let visitorContext;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path, { contribution: true });
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    ownerContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    visitorContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    const owner = await ownerContext.newPage();
    const visitor = await visitorContext.newPage();
    await registerByApi(owner, 'Lou Grille visiteur');
    const notes = [
      { id: randomUUID(), type: 'sticky', text: 'Plan A', x: 30, y: 50, w: 100, h: 64, fill: '#bde9e1' },
      { id: randomUUID(), type: 'sticky', text: 'Plan B', x: 45, y: 150, w: 100, h: 76, fill: '#f9de84' },
    ];
    const title = 'Tableau de visite en grille';
    const imported = await owner.request.post('/api/boards/import', { data: { name: title, objects: notes } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const memberPath = `/api/boards/${board.id}`;
    const snapshot = async () => {
      const response = await owner.request.get(memberPath);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const initial = await snapshot();
    const areaId = randomUUID();
    const area = { x: 300, y: 100, w: 320, text: 'Zone de visite', noteIds: notes.map(({ id }) => id) };
    const createGrid = {
      id: randomUUID(), draftScope: initial.draftScope, observedRevision: initial.revision,
      areas: [{ id: areaId, expected: null, next: area }],
      notes: notes.map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })),
    };
    const created = await owner.request.post(`${memberPath}/grid-areas`, {
      headers: { 'X-Canevif-Account': board.ownerId }, data: createGrid,
    });
    expect(created.status()).toBe(200);
    const { receipt } = await created.json();
    const view = { x: 400, y: 180, zoom: 1 };
    const startView = await owner.request.put(`${memberPath}/start-view`, {
      headers: { 'X-Canevif-Account': board.ownerId }, data: view,
    });
    expect(startView.status()).toBe(200);
    let ownerView;
    owner.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${memberPath}/live`) return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'view') ownerView = message.view;
      });
    });
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => ownerView).toMatchObject(view);
    await owner.locator('#share-board').click();
    const share = owner.getByRole('dialog', { name: /^Partager « /u });
    const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await links.getByRole('combobox').selectOption({ label: 'Peut voir' });
    const url = await visitorAddress(share).inputValue();
    await share.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(share).toHaveCount(0);

    const newText = 'Plan C';
    await visitor.addInitScript(labels => {
      window.visitorGridLabels = [];
      const context = CanvasRenderingContext2D.prototype;
      const { fillText, save, restore } = context;
      const textScopes = [];
      // Sticky labels paint all their lines within one saved drawing state.
      context.save = function (...args) {
        if (this.canvas.dataset?.testid === 'board-canvas') textScopes.push([]);
        return Reflect.apply(save, this, args);
      };
      context.fillText = function (text, ...args) {
        if (this.canvas.dataset?.testid === 'board-canvas') textScopes.at(-1)?.push(text);
        return Reflect.apply(fillText, this, [text, ...args]);
      };
      context.restore = function (...args) {
        if (this.canvas.dataset?.testid === 'board-canvas') {
          const label = textScopes.pop()?.join(' ');
          if (labels.includes(label) && !window.visitorGridLabels.includes(label)) window.visitorGridLabels.push(label);
        }
        return Reflect.apply(restore, this, args);
      };
    }, [...notes.map(({ text }) => text), newText]);
    const visitReads = new Set();
    visitor.on('response', async response => {
      const address = new URL(response.url());
      if (address.origin !== origin || address.pathname !== publicBoard || response.request().method() !== 'GET'
        || response.status() !== 200) return;
      const { revision } = await response.json().catch(() => ({}));
      if (Number.isSafeInteger(revision)) visitReads.add(revision);
    });
    await visitor.goto(url);
    const [redeemed] = await Promise.all([
      visitor.waitForResponse(response => new URL(response.url()).pathname === redeemPath && response.request().method() === 'POST'),
      visitor.getByRole('button', { name: 'Entrer en visiteur', exact: true }).click(),
    ]);
    expect(redeemed.status()).toBe(200);
    const { linkId } = await redeemed.json();
    await expect(visitor.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(visitor.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect.poll(() => visitor.evaluate(() => [...window.visitorGridLabels].sort())).toEqual(['Plan A', 'Plan B']);
    expect(await (await visitor.request.get('/api/auth/me')).json()).toEqual({ user: null });
    const published = await visitor.request.get(publicBoard);
    expect(published.status()).toBe(200);
    const projection = await published.json();
    const find = id => projection.objects.find(object => object.id === id);
    expect(projection.revision).toBe(receipt.lastRevision);
    expect(projection).not.toHaveProperty('contribution');
    expect(find(areaId)).toMatchObject({ type: 'frame', x: 300, y: 100, w: 320, h: 116 });
    expect(find(notes[0].id)).toMatchObject({ ...notes[0], x: 320, y: 120, frameParentId: areaId });
    expect(find(notes[1].id)).toMatchObject({ ...notes[1], x: 444, y: 120, frameParentId: areaId });
    await expect.poll(() => visitReads.has(receipt.lastRevision)).toBe(true);
    const activeDocument = await visitor.evaluate(() => performance.timeOrigin);

    const frameWrite = await visitor.request.post(`${memberPath}/grid-areas`, { data: {} });
    expect(frameWrite.status()).toBe(401);
    const noteWrite = await visitor.request.post('/api/visitors/notes', {
      headers: { Origin: origin, 'X-Canevif-Visit': linkId },
      data: { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: '', x: 0, y: 0, w: 200, h: 140 } },
    });
    expect(noteWrite.status()).toBe(403);
    expect(await noteWrite.json()).toMatchObject({ code: 'visitor_read_only' });
    expect((await snapshot()).revision).toBe(receipt.lastRevision);

    const canvas = owner.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const click = { x: box.x + box.width / 2 + area.x + 280 - view.x,
      y: box.y + box.height / 2 + area.y + 55 - view.y };
    expect(await canvas.evaluate((surface, point) => document.elementFromPoint(point.x, point.y) === surface, click)).toBe(true);
    await owner.mouse.dblclick(click.x, click.y);
    const editor = owner.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('');
    const newNotes = ({ objects }) => objects.filter(item => item.type === 'sticky' && !area.noteIds.includes(item.id));
    // The wider new note makes the grid wrap all three notes onto separate rows.
    const newNoteY = area.y + 20 + notes.reduce((offset, item) => offset + item.h + 24, 0);
    await expect.poll(async () => newNotes(await snapshot())).toMatchObject([
      { type: 'sticky', text: '', x: 320, y: newNoteY, frameParentId: areaId },
    ]);
    const blankBoard = await snapshot();
    const [blank] = newNotes(blankBoard);
    expect(blankBoard.revision).toBeGreaterThan(receipt.lastRevision);
    await editor.fill(newText);
    await expect(editor).toHaveValue(newText);
    await editor.press('Control+Enter');
    await expect(editor).toHaveCount(0);
    await expect.poll(async () => newNotes(await snapshot())).toEqual([{ ...blank, text: newText }]);
    const after = await snapshot();
    expect(after.revision).toBe(blankBoard.revision + 1);
    expect(after.objects.find(item => item.id === areaId)).toMatchObject({
      x: 300, y: 100, w: 320, h: newNoteY + blank.h + 20 - area.y, gridArea: { version: 1, noteIds: [...area.noteIds, blank.id] },
    });

    // Le texte arrive en direct, avec ou sans relecture du tableau selon ce que la grille a déplacé.
    await expect.poll(() => visitor.evaluate(() => [...window.visitorGridLabels].sort())).toEqual(['Plan A', 'Plan B', newText]);
    expect(await visitor.evaluate(() => performance.timeOrigin)).toBe(activeDocument);
    const updated = await visitor.request.get(publicBoard);
    expect(updated.status()).toBe(200);
    const currentProjection = await updated.json();
    expect(currentProjection.revision).toBe(after.revision);
    expect(currentProjection).not.toHaveProperty('contribution');
    expect(newNotes(currentProjection)).toMatchObject([
      { id: blank.id, type: 'sticky', text: newText, x: blank.x, y: blank.y, frameParentId: areaId },
    ]);
    expect(await (await visitor.request.get('/api/auth/me')).json()).toEqual({ user: null });
  } finally {
    await Promise.all([ownerContext?.close(), visitorContext?.close()]);
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest retries a full workshop link after a visitor frees a place', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  let legacyNegotiationPath;
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'GET' && request.url === legacyNegotiationPath) {
      delete request.headersDistinct['x-canevif-visitor-link-capacity'];
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    const page = async () => {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
      contexts.push(context);
      return context.newPage();
    };
    const owner = await page();
    const admitted = await page();
    const waiting = await page();
    const name = 'Grand atelier de recette';
    await registerByApi(owner, 'Lou Recette grand atelier');
    const boardId = await createBoardByApi(owner, name);
    const boardPage = `/?board=${boardId}`;
    const linkPath = `/api/boards/${boardId}/visitor-link`;
    const links = owner.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = links.getByRole('combobox');
    const sharing = owner.getByRole('dialog', { name: /^Partager « /u });
    const capacity = sharing.getByRole('combobox', { name: 'Capacité du lien', exact: true });
    // La capacité se choisit avant de créer le lien ; ensuite, ses réglages la rappellent.
    const current = sharing.getByText(/invités au plus/);
    const opening = target => target.getByRole('button', { name: 'Entrer en visiteur', exact: true });
    const board = target => target.getByRole('heading', { name, exact: true });
    async function share() {
      await owner.bringToFront();
      await owner.locator('#share-board').click();
      await expect(links).toBeVisible();
      await sharingView(sharing, 'advanced');
    }

    await owner.goto(boardPage);
    await share();
    await expect(capacity).toHaveValue('50');
    await capacity.selectOption('120');
    await sharingView(sharing, 'share');
    await access.selectOption({ label: 'Peut voir' });
    const link = visitorAddress(sharing);
    await expect(link).toHaveValue(/#visiteur=/u);
    await sharingView(sharing, 'advanced');
    const address = await link.inputValue();
    await expect(current).toHaveText('120 invités au plus. Un nouveau lien permet de le changer.');

    await owner.reload();
    await share();
    await expect(current).toHaveText('120 invités au plus. Un nouveau lien permet de le changer.');
    await admitted.goto(address);
    await admitted.bringToFront();
    const grant = admitted.waitForResponse(response => new URL(response.url()).pathname === redeemPath && response.ok());
    await opening(admitted).click();
    await expect(board(admitted)).toBeVisible();
    const { linkId, expiresAt } = await (await grant).json();
    const local = new DatabaseSync(database.path);
    try {
      local.exec('BEGIN IMMEDIATE');
      const insert = local.prepare('INSERT INTO board_visitor_sessions (token_hash, link_id, expires_at) VALUES (?, ?, ?)');
      for (let index = 0; index < 119; index++) {
        const synthetic = createHash('sha256').update(`${linkId}:workshop-fixture:${index}`).digest('hex');
        insert.run(synthetic, linkId, Date.parse(expiresAt));
      }
      local.exec('COMMIT');
    } finally { local.close(); }

    await waiting.goto(address);
    await waiting.bringToFront();
    await opening(waiting).click();
    await expect(waiting.getByRole('alert')).toHaveText('Ce lien est complet. Réessayez lorsqu’une place se libère.');
    expect((await waiting.context().cookies(origin)).some(cookie => cookie.name === guestCookie)).toBe(false);
    await expect(opening(waiting)).toBeEnabled();

    await admitted.bringToFront();
    const left = admitted.waitForResponse(response => new URL(response.url()).pathname === '/api/visitors/session'
      && response.request().method() === 'DELETE' && response.ok());
    await leaveVisit(admitted);
    await left;
    await waiting.bringToFront();
    await opening(waiting).click();
    await expect(board(waiting)).toBeVisible();
    expect(await (await waiting.request.get('/api/auth/me')).json()).toEqual({ user: null });

    await owner.bringToFront();
    await sharingView(sharing, 'share');
    await links.getByRole('combobox').selectOption({ label: 'Aucun accès' });
    await expect(links.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect(waiting.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 13_000 });

    legacyNegotiationPath = linkPath;
    await owner.reload();
    const legacyRead = owner.waitForResponse(response => new URL(response.url()).pathname === linkPath
      && response.request().method() === 'GET' && response.ok());
    await share();
    expect(await (await legacyRead).json()).not.toHaveProperty('largeWorkshopAvailable');
    await expect(sharing.getByRole('combobox', { name: 'Expiration du lien', exact: true })).toBeEnabled();
    await expect(capacity).toHaveCount(0);
    await sharingView(sharing, 'share');
    await expect(access).toBeEnabled();
    const legacyIssue = owner.waitForResponse(response => new URL(response.url()).pathname === linkPath
      && response.request().method() === 'POST');
    await access.selectOption({ label: 'Peut voir' });
    const response = await legacyIssue;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON()).not.toHaveProperty('maxSessions');
    await expect(link).toHaveValue(/#visiteur=/u);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test.describe('protected visitor link', () => {
  test('a visitor retries the masked passphrase on HTTPS and loses access after revocation', async ({ browser }) => {
    test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const [key, cert] = await Promise.all([
      readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem')),
    ]);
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
      app = makeVisitorApp(origin, database.path);
      tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
      ownerContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      guestContext = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      const [owner, guest] = await Promise.all([ownerContext.newPage(), guestContext.newPage()]);

      async function enterSecret(field, text) {
        await expect(field).toBeEditable();
        try { await field.fill(text); }
        catch { throw new Error('La saisie de la phrase de recette a échoué.'); }
      }

      const phrase = `Accès synthétique – vérification ${randomUUID()}`;
      await registerByApi(owner, 'Léa Responsable');
      const name = 'Atelier en lecture protégée';
      const boardId = await createBoardByApi(owner, name);
      await owner.goto(`/?board=${boardId}`);
      await expect(owner.locator('#connection-status')).toContainText('En direct');
      await owner.locator('#share-board').click();
      const share = owner.getByRole('dialog', { name: /^Partager « /u });
      const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
      await sharingView(share, 'advanced');
      await share.getByRole('checkbox', { name: 'Protéger par une phrase secrète', exact: true }).check();
      const ownerSecret = share.getByLabel('Phrase secrète', { exact: true });
      await expect(ownerSecret).toHaveAttribute('type', 'password');
      await enterSecret(ownerSecret, phrase);
      await sharingView(share, 'share');
      await links.getByRole('combobox').selectOption({ label: 'Peut voir' });
      const link = visitorAddress(share);
      await expect(link).toHaveValue(/#visiteur=/u);
      const destination = new URL(await link.inputValue());
      expect(destination.origin).toBe(origin);
      expect(destination.search).toBe('');
      expect(/^#visiteur=[\w-]{43}&tableau=[\da-f-]{36}$/u.test(destination.hash)).toBe(true);
      await expect(ownerSecret).toHaveCount(0);

      const open = guest.getByRole('button', { name: 'Entrer en visiteur', exact: true });
      const guestSecret = guest.getByLabel('Phrase secrète du lien', { exact: true });
      async function redeem(action) {
        const [response] = await Promise.all([
          guest.waitForResponse(response => new URL(response.url()).pathname === redeemPath && response.request().method() === 'POST'),
          action(),
        ]);
        return response;
      }
      async function expectChallenge(response) {
        expect(response.status()).toBe(401);
        expect((await response.json()).code).toBe('visitor_passphrase_required');
        expect((await guestContext.cookies(origin)).some(cookie => cookie.name === guestCookie)).toBe(false);
        await expect(guest).toHaveURL(`${origin}/visiteur`);
        await expect(guestSecret).toBeFocused();
      }

      await guest.goto(destination.href);
      await expect(open).toBeVisible();
      await expect(guest).toHaveURL(`${origin}/visiteur`);
      await expect(guestSecret).toHaveCount(0);
      await expectChallenge(await redeem(() => open.click()));
      await expect(guestSecret).toHaveAttribute('type', 'password');

      await enterSecret(guestSecret, `Valeur synthétique erronée ${randomUUID()}`);
      await expectChallenge(await redeem(() => guestSecret.press('Enter')));
      await expect(guest.getByRole('alert')).toHaveText('La phrase secrète est incorrecte. Réessayez.');
      await expect.poll(async () => (await guestSecret.inputValue()).length).toBe(0);

      await enterSecret(guestSecret, phrase);
      const redeemed = await redeem(() => guestSecret.press('Enter'));
      expect(redeemed.status()).toBe(200);
      await expectStrictVisitorCookie(redeemed);
      await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
      await expect(guestSecret).toHaveCount(0);
      const canvas = guest.getByTestId('board-canvas');
      await expect(canvas).toBeVisible();
      await expect(guest.getByRole('button', { name: 'Formes et connecteurs', exact: true })).toHaveCount(0);

      await links.getByRole('combobox').selectOption({ label: 'Aucun accès' });
      await expect(links.getByText('Lien retiré.', { exact: true })).toBeVisible();
      await guest.bringToFront();
      await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 13_000 });
      await expect(canvas).toHaveCount(0);
      expect((await guest.request.get(publicBoard)).status()).toBe(401);
    } finally {
      await Promise.all([ownerContext?.close(), guestContext?.close()]);
      tls.closeAllConnections();
      await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
      await database.close();
    }
  });
});

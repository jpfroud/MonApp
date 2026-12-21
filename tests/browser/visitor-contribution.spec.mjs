import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { makeVisitorApp } from './visitor-app.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showObjectProperties } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const visitorCookie = '__Host-monapp_visitor';
const publicBoard = '/api/visitors/board';
const notesPath = '/api/visitors/notes';
const redeemPath = '/api/visitors/redeem';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');

test.use({ trace: 'off', screenshot: 'off' });

async function observeGuest(page) {
  const events = [];
  await page.exposeFunction('captureCanevifVisitorContribution', event => { events.push(event); });
  await page.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        const url = new URL(this.url);
        if (url.pathname !== '/api/visitors/live') return;
        const connection = crypto.randomUUID();
        const record = value => { void window.captureCanevifVisitorContribution({ connection, ...value }); };
        this.addEventListener('open', () => record({ type: 'open', cleanUrl: !url.search && !url.hash && url.protocol === 'wss:' }));
        this.addEventListener('close', ({ code }) => record({ type: 'close', code }));
        this.addEventListener('message', ({ data }) => {
          if (typeof data !== 'string') return;
          const { type, revision, writable } = JSON.parse(data);
          if (['ready', 'board-changed', 'projection-delta', 'ended'].includes(type)) record({ type, revision, writable });
        });
      }
    };
    window.canevifVisitorContributionDraws = [];
    const context = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = context;
    context.clearRect = function (...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.canevifVisitorContributionDraws = [];
      return Reflect.apply(clearRect, this, args);
    };
    context.fillText = function (text, ...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.canevifVisitorContributionDraws.push(text);
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  });
  return events;
}

function expectPainted(page, text) {
  return expect.poll(() => page.evaluate(() => window.canevifVisitorContributionDraws.join('').replace(/\s/gu, '')))
    .toContain(text.replace(/\s/gu, ''));
}

function writeResponse(page, accepts) {
  return page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === notesPath && request.method() === 'POST' && accepts(request.postDataJSON());
  });
}

async function observeVisitorShapes(page) {
  await page.addInitScript(() => {
    const surface = context => context.canvas.dataset?.testid === 'board-canvas';
    const prototype = CanvasRenderingContext2D.prototype;
    const { clearRect, rect, ellipse } = prototype;
    window.canevifVisitorShapes = [];
    prototype.clearRect = function (...args) {
      if (surface(this)) window.canevifVisitorShapes = [];
      return Reflect.apply(clearRect, this, args);
    };
    prototype.rect = function (x, y, w, h) {
      if (surface(this)) window.canevifVisitorShapes.push({ x, y, w, h, type: 'rect' });
      return Reflect.apply(rect, this, [x, y, w, h]);
    };
    prototype.ellipse = function (x, y, rx, ry, ...args) {
      if (surface(this)) window.canevifVisitorShapes.push({ x: x - rx, y: y - ry, w: rx * 2, h: ry * 2, type: 'ellipse' });
      return Reflect.apply(ellipse, this, [x, y, rx, ry, ...args]);
    };
  });
  return () => page.evaluate(() => window.canevifVisitorShapes);
}

async function replaceThroughMember(page, boardId, object) {
  return page.evaluate(async ({ boardId, object }) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = 'wss:';
    const socket = new WebSocket(url);
    const remove = { id: crypto.randomUUID(), kind: 'delete', objectId: object.id };
    const insert = { id: crypto.randomUUID(), kind: 'create', object };
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Member replacement timed out')), 5000);
        const finish = (error, revision) => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(revision);
        };
        let draftScope;
        const send = op => socket.send(JSON.stringify({ type: 'op', draftScope, op }));
        socket.addEventListener('error', () => finish(new Error('Member connection interrupted')), { once: true });
        socket.addEventListener('message', ({ data }) => {
          const entry = JSON.parse(data);
          if (entry.type === 'snapshot') { draftScope = entry.draftScope; send(remove); return; }
          if (entry.type === 'error' && [remove.id, insert.id].includes(entry.opId)) {
            finish(new Error(`Member replacement refused: ${entry.code}`));
            return;
          }
          const operations = entry.type === 'ops' ? entry.operations : entry.type === 'op' ? [entry] : [];
          for (const { op, revision } of operations) {
            if (op.id === remove.id) send(insert);
            if (op.id === insert.id) finish(undefined, revision);
          }
        });
      });
    } finally { socket.close(); }
  }, { boardId, object });
}

test('a guest edits a live board over HTTPS without an account and immediately loses write access on revocation', async ({ browser }, testInfo) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  let app;
  let ownerContext;
  let guestContext;
  let dropNextNoteResponse = false;
  let lostReceipt;
  let holdNextResizeReceipt = false;
  let heldResize;
  const tls = createServer({ key, cert }, (request, response) => {
    if (dropNextNoteResponse && request.method === 'POST' && request.url === notesPath) {
      dropNextNoteResponse = false;
      response.end = function (body) {
        // The application has committed the note before producing its normal JSON response.
        lostReceipt = { status: response.statusCode, data: JSON.parse(String(body)) };
        const socket = response.socket;
        // Let the browser receive the start of the response, then close before the JSON is complete.
        response.write('{', () => socket.end());
        return response;
      };
    } else if (holdNextResizeReceipt && request.method === 'POST' && request.url === notesPath) {
      holdNextResizeReceipt = false;
      const end = response.end;
      response.end = function (...args) {
        heldResize = { status: response.statusCode, data: JSON.parse(String(args[0])), release: () => end.apply(response, args) };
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
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    ownerContext = await browser.newContext(options);
    guestContext = await browser.newContext(options);
    const [owner, guest] = await Promise.all([ownerContext.newPage(), guestContext.newPage()]);
    const events = await observeGuest(guest);

    await registerByApi(owner, 'Lou Recette collaboration');
    const boardName = 'Tableau de contribution';
    const boardId = await createBoardByApi(owner, boardName);
    const boardPath = `/api/boards/${boardId}`;
    expect((await owner.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const memberScene = async () => {
      const response = await owner.request.get(boardPath);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await memberScene();
    expect(before.objects).toEqual([]);
    await owner.goto(`/?board=${boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const share = owner.getByRole('dialog', { name: 'Partager le tableau', exact: true });
    const links = share.getByRole('region', { name: 'Lien visiteur sans compte', exact: true });
    await owner.locator('#share-board').click();
    const access = links.getByRole('combobox', { name: 'Droit du lien visiteur', exact: true });
    await expect(access).toHaveValue('read');
    await access.selectOption({ label: 'Peut contribuer' });
    await button(links, 'Créer un lien visiteur').click();
    const link = links.getByRole('textbox', { name: 'Lien de contribution', exact: true });
    await expect(link).toBeVisible();
    await expect(link).not.toBeEditable();
    const destination = new URL(await link.inputValue());
    expect(destination.origin).toBe(origin);
    expect(destination.pathname).toBe('/visiteur');
    expect(destination.search).toBe('');
    expect(/^#visiteur=[\w-]{43}&contribution=1$/u.test(destination.hash)).toBe(true);
    await owner.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    expect(await guestContext.cookies(origin)).toEqual([]);
    await guest.goto(destination.href);
    const open = button(guest, 'Ouvrir pour contribuer');
    await expect(open).toBeVisible();
    await expect(guest).toHaveURL(`${origin}/visiteur`);
    expect((await guest.request.get(publicBoard)).status()).toBe(401);
    const [redeemed] = await Promise.all([guest.waitForResponse(response => new URL(response.url()).pathname === redeemPath
      && response.request().method() === 'POST'), open.click()]);
    expect(redeemed.status()).toBe(200);
    const { linkId, role } = await redeemed.json();
    expect(role).toBe('contribute');
    const visit = { 'X-MonApp-Visit': linkId };
    const cookies = await guestContext.cookies(origin);
    const credential = cookies.find(cookie => cookie.name === visitorCookie);
    expect({ secure: credential?.secure, httpOnly: credential?.httpOnly, path: credential?.path })
      .toEqual({ secure: true, httpOnly: true, path: '/' });
    const issuedCookies = (await redeemed.headerValues('set-cookie')).filter(value => value.startsWith(`${visitorCookie}=`));
    expect(issuedCookies.length).toBe(1);
    const attributes = issuedCookies[0].split(';').slice(1).map(value => value.trim().toLowerCase());
    expect(attributes.filter(value => value.startsWith('samesite='))).toEqual(['samesite=strict']);
    expect(cookies.some(cookie => cookie.name === 'monapp_session' || cookie.name === '__Host-monapp_session')).toBe(false);
    expect(await (await guest.request.get('/api/auth/me')).json()).toEqual({ user: null });
    expect((await guest.request.get(boardPath)).status()).toBe(401);

    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    const historyAttempts = [];
    guest.on('request', request => {
      if (request.method() !== 'POST' || new URL(request.url()).pathname !== notesPath) return;
      const { kind } = request.postDataJSON();
      if (kind === 'undo' || kind === 'redo') historyAttempts.push(kind);
    });
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(guest.getByText('Contribution au tableau', { exact: true })).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();
    await expect(tools).toBeVisible();
    await expect.poll(() => events.find(event => event.type === 'ready')).toMatchObject({ revision: before.revision, writable: true });
    const first = events.find(event => event.type === 'ready').connection;
    expect(events.filter(event => event.type === 'open')).toEqual([{ connection: first, type: 'open', cleanUrl: true }]);
    await button(tools, 'Sélection').click();

    const guestCanvas = canvas(guest);
    const field = guest.getByTestId('canvas-text-editor');
    const bounds = await guestCanvas.boundingBox();
    expect(bounds).toBeTruthy();
    const createdResponse = writeResponse(guest, command => command.kind === 'create');
    const guestText = 'Note rédigée sans compte';
    const savedResponse = writeResponse(guest, command => command.kind === 'update' && typeof command.patch?.text === 'string');
    await guestCanvas.dblclick({ position: { x: bounds.width / 2 - 180, y: bounds.height / 2 - 90 } });
    await expect(field).toBeFocused();
    await field.fill(guestText);
    await field.press('Control+Enter');
    const [created, saved] = await Promise.all([createdResponse, savedResponse]);
    expect(created.status()).toBe(200);
    expect(saved.status()).toBe(200);
    const { objectId, createdRevision, revision: firstRevision } = await created.json();
    const { revision: savedRevision } = await saved.json();
    expect(firstRevision).toBe(before.revision + 1);
    expect(savedRevision).toBe(firstRevision + 1);
    await expect(field).toHaveCount(0);
    const outline = owner.locator('.outline-list');
    const newNote = outline.getByRole('button', { name: `${guestText} Note`, exact: true });
    await expect(newNote).toBeVisible();
    const initial = (await memberScene()).objects[0];
    expect(initial).toMatchObject({ id: objectId, type: 'sticky', text: guestText });

    const start = { x: bounds.x + bounds.width / 2 + initial.x + initial.w / 2, y: bounds.y + bounds.height / 2 + initial.y + initial.h / 2 };
    const delta = { x: 122, y: 86 };
    const movedResponse = writeResponse(guest, command => command.objectId === objectId && typeof command.patch?.x === 'number');
    await guest.mouse.move(start.x, start.y);
    await guest.mouse.down();
    await guest.mouse.move(start.x + delta.x, start.y + delta.y, { steps: 6 });
    await guest.mouse.up();
    const moved = await movedResponse;
    expect(moved.status()).toBe(200);
    const { operationId: moveId, revision: movedRevision } = await moved.json();
    expect(movedRevision).toBe(savedRevision + 1);
    const relocated = { ...initial, x: initial.x + delta.x, y: initial.y + delta.y };
    expect((await memberScene()).objects[0]).toMatchObject(relocated);
    await newNote.click();
    const properties = owner.getByRole('complementary', { name: 'Propriétés', exact: true });
    async function expectMemberPosition({ x, y }) {
      await showObjectProperties(owner, 'Disposition et position');
      await expect(properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toHaveValue(String(x));
      await expect(properties.getByRole('spinbutton', { name: 'Position verticale', exact: true })).toHaveValue(String(y));
    }
    await expectMemberPosition(relocated);

    const undo = button(tools, 'Annuler');
    const redo = button(tools, 'Rétablir');
    await guest.bringToFront();
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    const undoResponse = writeResponse(guest, command => command.kind === 'undo');
    await guestCanvas.press('Control+z');
    const undone = await undoResponse;
    expect(undone.status()).toBe(200);
    const undoCommand = undone.request().postDataJSON();
    expect(undoCommand).toMatchObject({ kind: 'undo', targetOperationId: moveId });
    const undoneRevision = movedRevision + 1;
    expect(await undone.json()).toEqual({ operationId: undoCommand.id, objectId, createdRevision, revision: undoneRevision, duplicate: false });
    await expectMemberPosition(initial);
    await expect.poll(memberScene).toEqual({ revision: undoneRevision, objects: [initial] });

    await expect(redo).toBeEnabled();
    const redoResponse = writeResponse(guest, command => command.kind === 'redo');
    await redo.click();
    const redone = await redoResponse;
    expect(redone.status()).toBe(200);
    const redoCommand = redone.request().postDataJSON();
    expect(redoCommand).toMatchObject({ kind: 'redo', targetOperationId: moveId });
    expect(redoCommand.id).not.toBe(undoCommand.id);
    const redoneRevision = undoneRevision + 1;
    expect(await redone.json()).toEqual({ operationId: redoCommand.id, objectId, createdRevision, revision: redoneRevision, duplicate: false });
    await expectMemberPosition(relocated);
    await expect.poll(memberScene).toEqual({ revision: redoneRevision, objects: [relocated] });
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();

    const views = owner.getByRole('group', { name: 'Vues du tableau', exact: true });
    await button(views, 'Autres vues').click();
    await owner.getByRole('menuitem', { name: 'Historique', exact: true }).click();
    const history = owner.getByRole('complementary', { name: 'Historique', exact: true });
    const undoneEntry = history.getByRole('listitem').filter({ hasText: 'Contribution annulée' });
    const redoneEntry = history.getByRole('listitem').filter({ hasText: 'Contribution rétablie' });
    await expect(undoneEntry.getByText(`#${undoneRevision}`, { exact: true })).toBeVisible();
    await expect(redoneEntry.getByText(`#${redoneRevision}`, { exact: true })).toBeVisible();
    const [visitorName] = (await undoneEntry.locator('small').innerText()).split(' · ');
    expect(visitorName).toMatch(/^Visiteur \S+$/u);
    await expect(redoneEntry.locator('small')).toContainText(`${visitorName} · `);
    await button(views, 'Propriétés').click();
    await expectMemberPosition(relocated);

    await guest.bringToFront();
    await guestCanvas.click({ position: { x: bounds.width / 2 + relocated.x + relocated.w / 2,
      y: bounds.height / 2 + relocated.y + relocated.h / 2 } });
    await button(guest, 'Couleur du post-it').press('Enter');
    const palette = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    const mintButton = button(palette, 'Appliquer la couleur Menthe');
    await expect(mintButton).toBeEnabled();
    const mint = '#bde9e1';
    const initialFill = relocated.fill ?? relocated.color ?? '#fff1a5';
    function noteFill() {
      return guestCanvas.evaluate((element, object) => {
        const { width, height } = element.getBoundingClientRect();
        // The known start view is 1× at the origin. Read inside the rounded corner, away from the label and selection outline.
        const x = Math.floor((width / 2 + object.x + 14) * element.width / width);
        const y = Math.floor((height / 2 + object.y + 14) * element.height / height);
        const [r, g, b, a] = element.getContext('2d').getImageData(x, y, 1, 1).data;
        return a === 255 ? '#' + [r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('') : null;
      }, relocated);
    }
    await expect.poll(noteFill).toBe(initialFill);
    const colorResponse = writeResponse(guest, command => command.kind === 'update' && command.patch?.color === mint);
    await mintButton.press('Enter');
    const colored = await colorResponse;
    expect(colored.status()).toBe(200);
    const colorCommand = colored.request().postDataJSON();
    expect(colorCommand).toMatchObject({ objectId, expectedCreatedRevision: createdRevision,
      expected: { color: relocated.color ?? null, fill: null }, patch: { color: mint } });
    const coloredRevision = redoneRevision + 1;
    expect(await colored.json()).toEqual({ operationId: colorCommand.id, objectId, createdRevision, revision: coloredRevision, duplicate: false });
    const coloredNote = { ...relocated, color: mint };
    await expect.poll(memberScene).toEqual({ revision: coloredRevision, objects: [coloredNote] });
    await expect.poll(noteFill).toBe(mint);

    async function colorHistory(kind, shortcut, revision, object, fill) {
      await expect(kind === 'undo' ? undo : redo).toBeEnabled();
      const saved = writeResponse(guest, command => command.kind === kind && command.targetOperationId === colorCommand.id);
      await guestCanvas.press(shortcut);
      const response = await saved;
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ operationId: response.request().postDataJSON().id,
        objectId, createdRevision, revision, duplicate: false });
      await expect.poll(memberScene).toEqual({ revision, objects: [object] });
      await expect.poll(noteFill).toBe(fill);
    }
    await colorHistory('undo', 'Control+z', coloredRevision + 1, relocated, initialFill);
    const colorRedoneRevision = coloredRevision + 2;
    await colorHistory('redo', 'Control+Shift+z', colorRedoneRevision, coloredNote, mint);
    if (process.env.CANEVIF_VISITOR_CAPTURE === '1' && testInfo.project.name === 'chromium') {
      await button(guest, 'Couleur du post-it').press('Enter');
      await expect(mintButton).toHaveAttribute('aria-pressed', 'true');
      await guest.screenshot({ path: testInfo.outputPath('palette-visiteur.png') });
    }

    const memberText = 'Note actualisée par le membre';
    const ownerField = properties.getByRole('textbox', { name: 'Texte', exact: true });
    await ownerField.fill(memberText);
    await ownerField.press('Tab');
    const confirmed = { revision: colorRedoneRevision + 1, objects: [{ ...coloredNote, text: memberText }] };
    await expect.poll(memberScene).toEqual(confirmed);
    await expect.poll(() => events.some(event => event.connection === first && event.revision === confirmed.revision
      && (event.type === 'projection-delta' || event.type === 'board-changed' && event.writable))).toBe(true);
    await guest.bringToFront();
    await expectPainted(guest, memberText);
    expect(events.filter(event => event.type === 'open')).toHaveLength(1);

    async function guestScene() {
      const response = await guest.request.get(publicBoard, { headers: visit });
      expect(response.status()).toBe(200);
      const { board, revision, objects } = await response.json();
      expect(board.id).toBe(boardId);
      return { revision, objects };
    }
    expect(await guestScene()).toEqual(confirmed);

    const guestPoint = {
      x: bounds.width / 2 + relocated.x + relocated.w / 2,
      y: bounds.height / 2 + relocated.y + relocated.h / 2,
    };
    const interruptedText = 'Guest edit with a lost receipt';
    const attempts = [];
    guest.on('request', request => {
      if (request.method() !== 'POST' || new URL(request.url()).pathname !== notesPath) return;
      const command = request.postDataJSON();
      if (command.patch?.text === interruptedText) attempts.push(command);
    });
    await guestCanvas.dblclick({ position: guestPoint });
    await expect(field).toHaveValue(memberText);
    await field.press('End');
    await field.press('x');
    await expect(field).toHaveValue(`${memberText}x`);
    await field.press('Control+z');
    await expect(field).toHaveValue(memberText);
    expect(historyAttempts).toEqual(['undo', 'redo', 'undo', 'redo']);
    expect(await memberScene()).toEqual(confirmed);
    await field.fill(interruptedText);
    dropNextNoteResponse = true;
    await field.press('Control+Enter');
    await expect.poll(() => lostReceipt).toMatchObject({ status: 200, data: { objectId, revision: confirmed.revision + 1, duplicate: false } });
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeEnabled({ timeout: 12_000 });
    await expect(ownerField).toHaveValue(interruptedText);

    const newerText = 'Texte membre après le reçu perdu';
    await ownerField.fill(newerText);
    await ownerField.press('Tab');
    const latest = { revision: confirmed.revision + 2, objects: [{ ...coloredNote, text: newerText }] };
    await expect.poll(memberScene).toEqual(latest);
    await expect.poll(() => events.some(event => event.connection === first && event.revision === latest.revision
      && ['projection-delta', 'board-changed'].includes(event.type))).toBe(true);
    await guest.bringToFront();
    await expectPainted(guest, newerText);
    await expect(retry).toBeEnabled();
    expect(attempts).toHaveLength(1);
    const duplicateResponse = writeResponse(guest, command => command.patch?.text === interruptedText);
    await retry.click();
    const duplicate = await duplicateResponse;
    expect(duplicate.status()).toBe(200);
    expect(await duplicate.json()).toEqual({ ...lostReceipt.data, duplicate: true });
    expect(attempts).toEqual([attempts[0], attempts[0]]);
    expect(await memberScene()).toEqual(latest);
    await expectPainted(guest, newerText);
    if (process.env.CANEVIF_VISITOR_CAPTURE === '1' && testInfo.project.name === 'chromium') {
      await guest.screenshot({ path: testInfo.outputPath('contribution-visiteur.png') });
    }

    // Keep the guest editor focused while a second real member socket replaces its target.
    await guestCanvas.dblclick({ position: guestPoint });
    await expect(field).toHaveValue(newerText);
    const staleDraft = 'Draft from the previous note';
    await field.fill(staleDraft);
    const editorLeft = await field.evaluate(input => parseFloat(input.style.left));
    const replacement = { ...latest.objects[0], x: relocated.x + 52 };
    // A refresh triggered by the deletion can already return the replacement's revision.
    const [visitorSnapshot, replacementRevision] = await Promise.all([
      guest.waitForResponse(async response => {
        if (new URL(response.url()).pathname !== publicBoard || response.request().method() !== 'GET'
          || response.status() !== 200) return false;
        const snapshot = await response.json();
        return snapshot.revision === latest.revision + 2;
      }),
      replaceThroughMember(owner, boardId, replacement),
    ]);
    const finalScene = { revision: replacementRevision, objects: [replacement] };
    const snapshot = await visitorSnapshot.json();
    expect(snapshot).toMatchObject(finalScene);
    expect(snapshot.contribution.notes).toContainEqual(expect.objectContaining({ id: objectId, createdRevision: replacementRevision }));
    await expect.poll(memberScene).toEqual(finalScene);
    await expect(field).toHaveValue(staleDraft);
    // The existing editor follows the confirmed geometry, so the client has already seen the replacement.
    await expect.poll(() => field.evaluate(input => parseFloat(input.style.left))).toBeCloseTo(editorLeft + 52, 0);
    expect(events.filter(event => event.type === 'open' || event.type === 'close'))
      .toEqual([expect.objectContaining({ type: 'open', connection: first })]);
    const staleResponse = writeResponse(guest, command => command.patch?.text === staleDraft);
    await field.press('Control+Enter');
    const rejected = await staleResponse;
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toMatchObject({ code: 'object_replaced' });
    expect(rejected.request().postDataJSON()).toMatchObject({ objectId, expectedCreatedRevision: createdRevision });
    await expect(guest.getByRole('textbox', { name: 'Texte non enregistré', exact: true })).toHaveValue(staleDraft);
    await button(guest, 'Fermer le brouillon').click();
    await expectPainted(guest, newerText);
    expect(await memberScene()).toEqual(finalScene);

    await guest.reload();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();
    await expect.poll(() => events.find(event => event.connection !== first && event.type === 'ready'))
      .toMatchObject({ revision: finalScene.revision, writable: true });
    const active = events.find(event => event.connection !== first && event.type === 'ready').connection;
    await expectPainted(guest, newerText);
    expect(await guestScene()).toEqual(finalScene);

    await guest.bringToFront();
    await button(tools, 'Sélection').click();
    const resizeBounds = await guestCanvas.boundingBox();
    expect(resizeBounds).toBeTruthy();
    const local = (x, y) => ({ x: resizeBounds.width / 2 + x, y: resizeBounds.height / 2 + y });
    const geometry = ({ x, y, w, h }) => ({ x, y, w, h });
    const pointInside = shape => local(shape.x + shape.w / 2, shape.y + shape.h / 2);
    const resizeHandle = async (position, delta, cursor) => {
      await guestCanvas.hover({ position });
      await expect(guestCanvas).toHaveCSS('cursor', cursor);
      await guest.mouse.down();
      await guest.mouse.move(resizeBounds.x + position.x + delta.x, resizeBounds.y + position.y + delta.y, { steps: 4 });
      await expect(guestCanvas).toHaveCSS('cursor', cursor);
      await guest.mouse.up();
    };
    const resizeResponse = () => writeResponse(guest, command => command.objectId === replacement.id && typeof command.patch?.w === 'number');
    async function addSizedSticky(position, text) {
      const created = writeResponse(guest, command => command.kind === 'create');
      const saved = writeResponse(guest, command => command.kind === 'update' && command.patch?.text === text);
      await guestCanvas.dblclick({ position });
      await expect(field).toBeFocused();
      await field.fill(text);
      await field.press('Control+Enter');
      return { created, saved };
    }
    await guestCanvas.click({ position: pointInside(replacement) });
    const east = local(replacement.x + replacement.w + 5, replacement.y + replacement.h / 2);
    const wide = { ...replacement, w: replacement.w + 44 };
    const wideRevision = replacementRevision + 1;
    const widenedResponse = resizeResponse();
    holdNextResizeReceipt = true;
    let provisional;
    try {
      await resizeHandle(east, { x: 44, y: 12 }, 'ew-resize');
      await expect.poll(() => heldResize?.data).toMatchObject({ objectId, revision: wideRevision, duplicate: false });
      expect(heldResize.status).toBe(200);
      await expect.poll(memberScene).toEqual({ revision: wideRevision, objects: [wide] });
      provisional = await addSizedSticky({ x: 105, y: 130 }, 'Taille avant reçu');
    } finally { heldResize?.release(); }
    const widened = await widenedResponse;
    expect(widened.status()).toBe(200);
    expect(widened.request().postDataJSON()).toMatchObject({ objectId, expectedCreatedRevision: replacementRevision,
      expected: geometry(replacement), patch: geometry(wide) });
    const [provisionalCreate, provisionalSave] = await Promise.all([provisional.created, provisional.saved]);
    expect(provisionalCreate.status()).toBe(200);
    expect(provisionalSave.status()).toBe(200);
    const { object: provisionalObject } = provisionalCreate.request().postDataJSON();
    expect(provisionalObject).toMatchObject({ w: replacement.w, h: replacement.h });
    expect((await provisionalCreate.json()).revision).toBe(wideRevision + 1);
    expect((await provisionalSave.json()).revision).toBe(wideRevision + 2);
    await expect(field).toHaveCount(0);

    await guestCanvas.click({ position: pointInside(wide) });
    const northWest = local(wide.x - 5, wide.y - 5);
    const enlarged = { ...wide, x: wide.x - 36, y: wide.y - 26, w: wide.w + 36, h: wide.h + 26 };
    const enlargedResponse = resizeResponse();
    await resizeHandle(northWest, { x: -36, y: -26 }, 'nwse-resize');
    const resized = await enlargedResponse;
    expect(resized.status()).toBe(200);
    expect(resized.request().postDataJSON()).toMatchObject({ objectId, expectedCreatedRevision: replacementRevision,
      expected: geometry(wide), patch: geometry(enlarged) });
    const resizeRevision = wideRevision + 3;
    expect((await resized.json()).revision).toBe(resizeRevision);
    const firstNewNote = { ...provisionalObject, text: 'Taille avant reçu' };
    await expect.poll(memberScene).toEqual({ revision: resizeRevision, objects: [enlarged, firstNewNote] });
    await expect(undo).toBeEnabled();
    const nextNote = await addSizedSticky({ x: 105, y: 420 }, 'Taille de la visite');
    const [nextCreate, nextSaved] = await Promise.all([nextNote.created, nextNote.saved]);
    expect(nextCreate.status()).toBe(200);
    expect(nextSaved.status()).toBe(200);
    const { object: nextObject } = nextCreate.request().postDataJSON();
    expect(nextObject).toMatchObject({ w: enlarged.w, h: enlarged.h });
    const { revision: nextCreatedRevision } = await nextCreate.json();
    expect(nextCreatedRevision).toBe(resizeRevision + 1);
    expect((await nextSaved.json()).revision).toBe(resizeRevision + 2);
    const rememberedNote = { ...nextObject, text: 'Taille de la visite' };
    const beforeKeyboard = { revision: resizeRevision + 2, objects: [enlarged, firstNewNote, rememberedNote] };
    await expect.poll(memberScene).toEqual(beforeKeyboard);
    await expect.poll(guestScene).toEqual(beforeKeyboard);

    await expect(field).toHaveCount(0);
    await guestCanvas.click({ position: pointInside(rememberedNote) });
    const sizeButton = button(guest, 'Taille du post-it');
    await expect(sizeButton).toBeEnabled();
    const toolbarBeforePan = await sizeButton.boundingBox();
    const panBy = resizeBounds.height - 74 - local(rememberedNote.x, rememberedNote.y).y;
    await guestCanvas.focus();
    await guestCanvas.hover({ position: { x: resizeBounds.width - 125, y: 105 } });
    await guest.keyboard.down('Space');
    await guest.mouse.down();
    await guest.mouse.move(resizeBounds.x + resizeBounds.width - 125, resizeBounds.y + 105 + panBy, { steps: 4 });
    await guest.mouse.up();
    await guest.keyboard.up('Space');
    await expect.poll(async () => (await sizeButton.boundingBox())?.y).toBeGreaterThan(toolbarBeforePan.y + 80);
    await sizeButton.press('Enter');
    const dimensions = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    const width = dimensions.getByRole('spinbutton', { name: 'Largeur', exact: true });
    const height = dimensions.getByRole('spinbutton', { name: 'Hauteur', exact: true });
    const navigation = guest.getByRole('toolbar', { name: 'Navigation du tableau', exact: true });
    const bottomLimit = (await navigation.boundingBox()).y;
    await expect.poll(async () => {
      const box = await dimensions.boundingBox();
      return box ? box.y + box.height : Infinity;
    }).toBeLessThanOrEqual(bottomLimit - 2);
    await expect(width).toBeFocused();
    await expect(width).toHaveValue(String(rememberedNote.w));
    await expect(height).toHaveValue(String(rememberedNote.h));
    const keyboardNote = { ...rememberedNote, w: rememberedNote.w + 32 };
    await width.press('ControlOrMeta+a');
    await width.pressSequentially(String(keyboardNote.w));
    await expect(width).toHaveValue(String(keyboardNote.w));
    await expect(height).toHaveValue(String(rememberedNote.h));
    if (process.env.CANEVIF_VISITOR_CAPTURE === '1' && testInfo.project.name === 'chromium') {
      await guest.screenshot({ path: testInfo.outputPath('taille-visiteur.png') });
    }
    const keyboardResizeResponse = writeResponse(guest, command => command.objectId === rememberedNote.id && typeof command.patch?.w === 'number');
    await width.press('Enter');
    const keyboardResized = await keyboardResizeResponse;
    expect(keyboardResized.status()).toBe(200);
    const keyboardCommand = keyboardResized.request().postDataJSON();
    expect(keyboardCommand).toEqual({ id: keyboardCommand.id, kind: 'update', objectId: rememberedNote.id,
      expectedCreatedRevision: nextCreatedRevision, expected: geometry(rememberedNote), patch: geometry(keyboardNote) });
    const keyboardRevision = beforeKeyboard.revision + 1;
    expect(await keyboardResized.json()).toEqual({ operationId: keyboardCommand.id, objectId: rememberedNote.id,
      createdRevision: nextCreatedRevision, revision: keyboardRevision, duplicate: false });
    await expect(dimensions).toHaveCount(0);
    await expect(sizeButton).toBeFocused();
    const finishedScene = { revision: keyboardRevision, objects: [enlarged, firstNewNote, keyboardNote] };
    await expect.poll(memberScene).toEqual(finishedScene);
    await expect.poll(guestScene).toEqual(finishedScene);

    await owner.locator('#share-board').click();
    await button(links, 'Retirer le lien visiteur').click();
    await expect(links.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect.poll(() => events.some(event => event.connection === active && event.type === 'ended')).toBe(true);
    await expect.poll(() => events.some(event => event.connection === active && event.type === 'close')).toBe(true);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await expect(guestCanvas).toHaveCount(0);

    const refused = await guest.request.post(notesPath, { headers: { ...visit, Origin: origin,
      Cookie: `${visitorCookie}=${credential.value}` }, data: { id: randomUUID(), kind: 'update', objectId,
      expectedCreatedRevision: replacementRevision, expected: { text: newerText }, patch: { text: 'Tentative après retrait' } } });
    expect(refused.status()).toBe(401);
    expect((await guest.request.get(publicBoard, { headers: visit })).status()).toBe(401);
    expect(await memberScene()).toEqual(finishedScene);
    expect(historyAttempts).toEqual(['undo', 'redo', 'undo', 'redo']);
  } finally {
    await Promise.all([ownerContext?.close(), guestContext?.close()]);
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

async function observeNoteTypography(page, label, allowWrap = false) {
  await page.addInitScript(({ target, allowWrap }) => {
    window.canevifNoteTypography = null;
    const context = CanvasRenderingContext2D.prototype;
    const { fillText } = context;
    // The canvas also clears regions that do not contain this label.
    context.fillText = function (text, ...args) {
      const matchesLabel = text === target || (allowWrap && text.length >= 3 && target.startsWith(text));
      if (this.canvas.dataset?.testid === 'board-canvas' && matchesLabel) {
        const font = this.font;
        window.canevifNoteTypography = { x: args[0], font, size: Number(font.match(/([\d.]+)px/u)?.[1]),
          bold: /\b(?:700|bold)\b/u.test(font), italic: /\bitalic\b/u.test(font), color: this.fillStyle };
      }
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  }, { target: label, allowWrap });
  return () => page.evaluate(() => window.canevifNoteTypography);
}

test('a guest confirms and undoes sticky typography without editing the rich label', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  let holdNextNote = false;
  let forwardNote;
  const tls = createServer({ key, cert }, (request, response) => {
    if (holdNextNote && request.method === 'POST' && request.url === notesPath) {
      holdNextNote = false;
      forwardNote = () => app.server.emit('request', request, response);
      return;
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
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(owner, 'Lou Recette style visiteur');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const boardName = 'Réglages de texte partagés';
    const destination = 'https://private.example.test/visitor-style-canonical-destination';
    const note = { id: randomUUID(), type: 'sticky', text: 'Agenda', x: -210, y: -120, w: 360, h: 220, color: '#bde9e1' };
    const neighbor = { id: randomUUID(), type: 'sticky', text: 'Témoin intact', x: 190, y: -110, w: 200, h: 160 };
    const format = { version: 1, label: { basis: note.text,
      runs: [{ start: 0, end: note.text.length, family: 'serif', link: destination }] } };
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: {
      format: 'canevif-board', version: 2, name: boardName, scene: { objects: [note, neighbor], textFormats: [{ objectId: note.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const guestPaint = await observeNoteTypography(guest, note.text, true);
    const memberPaint = await observeNoteTypography(owner, note.text);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const linkResponse = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
    expect(linkResponse.status()).toBe(201);
    const { token, link } = await linkResponse.json();
    await guest.goto(`/visiteur#visiteur=${token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();

    const guestCanvas = canvas(guest);
    await expect.poll(guestPaint).toMatchObject({ size: expect.any(Number) });
    const bounds = await guestCanvas.boundingBox();
    expect(bounds).toBeTruthy();
    await guestCanvas.click({ position: { x: bounds.width / 2 + note.x + note.w / 2, y: bounds.height / 2 + note.y + note.h / 2 } });
    const formatButton = button(guest, 'Format du texte du post-it');
    await expect(formatButton, 'Le visiteur peut ouvrir le réglage de texte de son post-it accessible.').toBeEnabled();
    await formatButton.press('Enter');
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    const mode = panel.getByRole('combobox', { name: 'Mode de taille du texte', exact: true });
    const size = panel.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
    await expect(mode).toHaveValue('auto');
    await expect(size).toHaveCount(0);
    await guest.evaluate(() => document.fonts.ready.then(() => undefined));
    const automatic = await guestPaint();
    expect(automatic?.size).toBeGreaterThan(8);

    async function memberScene() {
      const response = await owner.request.get(path, { headers: account });
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    async function visitorScene() {
      const response = await guest.request.get(publicBoard, { headers: { 'X-MonApp-Visit': link.id } });
      expect(response.status()).toBe(200);
      const body = await response.text();
      expect(body.includes(destination)).toBe(false);
      return JSON.parse(body);
    }
    const initial = await visitorScene();
    expect(initial.contribution.noteTextStyle).toBe(true);
    expect(initial.contribution.notes.find(item => item.id === note.id)).toMatchObject({ textEditable: false });
    const { createdRevision } = initial.contribution.notes.find(item => item.id === note.id);
    let revision = initial.revision;
    let confirmed = note;

    const waitStyle = key => writeResponse(guest, command => command.objectId === note.id && Object.hasOwn(command.patch ?? {}, key));
    async function assertStyle(response, key, from, to) {
      const command = response.request().postDataJSON();
      expect(command).toEqual({ id: command.id, kind: 'update', objectId: note.id, expectedCreatedRevision: createdRevision,
        expected: { [key]: from }, patch: { [key]: to } });
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ operationId: command.id, objectId: note.id, createdRevision, revision: ++revision, duplicate: false });
      confirmed = { ...confirmed, [key]: to };
      if (to === null) delete confirmed[key];
      await expect.poll(memberScene).toEqual({ revision, objects: [confirmed, neighbor] });
      return command.id;
    }

    const initializing = waitStyle('fontSize');
    await mode.selectOption('manual');
    const initialized = await initializing;
    const initialManual = initialized.request().postDataJSON().patch.fontSize;
    expect(initialManual).toBe(automatic.size);
    await assertStyle(initialized, 'fontSize', null, initialManual);
    await expect(size).toHaveValue(String(initialManual));
    await expect.poll(guestPaint).toMatchObject({ size: initialManual });
    const newSize = initialManual === 19 ? 24 : 19;
    await size.fill(String(newSize));
    expect(await memberScene()).toEqual({ revision, objects: [confirmed, neighbor] });

    const resizing = waitStyle('fontSize');
    holdNextNote = true;
    try {
      await size.press('Enter');
      await expect.poll(() => typeof forwardNote).toBe('function');
      await expect.poll(guestPaint).toMatchObject({ size: newSize });
      expect(await memberScene()).toEqual({ revision, objects: [confirmed, neighbor] });
      await owner.locator('.outline-list').getByRole('button', { name: 'Agenda Note', exact: true }).click();
      const memberProperties = await showObjectProperties(owner, 'Disposition et position');
      const x = memberProperties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
      await x.fill(String(note.x + 23));
      await x.press('Tab');
      confirmed = { ...confirmed, x: note.x + 23 };
      await expect.poll(memberScene).toEqual({ revision: ++revision, objects: [confirmed, neighbor] });
    } finally { forwardNote?.(); }
    const manualId = await assertStyle(await resizing, 'fontSize', initialManual, newSize);
    await owner.bringToFront();
    await expect.poll(memberPaint).toMatchObject({ size: newSize });

    await guest.bringToFront();
    const undo = button(guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true }), 'Annuler');
    await expect(undo).toBeEnabled();
    const undoResponse = writeResponse(guest, command => command.kind === 'undo' && command.targetOperationId === manualId);
    await undo.click();
    const undone = await undoResponse;
    expect(undone.status()).toBe(200);
    expect(await undone.json()).toMatchObject({ objectId: note.id, createdRevision, revision: ++revision, duplicate: false });
    confirmed = { ...confirmed, fontSize: initialManual };
    await expect.poll(memberScene).toEqual({ revision, objects: [confirmed, neighbor] });
    await expect.poll(guestPaint).toMatchObject({ size: initialManual });
    await expect(formatButton).toBeEnabled();
    if (!await panel.isVisible()) await formatButton.press('Enter');

    async function apply(key, from, to, action) {
      const waiting = waitStyle(key);
      await action();
      await assertStyle(await waiting, key, from, to);
    }
    await size.fill(String(newSize));
    await apply('fontSize', initialManual, newSize, () => size.press('Enter'));
    await expect.poll(guestPaint).toMatchObject({ size: newSize });
    const center = await guestPaint();
    await apply('textAlign', null, 'left', () => panel.getByRole('combobox', { name: 'Alignement', exact: true }).selectOption('left'));
    await expect.poll(async () => (await guestPaint())?.x).toBeLessThan(center.x);
    const bold = button(panel, 'Gras');
    await apply('fontWeight', null, 'bold', () => bold.press('Enter'));
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    const italic = button(panel, 'Italique');
    await apply('fontStyle', null, 'italic', () => italic.press('Enter'));
    await expect(italic).toHaveAttribute('aria-pressed', 'true');
    const ink = '#125689';
    const colorButton = button(panel, 'Couleur du texte');
    await expect(colorButton).toHaveAccessibleDescription('Couleur actuelle #29263d.');
    await colorButton.press('Enter');
    const textPalette = panel.getByRole('group', { name: 'Palette de couleur du texte', exact: true });
    await button(textPalette, 'Couleur personnalisée').press('Enter');
    const hex = textPalette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill(ink);
    await apply('textColor', null, ink, () => hex.press('Enter'));
    await expect(colorButton).toBeFocused();
    await expect(colorButton).toHaveAccessibleDescription(`Couleur actuelle ${ink}.`);
    await expect.poll(guestPaint).toMatchObject({ bold: true, italic: true, color: ink });
    await owner.bringToFront();
    await expect.poll(memberPaint).toMatchObject({ bold: true, italic: true, color: ink });
    await guest.bringToFront();
    await apply('fontSize', newSize, null, () => mode.selectOption('auto'));
    await expect(mode).toHaveValue('auto');
    await expect(size).toHaveCount(0);

    const final = await visitorScene();
    expect(final.revision).toBe(revision);
    expect(final.objects).toEqual([confirmed, neighbor]);
    expect(final.objects[0]).not.toHaveProperty('fontSize');
    expect(final.contribution.notes.find(item => item.id === note.id)).toMatchObject({ textEditable: false });
    const archive = await owner.request.get(`${path}/native-archive`, { headers: { ...account,
      'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1' } });
    expect(archive.status()).toBe(200);
    expect((await archive.json()).textFormats).toEqual([{ objectId: note.id, format }]);

    await guest.setViewportSize({ width: 414, height: 320 });
    await expect(formatButton).toBeVisible();
    await expect(panel).toBeVisible();
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    const navigation = guest.getByRole('toolbar', { name: 'Navigation du tableau', exact: true });
    await expect.poll(async () => {
      const [surface, top, bottom, box] = await Promise.all([
        guestCanvas.boundingBox(), tools.boundingBox(), navigation.boundingBox(), panel.boundingBox(),
      ]);
      return Boolean(surface && top && bottom && box && surface.y + surface.height <= 320
        && box.y >= top.y + top.height && box.y + box.height <= bottom.y);
    }).toBe(true);
    expect(await guestCanvas.evaluate(surface => {
      const frame = surface.closest('.monapp-canvas');
      const board = surface.closest('.visitor-board');
      frame.scrollTop = board.scrollTop = 90;
      return [frame.scrollTop, board.scrollTop];
    })).toEqual([0, 0]);
    await guest.bringToFront();
    await colorButton.scrollIntoViewIfNeeded();
    await colorButton.press('Enter');
    await expect(textPalette).toBeVisible();
    const swatch = button(textPalette, 'Appliquer la couleur Menthe');
    await expect(swatch).toBeFocused();
    await expect.poll(async () => {
      const [area, item] = await Promise.all([panel.boundingBox(), swatch.boundingBox()]);
      return area && item && item.y >= area.y && item.y + item.height <= area.y + area.height;
    }).toBe(true);
    await swatch.press('Escape');
    await expect(colorButton).toBeFocused();
    await bold.scrollIntoViewIfNeeded();
    await bold.evaluate(element => element.focus({ preventScroll: true }));
    await expect(bold).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(formatButton).toBeFocused();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

async function observeRichLabel(page) {
  await page.addInitScript(() => {
    window.canevifVisitorRichLabel = [];
    const context = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = context;
    context.clearRect = function (...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.canevifVisitorRichLabel = [];
      return Reflect.apply(clearRect, this, args);
    };
    context.fillText = function (text, ...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.canevifVisitorRichLabel.push({ text, font: this.font });
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  });
  return family => page.evaluate(font => {
    const draws = window.canevifVisitorRichLabel;
    const textWithFont = family => draws.filter(draw => draw.font.includes(family)).map(draw => draw.text).join('');
    return {
      label: draws.some(draw => draw.text === 'Agenda'),
      styled: textWithFont(font).includes('Agenda'),
      freeTextStyled: textWithFont('Canevif Noto Sans Mono').includes('Légende'),
      markers: draws.filter(draw => draw.text === '•').length,
    };
  }, family);
}

async function changeLabelFormatThroughMember(page, boardId, account, target, format) {
  return page.evaluate(async ({ boardId, account, target, format }) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = 'wss:';
    url.search = new URLSearchParams({ account, richText: '1', richTextLists: '1', richTextLinks: '1' });
    const socket = new WebSocket(url);
    const id = crypto.randomUUID();
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Member format change timed out')), 5000);
        const finish = (error, revision) => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(revision);
        };
        socket.addEventListener('error', () => finish(new Error('Member format connection interrupted')), { once: true });
        socket.addEventListener('message', ({ data }) => {
          const entry = JSON.parse(data);
          if (entry.type === 'snapshot') {
            const previous = entry.textFormats?.find(item => item.objectId === target.id)?.format;
            if (!previous) { finish(new Error('Expected the confirmed member text format')); return; }
            socket.send(JSON.stringify({ type: 'op-rich-text', draftScope: entry.draftScope, op: {
              id, kind: 'update', objectId: target.id, observedRevision: entry.revision,
              expectedText: target.text, expectedTextFormat: previous, patch: {}, textFormat: format,
            } }));
          } else if (entry.type === 'error' && entry.opId === id) {
            finish(new Error(`Member format change refused: ${entry.code}`));
          } else if ((entry.type === 'op' && entry.op.id === id) || (entry.type === 'ack' && entry.opId === id)) {
            finish(undefined, entry.revision);
          }
        });
      });
    } finally { socket.close(); }
  }, { boardId, account, target, format });
}

test('rich visitor labels preserve lists and style without exposing link destinations', async ({ browser }, testInfo) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    async function openContext() {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true,
        reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } });
      contexts.push(context);
      return context;
    }
    const owner = await (await openContext()).newPage();
    await registerByApi(owner, 'Lou Recette lecture enrichie');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const boardName = 'Lecture enrichie des visiteurs';
    const secretDestination = 'https://private.example.test/visitor-concealed-destination';
    const styled = { id: randomUUID(), type: 'sticky', text: 'Agenda\nDécisions', x: -340, y: -110, w: 360, h: 220 };
    const freeText = { id: randomUUID(), type: 'text', text: 'Légende', x: -340, y: 145, w: 310, h: 95 };
    const hiddenLink = { id: randomUUID(), type: 'sticky', text: 'Destination masquée', x: 90, y: -110, w: 290, h: 220,
      linkUrl: secretDestination };
    const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: 7, kind: 'bullet', depth: 1 }];
    const displayFormat = family => ({ version: 1, label: { basis: styled.text, list, runs: [{ start: 0, end: 6, family, underline: true }] } });
    const storedFormat = family => {
      const format = displayFormat(family);
      format.label.runs[0].link = secretDestination;
      return format;
    };
    const freeFormat = { version: 1, label: { basis: freeText.text,
      runs: [{ start: 0, end: freeText.text.length, family: 'mono' }] } };
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: {
      format: 'canevif-board', version: 2, name: boardName, scene: { objects: [styled, freeText, hiddenLink], textFormats: [
        { objectId: styled.id, format: storedFormat('serif') },
        { objectId: freeText.id, format: freeFormat },
        { objectId: hiddenLink.id, format: { version: 1, label: { basis: hiddenLink.text,
          runs: [{ start: 0, end: hiddenLink.text.length, link: secretDestination }] } } },
      ] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');

    async function openVisitor(role) {
      const issued = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role, durationHours: 1 } });
      expect(issued.status()).toBe(201);
      const { link, token } = await issued.json();
      const page = await (await openContext()).newPage();
      const readPaint = await observeRichLabel(page);
      const events = role === 'contribute' ? await observeGuest(page) : [];
      let destinationInFrame = false;
      page.on('websocket', socket => {
        if (new URL(socket.url()).pathname !== '/api/visitors/live') return;
        socket.on('framereceived', ({ payload }) => { destinationInFrame ||= String(payload).includes(secretDestination); });
      });
      await page.goto(`/visiteur#visiteur=${token}${role === 'contribute' ? '&contribution=1' : ''}`);
      await button(page, role === 'contribute' ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
      await expect(page.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
      await expect(canvas(page)).toBeVisible();
      const read = async () => {
        const response = await page.request.get(publicBoard, { headers: { 'X-MonApp-Visit': link.id } });
        expect(response.status()).toBe(200);
        const raw = await response.text();
        expect(raw.includes(secretDestination)).toBe(false);
        return JSON.parse(raw);
      };
      return { page, link, events, readPaint, read, destinationInFrame: () => destinationInFrame };
    }

    const painted = { label: true, styled: true, freeTextStyled: true, markers: 2 };
    const serif = 'Canevif Noto Serif';
    const mono = 'Canevif Noto Sans Mono';
    function expectProjectedFormats(snapshot, family) {
      expect(snapshot.textFormats).toHaveLength(2);
      expect(snapshot.textFormats).toEqual(expect.arrayContaining([
        { objectId: styled.id, format: displayFormat(family) },
        { objectId: freeText.id, format: freeFormat },
      ]));
    }
    const reader = await openVisitor('read');
    await expect.poll(() => reader.readPaint(serif), { message: 'Le lecteur peint les deux polices choisies et les deux puces.' }).toEqual(painted);
    const readOnly = await reader.read();
    expectProjectedFormats(readOnly, 'serif');
    expect(readOnly.contribution).toBeUndefined();
    await reader.page.bringToFront();
    const readerRevision = await changeLabelFormatThroughMember(owner, board.id, user.id, styled, storedFormat('mono'));
    expect(readerRevision).toBe(readOnly.revision + 1);
    await expect.poll(() => reader.readPaint(mono), { timeout: 15_000,
      message: 'Le lecteur repeint le changement de police au prochain rafraîchissement, sans recharger la page.' }).toEqual(painted);
    const readerUpdated = await reader.read();
    expect(readerUpdated.revision).toBe(readerRevision);
    expect(readerUpdated.objects).toEqual(readOnly.objects);
    expectProjectedFormats(readerUpdated, 'mono');
    expect((await owner.request.delete(`${path}/visitor-link/${reader.link.id}`, { headers: account })).status()).toBe(200);

    const contributor = await openVisitor('contribute');
    await expect(contributor.page.getByText('En direct', { exact: true })).toBeVisible();
    await expect.poll(() => contributor.readPaint(mono)).toEqual(painted);
    const before = await contributor.read();
    expect(before.revision).toBe(readerRevision);
    expectProjectedFormats(before, 'mono');
    expect(before.contribution.notes.find(note => note.id === hiddenLink.id)).toMatchObject({ textEditable: false });
    expect(before.objects.find(object => object.id === hiddenLink.id)).not.toHaveProperty('linkUrl');
    const guestCanvas = canvas(contributor.page);
    const bounds = await guestCanvas.boundingBox();
    expect(bounds).toBeTruthy();
    await guestCanvas.dblclick({ position: { x: bounds.width / 2 + hiddenLink.x + hiddenLink.w / 2,
      y: bounds.height / 2 + hiddenLink.y + hiddenLink.h / 2 } });
    const linkedEditor = contributor.page.getByTestId('canvas-text-editor');
    const linkedRights = before.contribution.notes.find(note => note.id === hiddenLink.id);
    if (before.contribution.noteRichText && typeof linkedRights?.richTextWritable === 'boolean') {
      await expect(linkedEditor).toHaveJSProperty('readOnly', true);
      await linkedEditor.press('Escape');
    } else await expect(linkedEditor).toHaveCount(0);
    await expect(button(contributor.page, 'Liens du texte')).toHaveCount(0);

    const afterRevision = await changeLabelFormatThroughMember(owner, board.id, user.id, styled, storedFormat('serif'));
    expect(afterRevision).toBe(before.revision + 1);
    await expect.poll(() => contributor.events.some(event => event.type === 'board-changed' && event.revision === afterRevision)).toBe(true);
    await expect.poll(() => contributor.readPaint(serif)).toEqual(painted);
    expect(contributor.events.filter(event => event.type === 'open')).toHaveLength(1);
    expect(contributor.destinationInFrame()).toBe(false);
    const after = await contributor.read();
    expect(after.revision).toBe(afterRevision);
    expect(after.objects).toEqual(before.objects);
    expectProjectedFormats(after, 'serif');
    expect(after.contribution.notes.find(note => note.id === hiddenLink.id)).toMatchObject({ textEditable: false });
    if (testInfo.project.name === 'chromium') {
      await testInfo.attach('texte enrichi invité', { body: await contributor.page.screenshot(), contentType: 'image/png' });
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest styles a selection while private links and concurrent position stay intact', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  let loseNextConfirmation = false;
  let lostConfirmation;
  let heldProjectionAfter;
  let holdPlainText;
  let sendPlainText;
  const heldProjections = [];
  function releaseProjections() {
    heldProjectionAfter = undefined;
    for (const release of heldProjections.splice(0)) release();
  }
  const tls = createServer({ key, cert }, (request, response) => {
    if (loseNextConfirmation && request.method === 'POST' && request.url === notesPath) {
      loseNextConfirmation = false;
      response.end = function (body) {
        lostConfirmation = { status: response.statusCode, receipt: JSON.parse(String(body)) };
        const socket = response.socket;
        // Keep the actual commit and close TLS before the browser has a complete receipt.
        response.write('{', () => socket.end());
        return response;
      };
    } else if (heldProjectionAfter !== undefined && request.method === 'GET' && (request.url.startsWith(`${publicBoard}?version=`)
      || request.url === publicBoard && request.headers['x-monapp-visit-projection-channel'])) {
      const end = response.end;
      response.end = function (...args) {
        const { revision } = JSON.parse(String(args[0]));
        if (!(revision > heldProjectionAfter)) return end.apply(response, args);
        heldProjections.push(() => { if (!response.destroyed) end.apply(response, args); });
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
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(owner, 'Lou Recette style de sélection');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const archiveHeaders = { ...account, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1' };
    const boardName = 'Mise en forme de sélection visiteur';
    const guide = 'https://private.example.test/visitor-selection-guide';
    const report = 'https://private.example.test/visitor-selection-report';
    const linked = { id: randomUUID(), type: 'sticky', text: 'Guide et bilan', x: -340, y: -110, w: 290, h: 220 };
    const plain = { id: randomUUID(), type: 'sticky', text: 'Ordre', x: 65, y: -110, w: 300, h: 220 };
    const privateRuns = [{ start: 0, end: 5, link: guide }, { start: 9, end: 14, link: report }];
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: {
      format: 'canevif-board', version: 2, name: boardName, scene: { objects: [linked, plain], textFormats: [
        { objectId: linked.id, format: { version: 1, label: { basis: linked.text, runs: privateRuns } } },
      ] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const issued = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { link, token } = await issued.json();
    const events = await observeGuest(guest);
    const guidePaint = await observeNoteTypography(guest, 'Guide');
    await guest.routeWebSocket('**/api/visitors/live', socket => {
      const server = socket.connectToServer();
      server.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (holdPlainText && frame.type === 'projection-delta' && frame.objects.some(object => object.id === holdPlainText)) {
          holdPlainText = undefined;
          sendPlainText = () => socket.send(message);
        } else socket.send(message);
      });
    });
    await guest.goto(`/visiteur#visiteur=${token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();
    const guestCanvas = canvas(guest);
    await expectPainted(guest, linked.text);
    await expectPainted(guest, plain.text);

    async function guestScene() {
      const read = await guest.request.get(publicBoard, { headers: { 'X-MonApp-Visit': link.id } });
      expect(read.status()).toBe(200);
      const wire = await read.text();
      expect(wire.includes(guide) || wire.includes(report)).toBe(false);
      return JSON.parse(wire);
    }
    async function ownerArchive() {
      const read = await owner.request.get(`${path}/native-archive`, { headers: archiveHeaders });
      expect(read.status()).toBe(200);
      return read.json();
    }
    const objectIn = (scene, object) => scene.objects.find(entry => entry.id === object.id);
    const formatIn = (scene, object) => scene.textFormats?.find(entry => entry.objectId === object.id)?.format;
    const rightsIn = (scene, object) => scene.contribution.notes.find(entry => entry.id === object.id);
    const field = guest.getByTestId('canvas-text-editor');
    const composer = guest.getByRole('group', { name: 'Mise en forme du texte', exact: true });
    const history = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    async function openNote(note) {
      const bounds = await guestCanvas.boundingBox();
      expect(bounds).toBeTruthy();
      await guestCanvas.dblclick({ position: { x: bounds.width / 2 + note.x + note.w / 2, y: bounds.height / 2 + note.y + note.h / 2 } });
      await expect(field).toBeFocused();
    }
    async function select(start, end) {
      await field.focus();
      await field.evaluate((input, [start, end]) => input.setSelectionRange(start, end), [start, end]);
      await field.press('Shift');
      await expect.poll(() => field.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([start, end]);
    }

    const initial = await guestScene();
    const beforeArchive = await ownerArchive();
    expect(formatIn(beforeArchive, linked)).toEqual({ version: 1, label: { basis: linked.text, runs: privateRuns } });
    const revision = initial.revision;
    await openNote(linked);
    expect(initial.contribution.noteRichText).toBe(true);
    const linkedRights = rightsIn(initial, linked);
    expect(linkedRights).toMatchObject({ textEditable: false, richTextWritable: false, createdRevision: expect.any(Number) });
    expect(rightsIn(initial, plain)).toMatchObject({ textEditable: true, richTextWritable: true });
    await expect(field).toHaveValue(linked.text);
    await expect(field).toHaveJSProperty('readOnly', true);
    await expect(button(composer, 'Lien du texte')).toHaveCount(0);
    await select(0, 5);
    await field.press('x');
    await expect(field).toHaveValue(linked.text);
    await select(0, 5);
    await composer.getByRole('combobox', { name: 'Police', exact: true }).selectOption('serif');
    await select(0, linked.text.length);
    await button(composer, 'Souligner').click();
    await expect(button(composer, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await expect(field).toHaveAttribute('data-rich-preview', 'true');
    expect(await field.evaluate(input => getComputedStyle(input, '::selection').color)).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/u);
    expect((await guestScene()).revision).toBe(revision);

    const movedX = linked.x + 23;
    await owner.locator('.outline-list').getByRole('button', { name: 'Guide et bilan Note', exact: true }).click();
    const memberProperties = await showObjectProperties(owner, 'Disposition et position');
    const x = memberProperties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await x.fill(String(movedX));
    await x.press('Tab');
    await expect.poll(() => events.some(event => event.type === 'board-changed' && event.revision === revision + 1)).toBe(true);
    const moved = await guestScene();
    expect(moved.revision).toBe(revision + 1);
    expect(objectIn(moved, linked)).toMatchObject({ x: movedX, text: linked.text });
    await guest.bringToFront();
    await expect(field).toHaveValue(linked.text);

    async function confirm(note, generation, predecessor, value, format, observed) {
      const pending = writeResponse(guest, command => command.kind === 'rich-text' && command.objectId === note.id);
      await button(composer, 'Terminer').click();
      const response = await pending;
      sendPlainText?.();
      sendPlainText = undefined;
      const command = response.request().postDataJSON();
      expect(command).toEqual({ id: expect.any(String), kind: 'rich-text', objectId: note.id,
        expectedCreatedRevision: generation, observedRevision: expect.any(Number), expectedText: predecessor, text: value, textFormat: format });
      const headers = await response.request().allHeaders();
      expect(headers['x-monapp-visit']).toBe(link.id);
      expect(headers['x-monapp-visit-scope']).toMatch(/^[a-f0-9]{64}$/u);
      const body = JSON.stringify(command);
      expect(body.includes(guide) || body.includes(report)).toBe(false);
      expect(response.status()).toBe(200);
      const receipt = await response.json();
      expect(receipt).toMatchObject({ operationId: command.id, objectId: note.id, createdRevision: generation, duplicate: false });
      expect(command.observedRevision).toBeGreaterThanOrEqual(observed);
      expect(command.observedRevision).toBeLessThan(receipt.revision);
      await expect(field).toHaveCount(0);
      return receipt;
    }
    const publicRun = { start: 0, end: 5, family: 'serif', underline: true };
    const publicFormat = { version: 1, label: { basis: linked.text, runs: [publicRun, { start: 5, end: 14, underline: true }] } };
    const storedFormat = { version: 1, label: { basis: linked.text, runs: [
      { ...publicRun, link: guide }, { start: 5, end: 9, underline: true }, { ...privateRuns[1], underline: true },
    ] } };
    const styled = await confirm(linked, linkedRights.createdRevision, linked.text, linked.text, publicFormat, revision);
    expect(styled.revision).toBe(revision + 2);
    await expect.poll(async () => (await guidePaint())?.font).toContain('Canevif Noto Serif');

    async function checkLinked(revision, privateFormat, projectedFormat) {
      const [projection, archive] = await Promise.all([guestScene(), ownerArchive()]);
      expect(projection.revision).toBe(revision);
      expect(objectIn(projection, linked)).toMatchObject({ x: movedX, text: linked.text });
      expect(objectIn(archive, linked)).toMatchObject({ x: movedX, text: linked.text });
      expect(formatIn(projection, linked)).toEqual(projectedFormat);
      expect(formatIn(archive, linked)).toEqual(privateFormat);
    }
    await checkLinked(styled.revision, storedFormat, publicFormat);
    async function stepHistory(kind, label, revision) {
      const control = button(history, label);
      await expect(control).toBeEnabled();
      const pending = writeResponse(guest, command => command.kind === kind && command.targetOperationId === styled.operationId);
      await control.click();
      const response = await pending;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ objectId: linked.id, createdRevision: linkedRights.createdRevision, revision, duplicate: false });
    }
    await stepHistory('undo', 'Annuler', styled.revision + 1);
    await checkLinked(styled.revision + 1, formatIn(beforeArchive, linked), undefined);
    await stepHistory('redo', 'Rétablir', styled.revision + 2);
    await checkLinked(styled.revision + 2, storedFormat, publicFormat);
    await expect(button(history, 'Annuler')).toBeEnabled();

    const plainRights = rightsIn(initial, plain);
    const listText = 'Ordre\nBilan';
    await openNote(plain);
    await expect(field).toHaveJSProperty('readOnly', false);
    await field.fill(listText);
    holdPlainText = plain.id;
    const simplePending = writeResponse(guest, command => command.kind === 'update' && command.objectId === plain.id && command.patch?.text === listText);
    await button(composer, 'Terminer').click();
    const simpleResponse = await simplePending;
    expect(simpleResponse.status()).toBe(200);
    expect(simpleResponse.request().postDataJSON()).toMatchObject({ expectedCreatedRevision: plainRights.createdRevision,
      expected: { text: plain.text }, patch: { text: listText } });
    const simpleReceipt = await simpleResponse.json();
    expect(simpleReceipt.revision).toBe(styled.revision + 3);
    await expect.poll(() => typeof sendPlainText).toBe('function');
    await expect(field).toHaveCount(0);
    await expectPainted(guest, 'Bilan');
    await openNote(plain);
    await expect(field).toHaveValue(listText);
    await select(0, 5);
    await button(composer, 'Barrer').click();
    await select(0, listText.length);
    await button(composer, 'Liste à puces').click();
    const list = [{ start: 0, depth: 1, kind: 'bullet' }, { start: 6, depth: 1, kind: 'bullet' }];
    const runs = [{ start: 0, end: 5, strikethrough: true }];
    const withList = { version: 1, label: { basis: listText, runs, list } };
    const plainReceipt = await confirm(plain, plainRights.createdRevision, listText, listText, withList, simpleReceipt.revision);
    expect(plainReceipt.revision).toBe(simpleReceipt.revision + 1);
    expect(formatIn(await ownerArchive(), plain)).toEqual(withList);

    await openNote(plain);
    await expect(field).toHaveJSProperty('readOnly', false);
    await expect(field).toHaveValue(listText);
    await select(listText.length, listText.length);
    await guest.keyboard.insertText('!');
    const extended = `${listText}!`;
    await expect(field).toHaveValue(extended);
    const continued = { version: 1, label: { basis: extended, runs, list } };
    const attempts = [];
    const continuing = command => command.kind === 'rich-text' && command.objectId === plain.id && command.text === extended;
    guest.on('request', request => {
      if (request.method() !== 'POST' || new URL(request.url()).pathname !== notesPath) return;
      const command = request.postDataJSON();
      if (continuing(command)) attempts.push(command);
    });
    const continuedRevision = plainReceipt.revision + 1;
    heldProjectionAfter = plainReceipt.revision;
    loseNextConfirmation = true;
    try {
      await button(composer, 'Terminer').click();
      await expect.poll(() => lostConfirmation).toMatchObject({ status: 200, receipt: {
        operationId: expect.any(String), objectId: plain.id, createdRevision: plainRights.createdRevision, revision: continuedRevision, duplicate: false,
      } });
      await expect.poll(() => heldProjections.length).toBeGreaterThan(0);
      const retry = button(guest, 'Réessayer l’enregistrement');
      await expect(retry).toBeEnabled({ timeout: 12_000 });
      await expect(field).toHaveValue(extended);
      await expect(composer).toBeVisible();
      const committed = await guestScene();
      expect(committed.revision).toBe(continuedRevision);
      expect(formatIn(committed, plain)).toEqual(continued);
      expect(attempts).toEqual([{ id: lostConfirmation.receipt.operationId, kind: 'rich-text', objectId: plain.id,
        expectedCreatedRevision: plainRights.createdRevision, observedRevision: plainReceipt.revision,
        expectedText: listText, text: extended, textFormat: continued }]);

      const pendingReplay = writeResponse(guest, continuing);
      await retry.click();
      const replay = await pendingReplay;
      expect(replay.status()).toBe(200);
      expect(await replay.json()).toEqual({ ...lostConfirmation.receipt, duplicate: true });
      expect(attempts).toEqual([attempts[0], attempts[0]]);
      await expect(field).toHaveValue(extended);
    } finally { releaseProjections(); }
    await expect(field).toHaveCount(0);
    const [archive, projection] = await Promise.all([ownerArchive(), guestScene()]);
    expect(projection.revision).toBe(continuedRevision);
    expect(objectIn(archive, plain).text).toBe(extended);
    expect(objectIn(projection, plain).text).toBe(extended);
    expect(formatIn(archive, plain)).toEqual(continued);
    expect(formatIn(projection, plain)).toEqual(continued);
    expect(formatIn(archive, linked)).toEqual(storedFormat);
    await expectPainted(guest, 'Bilan!');

    await openNote(plain);
    await select(0, 5);
    await button(composer, 'Souligner').click();
    const protectedFormat = { version: 1, label: { basis: extended, runs: [{ ...runs[0], link: guide }], list } };
    const protectedRevision = await changeLabelFormatThroughMember(owner, board.id, user.id, { ...plain, text: extended }, protectedFormat);
    expect(protectedRevision).toBe(continuedRevision + 1);
    await expect(field).toHaveJSProperty('readOnly', true);
    const pendingConflict = writeResponse(guest, command => command.kind === 'rich-text' && command.objectId === plain.id);
    await button(composer, 'Terminer').click();
    const conflict = await pendingConflict;
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'rich_text_changed' });
    await expect(field).toHaveValue(extended);
    await expect(button(composer, 'Souligner')).toBeDisabled();
    await button(composer, 'Fermer le brouillon').click();
    await expect(field).toHaveCount(0);
    expect((await guestScene()).revision).toBe(protectedRevision);
    expect(formatIn(await ownerArchive(), plain)).toEqual(protectedFormat);
    expect(events.filter(event => event.type === 'open')).toHaveLength(1);
  } finally {
    releaseProjections();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest creates and formats free text while a legacy tab keeps sticky permissions', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  const contexts = [];
  const capability = 'X-MonApp-Visitor-Free-Text';
  let downgrade = false;
  let holdProjection = false;
  let visitorSocket;
  let app;
  const heldReads = [];
  function releaseReads() {
    holdProjection = false;
    for (const forward of heldReads.splice(0)) forward();
  }
  const tls = createServer({ key, cert }, (request, response) => {
    function forward() {
      if (response.destroyed) return;
      if (downgrade && request.method === 'GET' && request.url.startsWith(publicBoard)) {
        delete request.headers[capability.toLowerCase()];
        delete request.headersDistinct[capability.toLowerCase()];
      }
      app.server.emit('request', request, response);
    }
    if (holdProjection && request.method === 'GET' && request.url.startsWith(publicBoard)) heldReads.push(forward);
    else forward();
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => {
      if (request.url === '/api/visitors/live') visitorSocket = socket;
      app.server.emit('upgrade', request, socket, head);
    });
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(owner, 'Lou Recette texte libre');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const boardName = 'Un texte à partager';
    const boardId = await createBoardByApi(owner, boardName);
    const boardPath = `/api/boards/${boardId}`;
    const startingView = await owner.request.put(`${boardPath}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } });
    expect(startingView.status()).toBe(200);
    await observeGuest(owner);
    const liveEvents = await observeGuest(guest);
    await owner.goto(`/?board=${boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const issued = await owner.request.post(`${boardPath}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { link, token } = await issued.json();
    await guest.goto(`/visiteur#visiteur=${token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();
    expect(await (await guest.request.get('/api/auth/me')).json()).toEqual({ user: null });
    const visit = { 'X-MonApp-Visit': link.id };
    const actions = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    const textTool = button(actions, 'Texte');
    await expect(textTool).toBeEnabled();
    const surface = canvas(guest);
    const field = guest.getByTestId('canvas-text-editor');
    const composer = guest.getByRole('group', { name: 'Mise en forme du texte', exact: true });

    async function scene(freeText = true) {
      const read = await guest.request.get(publicBoard, { headers: { ...visit, ...(freeText ? { [capability]: '1' } : {}) } });
      expect(read.status()).toBe(200);
      return read.json();
    }
    async function finishWrite(pending) {
      const response = await pending;
      expect(response.status()).toBe(200);
      const headers = await response.request().allHeaders();
      expect(headers[capability.toLowerCase()]).toBe('1');
      expect(headers['x-monapp-visit-scope']).toMatch(/^[a-f0-9]{64}$/u);
      return { command: response.request().postDataJSON(), receipt: await response.json(), scope: headers['x-monapp-visit-scope'] };
    }
    async function place(position) {
      const creation = writeResponse(guest, command => command.kind === 'create' && command.object.type === 'text');
      await textTool.click();
      await surface.click({ position });
      await expect(field).toBeFocused();
      return finishWrite(creation);
    }
    async function openText(point) {
      await surface.dblclick({ position: point });
      await expect(field).toBeFocused();
    }
    async function selectAll() {
      await field.focus();
      await field.evaluate(input => input.select());
      await field.press('Shift');
    }
    async function historyAction(kind, targetOperationId) {
      const control = button(actions, kind === 'undo' ? 'Annuler' : 'Rétablir');
      const pending = writeResponse(guest, command => command.kind === kind && command.targetOperationId === targetOperationId);
      await expect(control).toBeEnabled();
      await control.click();
      const result = await finishWrite(pending);
      expect(result.command.objectType).toBe('text');
      return result;
    }

    const position = { x: 275, y: 290 };
    const created = await place(position);
    const id = created.receipt.objectId;
    expect(created.command.object).toEqual({ id, type: 'text', x: expect.any(Number), y: expect.any(Number), w: 260, h: 74, text: '' });
    const text = 'Plan\nÉquipe';
    const plainWrite = writeResponse(guest, command => command.kind === 'update' && command.objectId === id && command.patch?.text === text);
    await field.fill(text);
    await button(composer, 'Terminer').click();
    const plain = await finishWrite(plainWrite);
    expect(plain.command).toMatchObject({ objectType: 'text', expectedCreatedRevision: created.receipt.createdRevision });
    await expect(field).toHaveCount(0);
    await owner.bringToFront();
    await expectPainted(owner, text);
    await guest.bringToFront();
    await expect.poll(() => guest.evaluate(() => document.visibilityState)).toBe('visible');

    const point = { x: position.x + 33, y: position.y + 31 };
    const drag = { x: 37, y: 26 };
    const bounds = await surface.boundingBox();
    expect(bounds).toBeTruthy();
    const moveWrite = writeResponse(guest, command => command.kind === 'update' && command.objectId === id && Object.hasOwn(command.patch, 'x'));
    await guest.mouse.move(bounds.x + point.x, bounds.y + point.y);
    await guest.mouse.down();
    await guest.mouse.move(bounds.x + point.x + drag.x, bounds.y + point.y + drag.y, { steps: 6 });
    await guest.mouse.up();
    const moved = await finishWrite(moveWrite);
    expect(moved.command).toMatchObject({ objectType: 'text', expectedCreatedRevision: created.receipt.createdRevision });
    expect(moved.command.patch.x).not.toBe(moved.command.expected.x);
    const readMoved = await owner.request.get(boardPath, { headers: account });
    expect((await readMoved.json()).objects.find(object => object.id === id)).toMatchObject(moved.command.patch);

    const movedPoint = { x: point.x + drag.x, y: point.y + drag.y };
    await openText(movedPoint);
    await expect(field).toHaveValue(text);
    await selectAll();
    await composer.getByRole('combobox', { name: 'Police', exact: true }).selectOption('serif');
    await selectAll();
    await button(composer, 'Liste à puces').click();
    const richWrite = writeResponse(guest, command => command.kind === 'rich-text' && command.objectId === id);
    await button(composer, 'Terminer').click();
    const styled = await finishWrite(richWrite);
    const format = styled.command.textFormat;
    expect(styled.command).toMatchObject({ objectType: 'text', expectedCreatedRevision: created.receipt.createdRevision, expectedText: text, text });
    expect(format.label).toMatchObject({ basis: text, list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 5, kind: 'bullet', depth: 1 }] });
    expect(JSON.stringify(format.label)).toContain('"family":"serif"');
    await expect(field).toHaveCount(0);
    await expectPainted(guest, '•');
    const archive = await owner.request.get(`${boardPath}/native-archive`, { headers: { ...account, 'X-MonApp-Native-Archive-Version': '2' } });
    expect((await archive.json()).textFormats).toContainEqual({ objectId: id, format });
    const [modern, legacy] = await Promise.all([scene(), scene(false)]);
    expect(modern.contribution.freeText).toMatchObject({ objects: [{ id, textEditable: false, richTextWritable: true }], history: { undo: true, redo: false } });
    expect(modern.contribution.history.undo).toBe(styled.command.id);
    expect(legacy.contribution).not.toHaveProperty('freeText');
    expect(legacy.contribution.notes).toEqual(modern.contribution.notes);
    expect(legacy.contribution.history.undo).toBeNull();
    expect(legacy.version).not.toBe(modern.version);
    const legacyAttempt = { id: randomUUID(), kind: 'undo', targetOperationId: styled.command.id };
    for (const data of [legacyAttempt, { ...legacyAttempt, objectType: 'text' }]) {
      const rejected = await guest.request.post(notesPath, { headers: { ...visit, Origin: origin, 'X-MonApp-Visit-Scope': styled.scope }, data });
      expect(rejected.ok()).toBe(false);
    }
    expect((await scene()).revision).toBe(styled.receipt.revision);
    await historyAction('undo', styled.command.id);
    await historyAction('redo', styled.command.id);
    await guest.reload();
    await expect(textTool).toBeEnabled();
    await expectPainted(guest, '•Plan•Équipe');

    const extra = await place({ x: 751, y: 247 });
    await field.press('Escape');
    await expect(field).toHaveCount(0);
    await historyAction('undo', extra.command.id);
    expect((await scene()).objects.some(object => object.id === extra.receipt.objectId)).toBe(false);
    expect((await scene(false)).contribution.history.redo).toBeNull();
    const restored = await historyAction('redo', extra.command.id);
    expect(restored.receipt.createdRevision).toBeGreaterThan(extra.receipt.createdRevision);
    await expect(button(actions, 'Post-it')).toBeEnabled();

    const sticky = writeResponse(guest, command => command.kind === 'create' && command.object.type === 'sticky');
    await surface.dblclick({ position: { x: 205, y: 575 } });
    await finishWrite(sticky);
    await field.press('Escape');
    const latest = (await scene()).revision;
    await openText(movedPoint);
    const localDraft = 'Texte gardé dans le brouillon';
    await field.fill(localDraft);
    const readyCount = liveEvents.filter(event => event.type === 'ready').length;
    holdProjection = true;
    expect(visitorSocket).toBeTruthy();
    visitorSocket.destroy();
    await expect.poll(() => liveEvents.filter(event => event.type === 'ready').length).toBe(readyCount + 1);
    await expect.poll(() => heldReads.length).toBeGreaterThan(0);
    await expect(button(actions, 'Post-it')).toBeEnabled();
    await expect(textTool).toBeDisabled();
    downgrade = true;
    releaseReads();
    await expect(textTool).toHaveCount(0);
    const copyableDraft = field.or(guest.getByRole('textbox', { name: 'Texte non enregistré', exact: true })).first();
    await expect(copyableDraft).toHaveValue(localDraft);
    await expect(copyableDraft).toHaveJSProperty('readOnly', true);
    expect((await scene(false)).revision).toBe(latest);
    await expect(button(actions, 'Post-it')).toBeEnabled();
  } finally {
    releaseReads();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest places, moves, and resizes shapes while a reader follows', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  const contexts = [];
  const capability = 'X-MonApp-Visitor-Basic-Shapes';
  let app;
  let holdWrite = false;
  let releaseWrite;
  let holdRead = false;
  let contributionSocket;
  const heldReads = [];
  function releaseHeldWrite() {
    const forward = releaseWrite;
    releaseWrite = undefined;
    forward?.();
  }
  function releaseReads() {
    holdRead = false;
    for (const forward of heldReads.splice(0)) forward();
  }
  const tls = createServer({ key, cert }, (request, response) => {
    const forward = () => { if (!response.destroyed) app.server.emit('request', request, response); };
    if (holdWrite && request.method === 'POST' && request.url === notesPath) {
      holdWrite = false;
      releaseWrite = forward;
    } else if (holdRead && request.method === 'GET' && request.url.startsWith(publicBoard)) {
      heldReads.push(forward);
    } else forward();
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => {
      if (request.url === '/api/visitors/live') contributionSocket = socket;
      app.server.emit('upgrade', request, socket, head);
    });
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 3; index++) contexts.push(await browser.newContext(options));
    const [owner, guest, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [ownerShapes, guestShapes, readerShapes, guestEvents] = await Promise.all([
      observeVisitorShapes(owner), observeVisitorShapes(guest), observeVisitorShapes(reader), observeGuest(guest),
    ]);
    await registerByApi(owner, 'Lou Recette formes visiteur');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const boardName = 'Deux formes à partager';
    const boardId = await createBoardByApi(owner, boardName);
    const boardPath = `/api/boards/${boardId}`;
    expect((await owner.request.put(`${boardPath}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    async function issue(role) {
      const response = await owner.request.post(`${boardPath}/visitor-link`, { headers: account, data: { role, durationHours: 1 } });
      expect(response.status()).toBe(201);
      return response.json();
    }
    await registerByApi(reader, 'Lou Recette lecture des formes');
    const { user: readerUser } = await (await reader.request.get('/api/auth/me')).json();
    const invitation = await owner.request.post(`${boardPath}/invite`, { headers: account, data: { role: 'viewer' } });
    expect(invitation.status()).toBe(201);
    const readerInvitation = await invitation.json();
    const admitted = await reader.request.post('/api/invites/redeem', {
      headers: { 'X-MonApp-Account': readerUser.id, Origin: origin }, data: { token: readerInvitation.token },
    });
    expect(admitted.status()).toBe(200);
    await reader.goto(`/?board=${boardId}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.getByRole('combobox', { name: 'Formes', exact: true })).toHaveCount(0);

    await owner.goto(`/?board=${boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const writeLink = await issue('contribute');
    await guest.goto(`/visiteur#visiteur=${writeLink.token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    const actions = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    const shapes = actions.getByRole('combobox', { name: 'Formes', exact: true });
    await expect(shapes).toBeEnabled();
    const surface = canvas(guest);
    const view = await surface.boundingBox();
    expect(view).toBeTruthy();

    const geometry = ({ x, y, w, h }) => ({ x, y, w, h });
    const painted = object => ({ ...geometry(object), type: object.type });
    const visit = { 'X-MonApp-Visit': writeLink.link.id };
    async function snapshot(modern = true) {
      const response = await guest.request.get(publicBoard, { headers: { ...visit, ...(modern && { [capability]: '1' }) } });
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function memberScene() {
      const response = await owner.request.get(boardPath, { headers: account });
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function confirm(responsePromise) {
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      const headers = await response.request().allHeaders();
      expect(headers[capability.toLowerCase()]).toBe('1');
      expect(headers['x-monapp-visit-scope']).toMatch(/^[a-f0-9]{64}$/u);
      return { command: response.request().postDataJSON(), receipt: await response.json(), scope: headers['x-monapp-visit-scope'] };
    }
    async function drag(from, to, resizeCursor) {
      await guest.mouse.move(view.x + from.x, view.y + from.y);
      if (resizeCursor) await expect(surface).toHaveCSS('cursor', resizeCursor);
      await guest.mouse.down();
      await guest.mouse.move(view.x + to.x, view.y + to.y, { steps: 7 });
      await guest.mouse.up();
    }
    async function historyAction(kind, target, type) {
      const control = button(actions, kind === 'undo' ? 'Annuler' : 'Rétablir');
      await expect(control).toBeEnabled();
      const pending = writeResponse(guest, command => command.kind === kind && command.targetOperationId === target);
      await control.click();
      const { command, receipt } = await confirm(pending);
      expect(command.objectType).toBe(type);
      return receipt;
    }

    const rectangleAt = { x: 230, y: 240 };
    await shapes.selectOption('rect');
    const squareRequest = writeResponse(guest, command => command.kind === 'create' && command.object.type === 'rect');
    await surface.click({ position: rectangleAt });
    const { command: square, receipt: squareReceipt } = await confirm(squareRequest);
    expect(square.object).toMatchObject({ type: 'rect', shape: 'rectangle', w: 180, h: 106 });
    expect(square.object).not.toHaveProperty('text');
    await expect(button(actions, 'Sélection')).toHaveAttribute('aria-pressed', 'true');

    const ellipseAt = { x: 550, y: 266 };
    const ellipseCorner = { x: 698, y: 378 };
    await shapes.selectOption('ellipse');
    const ellipseRequest = writeResponse(guest, command => command.kind === 'create' && command.object.type === 'ellipse');
    await drag(ellipseAt, ellipseCorner);
    const { command: oval, receipt: ovalReceipt } = await confirm(ellipseRequest);
    expect(oval.object).toMatchObject({ type: 'ellipse', shape: 'ellipse', w: 148, h: 112 });
    expect(oval.object).not.toHaveProperty('text');

    await surface.click({ position: { x: rectangleAt.x + 65, y: rectangleAt.y + 44 } });
    const beforeMove = { x: rectangleAt.x + 65, y: rectangleAt.y + 44 };
    const afterMove = { x: beforeMove.x + 47, y: beforeMove.y + 26 };
    const moveRequest = writeResponse(guest, command => command.kind === 'update' && command.objectId === square.object.id);
    await drag(beforeMove, afterMove);
    const moving = await confirm(moveRequest);
    expect(moving.command).toMatchObject({ objectType: 'rect', expectedCreatedRevision: squareReceipt.createdRevision,
      expected: { x: square.object.x, y: square.object.y }, patch: { x: square.object.x + 47, y: square.object.y + 26 } });
    expect(moving.command.patch).not.toHaveProperty('w');
    const movedRectangle = { ...square.object, ...moving.command.patch };

    await surface.click({ position: { x: ellipseAt.x + 74, y: ellipseAt.y + 56 } });
    const grip = { x: ellipseCorner.x + 5, y: ellipseCorner.y + 5 };
    const grown = { ...oval.object, w: oval.object.w + 36, h: oval.object.h + 30 };
    const resizeRequest = writeResponse(guest, command => command.kind === 'update' && command.objectId === oval.object.id);
    holdWrite = true;
    try {
      await drag(grip, { x: grip.x + 36, y: grip.y + 30 }, 'nwse-resize');
      await expect.poll(() => typeof releaseWrite).toBe('function');
      await expect.poll(guestShapes).toContainEqual(painted(grown));
      expect((await memberScene()).objects).toEqual([movedRectangle, oval.object]);
    } finally { releaseHeldWrite(); }
    const resized = await confirm(resizeRequest);
    expect(resized.command).toMatchObject({ objectType: 'ellipse', expectedCreatedRevision: ovalReceipt.createdRevision,
      expected: geometry(oval.object), patch: geometry(grown) });
    await owner.bringToFront();
    await expect.poll(ownerShapes).toEqual(expect.arrayContaining([painted(movedRectangle), painted(grown)]));
    await reader.bringToFront();
    await expect.poll(readerShapes).toEqual(expect.arrayContaining([painted(movedRectangle), painted(grown)]));
    await guest.bringToFront();

    const old = await snapshot(false);
    expect(old.contribution).not.toHaveProperty('basicShapes');
    expect(old.contribution.history.undo).toBeNull();
    expect(old.objects).toEqual([movedRectangle, grown]);
    const modern = await snapshot();
    expect(modern.version).not.toBe(old.version);
    expect(modern.contribution.basicShapes.history.undo).toBe('ellipse');
    expect(modern.contribution.history.undo).toBe(resized.command.id);
    const legacyAttempt = await guest.request.post(notesPath, {
      headers: { ...visit, Origin: origin, 'X-MonApp-Visit-Scope': resized.scope },
      data: { id: randomUUID(), kind: 'undo', targetOperationId: resized.command.id },
    });
    expect(legacyAttempt.ok()).toBe(false);
    expect((await snapshot()).revision).toBe(resized.receipt.revision);

    await historyAction('undo', resized.command.id, 'ellipse');
    await expect.poll(async () => (await memberScene()).objects).toEqual([movedRectangle, oval.object]);
    await historyAction('redo', resized.command.id, 'ellipse');
    await guest.reload();
    await expect(shapes).toBeEnabled();
    await expect.poll(guestShapes).toEqual(expect.arrayContaining([painted(movedRectangle), painted(grown)]));

    await shapes.selectOption('rect');
    const beforeReconnect = (await snapshot()).revision;
    const readyCount = guestEvents.filter(event => event.type === 'ready').length;
    holdRead = true;
    expect(contributionSocket).toBeTruthy();
    contributionSocket.destroy();
    await expect.poll(() => guestEvents.filter(event => event.type === 'ready').length).toBe(readyCount + 1);
    await expect.poll(() => heldReads.length).toBeGreaterThan(0);
    await expect(button(actions, 'Post-it')).toBeEnabled();
    await expect(shapes).toBeDisabled();
    await surface.dblclick({ position: { x: 815, y: 465 } });
    await expect(guest.getByTestId('canvas-text-editor')).toHaveCount(0);
    releaseReads();
    await expect(shapes).toBeEnabled();
    expect((await snapshot()).revision).toBe(beforeReconnect);

    expect((await owner.request.delete(`${boardPath}/visitor-link/${writeLink.link.id}`, { headers: account })).status()).toBe(200);
    await expect(surface).toHaveCount(0);
    const readLink = await issue('read');
    await guest.goto(`/visiteur#visiteur=${readLink.token}`);
    await button(guest, 'Ouvrir en lecture seule').click();
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(shapes).toHaveCount(0);
    await expect.poll(guestShapes).toEqual(expect.arrayContaining([painted(movedRectangle), painted(grown)]));
  } finally {
    releaseHeldWrite();
    releaseReads();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest changes shape colors independently and restores an absent fill', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  const contexts = [];
  const shapeCapability = 'X-MonApp-Visitor-Basic-Shapes';
  const colorCapability = 'X-MonApp-Visitor-Shape-Colors';
  let app;
  let muteColor = false;
  let holdNextWrite = false;
  let heldWrite;
  let dropNextWrite = false;
  let droppedWrites = 0;
  let visitorSocket;
  function releaseHeldWrite() {
    const forward = heldWrite;
    heldWrite = undefined;
    forward?.();
  }
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'POST' && request.url === notesPath) {
      if (holdNextWrite) {
        holdNextWrite = false;
        heldWrite = () => {
          if (response.destroyed) return;
          if (dropNextWrite) {
            dropNextWrite = false;
            droppedWrites++;
            response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            response.end('{"code":"fixture_unconfirmed_write"}');
          } else app.server.emit('request', request, response);
        };
        return;
      }
    }
    if (muteColor && request.method === 'GET' && request.url.startsWith(publicBoard)) {
      delete request.headers[colorCapability.toLowerCase()];
      delete request.headersDistinct[colorCapability.toLowerCase()];
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => {
      if (request.url === '/api/visitors/live') visitorSocket = socket;
      app.server.emit('upgrade', request, socket, head);
    });
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    const guestEvents = await observeGuest(guest);
    await registerByApi(owner, 'Lou Recette couleurs de forme');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const name = 'Remplissage et contour';
    const rectangle = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -295, y: -110, w: 166, h: 111 };
    const ellipse = { id: randomUUID(), type: 'ellipse', shape: 'ellipse', x: 65, y: -76, w: 180, h: 136,
      fill: '#13579b20', stroke: '#7157d7' };
    const imported = await owner.request.post('/api/boards/import', { headers: account,
      data: { name, objects: [rectangle, ellipse] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await owner.request.put(`${path}/start-view`, { headers: account, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.evaluate(({ boardId, account }) => {
      const url = new URL(`/api/boards/${boardId}/live`, location.href);
      url.protocol = 'wss:';
      url.searchParams.set('account', account);
      const socket = new WebSocket(url);
      const state = { socket, snapshots: [], scope: null };
      window.canevifLegacyMember = state;
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type !== 'snapshot') return;
        state.scope = message.draftScope;
        state.snapshots.push({ revision: message.revision, objects: message.objects });
      });
    }, { boardId: board.id, account: user.id });
    const legacyAt = revision => owner.evaluate(value => window.canevifLegacyMember.snapshots.find(snapshot => snapshot.revision === value), revision);

    const issued = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { link, token } = await issued.json();
    await guest.goto(`/visiteur#visiteur=${token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
    const surface = canvas(guest);
    const bounds = await surface.boundingBox();
    expect(bounds).toBeTruthy();
    const actions = guest.getByRole('group', { name: 'Actions de la forme', exact: true });
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    const visit = { 'X-MonApp-Visit': link.id, [shapeCapability]: '1' };
    const objectIn = (scene, object) => scene.objects.find(entry => entry.id === object.id);
    async function guestScene(colors = true) {
      const response = await guest.request.get(publicBoard, { headers: { ...visit, ...(colors && { [colorCapability]: '1' }) } });
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function memberScene() {
      const response = await owner.request.get(path, { headers: account });
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function memberPatch(id, patch) {
      await owner.evaluate(({ id, patch }) => {
        const { scope, socket } = window.canevifLegacyMember;
        socket.send(JSON.stringify({ type: 'op', draftScope: scope, op: { id: crypto.randomUUID(), kind: 'update', objectId: id, patch } }));
      }, { id, patch });
    }
    async function selectShape(shape) {
      await surface.click({ position: { x: bounds.width / 2 + shape.x + shape.w / 2, y: bounds.height / 2 + shape.y + shape.h / 2 } });
    }
    async function choose(field, color, customValue) {
      const isFill = field === 'fill';
      const control = button(actions, isFill ? 'Remplissage' : 'Contour');
      await expect(control).toBeEnabled();
      await control.press('Enter');
      const palette = guest.getByRole('group', { name: isFill ? 'Palette de remplissage' : 'Palette de contour', exact: true });
      if (customValue) {
        await button(palette, 'Couleur personnalisée').press('Enter');
        const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
        await hex.fill(customValue);
        await hex.press('Enter');
      } else await button(palette, `Appliquer la couleur ${color}`).click();
      await expect(palette).toHaveCount(0);
      await expect(control).toBeFocused();
    }
    async function confirmation(pending) {
      const response = await pending;
      expect(response.status()).toBe(200);
      const headers = await response.request().allHeaders();
      expect(headers[colorCapability.toLowerCase()]).toBe('1');
      expect(headers[shapeCapability.toLowerCase()]).toBe('1');
      expect(headers['x-monapp-visit-scope']).toMatch(/^[a-f0-9]{64}$/u);
      return { command: response.request().postDataJSON(), receipt: await response.json(), scope: headers['x-monapp-visit-scope'] };
    }
    async function historyAction(kind, target, type, field) {
      const control = button(tools, kind === 'undo' ? 'Annuler' : 'Rétablir');
      await expect(control).toBeEnabled();
      const pending = writeResponse(guest, command => command.kind === kind && command.targetOperationId === target);
      await control.click();
      const { command, receipt } = await confirmation(pending);
      expect(command).toMatchObject({ objectType: type, shapeColor: field });
      return receipt.revision;
    }

    const start = await guestScene();
    expect(objectIn(start, rectangle)).not.toHaveProperty('fill');
    expect(objectIn(start, rectangle)).not.toHaveProperty('stroke');
    await expect.poll(() => legacyAt(start.revision)).toMatchObject({ revision: start.revision });
    await selectShape(rectangle);
    const fillRequest = writeResponse(guest, command => command.kind === 'update' && command.shapeColor === 'fill');
    await choose('fill', 'Menthe', '#13579b');
    const colored = await confirmation(fillRequest);
    expect(colored.command).toMatchObject({ objectType: 'rect', objectId: rectangle.id, expected: { fill: null }, patch: { fill: '#13579b' } });
    expect(objectIn(await memberScene(), rectangle)).toMatchObject({ fill: '#13579b' });
    const legacy = await guestScene(false);
    expect(legacy.contribution).not.toHaveProperty('shapeColors');
    expect(legacy.contribution.history.undo).toBeNull();
    expect(legacy.contribution.basicShapes.history.undo).toBeNull();
    expect(legacy.contribution.basicShapes.objects).toEqual(start.contribution.basicShapes.objects);
    expect(objectIn(legacy, rectangle)).toMatchObject({ fill: '#13579b' });
    const legacyUndo = { id: randomUUID(), kind: 'undo', objectType: 'rect', targetOperationId: colored.command.id };
    for (const data of [legacyUndo, { ...legacyUndo, shapeColor: 'fill' }]) {
      const refused = await guest.request.post(notesPath, {
        headers: { ...visit, Origin: origin, 'X-MonApp-Visit-Scope': colored.scope }, data,
      });
      expect(refused.ok()).toBe(false);
    }
    expect((await guestScene()).revision).toBe(colored.receipt.revision);

    const movement = { x: rectangle.x + 19, y: rectangle.y + 13, stroke: '#7051a7' };
    await memberPatch(rectangle.id, movement);
    await expect.poll(async () => objectIn(await memberScene(), rectangle)).toMatchObject(movement);
    const undone = await historyAction('undo', colored.command.id, 'rect', 'fill');
    await expect.poll(() => legacyAt(undone)).toMatchObject({ revision: undone });
    const snapshotAfterUndo = await legacyAt(undone);
    expect(objectIn(snapshotAfterUndo, rectangle)).toEqual({ ...rectangle, ...movement });
    expect(objectIn(await memberScene(), rectangle)).not.toHaveProperty('fill');
    await historyAction('redo', colored.command.id, 'rect', 'fill');
    expect(objectIn(await memberScene(), rectangle)).toEqual({ ...rectangle, ...movement, fill: '#13579b' });
    await expect(button(actions, 'Contour')).toBeEnabled();

    const competingPosition = { x: movement.x + 13, y: movement.y + 7 };
    const move = writeResponse(guest, command => command.kind === 'update' && command.objectId === rectangle.id && !command.shapeColor);
    const followingColor = writeResponse(guest, command => command.kind === 'update' && command.objectId === rectangle.id && command.shapeColor === 'stroke');
    holdNextWrite = true;
    try {
      const center = { x: bounds.x + bounds.width / 2 + movement.x + rectangle.w / 2,
        y: bounds.y + bounds.height / 2 + movement.y + rectangle.h / 2 };
      await guest.mouse.move(center.x, center.y);
      await guest.mouse.down();
      await guest.mouse.move(center.x + 25, center.y + 17, { steps: 6 });
      await guest.mouse.up();
      await expect.poll(() => typeof heldWrite).toBe('function');
      await choose('stroke', 'Rose');
      await memberPatch(rectangle.id, competingPosition);
      await expect.poll(async () => objectIn(await memberScene(), rectangle)).toMatchObject(competingPosition);
    } finally { releaseHeldWrite(); }
    expect((await move).status()).toBe(409);
    await confirmation(followingColor);
    expect(objectIn(await memberScene(), rectangle)).toMatchObject({ ...competingPosition, fill: '#13579b', stroke: '#f5c8d3' });

    await selectShape(ellipse);
    const strokeRequest = writeResponse(guest, command => command.kind === 'update' && command.shapeColor === 'stroke');
    await choose('stroke', 'Bleu', '#2468ac');
    const outlined = await confirmation(strokeRequest);
    expect(outlined.command).toMatchObject({ objectId: ellipse.id, objectType: 'ellipse',
      expected: { stroke: ellipse.stroke }, patch: { stroke: '#2468ac' } });
    expect(objectIn(await memberScene(), ellipse)).toEqual({ ...ellipse, stroke: '#2468ac' });

    holdNextWrite = true;
    dropNextWrite = true;
    try {
      await choose('stroke', 'Rose');
      await expect.poll(() => typeof heldWrite).toBe('function');
    } finally { releaseHeldWrite(); }
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeVisible();
    expect(droppedWrites).toBe(1);
    expect((await memberScene()).revision).toBe(outlined.receipt.revision);
    const readyCount = guestEvents.filter(event => event.type === 'ready').length;
    muteColor = true;
    expect(visitorSocket).toBeTruthy();
    visitorSocket.destroy();
    await expect.poll(() => guestEvents.filter(event => event.type === 'ready').length).toBe(readyCount + 1);
    await expect(actions).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(tools.getByRole('combobox', { name: 'Formes', exact: true })).toBeEnabled();
    expect((await memberScene()).revision).toBe(outlined.receipt.revision);
    expect(objectIn(await memberScene(), ellipse)).toEqual({ ...ellipse, stroke: '#2468ac' });
  } finally {
    releaseHeldWrite();
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('a guest applies projected changes and recovers with one authorized read', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const reads = [];
  const received = [];
  const sent = [];
  let app;
  let guestSocket;
  let rateLimitNext = false;
  let corruptNextDelta = false;
  const tls = createServer({ key, cert }, (request, response) => {
    if (request.method === 'GET' && request.url.startsWith(publicBoard)) {
      const channel = request.headers['x-monapp-visit-projection-channel'];
      const rateLimited = Boolean(channel && rateLimitNext);
      reads.push({ channel, rateLimited, time: performance.now(), conditional: request.url.includes('version=') });
      if (rateLimited) {
        rateLimitNext = false;
        response.writeHead(429, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '1' });
        response.end('{"code":"rate_limited"}');
        return;
      }
    }
    app.server.emit('request', request, response);
  });
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => {
      if (request.url === '/api/visitors/live') guestSocket = socket;
      app.server.emit('upgrade', request, socket, head);
    });
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1100, height: 820 } };
    for (let index = 0; index < 2; index++) contexts.push(await browser.newContext(options));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await observeGuest(guest);
    await guest.routeWebSocket('**/api/visitors/live', socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => {
        sent.push(JSON.parse(message.toString()));
        server.send(message);
      });
      server.onMessage(message => {
        const frame = JSON.parse(message.toString());
        received.push(frame);
        if (corruptNextDelta && frame.type === 'projection-delta') {
          corruptNextDelta = false;
          socket.send(JSON.stringify({ ...frame, fromRevision: frame.fromRevision - 1 }));
        } else socket.send(message);
      });
    });

    await registerByApi(owner, 'Lou Recette projection');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const account = { 'X-MonApp-Account': user.id, Origin: origin };
    const note = { id: randomUUID(), type: 'sticky', text: 'Note initiale', x: -110, y: -70, w: 200, h: 140 };
    const name = 'Visite avec mises à jour';
    const imported = await owner.request.post('/api/boards/import', { headers: account, data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const setView = data => owner.request.put(`${path}/start-view`, { headers: account, data });
    expect((await setView({ x: 0, y: 0, zoom: 1 })).status()).toBe(200);
    await owner.goto(`/?board=${board.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.evaluate(({ boardId, account }) => {
      const url = new URL(`/api/boards/${boardId}/live`, location.href);
      url.protocol = 'wss:';
      url.searchParams.set('account', account);
      const socket = new WebSocket(url);
      window.canevifProjectionMember = { socket };
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') window.canevifProjectionMember.scope = message.draftScope;
      });
    }, { boardId: board.id, account: user.id });
    await expect.poll(() => owner.evaluate(() => Boolean(window.canevifProjectionMember.scope))).toBe(true);
    const issued = await owner.request.post(`${path}/visitor-link`, { headers: account, data: { role: 'contribute', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { link, token } = await issued.json();
    await guest.goto(`/visiteur#visiteur=${token}&contribution=1`);
    await button(guest, 'Ouvrir pour contribuer').click();
    await guest.bringToFront();
    await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
    const appliedCount = () => sent.filter(event => event.type === 'projection-applied').length;
    const basisCount = () => sent.filter(event => event.type === 'projection-base').length;
    await expect.poll(basisCount).toBe(1);
    expect(reads.map(read => Boolean(read.channel))).toEqual([false, true]);

    const writeMemberText = text => owner.evaluate(({ id, text }) => {
      const { socket, scope } = window.canevifProjectionMember;
      socket.send(JSON.stringify({ type: 'op', draftScope: scope, op: { id: crypto.randomUUID(), kind: 'update', objectId: id, patch: { text } } }));
    }, { id: note.id, text });
    const memberText = 'Texte mis à jour par le membre';
    await writeMemberText(memberText);
    await expectPainted(guest, memberText);
    await expect.poll(appliedCount).toBe(1);
    const surface = canvas(guest);
    const bounds = await surface.boundingBox();
    expect(bounds).toBeTruthy();
    await surface.dblclick({ position: { x: bounds.width / 2 + note.x + note.w / 2, y: bounds.height / 2 + note.y + note.h / 2 } });
    const field = guest.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    const guestText = 'Texte confirmé sans un nouveau GET';
    const save = writeResponse(guest, command => command.kind === 'update' && command.patch?.text === guestText);
    await field.fill(guestText);
    await field.press('Control+Enter');
    const response = await save;
    expect(response.status()).toBe(200);
    const receipt = await response.json();
    await expect.poll(appliedCount).toBe(2);
    await expect(button(guest.getByRole('toolbar', { name: 'Outils de contribution' }), 'Annuler')).toBeEnabled();
    const deltas = received.filter(event => event.type === 'projection-delta');
    expect(deltas[1]).toMatchObject({ fromRevision: deltas[0].revision, revision: receipt.revision, objects: [{ id: note.id, text: guestText }] });
    expect(reads).toHaveLength(2);

    rateLimitNext = true;
    expect((await setView({ x: 20, y: 10, zoom: 0.9 })).status()).toBe(200);
    await expect.poll(() => reads.filter(read => read.rateLimited).length).toBe(1);
    await expect(guest.getByRole('alert')).toContainText('La synchronisation du tableau est en attente.');
    await guest.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(basisCount).toBe(2);
    expect(reads).toHaveLength(4);
    expect(reads[3]).toMatchObject({ channel: reads[1].channel, conditional: false });
    expect(reads[3].time - reads[2].time).toBeGreaterThanOrEqual(950);
    expect((await (await owner.request.get(path, { headers: account })).json()).revision).toBe(receipt.revision);
    expect(received.filter(event => event.type === 'projection-refresh')).toHaveLength(1);

    corruptNextDelta = true;
    const recoveredText = 'Texte retrouvé après un lot désordonné';
    await writeMemberText(recoveredText);
    await expect.poll(basisCount).toBe(3);
    await expectPainted(guest, recoveredText);
    expect(appliedCount()).toBe(2);
    expect(sent.filter(event => event.type === 'projection-refresh')).toEqual([{ type: 'projection-refresh' }]);
    expect(reads).toHaveLength(5);

    guestSocket.destroy();
    await expect.poll(basisCount).toBe(4);
    expect(reads.filter(read => read.channel).at(-1).channel).not.toBe(reads[1].channel);
    await expectPainted(guest, recoveredText);
    expect((await owner.request.delete(`${path}/visitor-link/${link.id}`, { headers: account })).status()).toBe(200);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    expect((await guest.request.get(publicBoard)).status()).toBe(401);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

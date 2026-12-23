import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { contextCommand, expectBoardFocused, registerByApi } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const commandsPath = '/api/visitors/notes';
const removalHeader = 'X-MonApp-Visitor-Note-Removal';
const deleteLabel = 'Supprimer le post-it';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const actions = page => page.getByRole('toolbar', { name: 'Outils de contribution', exact: true });

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });

function visitorApp(origin, dbPath) {
  const options = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_TRUSTED_PROXY_IPS: undefined, MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const previous = Object.fromEntries(Object.keys(options).map(name => [name, process.env[name]]));
  function apply(settings) {
    for (const [key, value] of Object.entries(settings)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  try { apply(options); return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false }); }
  finally { apply(previous); }
}

function note(text, x, y, fields = {}) {
  return { id: randomUUID(), type: 'sticky', text, x, y, w: 184, h: 114, ...fields };
}

async function fixture(browser, cleanup) {
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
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
  tls.listen(0, '127.0.0.1');
  await once(tls, 'listening');
  const origin = `https://127.0.0.1:${tls.address().port}`;
  app = visitorApp(origin, database.path);
  tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));

  async function createPage() {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1100, height: 820 },
      ignoreHTTPSErrors: true, deviceScaleFactor: 1, reducedMotion: 'reduce', serviceWorkers: 'block' });
    contexts.push(context);
    await context.addInitScript(() => {
      window.visitorRemovalDraws = [];
      const prototype = CanvasRenderingContext2D.prototype;
      const { clearRect, fillText } = prototype;
      prototype.clearRect = function (...args) {
        if (this.canvas.dataset?.testid === 'board-canvas') window.visitorRemovalDraws = [];
        return Reflect.apply(clearRect, this, args);
      };
      prototype.fillText = function (text, ...args) {
        if (this.canvas.dataset?.testid === 'board-canvas') window.visitorRemovalDraws.push(text);
        return Reflect.apply(fillText, this, [text, ...args]);
      };
    });
    return context.newPage();
  }

  const owner = await createPage();
  await registerByApi(owner, 'Lou Recette retrait');
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, Origin: origin };
  const first = note('Choix confirmé', -295, -160, { color: '#bde9e1', fontWeight: 'bold', textAlign: 'center' });
  const second = note('Travail de cuisine', 65, -160);
  const protectedNote = note('Rappel verrouillé', -295, 15, { locked: true });
  const intact = note('Repère permanent', 65, 15);
  const name = 'Atelier de retrait invité';
  const imported = await owner.request.post('/api/boards/import', { headers, data: { name, objects: [first, second, protectedNote, intact] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await owner.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await owner.goto(`/?board=${board.id}`);
  await expect(owner.locator('#connection-status')).toContainText('En direct');

  async function issue(role, noteComments = true) {
    const response = await owner.request.post(path + '/visitor-link', { headers,
      data: { role, durationHours: 1, ...(role === 'contribute' && { noteComments }) } });
    expect(response.status()).toBe(201);
    return response.json();
  }

  async function guest(grant, role = 'contribute', negotiateRemoval = true) {
    const page = await createPage();
    if (!negotiateRemoval) await page.route('**/api/visitors/board*', route => {
      const headers = route.request().headers();
      delete headers[removalHeader.toLowerCase()];
      return route.continue({ headers });
    });
    const writes = [];
    const outgoing = [];
    const incoming = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === commandsPath && request.method() === 'POST') writes.push(request.postDataJSON());
    });
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== '/api/visitors/live') return;
      socket.on('framesent', ({ payload }) => outgoing.push(JSON.parse(payload.toString())));
      socket.on('framereceived', ({ payload }) => incoming.push(JSON.parse(payload.toString())));
    });
    await page.goto(`/visiteur#visiteur=${grant.token}${role === 'contribute' ? '&contribution=1' : ''}`);
    await page.bringToFront();
    await button(page, role === 'contribute' ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(canvas(page)).toBeVisible();
    expect(await (await page.request.get('/api/auth/me')).json()).toEqual({ user: null });
    if (role === 'contribute') {
      await expect(button(actions(page), 'Sélection')).toBeEnabled();
      await expect.poll(() => outgoing.some(frame => frame.type === 'projection-base')).toBe(true);
    }
    return { page, writes, incoming };
  }

  async function boardSnapshot() {
    const response = await owner.request.get(path, { headers });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function visitorSnapshot(page, grant, negotiated = true) {
    const response = await page.request.get('/api/visitors/board', { headers: {
      'X-MonApp-Visit': grant.link.id, ...(negotiated && { [removalHeader]: '1' }),
    } });
    expect(response.status()).toBe(200);
    return response.json();
  }

  async function memberEdit(op) {
    const cookies = (await owner.context().cookies(origin)).map(item => item.name + '=' + item.value).join('; ');
    const socket = new WebSocket(origin.replace(/^https/u, 'wss') + path + '/live?account=' + encodeURIComponent(user.id),
      { origin, headers: { Cookie: cookies }, rejectUnauthorized: false });
    memberSockets.push(socket);
    const frames = [];
    socket.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      frames.push(...(frame.type === 'ops' ? frame.operations.map(entry => ({ type: 'op', ...entry })) : [frame]));
    });
    socket.on('error', () => {});
    await once(socket, 'open', { signal: AbortSignal.timeout(8_000) });
    await expect.poll(() => frames.some(frame => frame.type === 'snapshot')).toBe(true);
    const { draftScope } = frames.find(frame => frame.type === 'snapshot');
    const id = randomUUID();
    socket.send(JSON.stringify({ type: 'op', draftScope, op: { id, ...op } }));
    await expect.poll(() => frames.some(frame => frame.type === 'op' && frame.op?.id === id)).toBe(true);
    return frames.find(frame => frame.type === 'op' && frame.op?.id === id).revision;
  }

  return { owner, headers, path, first, second, protectedNote, intact, issue, guest, boardSnapshot, visitorSnapshot, memberEdit };
}

async function pointOn(page, note) {
  const bounds = await canvas(page).boundingBox();
  expect(bounds).toBeTruthy();
  return { x: bounds.width / 2 + note.x + note.w / 2, y: bounds.height / 2 + note.y + note.h / 2 };
}

/** Dans la marge du haut : sur le texte d’une note déjà choisie, un clic de plus placerait le curseur. */
async function select(page, note, modifiers = []) {
  const { x, y } = await pointOn(page, note);
  await canvas(page).click({ position: { x, y: y - note.h / 2 + 12 }, modifiers });
}

async function openMenu(page, note) {
  await canvas(page).click({ button: 'right', position: await pointOn(page, note) });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

async function painted(page, intact, note, present = true) {
  await page.bringToFront();
  const normalize = value => value.replace(/\s/gu, '');
  await expect.poll(async () => {
    const text = normalize(await page.evaluate(() => (window.visitorRemovalDraws ?? []).join('')));
    return text.includes(normalize(intact.text)) && text.includes(normalize(note.text)) === present;
  }, { timeout: 12_000 }).toBe(true);
}

function commandResponse(page, accepts) {
  return page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === commandsPath && request.method() === 'POST' && accepts(request.postDataJSON());
  }, { timeout: 15_000 });
}

async function expectRemoval(response, target, generation, observedRevision) {
  expect(response.status()).toBe(200);
  expect(await response.request().headerValue(removalHeader)).toBe('1');
  const command = response.request().postDataJSON();
  expect(command).toEqual({ id: expect.any(String), kind: 'delete', objectId: target.id,
    expectedCreatedRevision: generation, observedRevision });
  const saved = await response.json();
  expect(saved).toMatchObject({ operationId: command.id, objectId: target.id, createdRevision: generation, duplicate: false });
  return saved;
}

async function changeHistory(page, kind, targetOperationId) {
  const response = commandResponse(page, command => command.kind === kind);
  await button(actions(page), kind === 'undo' ? 'Annuler' : 'Rétablir').click();
  const confirmed = await response;
  expect(confirmed.status()).toBe(200);
  expect(await confirmed.request().headerValue(removalHeader)).toBe('1');
  expect(confirmed.request().postDataJSON()).toEqual({ id: expect.any(String), kind, targetOperationId, removeNote: true });
  return confirmed.json();
}

for (const locked of [false, true]) test(locked
  ? 'the keyboard menu does not move the camera to a locked note after panning'
  : 'a guest can open note dimensions from the keyboard after panning the selection out of view', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const { page, writes } = await f.guest(await f.issue('contribute', !locked));
    const note = locked ? f.protectedNote : f.first;
    await painted(page, f.intact, note);
    await select(page, note);
    if (!locked) await expect(button(page, 'Taille du post-it')).toBeVisible();
    const box = await canvas(page).boundingBox();
    await page.keyboard.down('Space');
    try {
      await page.mouse.move(box.x + box.width - 80, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 10 });
      await page.mouse.up();
    } finally { await page.keyboard.up('Space'); }
    if (locked) {
      const drawn = () => page.evaluate(() => window.visitorRemovalDraws.join('').replace(/\s/gu, ''));
      const label = note.text.replace(/\s/gu, '');
      await expect.poll(drawn).not.toContain(label);
      await canvas(page).press('Shift+F10');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect(page.getByRole('menu')).toHaveCount(0);
      expect(await drawn()).not.toContain(label);
      expect(writes).toEqual([]);
      return;
    }
    const toolbar = page.locator('.monapp-canvas__selection-toolbar');
    await expect(toolbar).toHaveCount(1);
    await expect(toolbar).not.toHaveAttribute('data-positioned', '');
    await canvas(page).press('Shift+F10');
    const dimensions = page.getByRole('menuitem', { name: 'Dimensions du post-it', exact: true });
    await page.keyboard.press('d');
    await expect(dimensions).toBeFocused();
    await page.keyboard.press('Enter');
    const width = page.getByRole('spinbutton', { name: 'Largeur', exact: true });
    await expect(width).toBeFocused();
    await expect(width).toHaveValue(String(f.first.w));
    expect(writes).toEqual([]);
  } finally { await Promise.all(cleanup.map(fn => fn())); }
});

test('guest sticky menu opens the existing text, size and color controls without extra writes', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { page, writes } = await f.guest(grant);
    await painted(page, f.intact, f.first);
    const menu = await openMenu(page, f.first);
    const item = name => menu.getByRole('menuitem', { name, exact: true });
    await expect(item('Commenter la note')).toBeFocused();
    await expect(item(deleteLabel)).toBeVisible();
    await item('Format du texte').click();
    await expect(menu).toHaveCount(0);
    const mode = page.getByRole('combobox', { name: 'Mode de taille du texte', exact: true });
    await expect(mode).toBeFocused();
    expect(writes).toEqual([]);
    const style = commandResponse(page, command => command.objectId === f.first.id && command.patch?.fontStyle === 'italic');
    await button(page, 'Italique').click();
    expect((await style).status()).toBe(200);
    await mode.press('Escape');
    await expect(button(page, 'Format du texte du post-it')).toBeFocused();
    await page.keyboard.press('Escape');
    await expectBoardFocused(page);

    await canvas(page).press('Shift+F10');
    await page.keyboard.press('d');
    await expect(item('Dimensions du post-it')).toBeFocused();
    await page.keyboard.press('Enter');
    const width = page.getByRole('spinbutton', { name: 'Largeur', exact: true });
    await expect(width).toBeFocused();
    await expect(width).toHaveValue(String(f.first.w));
    await width.fill('200');
    await canvas(page).press('Shift+F10');
    await item('Dimensions du post-it').click();
    await expect(width).toBeFocused();
    await expect(width).toHaveValue('200');
    await width.press('Escape');
    await expect(button(page, 'Taille du post-it')).toBeFocused();
    await page.keyboard.press('Escape');
    await canvas(page).press('Shift+F10');
    await item('Dimensions du post-it').click();
    await expect(width).toHaveValue(String(f.first.w));
    const resized = commandResponse(page, command => command.objectId === f.first.id && command.patch?.w === 212);
    await width.fill('212');
    await width.press('Enter');
    expect((await resized).status()).toBe(200);
    await expect(button(page, 'Taille du post-it')).toBeFocused();
    await page.keyboard.press('Escape');
    await canvas(page).press('Shift+F10');
    await item('Couleur du post-it').click();
    await expect(button(page, 'Appliquer la couleur Menthe')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(page, 'Appliquer la couleur Sable')).toBeFocused();
    const recolored = commandResponse(page, command => command.objectId === f.first.id && command.patch?.color === '#f9e1a9');
    await page.keyboard.press('Enter');
    expect((await recolored).status()).toBe(200);
    expect(writes).toHaveLength(3);
    expect((await f.boardSnapshot()).objects.find(object => object.id === f.first.id))
      .toMatchObject({ fontStyle: 'italic', color: '#f9e1a9', w: 212 });
  } finally { await Promise.all(cleanup.map(fn => fn())); }
});

/**
 * Retient les images jusqu’à Entrée, puis les fait passer juste avant la tâche où le champ de frappe prend le clavier.
 * La CI rencontre parfois cet ordre ; ici il est certain, dans les trois moteurs.
 */
const framesBeforeTyping = page => page.evaluate(() => {
  const [frame, later] = [window.requestAnimationFrame.bind(window), window.setTimeout.bind(window)];
  let frames = [];
  let released = false;
  window.addEventListener('keyup', event => { released ||= event.key === 'Enter'; }, true);
  window.requestAnimationFrame = callback => frames ? -frames.push(callback) : frame(callback);
  window.setTimeout = (callback, delay, ...values) => later(() => {
    if (released && !delay && frames) {
      const ready = frames;
      frames = undefined;
      ready.forEach(run => run(performance.now()));
    }
    callback(...values);
  }, delay);
});

test('guest sticky menu keeps formatting independent of comments and removal and withdraws access on lock', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const shape = { id: randomUUID(), type: 'rect', x: -40, y: 170, w: 120, h: 65 };
    await f.memberEdit({ kind: 'create', object: shape });
    const grant = await f.issue('contribute', false);
    const { page, writes } = await f.guest(grant, 'contribute', false);
    await painted(page, f.intact, f.first);
    const menu = await openMenu(page, f.first);
    await expect(menu.getByRole('menuitem')).toHaveText(['Format du texte', 'Dimensions du post-it', 'Couleur du post-it']);
    await f.memberEdit({ kind: 'update', objectId: f.first.id, patch: { locked: true } });
    await expect(menu).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    for (const object of [f.protectedNote, shape]) {
      await canvas(page).click({ button: 'right', position: await pointOn(page, object) });
      await expect(menu).toHaveCount(0);
      await select(page, object);
      await canvas(page).press('Shift+F10');
      await expect(menu).toHaveCount(0);
    }
    await openMenu(page, f.second);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const width = page.getByRole('spinbutton', { name: 'Largeur', exact: true });
    await expect(width).toBeFocused();
    await width.fill('210');
    await f.memberEdit({ kind: 'update', objectId: f.second.id, patch: { groupId: randomUUID() } });
    await expect(width).toHaveCount(0);
    await expectBoardFocused(page);
    await canvas(page).press('Shift+F10');
    await expect(menu).toHaveCount(0);
    // Le panneau garde le clavier qu’il vient de prendre : la largeur tapée n’irait pas dans le post-it.
    await framesBeforeTyping(page);
    await openMenu(page, f.intact);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(width).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(width).toHaveCount(0);
    await openMenu(page, f.intact);
    expect((await f.owner.request.delete(f.path + '/visitor-link/' + grant.link.id, { headers: f.headers })).status()).toBe(200);
    await expect(menu).toHaveCount(0);
    await expect(canvas(page)).toHaveCount(0);
    expect(writes).toEqual([]);
    const { page: reader, writes: readWrites } = await f.guest(await f.issue('read'), 'read');
    await painted(reader, f.intact, f.intact);
    await canvas(reader).click({ button: 'right', position: await pointOn(reader, f.intact) });
    await expect(reader.getByRole('menu')).toHaveCount(0);
    expect(readWrites).toEqual([]);
  } finally { await Promise.all(cleanup.map(fn => fn())); }
});

test('a guest removes and restores a painted sticky, and a member can recover it after revocation', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  test.setTimeout(75_000);
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { page: writer, writes, incoming } = await f.guest(grant);
    const { page: witness } = await f.guest(grant);
    const initial = await f.visitorSnapshot(writer, grant);
    const generation = initial.contribution.notes.find(entry => entry.id === f.first.id).createdRevision;
    expect(initial.contribution.notes.find(entry => entry.id === f.first.id)).toMatchObject({ removable: true });
    expect(initial.contribution.noteRemoval.history).toEqual({ undo: false, redo: false });
    const legacy = await f.visitorSnapshot(writer, grant, false);
    expect(legacy.contribution.noteRemoval).toBeUndefined();
    expect(legacy.contribution.notes.find(entry => entry.id === f.first.id).removable).toBeUndefined();
    for (const page of [f.owner, witness, writer]) await painted(page, f.intact, f.first);

    await canvas(writer).dblclick({ position: await pointOn(writer, f.first) });
    const field = writer.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.fill(f.first.text + 'x');
    await field.press('End');
    await field.press('Backspace');
    await expect(field).toHaveValue(f.first.text);
    await field.press('Delete');
    await expect(field).toHaveValue(f.first.text);
    await field.press('Escape');
    expect(writes.filter(command => command.kind === 'delete')).toEqual([]);
    expect((await f.boardSnapshot()).revision).toBe(initial.revision);

    const menu = await openMenu(writer, f.first);
    await expect(await contextCommand(menu, 'Commenter la note')).toBeVisible();
    const deletion = commandResponse(writer, command => command.kind === 'delete');
    await menu.getByRole('menuitem', { name: deleteLabel, exact: true }).click();
    const removed = await expectRemoval(await deletion, f.first, generation, initial.revision);
    await expect(canvas(writer)).toBeFocused();
    for (const page of [writer, witness, f.owner]) await painted(page, f.intact, f.first, false);

    await writer.bringToFront();
    const restored = await changeHistory(writer, 'undo', removed.operationId);
    expect(restored.createdRevision).toBe(restored.revision);
    expect(restored.createdRevision).not.toBe(generation);
    for (const page of [writer, witness, f.owner]) await painted(page, f.intact, f.first);
    expect((await f.boardSnapshot()).objects.find(object => object.id === f.first.id)).toMatchObject(f.first);

    await writer.bringToFront();
    const removedAgain = await changeHistory(writer, 'redo', removed.operationId);
    await painted(witness, f.intact, f.first, false);
    const unknownHistory = await f.visitorSnapshot(writer, grant, false);
    expect(unknownHistory.contribution.history.undo).toBeNull();
    expect(unknownHistory.contribution.noteRemoval).toBeUndefined();

    expect((await f.owner.request.delete(f.path + '/visitor-link/' + grant.link.id, { headers: f.headers })).status()).toBe(200);
    await expect.poll(() => incoming.some(frame => frame.type === 'ended')).toBe(true);
    const closed = await writer.request.get('/api/visitors/board', { headers: { 'X-MonApp-Visit': grant.link.id } });
    expect(closed.status()).toBe(401);
    const viewerGrant = await f.issue('read');
    const { page: reader, writes: readerWrites } = await f.guest(viewerGrant, 'read');
    await expect(reader.getByText('Lecture seule', { exact: true })).toBeVisible();
    await painted(reader, f.intact, f.first, false);
    await select(reader, f.intact);
    await expect(button(reader, deleteLabel)).toHaveCount(0);
    await canvas(reader).press('Delete');
    expect(readerWrites).toEqual([]);
    await painted(reader, f.intact, f.intact);

    const recovery = await f.owner.request.get(f.path + '/history?kind=deleted', { headers: f.headers });
    expect(recovery.status()).toBe(200);
    const { history } = await recovery.json();
    expect(history).toEqual(expect.arrayContaining([expect.objectContaining({ objectId: f.first.id,
      revision: removedAgain.revision, kind: 'delete', restorable: true })]));
    const ownerSnapshot = await f.boardSnapshot();
    const reclaimed = await f.owner.request.post(f.path + '/history/' + removedAgain.revision, {
      headers: f.headers, data: { operationId: randomUUID(), draftScope: ownerSnapshot.draftScope },
    });
    expect(reclaimed.status()).toBe(200);
    await painted(f.owner, f.intact, f.first);
    await painted(reader, f.intact, f.first);
    expect((await f.boardSnapshot()).objects.find(object => object.id === f.first.id)).toMatchObject(f.first);
  } finally { await Promise.all(cleanup.map(fn => fn())); }
});

test('keyboard removal respects selection, protected notes and a concurrent edit', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  test.setTimeout(75_000);
  const cleanup = [];
  try {
    const f = await fixture(browser, cleanup);
    const grant = await f.issue('contribute');
    const { page: writer, writes } = await f.guest(grant);
    const initial = await f.visitorSnapshot(writer, grant);
    expect(initial.contribution.notes.find(entry => entry.id === f.protectedNote.id)?.removable).not.toBe(true);
    await select(writer, f.protectedNote);
    await canvas(writer).press('Delete');
    await select(writer, f.first);
    await select(writer, f.second, ['Shift']);
    await expect(button(writer, deleteLabel)).toHaveCount(0);
    await canvas(writer).press('Backspace');
    await expect(canvas(writer)).toBeVisible();
    expect(writes).toEqual([]);
    expect((await f.boardSnapshot()).revision).toBe(initial.revision);

    await canvas(writer).press('Escape');
    await select(writer, f.second);
    await expect(button(writer, deleteLabel)).toBeVisible();
    await canvas(writer).press('Shift+F10');
    const menu = writer.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: deleteLabel, exact: true })).toBeVisible();
    await writer.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expectBoardFocused(writer);
    const secondGeneration = initial.contribution.notes.find(entry => entry.id === f.second.id).createdRevision;
    const keyboardDeletion = commandResponse(writer, command => command.kind === 'delete');
    await canvas(writer).press('Delete');
    const removed = await expectRemoval(await keyboardDeletion, f.second, secondGeneration, initial.revision);
    await painted(writer, f.intact, f.second, false);
    const restored = await changeHistory(writer, 'undo', removed.operationId);
    await painted(writer, f.intact, f.second);
    await select(writer, f.second);
    const backspace = commandResponse(writer, command => command.kind === 'delete');
    await canvas(writer).press('Backspace');
    await expectRemoval(await backspace, f.second, restored.createdRevision, restored.revision);
    await painted(writer, f.intact, f.second, false);

    await select(writer, f.first);
    const toolbarRemoval = button(writer, deleteLabel);
    await toolbarRemoval.hover();
    const pointerRevision = (await f.visitorSnapshot(writer, grant)).revision;
    const pointerResponse = commandResponse(writer, command => command.kind === 'delete' && command.objectId === f.first.id);
    await writer.mouse.down();
    try {
      const text = 'Retouché';
      await f.memberEdit({ kind: 'update', objectId: f.first.id, patch: { text } });
      await painted(writer, f.intact, { ...f.first, text });
    } finally { await writer.mouse.up(); }
    const pointerConflict = await pointerResponse;
    expect(pointerConflict.request().postDataJSON().observedRevision).toBe(pointerRevision);
    expect(pointerConflict.status()).toBe(409);

    let intercepted;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const route = '**/api/visitors/notes';
    await writer.route(route, async request => {
      const body = request.request().postDataJSON();
      if (body?.kind === 'delete' && body.objectId === f.first.id) {
        intercepted = body;
        await gate;
      }
      await request.continue();
    });
    try {
      await select(writer, f.first);
      const response = commandResponse(writer, command => command.kind === 'delete' && command.objectId === f.first.id);
      await button(writer, deleteLabel).click();
      await expect.poll(() => intercepted).toMatchObject({
        kind: 'delete', objectId: f.first.id, expectedCreatedRevision: initial.contribution.notes.find(entry => entry.id === f.first.id).createdRevision,
      });
      const pendingMenu = await openMenu(writer, f.intact);
      await expect(pendingMenu.getByRole('menuitem')).toHaveText(['Commenter la note']);
      await writer.keyboard.press('Escape');
      const text = 'Corrigé par le membre';
      const committed = await f.memberEdit({ kind: 'update', objectId: f.first.id, patch: { text } });
      expect(committed).toBeGreaterThan(intercepted.observedRevision);
      release();
      expect((await response).status()).toBe(409);
      const final = await f.boardSnapshot();
      expect(final.revision).toBe(committed);
      expect(final.objects.find(object => object.id === f.first.id)?.text).toBe(text);
      await painted(writer, f.intact, { ...f.first, text });
    } finally {
      release();
      await writer.unroute(route);
    }
  } finally { await Promise.all(cleanup.map(fn => fn())); }
});

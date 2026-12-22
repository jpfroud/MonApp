import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { createStore, installVisitorHistoryV13Migration } from '../../server/store.mjs';
import { visitorHistoryV13Table } from '../../server/visitor-note-history.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';
import { createBoardByApi, registerByApi, showObjectProperties } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (where, name) => where.getByRole('button', { name, exact: true });
test.use({ trace: 'off', screenshot: 'off' });

function seedAppearanceHistory(path, boardId, note, value, field = 'tags') {
  using db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    const patch = field === 'shape' ? value : { [field]: value };
    const before = field === 'shape' ? { shape: note.shape ?? null, w: note.w, h: note.h } : { [field]: null };
    const { author_id: author, created_revision: generation } = db.prepare(`SELECT author_id, created_revision FROM board_visitor_operations
      WHERE board_id = ? AND object_id = ? ORDER BY revision DESC LIMIT 1`).get(boardId, note.id);
    const { revision } = db.prepare('SELECT revision + 1 AS revision FROM boards WHERE id = ?').get(boardId);
    const id = randomUUID();
    const time = new Date().toISOString();
    // Synthetic operation emitted by the future writer, so the exact bridge is exercised without enabling pose.
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} SELECT * FROM board_visitor_note_history_v5 WHERE author_id = ?`).run(author);
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify({ ...note, ...patch }), boardId, note.id);
    db.prepare('UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?').run(revision, time, boardId);
    const payload = { id, kind: 'update', objectId: note.id, patch, visitorHistoryVersion: 13, visitorStickyAppearanceField: field };
    db.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(boardId, revision, author, id, 'fixture', note.id, generation, JSON.stringify(payload), time);
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} (board_id, author_id, original_revision, object_id, generation, before)
      VALUES (?, ?, ?, ?, ?, ?)`).run(boardId, author, revision, note.id, generation, JSON.stringify(before));
    db.exec('COMMIT');
    return id;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function placeAsMember(page, boardId) {
  return page.evaluate(boardId => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = 'wss:';
    const socket = new WebSocket(url);
    const op = { id: crypto.randomUUID(), kind: 'create', object: { id: crypto.randomUUID(), type: 'rect', shape: 'rectangle', x: 400, y: 300, w: 60, h: 40 } };
    return new Promise((resolve, reject) => {
      socket.addEventListener('error', () => reject(new Error('Member connection interrupted')), { once: true });
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op }));
        const operations = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
        if (operations.some(entry => entry.op.id === op.id)) resolve();
      });
    }).finally(() => socket.close());
  }, boardId);
}

async function visitTags(browser, run, touch = false, intercept, styles = true) {
  test.skip(!certificates, 'Requires short-lived HTTPS certificates for the loopback fixture.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  createStore(database.path).close();
  {
    using db = new DatabaseSync(database.path);
    installVisitorHistoryV13Migration(db);
  }
  let app;
  const retiring = [];
  const tls = createServer({ key, cert }, (request, response) => {
    intercept?.(request, response);
    app.server.emit('request', request, response);
  });
  const contexts = [];
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = 'https://127.0.0.1:' + tls.address().port;
    app = makeVisitorApp(baseURL, database.path, { v13Styles: styles });
    function switchStyles(enabled) {
      const previous = app;
      app = makeVisitorApp(baseURL, database.path, { v13Styles: enabled });
      const retired = previous.close();
      retiring.push(retired);
      return retired;
    }
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    async function open(mobile = false) {
      const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(mobile && { viewport: { width: 390, height: 844 }, hasTouch: true }) });
      contexts.push(context);
      return context.newPage();
    }
    const owner = await open();
    await registerByApi(owner, 'Membre tags V13');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const boardId = await createBoardByApi(owner, 'Atelier V13');
    const path = '/api/boards/' + boardId;
    const headers = { 'X-MonApp-Account': user.id, Origin: baseURL };
    const scene = async () => (await (await owner.request.get(path, { headers })).json()).objects;
    const link = await owner.request.post(path + '/visitor-link', { data: { role: 'contribute', durationHours: 1 }, headers });
    expect(link.status()).toBe(201);
    const grant = await link.json();
    const guest = await open(touch);
    const writes = [];
    guest.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/visitors/notes') writes.push(request.postDataJSON());
    });
    await guest.goto('/visiteur#visiteur=' + grant.token + '&contribution=1');
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    const canvas = guest.getByTestId('board-canvas');
    if (touch) {
      await button(guest, 'Post-it').tap();
      await button(guest.getByRole('group', { name: 'Créer un post-it', exact: true }), 'Post-it Jaune').tap();
    } else await canvas.dblclick();
    await guest.getByTestId('canvas-text-editor').fill('Post-it visiteur');
    await guest.getByTestId('canvas-text-editor').press('Control+Enter');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await expect.poll(async () => (await scene())[0]?.text).toBe('Post-it visiteur');
    const note = (await scene())[0];
    await run({ database, boardId, note, owner, guest, canvas, scene, writes, path, headers, grant, switchStyles });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close(), ...retiring]);
    await database.close();
  }
}

test('a guest undoes and redoes while the change of another person is still loading', async ({ browser }) => {
  await visitTags(browser, async ({ boardId, note, owner, guest, canvas, scene, writes }) => {
    const boardReads = '**/api/visitors/board*';
    const text = async () => (await scene()).find(object => object.id === note.id).text;
    await owner.goto('/?board=' + boardId);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    for (const [kind, act] of [['undo', () => canvas.press('Control+z')], ['redo', () => button(guest, 'Rétablir').click({ timeout: 5_000 })]]) {
      const reading = Promise.withResolvers();
      const release = Promise.withResolvers();
      const held = async route => {
        reading.resolve();
        await release.promise;
        await route.continue();
      };
      await guest.route(boardReads, held);
      try {
        await placeAsMember(owner, boardId);
        await reading.promise;
        await guest.bringToFront();
        await act();
        await expect.poll(() => writes.at(-1).kind).toBe(kind);
        await expect.poll(text).toBe(kind === 'undo' ? '' : note.text);
      } finally { release.resolve(); }
      await expect(button(guest, kind === 'undo' ? 'Rétablir' : 'Annuler')).toBeEnabled();
      await guest.unroute(boardReads, held);
    }
  });
});

test('visitor tags history negotiates restoration and keeps the connected member and old client coherent', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, owner, guest, scene, writes, path, headers, grant }) => {
    const targetOperationId = seedAppearanceHistory(database.path, boardId, note, ['À valider']);

    const oldCapabilities = async route => {
      const headers = { ...route.request().headers() };
      delete headers['x-monapp-visitor-sticky-tags-history'];
      await route.continue({ headers });
    };
    await guest.route('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    await expect(button(guest, 'Annuler')).toBeDisabled();
    await guest.unroute('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await owner.goto('/?board=' + boardId + '#object=' + note.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(owner, 'Étiquettes, liens et actions');
    const region = owner.getByRole('region', { name: 'Étiquettes de la note' });
    await expect(region.getByText('À valider', { exact: true })).toBeVisible();
    const before = writes.length;
    await guest.bringToFront();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'tags')).toBe(false);
    await expect(region.getByText('À valider', { exact: true })).toHaveCount(0);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].tags).toEqual(['À valider']);
    await expect(region.getByText('À valider', { exact: true })).toBeVisible();
    expect(writes.slice(before)).toEqual([
      expect.objectContaining({ kind: 'undo', targetOperationId, stickyAppearanceField: 'tags' }),
      expect.objectContaining({ kind: 'redo', targetOperationId, stickyAppearanceField: 'tags' }),
    ]);
    const revoked = await owner.request.delete(path + '/visitor-link/' + grant.link.id, { headers });
    expect(revoked.ok()).toBe(true);
    await expect(button(guest, 'Annuler')).toHaveCount(0);
    expect((await scene())[0].tags).toEqual(['À valider']);
  });
});

test('a guest adds and removes individual tags, reuses labels and keeps a concurrent draft', async ({ browser }) => {
  await visitTags(browser, async ({ boardId, note, owner, guest, canvas, scene, writes }) => {
    const trigger = button(guest, 'Étiquettes du post-it');
    const tags = guest.getByRole('region', { name: 'Étiquettes de la note', exact: true });
    const input = tags.getByRole('textbox', { name: 'Nouvelle étiquette' });
    const add = button(tags, 'Ajouter');
    await trigger.press('Enter');
    await expect(input).toBeFocused();
    await input.fill('Priorité');
    await add.press('Enter');
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Priorité']);
    await expect(input).toHaveValue('');
    await expect(tags.getByText('Priorité', { exact: true })).toBeVisible();
    await input.fill('PRIORITÉ');
    await expect(add).toBeDisabled();
    await input.press('Escape');
    await expect(trigger).toBeFocused();
    await canvas.press('Shift+F10');
    await guest.getByRole('menuitem', { name: 'Étiquettes du post-it', exact: true }).press('Enter');
    await expect(input).toBeFocused();

    await owner.goto('/?board=' + boardId + '#object=' + note.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(owner, 'Étiquettes, liens et actions');
    const ownerTags = owner.getByRole('region', { name: 'Étiquettes de la note', exact: true });
    await expect(ownerTags.getByText('Priorité', { exact: true })).toBeVisible();
    await guest.bringToFront();
    await input.fill('Atelier');
    const held = Promise.withResolvers();
    const release = Promise.withResolvers();
    const delay = async route => {
      const command = route.request().postDataJSON();
      if (command.stickyAppearanceField !== 'tags' || command.kind !== 'update') return route.continue();
      held.resolve();
      await release.promise;
      await route.continue();
    };
    await guest.route('**/api/visitors/notes', delay);
    try {
      await add.press('Enter');
      await held.promise;
      await ownerTags.getByRole('textbox', { name: 'Nouvelle étiquette' }).fill('Décisions');
      await button(ownerTags, 'Ajouter').click();
      await expect.poll(async () => (await scene())[0].tags).toEqual(['Priorité', 'Décisions']);
    } finally { release.resolve(); }
    await expect(guest.getByRole('alert')).toContainText('Les étiquettes ont changé');
    await guest.unroute('**/api/visitors/notes', delay);
    await expect(input).toHaveValue('Atelier');
    await expect(tags.getByText('Décisions', { exact: true })).toBeVisible();
    await add.press('Enter');
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Priorité', 'Décisions', 'Atelier']);
    await expect(input).toHaveValue('');
    await button(tags, 'Retirer l’étiquette Décisions').click();
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Priorité', 'Atelier']);
    await input.press('Escape');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Priorité', 'Décisions', 'Atelier']);
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width - 180, y: 120 } });
    await guest.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => (await scene()).length).toBe(2);
    await trigger.press('Enter');
    await button(tags, 'Étiquettes utilisées sur le tableau').click();
    await tags.getByRole('combobox', { name: 'Réutiliser une étiquette' }).selectOption('Priorité');
    await expect.poll(async () => (await scene())[1].tags).toEqual(['Priorité']);
    expect(writes.filter(command => command.stickyAppearanceField === 'tags' && command.kind === 'update')).toHaveLength(5);
  });
});

test('a submitted tag placement recovers its lost receipt through the history capability', async ({ browser }) => {
  let armed = false;
  let committed;
  let duplicate;
  function intercept(request, response) {
    const path = new URL(request.url, 'https://localhost').pathname;
    // Model the older bridge's advertised capability while the exact bridge is verified separately.
    if (path === '/api/visitors/board' && committed) delete request.headersDistinct['x-monapp-visitor-sticky-tags'];
    if (path !== '/api/visitors/notes' || request.method !== 'POST' || !armed) return;
    const { writeHead, end } = response;
    const loseReceipt = !committed;
    response.writeHead = function (status, ...args) {
      return writeHead.call(this, loseReceipt && status === 200 ? 503 : status, ...args);
    };
    response.end = function (body, ...args) {
      const receipt = JSON.parse(String(body));
      if (loseReceipt && receipt.operationId) {
        committed = receipt;
        return end.call(this, '{"code":"fixture_unconfirmed"}', ...args);
      }
      if (receipt.duplicate) duplicate = receipt;
      return end.call(this, body, ...args);
    };
  }
  await visitTags(browser, async ({ guest, scene, writes }) => {
    const trigger = button(guest, 'Étiquettes du post-it');
    armed = true;
    await trigger.press('Enter');
    const tags = guest.getByRole('region', { name: 'Étiquettes de la note' });
    await tags.getByRole('textbox', { name: 'Nouvelle étiquette' }).fill('Confirmation');
    await button(tags, 'Ajouter').press('Enter');
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Confirmation']);
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeEnabled();
    await expect(trigger).toHaveCount(0);
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    expect(duplicate).toMatchObject({ operationId: committed.operationId, revision: committed.revision, duplicate: true });
    const placements = writes.filter(command => command.stickyAppearanceField === 'tags' && command.kind === 'update');
    expect(placements).toHaveLength(2);
    expect(placements[0]).toEqual(placements[1]);
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'tags')).toBe(false);
  }, false, intercept);
});

test('visitor tag editing stays compact on a phone', async ({ browser }) => {
  await visitTags(browser, async ({ guest, scene }) => {
    const actions = guest.getByRole('group', { name: 'Actions du post-it' });
    const rows = await actions.evaluate(element => new Set(Array.from(element.querySelectorAll('button'), item => item.getBoundingClientRect())
      .filter(box => box.width > 0).map(box => Math.round(box.top + box.height / 2))).size);
    expect(rows).toBe(1);
    await button(guest, 'Étiquettes du post-it').tap();
    const tags = guest.getByRole('region', { name: 'Étiquettes de la note' });
    const box = await tags.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await tags.getByRole('textbox', { name: 'Nouvelle étiquette' }).fill('Prioritaire');
    await button(tags, 'Ajouter').tap();
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Prioritaire']);
  }, true);
});

test('the exact tags bridge still restores history but never offers initial tag editing', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, scene, writes }) => {
    await expect(button(guest, 'Étiquettes du post-it')).toHaveCount(0);
    const action = seedAppearanceHistory(database.path, boardId, note, ['Passerelle']);
    // Reload proves the UI negotiates the history capability on the historical server anew.
    await guest.reload();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    await expect(button(guest, 'Étiquettes du post-it')).toHaveCount(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'tags')).toBe(false);
    expect(writes.at(-1)).toMatchObject({ kind: 'undo', targetOperationId: action, stickyAppearanceField: 'tags' });
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].tags).toEqual(['Passerelle']);
  }, false, undefined, false);
});

test('the contour bridge restores a previous absent stroke and hides the head from older clients', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, owner, guest, scene, writes }) => {
    const action = seedAppearanceHistory(database.path, boardId, note, '#123456', 'stroke');
    const oldCapabilities = async route => {
      const headers = { ...route.request().headers() };
      delete headers['x-monapp-visitor-sticky-stroke-history'];
      await route.continue({ headers });
    };
    await guest.route('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    await expect(button(guest, 'Annuler')).toBeDisabled();
    await guest.unroute('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await owner.goto('/?board=' + boardId + '#object=' + note.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await guest.bringToFront();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'stroke')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].stroke).toBe('#123456');
    expect(writes.slice(-2)).toEqual([
      expect.objectContaining({ kind: 'undo', targetOperationId: action, stickyAppearanceField: 'stroke' }),
      expect.objectContaining({ kind: 'redo', targetOperationId: action, stickyAppearanceField: 'stroke' }),
    ]);
  });
});

test('guest contour palette preserves fill, supports the keyboard and recovers a lost confirmation', async ({ browser }) => {
  let armed = false;
  let committed;
  let duplicate;
  function intercept(request, response) {
    const path = new URL(request.url, 'https://localhost').pathname;
    if (path === '/api/visitors/board' && committed) delete request.headersDistinct['x-monapp-visitor-sticky-stroke'];
    if (path !== '/api/visitors/notes' || request.method !== 'POST' || !armed) return;
    const { writeHead, end } = response;
    const loseReceipt = !committed;
    response.writeHead = function (status, ...args) {
      return writeHead.call(this, loseReceipt && status === 200 ? 503 : status, ...args);
    };
    response.end = function (body, ...args) {
      const receipt = JSON.parse(String(body));
      if (loseReceipt && receipt.operationId) {
        committed = receipt;
        return end.call(this, '{"code":"fixture_unconfirmed"}', ...args);
      }
      if (receipt.duplicate) duplicate = receipt;
      return end.call(this, body, ...args);
    };
  }
  await visitTags(browser, async ({ guest, canvas, scene, writes, note }) => {
    const trigger = button(guest, 'Couleur du contour');
    const palette = guest.getByRole('group', { name: 'Couleur du contour', exact: true });
    await trigger.press('Enter');
    await expect(button(palette, 'Appliquer la couleur Bleu')).toBeVisible();
    await button(palette, 'Appliquer la couleur Bleu').press('Enter');
    await expect.poll(async () => (await scene())[0].stroke).toBe('#cbdcfa');
    await expect(trigger).toBeFocused();
    expect((await scene())[0].color).toBe(note.color);
    expect((await scene())[0].fill).toBe(note.fill);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'stroke')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].stroke).toBe('#cbdcfa');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await canvas.press('Shift+F10');
    await guest.getByRole('menuitem', { name: 'Couleur du contour', exact: true }).press('Enter');
    await button(palette, 'Couleur personnalisée').press('Enter');
    const hex = palette.getByRole('textbox', { name: 'Hexadécimal' });
    await expect(hex).toBeFocused();
    await hex.fill('#234567');
    armed = true;
    await button(palette, 'Appliquer').press('Enter');
    await expect.poll(async () => (await scene())[0].stroke).toBe('#234567');
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeEnabled();
    await expect(trigger).toHaveCount(0);
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    expect(duplicate).toMatchObject({ operationId: committed.operationId, revision: committed.revision, duplicate: true });
    const placements = writes.filter(command => command.stickyAppearanceField === 'stroke' && command.kind === 'update');
    expect(placements).toHaveLength(3);
    expect(placements[1]).toEqual(placements[2]);
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene())[0].stroke).toBe('#cbdcfa');
  }, false, intercept);
});

test('contour controls fit a guest phone toolbar and palette', async ({ browser }) => {
  await visitTags(browser, async ({ guest, scene }) => {
    const actions = guest.getByRole('group', { name: 'Actions du post-it' });
    const rows = await actions.evaluate(element => new Set(Array.from(element.querySelectorAll('button'), item => item.getBoundingClientRect())
      .filter(box => box.width > 0).map(box => Math.round(box.top + box.height / 2))).size);
    expect(rows).toBe(1);
    await button(guest, 'Couleur du contour').tap({ timeout: 5000 });
    const palette = guest.getByRole('group', { name: 'Couleur du contour', exact: true });
    await expect.poll(async () => {
      const box = await palette.boundingBox({ timeout: 5000 });
      return Boolean(box && box.x >= 0 && box.x + box.width <= 390);
    }).toBe(true);
    await button(palette, 'Appliquer la couleur Bleu').tap({ timeout: 5000 });
    await expect.poll(async () => (await scene())[0].stroke).toBe('#cbdcfa');
  }, true);
});

test('the exact contour bridge offers compensation but does not advertise placement', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, scene }) => {
    await expect(button(guest, 'Couleur du contour')).toHaveCount(0);
    seedAppearanceHistory(database.path, boardId, note, '#234567', 'stroke');
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await expect(button(guest, 'Couleur du contour')).toHaveCount(0);
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'stroke')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].stroke).toBe('#234567');
  }, false, undefined, false);
});

test('the border-width bridge preserves zero and restores the implicit width', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, scene, writes }) => {
    const action = seedAppearanceHistory(database.path, boardId, note, 0, 'strokeWidth');
    const oldCapabilities = async route => {
      const headers = { ...route.request().headers() };
      delete headers['x-monapp-visitor-sticky-stroke-width-history'];
      await route.continue({ headers });
    };
    await guest.route('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeDisabled();
    await guest.unroute('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'strokeWidth')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].strokeWidth).toBe(0);
    expect(writes.slice(-2)).toEqual([
      expect.objectContaining({ kind: 'undo', targetOperationId: action, stickyAppearanceField: 'strokeWidth' }),
      expect.objectContaining({ kind: 'redo', targetOperationId: action, stickyAppearanceField: 'strokeWidth' }),
    ]);
  });
});

for (const touch of [false, true]) test(`visitor sets border width with ${touch ? 'touch' : 'keyboard'}, retaining contour color and undo`, async ({ browser }) => {
  await visitTags(browser, async ({ guest, scene }) => {
    const trigger = button(guest, 'Couleur du contour');
    const palette = guest.getByRole('group', { name: 'Couleur du contour', exact: true });
    const width = palette.getByRole('group', { name: 'Épaisseur du contour', exact: true });
    const activate = async control => touch ? control.tap() : control.press('Enter');
    await activate(trigger);
    await activate(button(palette, 'Appliquer la couleur Bleu'));
    await expect.poll(async () => (await scene())[0].stroke).toBe('#cbdcfa');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await activate(trigger);
    await expect(button(width, 'Épaisseur 1')).toHaveAttribute('aria-pressed', 'true');
    await activate(button(width, 'Masquer le contour'));
    await expect.poll(async () => (await scene())[0].strokeWidth).toBe(0);
    expect((await scene())[0].stroke).toBe('#cbdcfa');
    await expect(trigger).toHaveAttribute('aria-description', 'Contour masqué.');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await activate(button(guest, 'Annuler'));
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'strokeWidth')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await activate(button(guest, 'Rétablir'));
    await expect.poll(async () => (await scene())[0].strokeWidth).toBe(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await activate(trigger);
    await expect(button(width, 'Masquer le contour')).toHaveAttribute('aria-pressed', 'true');
    const custom = width.getByRole('spinbutton', { name: 'Épaisseur personnalisée', exact: true });
    await custom.fill('2.5');
    await activate(button(width, 'Appliquer l’épaisseur'));
    await expect.poll(async () => (await scene())[0].strokeWidth).toBe(2.5);
    expect((await scene())[0].stroke).toBe('#cbdcfa');
  }, touch);
});

test('the exact border-width bridge restores history and leaves width editing unavailable', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, scene }) => {
    const contour = button(guest, 'Couleur du contour');
    if (await contour.count()) {
      await contour.press('Enter');
      await expect(guest.getByRole('group', { name: 'Épaisseur du contour', exact: true })).toHaveCount(0);
      await guest.keyboard.press('Escape');
    } else await expect(contour).toHaveCount(0);
    seedAppearanceHistory(database.path, boardId, note, 0, 'strokeWidth');
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => Object.hasOwn((await scene())[0], 'strokeWidth')).toBe(false);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].strokeWidth).toBe(0);
  }, false, undefined, false);
});

test('the silhouette bridge restores dimensions and the confirmed round creation model', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, canvas, scene }) => {
    const side = Math.min(note.w, note.h);
    seedAppearanceHistory(database.path, boardId, note, { shape: 'ellipse', w: side, h: side }, 'shape');
    const oldCapabilities = async route => {
      const headers = { ...route.request().headers() };
      delete headers['x-monapp-visitor-sticky-shape-history'];
      await route.continue({ headers });
    };
    await guest.route('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeDisabled();
    await guest.unroute('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => {
      const item = (await scene())[0];
      return { shape: item.shape ?? null, w: item.w, h: item.h };
    }).toEqual({ shape: note.shape ?? null, w: note.w, h: note.h });
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].shape).toBe('ellipse');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width - 180, y: 120 } });
    await guest.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => {
      const item = (await scene())[1];
      return item && { shape: item.shape, w: item.w, h: item.h };
    }).toEqual({ shape: 'ellipse', w: side, h: side });
  });
});

test('guest silhouettes support rectangle square round, keyboard context and confirmed new model', async ({ browser }) => {
  let armed = false;
  let committed;
  let duplicate;
  function intercept(request, response) {
    const path = new URL(request.url, 'https://localhost').pathname;
    if (path === '/api/visitors/board' && committed) delete request.headersDistinct['x-monapp-visitor-sticky-shape'];
    if (path !== '/api/visitors/notes' || request.method !== 'POST' || !armed) return;
    const { writeHead, end } = response;
    const loseReceipt = !committed;
    response.writeHead = function (status, ...args) {
      return writeHead.call(this, loseReceipt && status === 200 ? 503 : status, ...args);
    };
    response.end = function (body, ...args) {
      const receipt = JSON.parse(String(body));
      if (loseReceipt && receipt.operationId) {
        committed = receipt;
        return end.call(this, '{"code":"fixture_unconfirmed"}', ...args);
      }
      if (receipt.duplicate) duplicate = receipt;
      return end.call(this, body, ...args);
    };
  }
  await visitTags(browser, async ({ note, guest, canvas, scene }) => {
    const trigger = button(guest, 'Taille du post-it');
    const shapes = guest.getByRole('group', { name: 'Forme du post-it', exact: true });
    const side = Math.min(note.w, note.h);
    const geometry = async () => {
      const current = (await scene())[0];
      return { shape: current.shape ?? null, w: current.w, h: current.h };
    };
    await trigger.press('Enter');
    await expect(button(shapes, 'Carré')).toHaveAttribute('aria-pressed', 'true');
    await button(shapes, 'Rond').press('Enter');
    await expect.poll(geometry).toEqual({ shape: 'ellipse', w: side, h: side });
    await expect(trigger).toBeFocused();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(geometry).toEqual({ shape: note.shape ?? null, w: note.w, h: note.h });
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(geometry).toEqual({ shape: 'ellipse', w: side, h: side });
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await canvas.press('Shift+F10');
    await guest.getByRole('menuitem', { name: 'Forme du post-it', exact: true }).press('Enter');
    await expect(button(shapes, 'Rectangle')).toBeFocused();
    await expect(button(shapes, 'Rond')).toHaveAttribute('aria-pressed', 'true');
    await button(shapes, 'Carré').press('Enter');
    await expect.poll(geometry).toEqual({ shape: 'rounded-rectangle', w: side, h: side });
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await trigger.press('Enter');
    armed = true;
    await button(shapes, 'Rectangle').press('Enter');
    const rectangle = { shape: 'rounded-rectangle', w: side * 5 / 3, h: side };
    await expect.poll(geometry).toEqual(rectangle);
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    expect(duplicate).toMatchObject({ operationId: committed.operationId, revision: committed.revision, duplicate: true, stickyGeometry: rectangle });
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width - 180, y: 120 } });
    await guest.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => {
      const created = (await scene())[1];
      return created && { shape: created.shape ?? null, w: created.w, h: created.h };
    }).toEqual({ shape: null, w: side * 5 / 3, h: side });
  }, false, intercept);
});

test('round silhouette and the subsequent creation model work on a guest phone', async ({ browser }) => {
  await visitTags(browser, async ({ note, guest, scene }) => {
    const side = Math.min(note.w, note.h);
    await button(guest, 'Taille du post-it').tap();
    const shapes = guest.getByRole('group', { name: 'Forme du post-it', exact: true });
    await expect.poll(async () => {
      const box = await shapes.boundingBox();
      return Boolean(box && box.x >= 0 && box.x + box.width <= 390);
    }).toBe(true);
    await button(shapes, 'Rond').tap();
    await expect.poll(async () => (await scene())[0].shape).toBe('ellipse');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Post-it').tap();
    await button(guest.getByRole('group', { name: 'Créer un post-it', exact: true }), 'Post-it Jaune').tap();
    await guest.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => {
      const created = (await scene())[1];
      return created && { shape: created.shape, w: created.w, h: created.h };
    }).toEqual({ shape: 'ellipse', w: side, h: side });
  }, true);
});

test('the exact silhouette bridge keeps its history but hides the new format choices', async ({ browser }) => {
  await visitTags(browser, async ({ database, boardId, note, guest, scene }) => {
    await button(guest, 'Taille du post-it').press('Enter');
    await expect(guest.getByRole('group', { name: 'Forme du post-it', exact: true })).toHaveCount(0);
    await guest.keyboard.press('Escape');
    seedAppearanceHistory(database.path, boardId, note, { shape: 'ellipse', w: 160, h: 160 }, 'shape');
    await guest.reload();
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene())[0].shape ?? null).toBe(note.shape ?? null);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].shape).toBe('ellipse');
  }, false, undefined, false);
});

test('one running package exposes V13 controls after activation and replays a lost receipt after disabling them', async ({ browser }) => {
  let armed = false;
  let committed;
  let duplicate;
  function intercept(request, response) {
    const path = new URL(request.url, 'https://localhost').pathname;
    if (path !== '/api/visitors/notes' || request.method !== 'POST' || !armed) return;
    const { writeHead, end } = response;
    const loseReceipt = !committed;
    response.writeHead = function (status, ...args) {
      return writeHead.call(this, loseReceipt && status === 200 ? 503 : status, ...args);
    };
    response.end = function (body, ...args) {
      const receipt = JSON.parse(String(body));
      if (loseReceipt && receipt.operationId) {
        committed = receipt;
        return end.call(this, '{"code":"fixture_unconfirmed"}', ...args);
      }
      if (receipt.duplicate) duplicate = receipt;
      return end.call(this, body, ...args);
    };
  }
  await visitTags(browser, async ({ note, guest, canvas, scene, switchStyles }) => {
    const tags = button(guest, 'Étiquettes du post-it');
    const contour = button(guest, 'Couleur du contour');
    const size = button(guest, 'Taille du post-it');
    const shapes = guest.getByRole('group', { name: 'Forme du post-it', exact: true });
    const side = Math.min(note.w, note.h);
    await expect(tags).toHaveCount(0);
    await expect(contour).toHaveCount(0);
    await size.press('Enter');
    await expect(shapes).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await switchStyles(true);
    await expect(tags).toBeEnabled();
    await expect(contour).toBeEnabled();
    await contour.press('Enter');
    await expect(guest.getByRole('group', { name: 'Épaisseur du contour', exact: true })).toBeVisible();
    await guest.keyboard.press('Escape');
    await size.press('Enter');
    await expect(shapes).toBeVisible();
    armed = true;
    await button(shapes, 'Rond').press('Enter');
    await expect.poll(async () => (await scene())[0].shape).toBe('ellipse');
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeVisible();
    await switchStyles(false);
    await expect(tags).toHaveCount(0);
    await expect(contour).toHaveCount(0);
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    expect(duplicate).toMatchObject({ operationId: committed.operationId, revision: committed.revision, duplicate: true,
      stickyGeometry: { shape: 'ellipse', w: side, h: side } });
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene())[0].shape ?? null).toBe(note.shape ?? null);
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene())[0].shape).toBe('ellipse');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width - 180, y: 120 } });
    await guest.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => {
      const created = (await scene())[1];
      return created && { shape: created.shape, w: created.w, h: created.h };
    }).toEqual({ shape: 'ellipse', w: side, h: side });
  }, false, intercept, false);
});

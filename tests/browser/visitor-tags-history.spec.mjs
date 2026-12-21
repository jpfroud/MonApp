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

function seedTagHistory(path, boardId, note, tags) {
  using db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    const { author_id: author, created_revision: generation } = db.prepare(`SELECT author_id, created_revision FROM board_visitor_operations
      WHERE board_id = ? AND object_id = ? ORDER BY revision DESC LIMIT 1`).get(boardId, note.id);
    const { revision } = db.prepare('SELECT revision + 1 AS revision FROM boards WHERE id = ?').get(boardId);
    const id = randomUUID();
    const time = new Date().toISOString();
    // Synthetic operation emitted by the future writer, so the exact bridge is exercised without enabling pose.
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} SELECT * FROM board_visitor_note_history_v5 WHERE author_id = ?`).run(author);
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify({ ...note, tags }), boardId, note.id);
    db.prepare('UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?').run(revision, time, boardId);
    const payload = { id, kind: 'update', objectId: note.id, patch: { tags }, visitorHistoryVersion: 13, visitorStickyAppearanceField: 'tags' };
    db.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(boardId, revision, author, id, 'fixture', note.id, generation, JSON.stringify(payload), time);
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} (board_id, author_id, original_revision, object_id, generation, before)
      VALUES (?, ?, ?, ?, ?, ?)`).run(boardId, author, revision, note.id, generation, JSON.stringify({ tags: null }));
    db.exec('COMMIT');
    return id;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

test('visitor tags history negotiates restoration and keeps the connected member and old client coherent', async ({ browser }) => {
  test.skip(!certificates, 'Requires short-lived HTTPS certificates for the loopback fixture.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  createStore(database.path).close();
  {
    using db = new DatabaseSync(database.path);
    installVisitorHistoryV13Migration(db);
  }
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  const contexts = [];
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = 'https://127.0.0.1:' + tls.address().port;
    app = makeVisitorApp(baseURL, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    async function open() {
      const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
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
    const guest = await open();
    const writes = [];
    guest.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/visitors/notes') writes.push(request.postDataJSON());
    });
    await guest.goto('/visiteur#visiteur=' + grant.token + '&contribution=1');
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    const canvas = guest.getByTestId('board-canvas');
    await canvas.dblclick();
    await guest.getByTestId('canvas-text-editor').fill('Post-it visiteur');
    await guest.getByTestId('canvas-text-editor').press('Control+Enter');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await expect.poll(async () => (await scene())[0]?.text).toBe('Post-it visiteur');
    const note = (await scene())[0];
    const targetOperationId = seedTagHistory(database.path, boardId, note, ['À valider']);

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
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

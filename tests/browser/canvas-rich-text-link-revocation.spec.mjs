import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const origin = 'https://canevif-retrait-liens.example.test';

test('a reader cannot activate a removed link while its old anchor is still rendered', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  let writer;
  try {
    const reader = await context.newPage();
    const navigations = [];
    await context.route(origin + '/**', async route => {
      navigations.push(route.request().url());
      await route.fulfill({ contentType: 'text/html', body: '<title>Destination de recette</title>' });
    });
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Anne Liens à jour'),
      registerByApi(reader, 'Camille Lecture à jour'),
    ]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const text = 'guide et bilan';
    const note = { id: randomUUID(), type: 'sticky', text, x: -145, y: -70, w: 290, h: 140 };
    const removed = { start: 0, end: 5, link: origin + '/guide' };
    const retained = { start: 9, end: 14, link: origin + '/bilan' };
    const before = { version: 1, label: { basis: text, runs: [removed, retained] } };
    const after = { version: 1, label: { basis: text, runs: [retained] } };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Retrait de lien pendant le rendu',
      scene: { objects: [note], textFormats: [{ objectId: note.id, format: before }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const removalId = randomUUID();

    await reader.addInitScript(({ boardId, objectId, operationId }) => {
      const queued = new Map();
      const requestFrame = window.requestAnimationFrame.bind(window);
      const cancelFrame = window.cancelAnimationFrame.bind(window);
      let holding = false;
      window.requestAnimationFrame = callback => {
        const id = requestFrame(time => {
          if (holding) queued.set(id, () => callback(time));
          else callback(time);
        });
        return id;
      };
      window.cancelAnimationFrame = id => {
        queued.delete(id);
        cancelFrame(id);
      };

      // Observe after every synchronous WebSocket listener has had its turn, including the board.
      const delivered = new MessageChannel();
      const fixture = {
        anchor: null,
        receipt: null,
        pause(anchor) { this.anchor = anchor; holding = true; },
        waiting() { return queued.size; },
        resume() {
          holding = false;
          const frames = Array.from(queued.values());
          queued.clear();
          for (const callback of frames) callback();
        },
      };
      delivered.port1.onmessage = ({ data }) => { fixture.receipt = data; };
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = class extends NativeWebSocket {
        constructor(...args) {
          super(...args);
          if (new URL(this.url).pathname !== '/api/boards/' + boardId + '/live') return;
          this.addEventListener('message', ({ data }) => {
            if (typeof data !== 'string') return;
            const envelope = JSON.parse(data);
            const operations = envelope.type === 'ops' ? envelope.operations : envelope.type === 'op' ? [envelope] : [];
            const receipt = operations.find(({ op }) => op?.id === operationId && op.objectId === objectId);
            if (receipt) delivered.port2.postMessage({ revision: receipt.revision, format: receipt.textFormat });
          });
        }
      };
      window.linkRevocationFixture = fixture;
    }, { boardId: board.id, objectId: note.id, operationId: removalId });

    await reader.goto('/?board=' + board.id + '#object=' + note.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const trigger = reader.getByRole('button', { name: 'Liens du texte', exact: true });
    const guide = reader.getByRole('link', { name: 'guide', exact: true });
    await trigger.press('Enter');
    await expect(guide).toHaveAttribute('href', removed.link);

    const cookie = (await page.context().cookies(baseURL)).find(({ name }) => name === 'canevif_session');
    expect(cookie).toBeDefined();
    writer = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value,
      [['account', user.id], ['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1']]);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    expect(snapshot.textFormats).toEqual([{ objectId: note.id, format: before }]);
    await guide.evaluate(anchor => window.linkRevocationFixture.pause(anchor));
    try {
      writer.send({ type: 'op-rich-text', draftScope: snapshot.draftScope, op: {
        id: removalId, kind: 'update', objectId: note.id, observedRevision: snapshot.revision,
        expectedText: text, expectedTextFormat: before, patch: {}, textFormat: after,
      } });
      const committed = await writer.next(message => message.type === 'op' && message.op.id === removalId);
      expect(committed.textFormat).toEqual(after);
      await expect.poll(() => reader.evaluate(() => window.linkRevocationFixture.receipt))
        .toEqual({ revision: committed.revision, format: after });
      await expect.poll(() => reader.evaluate(() => window.linkRevocationFixture.waiting())).toBeGreaterThan(0);

      const clicked = await reader.evaluate(() => {
        const { anchor } = window.linkRevocationFixture;
        const previous = { connected: anchor.isConnected, href: anchor.getAttribute('href') };
        const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
        anchor.dispatchEvent(event);
        return { ...previous, prevented: event.defaultPrevented };
      });
      expect(clicked).toEqual({ connected: true, href: removed.link, prevented: true });
    } finally {
      await reader.evaluate(() => window.linkRevocationFixture.resume());
    }

    await expect(guide).toHaveCount(0);
    if (await trigger.getAttribute('aria-expanded') === 'false') await trigger.press('Enter');
    await expect(reader.getByRole('link', { name: 'bilan', exact: true })).toHaveAttribute('href', retained.link);
    expect(navigations).toEqual([]);
  } finally {
    try { await writer?.close(); } finally { await context.close(); }
  }
});

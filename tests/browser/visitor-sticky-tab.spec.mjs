import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const notesPath = '/api/visitors/notes';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const writtenText = command => command.kind === 'rich-text' ? command.text : command.patch?.text;
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });

async function visit(browser, run, { text = 'Départ', list, paper, obstacle = false, lockedGrid = false } = {}) {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const db = await temporaryDatabase();
  const contexts = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = 'https://127.0.0.1:' + tls.address().port;
    app = makeVisitorApp(baseURL, db.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    for (let i = 0; i < 2; i++) contexts.push(await browser.newContext({ baseURL, ignoreHTTPSErrors: true,
      serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1280, height: 840 } }));
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(owner, 'Lou Saisie en visite');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-MonApp-Account': user.id, Origin: baseURL };
    const source = { id: randomUUID(), type: 'sticky', text, x: -320, y: -80, w: 160, h: 160, color: '#f5c8d3', ...paper };
    const objects = [source];
    const blocker = { id: randomUUID(), type: 'rect', x: -90, y: -88, w: 130, h: 160 };
    if (obstacle) objects.push(blocker);
    const gridAreas = [];
    if (lockedGrid) {
      const id = randomUUID();
      objects.push({ id, type: 'frame', text: 'Grille protégée', x: -145, y: -70, w: 420, h: 80, locked: true });
      gridAreas.push({ objectId: id, noteIds: [] });
    }
    const textFormats = list ? [{ objectId: source.id, format: { version: 1, label: { basis: text, runs: [], list } } }] : [];
    const imported = await owner.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 3, name: 'Saisie en visite', scene: { objects, textFormats, gridAreas },
    } });
    expect(imported.status(), await imported.text()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    const view = await owner.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } });
    expect(view.status()).toBe(200);
    const issued = await owner.request.post(path + '/visitor-link', { headers, data: { role: 'contribute', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { token, link } = await issued.json();
    const revoke = () => owner.request.delete(path + '/visitor-link/' + link.id, { headers });
    async function scene() {
      const reply = await owner.request.get(path, { headers });
      expect(reply.status()).toBe(200);
      const { revision, objects } = await reply.json();
      return { revision, objects: objects.sort((a, b) => a.x - b.x) };
    }
    const writes = [];
    guest.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === notesPath) writes.push(request.postDataJSON());
    });
    await guest.goto('/visiteur#visiteur=' + token + '&contribution=1');
    await button(guest, 'Ouvrir pour contribuer').click();
    await expect(button(guest, 'Post-it')).toBeEnabled();
    expect((await (await guest.request.get('/api/auth/me')).json()).user).toBeNull();
    const canvas = guest.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width / 2 + source.x + source.w / 2, y: box.height / 2 + source.y + source.h / 2 } });
    const field = guest.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(source.text);
    await run({ guest, field, source, scene, writes, revoke, blocker });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await db.close();
  }
}

test('a guest chains three distinct sticky notes with Tab and the accessible next action', async ({ browser }) => {
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    await field.fill('Première idée');
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await guest.keyboard.insertText('Deuxième idée');
    await button(guest, 'Enregistrer et ajouter le suivant').click();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await guest.keyboard.insertText('Troisième idée');
    await guest.keyboard.press('Control+Enter');
    await expect(field).toHaveCount(0);
    await expect.poll(async () => (await scene()).objects.map(note => note.text))
      .toEqual(['Première idée', 'Deuxième idée', 'Troisième idée']);
    const { objects } = await scene();
    expect(objects[0].id).toBe(source.id);
    expect(new Set(objects.map(note => note.id)).size).toBe(3);
    for (const [index, note] of objects.entries()) {
      expect(note).toMatchObject({ type: 'sticky', w: source.w, h: source.h, color: source.color, y: source.y });
      if (index) expect(note.x).toBeGreaterThanOrEqual(objects[index - 1].x + source.w);
    }
    expect(writes.map(command => command.kind === 'create' ? command.object.text ?? '' : writtenText(command)))
      .toEqual(['Première idée', '', 'Deuxième idée', '', 'Troisième idée']);
  });
});

for (const [key, text] of [['Tab', ''], ['Shift+Tab', 'Départ']]) {
  test(`a guest leaves the editor with ${key} without adding a note (${text ? 'filled' : 'empty'})`, async ({ browser }) => {
    await visit(browser, async ({ guest, field, scene, writes }) => {
      const before = await scene();
      await field.press('Control+End');
      await field.press(key);
      await expect.poll(() => guest.evaluate(() => document.activeElement?.getAttribute('data-testid'))).not.toBe('canvas-text-editor');
      expect(await scene()).toEqual(before);
      expect(writes).toEqual([]);
    }, { text });
  });
}

test('Tab at the end of a guest list indents the last item instead of adding a note', async ({ browser }) => {
  const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'bullet', depth: 1 }];
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.press('Control+End');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(source.text);
    await button(guest, 'Terminer').click();
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    expect((await scene()).objects).toEqual(before.objects);
    expect(writes).toMatchObject([{ kind: 'rich-text', objectId: source.id,
      textFormat: { label: { list: [list[0], { ...list[1], depth: 2 }] } } }]);
  }, { text: 'Alpha\nBêta', list });
});

test('Tab where a guest list cannot be indented further leaves the note open and adds none', async ({ browser }) => {
  const list = [{ start: 0, kind: 'bullet', depth: 1 }];
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.press('Control+End');
    await field.press('Tab');
    await guest.keyboard.type(' et suite');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Alpha et suite');
    await button(guest, 'Terminer').click();
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    expect((await scene()).objects).toEqual([{ ...before.objects[0], text: 'Alpha et suite' }]);
    expect(writes).toMatchObject([{ kind: 'rich-text', objectId: source.id, textFormat: { label: { list } } }]);
  }, { text: 'Alpha', list });
});

test('revoking a guest link during the first save prevents a second note even after repeated Tab', async ({ browser }) => {
  await visit(browser, async ({ guest, field, scene, writes, revoke }) => {
    const before = await scene();
    let pending;
    await guest.route('**' + notesPath, route => { pending = route; }, { times: 1 });
    await field.fill('Brouillon interrompu');
    await field.press('Tab');
    await expect.poll(() => Boolean(pending)).toBe(true);
    await guest.keyboard.press('Tab');
    expect((await revoke()).status()).toBe(200);
    await pending.continue();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    expect(writes.map(writtenText)).toEqual(['Brouillon interrompu']);
    expect(await scene()).toEqual(before);
  });
});

test('the following note keeps nonstandard round paper and leaves room around an intervening object', async ({ browser }) => {
  await visit(browser, async ({ field, source, scene, blocker }) => {
    await field.fill('Note ronde');
    await field.press('End');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await expect.poll(async () => (await scene()).objects.length).toBe(3);
    const follower = (await scene()).objects.find(note => note.id !== source.id && note.id !== blocker.id);
    expect(follower).toMatchObject({ type: 'sticky', shape: 'ellipse', y: source.y, w: 216, h: 134,
      color: source.fill, x: blocker.x + blocker.w + 24 });
  }, { paper: { shape: 'ellipse', w: 216, h: 134, fill: '#dbefca' }, obstacle: true });
});

test('a refused rich text write keeps the guest draft without creating a follower', async ({ browser }) => {
  await visit(browser, async ({ guest, field, scene, writes }) => {
    const before = await scene();
    await guest.route('**' + notesPath, route => route.fulfill({
      status: 409, json: { code: 'visitor_note_changed' },
    }), { times: 1 });
    await field.fill('À copier avant de fermer');
    await field.press('End');
    await field.press('Tab');
    await expect(guest.getByText('Le post-it a changé. Vous pouvez copier votre brouillon avant de le fermer.').first()).toBeVisible();
    await expect(field).toHaveValue('À copier avant de fermer');
    expect(writes.map(writtenText)).toEqual(['À copier avant de fermer']);
    expect(await scene()).toEqual(before);
  });
});

test('a guest saves the source and cannot add the following note to a locked grid', async ({ browser }) => {
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.fill('Texte confirmé');
    await field.press('End');
    await field.press('Tab');
    await expect(guest.getByText('Le post-it est enregistré. La note suivante n’a pas pu être ouverte.')).toBeVisible();
    await expect(field).toHaveCount(0);
    const saved = await scene();
    expect(saved.revision).toBe(before.revision + 1);
    expect(saved.objects).toEqual(before.objects.map(object => object.id === source.id ? { ...object, text: 'Texte confirmé' } : object));
    expect(writes.map(writtenText)).toEqual(['Texte confirmé']);
  }, { lockedGrid: true });
});

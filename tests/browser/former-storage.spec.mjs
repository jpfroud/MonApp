import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

// Ce que la neuvième et la dixième préversion ont laissé dans ce navigateur (lot 80), remis ici sous ses anciens noms.
test.use({ serviceWorkers: 'block' });

const field = page => page.locator('.canevif-canvas__editor');

/** Range les lignes de chaque base comme l’ancienne version : même contenu scellé, ancienne base, ancienne portée. */
const age = page => page.evaluate(async () => {
  const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const open = (name, build) => { const opening = indexedDB.open(name, 1); if (build) opening.onupgradeneeded = () => build(opening.result); return done(opening); };
  const moved = {};
  for (const [name, store, build] of [
    ['typing', 'texts', base => { base.createObjectStore('texts', { keyPath: 'id' }); base.createObjectStore('departures'); }],
    ['drafts', 'operations', base => {
      const operations = base.createObjectStore('operations', { keyPath: 'sequence', autoIncrement: true });
      operations.createIndex('board', ['userId', 'boardId', 'scope']);
      operations.createIndex('draft', ['userId', 'boardId', 'scope', 'id'], { unique: true });
    }],
  ]) {
    const current = await open(`canevif-${name}`), former = await open(`monapp-${name}`, build);
    const rows = await done(current.transaction(store).objectStore(store).getAll());
    for (const { sequence: _, ...row } of rows) await done(former.transaction(store, 'readwrite').objectStore(store).add({ ...row, ...(row.scope && { scope: row.scope.replace('\u0000canevif-', '\u0000monapp-') }) }));
    await done(current.transaction(store, 'readwrite').objectStore(store).clear());
    moved[name] = rows.length;
    current.close(); former.close();
  }
  for (const key of Object.keys(localStorage)) { if (key !== 'canevif:former-preferences') localStorage.setItem(key.replace(/^canevif/u, 'monapp'), localStorage.getItem(key)); localStorage.removeItem(key); }
  localStorage.setItem('monapp:essai', 'choisi');
  localStorage.setItem('monappartement', 'à un autre');
  return moved;
});
const left = page => page.evaluate(async () => {
  const count = {};
  for (const [name, store] of [['typing', 'texts'], ['drafts', 'operations']]) {
    count[name] = await new Promise((resolve, reject) => {
      const opening = indexedDB.open(`monapp-${name}`);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => { opening.result.transaction(store).objectStore(store).count().onsuccess = ({ target }) => { opening.result.close(); resolve(target.result); }; };
    });
  }
  return count;
});

test('un brouillon, une saisie jamais finie et les préférences d’avant se retrouvent, une seule fois', async ({ page, context }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.setViewportSize({ width: 1300, height: 840 });
  await registerByApi(page, 'Anne Passage');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idee', x: -100, y: -100, w: 200, h: 200 };
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Passage', objects: [note] } })).json();
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    window.liveSockets = [];
    window.WebSocket = class extends Native { constructor(...input) { super(...input); window.liveSockets.push(this); if (window.networkCut) this.close(); } };
  });
  await openAtStartView(page, id);
  const saved = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === note.id).text;
  const write = async text => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(text);
  };
  // Ouverte avant la coupure : Firefox n’ouvre aucune adresse hors ligne.
  await context.route('**/vide', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  const next = await context.newPage();
  next.on('dialog', dialog => dialog.accept());
  await next.setViewportSize({ width: 1300, height: 840 });
  await next.goto('/vide');
  await page.bringToFront();
  await context.setOffline(true);
  // WebKit garde ouverte la liaison en direct d’un réseau coupé, et en rouvre une autre : l’une tombe ici, l’autre n’aboutit pas.
  await page.evaluate(() => { window.networkCut = true; window.liveSockets.forEach(socket => socket.close()); });
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await write(' hors ligne');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await write(' et la suite');
  await page.waitForTimeout(700);
  expect(await saved()).toBe('Idee');
  // La page d’avant se ferme encore hors ligne : plus aucun code de Canevif ne tient ces bases.
  await page.close();
  expect(await age(next)).toEqual({ typing: 1, drafts: 1 });
  await context.setOffline(false);
  expect(await saved()).toBe('Idee');

  await next.goto(`/?board=${id}`);
  await expect(field(next)).toHaveValue('Idee hors ligne et la suite');
  await expect.poll(saved).toBe('Idee hors ligne');
  expect(await left(next)).toEqual({ typing: 0, drafts: 0 });
  await next.keyboard.press('Escape');
  await expect.poll(saved).toBe('Idee hors ligne et la suite');
  expect(await next.evaluate(() => [localStorage.getItem('canevif:essai'), localStorage.getItem('monapp:essai'), localStorage.getItem('canevifartement')])).toEqual(['choisi', 'choisi', null]);

  // Un choix effacé depuis ne revient pas.
  await next.evaluate(() => localStorage.removeItem('canevif:essai'));
  await next.reload();
  await expect(next.locator('#connection-status')).toContainText('En direct');
  expect(await next.evaluate(() => localStorage.getItem('canevif:essai'))).toBeNull();
  await expect(field(next)).toHaveCount(0);
});

test('une saisie qu’un ancien onglet écrit encore lui reste', async ({ page, context }) => {
  page.on('dialog', dialog => dialog.accept());
  await registerByApi(page, 'Anne Voisine');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idee', x: -100, y: -100, w: 200, h: 200 };
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Voisins', objects: [note] } })).json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' en cours');
  await page.waitForTimeout(700);
  await context.route('**/vide', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/vide');
  expect((await age(page)).typing).toBe(1);
  const former = await context.newPage();
  await former.goto('/vide');
  await former.evaluate(async () => {
    const opening = indexedDB.open('monapp-typing');
    const [id] = await new Promise(resolve => { opening.onsuccess = () => { opening.result.transaction('texts').objectStore('texts').getAllKeys().onsuccess = ({ target }) => resolve(target.result); }; });
    await new Promise(held => { void navigator.locks.request(`monapp-typing:${id}`, () => { held(); return new Promise(() => {}); }); });
  });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(2500);
  await expect(field(page)).toHaveCount(0);
  expect((await left(page)).typing).toBe(1);
  await former.close();
  await page.reload();
  await expect(field(page)).toHaveValue('Idee en cours');
});

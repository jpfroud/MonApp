// Un texte écrit dans un objet commun pendant le mode privé, mais reçu par le serveur après sa fin, reste à son auteur.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const late = 'Le mode privé est terminé : ce texte, écrit avant sa fin';

const item = { type: 'table', text: serializeTableText([['Un', 'Deux'], ['Trois', 'Quatre']]), x: -200, y: -100, w: 400, h: 200 };

for (const leaves of [false, true]) test(`une cellule écrite en privé et arrivée trop tard ne se montre pas : son auteur la retrouve${leaves ? ', même s’il l’a quittée' : ', et choisit'}`, async ({ page, browser, baseURL }) => {
  const id = randomUUID();
  // Les envois de la page attendent sur un réseau lent, dans l’ordre.
  let slow = false;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(raw => { if (slow) waiting.push(() => server.send(raw)); else server.send(raw); });
    server.onMessage(raw => route.send(raw));
  });
  await registerByApi(page, 'Anne Écrit');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Trop tard', objects: [{ id, ...item }] } });
  const { board } = await created.json();
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const received = [];
    other.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await grantByApi(page, board.id, await registerByApi(other, 'Bruno Regard'), 'editor');
    await openAtStartView(page, board.id);
    await openAtStartView(other, board.id, undefined, page);
    const path = `/api/boards/${board.id}`;
    const round = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).json();
    await expect(page.getByText('Mode privé', { exact: false }).first()).toBeVisible();
    const box = await page.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    await page.mouse.dblclick(...at(-100, -50));
    await page.keyboard.press('End');
    await page.keyboard.type(' secret');
    slow = true;
    if (leaves) await page.mouse.click(...at(420, 300));
    else await page.keyboard.press('Tab');
    await expect.poll(() => waiting.length).toBeGreaterThan(0);
    expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.round.id } })).status()).toBe(200);
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
    slow = false;
    for (const send of waiting.splice(0)) send();
    const editor = page.getByTestId('table-cell-editor');
    const dialog = page.getByRole('dialog').filter({ hasText: late });
    if (leaves) await expect(dialog).toContainText('secret');
    else {
      await expect(page.getByRole('status').filter({ hasText: late })).toBeVisible();
      await expect(editor).toHaveValue('Un secret');
    }
    await other.waitForTimeout(500);
    expect(received.filter(raw => raw.includes('secret')), 'reçu par l’autre personne').toEqual([]);
    expect(JSON.stringify((await (await page.request.get(path)).json()).objects)).not.toContain('secret');
    if (leaves) return;
    // Il l’enregistre de nouveau, en connaissance de cause : tous le voient.
    await editor.focus();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await page.mouse.click(...at(420, 300));
    await expect.poll(() => received.some(raw => raw.includes('Un secret!'))).toBe(true);
  } finally { await context.close(); }
});

test('une cellule écrite en privé, gardée par la page puis envoyée après un rechargement, ne se montre pas non plus', async ({ page }) => {
  let cut = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    // Ce qui part se perd, comme sur une liaison coupée que la page n’a pas encore vue tomber.
    route.onMessage(raw => { if (!cut) server.send(raw); });
    server.onMessage(raw => route.send(raw));
  });
  await registerByApi(page, 'Anne Écrit');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Rechargée', objects: [{ id: randomUUID(), ...item }] } })).json();
  const path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).json();
  await expect(page.getByText('Mode privé', { exact: false }).first()).toBeVisible();
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  await page.mouse.dblclick(...at(-100, -50));
  await page.keyboard.press('End');
  await page.keyboard.type(' secret');
  cut = true;
  await page.mouse.click(...at(420, 300));
  await page.waitForTimeout(600);
  await page.goto('about:blank');
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  cut = false;
  await page.goto(`/?board=${board.id}`);
  await expect(page.getByRole('dialog').filter({ hasText: late })).toContainText('secret');
  expect(JSON.stringify((await (await page.request.get(path)).json()).objects)).not.toContain('secret');
});

test('l’annulation d’un texte, arrivée quand le mode privé commence, ne pose pas une copie du texte commun', async ({ page }) => {
  let slow = false;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(raw => { if (slow) waiting.push(Object.assign(() => server.send(raw), { writes: JSON.parse(String(raw)).type === 'op' })); else server.send(raw); });
    server.onMessage(raw => route.send(raw));
  });
  await registerByApi(page, 'Anne Écrit');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Annulée', objects: [{ id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  const path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const texts = async () => (await (await page.request.get(path)).json()).objects.map(({ text }) => text);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' de trop');
  await page.mouse.click(box.x + box.width / 2 + 420, box.y + box.height / 2 + 200);
  await expect.poll(texts).toEqual(['Commun de trop']);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  slow = true;
  await canvas.press('Control+z');
  // Le pointeur envoie aussi des messages : seule compte l’écriture du texte.
  await expect.poll(() => waiting.some(({ writes }) => writes)).toBe(true);
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).json();
  // La page range d’abord ce qui attend : la barre vient après la réponse.
  slow = false;
  for (const send of waiting.splice(0)) send();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Le mode privé est en cours : ce texte n’a pas été montré aux autres.' })).toBeVisible();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await texts()).toEqual(['Commun de trop']);
});

test('un texte refusé pendant que la page se recharge n’est pas perdu : la page suivante le garde', async ({ page }) => {
  let slow = false, refused = 0;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(raw => { if (slow) waiting.push(Object.assign(() => server.send(raw), { writes: JSON.parse(String(raw)).type === 'op' })); else server.send(raw); });
    server.onMessage(raw => { if (String(raw).includes('text_private_workshop')) refused++; route.send(raw); });
  });
  await registerByApi(page, 'Anne Écrit');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Au départ', objects: [{ id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  const path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' gardé');
  slow = true;
  await page.mouse.click(box.x + box.width / 2 + 420, box.y + box.height / 2 + 200);
  // Le pointeur envoie aussi des messages : seule compte l’écriture du texte.
  await expect.poll(() => waiting.some(({ writes }) => writes)).toBe(true);
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).json();
  // La modification est à l’abri : la page peut partir sans rien demander.
  await expect.poll(() => page.evaluate(() => dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  // Un vrai départ, dont la page suivante tarde à venir.
  let asked = false;
  await page.route('**/ailleurs', async route => { asked = true; await route.fulfill({ status: 204 }); });
  await page.evaluate(() => { location.href = '/ailleurs'; });
  await expect.poll(() => asked).toBe(true);
  // Le refus arrive entre cette demande et la page suivante.
  slow = false;
  for (const send of waiting.splice(0)) send();
  await expect.poll(() => refused).toBe(1);
  await page.waitForTimeout(300);
  await page.goto(`/?board=${board.id}`);
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await expect.poll(() => refused).toBe(2);
  await expect(page.getByText('la suite de votre texte est dans un post-it privé, à côté.', { exact: false })).toBeVisible();
  // Close avant l’enregistrement de cette note, la manche laisse le texte à copier dans la page, et non sur le tableau.
  await expect.poll(async () => (await (await page.request.get(`${path}/private-workshop`)).json()).notes?.map(({ text }) => text)).toEqual(['gardé']);
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  await expect.poll(async () => (await (await page.request.get(path)).json()).objects.map(({ text }) => text).sort()).toEqual(['Commun', 'gardé']);
});

test('un stockage local qui ne répond plus ne retient pas l’enregistrement', async ({ page }) => {
  await registerByApi(page, 'Anne Écrit');
  const id = randomUUID();
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Stockage muet', objects: [{ id, type: 'sticky', text: '', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  await openAtStartView(page, board.id);
  await page.evaluate(() => {
    const { transaction } = IDBDatabase.prototype;
    // La base reste occupée par une écriture qui ne finit jamais, comme un moteur de stockage bloqué.
    IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
      const opened = Reflect.apply(transaction, this, [stores, mode, ...rest]);
      if (mode === 'readwrite' && this.name === 'canevif-drafts') {
        const hold = () => { const store = opened.objectStore(opened.objectStoreNames[0]); store.count().onsuccess = hold; };
        hold();
      }
      return opened;
    };
  });
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByTestId('board-canvas').press('ArrowRight');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].x, { timeout: 10_000 }).toBeGreaterThan(-80);
});

for (const reloaded of [false, true]) test(`un post-it écrit hors ligne avant une manche sans auteurs que la page a manquée revient à son auteur${reloaded ? ', même après un rechargement' : ''}`, async ({ page }) => {
  let cut = false;
  const routes = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (cut) return route.close();
    routes.add(route);
    const server = route.connectToServer();
    route.onMessage(raw => { if (!cut) server.send(raw); });
    server.onMessage(raw => { if (!cut) route.send(raw); });
  });
  await registerByApi(page, 'Anne Écrit');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Coupée', objects: [{ id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  const path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const texts = async () => (await (await page.request.get(path)).json()).objects.map(({ text }) => text);
  const box = await page.getByTestId('board-canvas').boundingBox();
  cut = true;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' secret');
  await page.mouse.click(box.x + box.width / 2 + 420, box.y + box.height / 2 + 200);
  await page.waitForTimeout(600);
  if (reloaded) await page.goto('about:blank');
  // La manche commence et finit sans cette page.
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  cut = false;
  if (reloaded) await page.goto(`/?board=${board.id}`);
  else for (const route of routes) await route.close().catch(() => {});
  await expect(page.getByRole('dialog').filter({ hasText: late })).toContainText('secret');
  expect(await texts()).toEqual(['Commun']);
});

for (const kind of ['simple', 'mis en forme', 'cellule']) test(`un champ resté ouvert pendant une manche sans auteurs que la page a manquée (${kind}) : son texte ne part pas sans son accord`, async ({ page }) => {
  let cut = false;
  const routes = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (cut) return route.close();
    routes.add(route);
    const server = route.connectToServer();
    route.onMessage(raw => { if (!cut) server.send(raw); });
    server.onMessage(raw => { if (!cut) route.send(raw); });
  });
  await registerByApi(page, 'Anne Écrit');
  const object = kind === 'cellule' ? { id: randomUUID(), ...item } : { id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 };
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const answer = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: kind === 'mis en forme' ? { format: 'canevif-board', version: 2, name: 'Champ ouvert',
    scene: { objects: [object], textFormats: [{ objectId: object.id, format: { version: 1, label: { basis: 'Commun', runs: [{ start: 0, end: 6, bold: true }] } } }] } } : { name: 'Champ ouvert', objects: [object] } });
  expect(answer.status(), await answer.text()).toBe(201);
  const { board } = await answer.json(), path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const stored = async () => JSON.stringify((await (await page.request.get(path)).json()).objects);
  const box = await page.getByTestId('board-canvas').boundingBox(), [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const open = async () => { await page.mouse.dblclick(...kind === 'cellule' ? [x - 100, y - 50] : [x, y]); await page.keyboard.press('ControlOrMeta+End'); };
  await open();
  await page.keyboard.type(' secret');
  // La liaison tombe, la manche commence et finit, la liaison revient : le champ est resté ouvert.
  cut = true;
  for (const route of routes) await route.close().catch(() => {});
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  cut = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  await page.mouse.click(x + 420, y + 200);
  if (kind === 'mis en forme') {
    // Le champ garde le texte et dit pourquoi : l’enregistrer de nouveau est le choix de son auteur.
    await expect(page.getByRole('status').filter({ hasText: late })).toBeVisible();
    await expect(page.getByTestId('canvas-text-editor')).toHaveValue('Commun secret');
    expect(await stored()).not.toContain('secret');
    await page.getByRole('button', { name: 'Terminer', exact: true }).click();
    await expect.poll(stored).toContain('secret');
    return;
  }
  const back = page.getByRole('dialog').filter({ hasText: 'secret' }).or(page.getByRole('dialog').filter({ has: page.getByRole('textbox') }));
  await expect(back.first()).toBeVisible();
  await page.waitForTimeout(700);
  expect(await stored()).not.toContain('secret');
  await back.first().getByRole('button', { name: 'Fermer', exact: true }).first().click();
  // Le champ s’est fermé : ce qui s’écrit maintenant est à tous.
  await open();
  await page.keyboard.type(' public');
  await page.mouse.click(x + 420, y + 200);
  await expect.poll(stored).toContain('public');
  expect(await stored()).not.toContain('secret');
});

for (const kind of ['mis en forme', 'mis en forme, page rechargée', 'champ ouvert, page rechargée', 'cellule lente']) test(`une manche sans auteurs manquée (${kind}) : le texte écrit avant revient à son auteur`, async ({ page }) => {
  let cut = false;
  const routes = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (cut) return route.close();
    routes.add(route);
    const server = route.connectToServer();
    route.onMessage(raw => { if (!cut) server.send(raw); });
    server.onMessage(raw => { if (!cut) route.send(raw); });
  });
  await registerByApi(page, 'Anne Écrit');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const cell = kind === 'cellule lente', reloaded = kind.endsWith('rechargée'), closed = kind.startsWith('mis en forme');
  const object = cell ? { id: randomUUID(), ...item } : { id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 };
  const answer = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: closed ? { format: 'canevif-board', version: 2, name: 'Manquée',
    scene: { objects: [object], textFormats: [{ objectId: object.id, format: { version: 1, label: { basis: 'Commun', runs: [{ start: 0, end: 6, bold: true }] } } }] } } : { name: 'Manquée', objects: [object] } });
  expect(answer.status(), await answer.text()).toBe(201);
  const { board } = await answer.json(), path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const stored = async () => JSON.stringify((await (await page.request.get(path)).json()).objects);
  const box = await page.getByTestId('board-canvas').boundingBox(), [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  cut = true;
  for (const route of routes) await route.close().catch(() => {});
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await page.mouse.dblclick(...cell ? [x - 100, y - 50] : [x, y]);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' secret');
  if (closed) {
    await page.mouse.click(x + 420, y + 200);
    await expect(page.getByText('Il partira au retour de la liaison', { exact: false }).first()).toBeVisible();
  }
  await page.waitForTimeout(700);
  if (reloaded) await page.goto('about:blank');
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  // Les colonnes d’un tableau se relisent au retour : la cellule se quitte avant leur réponse.
  if (cell) await page.route('**/table-fields/**', async route => { await new Promise(resolve => { setTimeout(resolve, 1200); }); await route.continue().catch(() => {}); });
  cut = false;
  if (reloaded) await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  if (cell) await page.mouse.click(x + 420, y + 200);
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue(/secret/u, { timeout: 20_000 });
  await page.waitForTimeout(1500);
  expect(await stored()).not.toContain('secret');
});

test('un texte mis en forme déjà reçu, dont la réponse s’est perdue, n’est pas dit « non enregistré » après une manche manquée', async ({ page, browser, baseURL }) => {
  let cut = false, deaf = false, heard = 0;
  const routes = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (cut) return route.close();
    routes.add(route);
    const server = route.connectToServer();
    route.onMessage(raw => { if (String(raw).includes('op-rich-text')) heard++; if (!cut) server.send(raw); });
    server.onMessage(raw => { if (!cut && !deaf) route.send(raw); });
  });
  await registerByApi(page, 'Anne Écrit');
  const { user } = await (await page.request.get('/api/auth/me')).json(), id = randomUUID();
  const answer = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: { format: 'canevif-board', version: 2, name: 'Réponse perdue',
    scene: { objects: [{ id, type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160 }], textFormats: [{ objectId: id, format: { version: 1, label: { basis: 'Commun', runs: [{ start: 0, end: 6, bold: true }] } } }] } } });
  const { board } = await answer.json(), path = `/api/boards/${board.id}`;
  await openAtStartView(page, board.id);
  const text = async () => (await (await page.request.get(path)).json()).objects[0].text;
  const box = await page.getByTestId('board-canvas').boundingBox(), [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(other, 'Bruno Suite'), 'editor');
    await page.mouse.dblclick(x, y);
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' reçu');
    deaf = true;
    await page.mouse.click(x + 420, y + 200);
    await expect.poll(text).toBe('Commun reçu');
    expect(heard).toBe(1);
    cut = true;
    for (const route of routes) await route.close().catch(() => {});
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await page.mouse.click(x + 420, y + 200);
    await openAtStartView(other, board.id, undefined, page);
    await other.mouse.dblclick(x, y);
    await other.keyboard.press('ControlOrMeta+End');
    await other.keyboard.type(' puis suite');
    await other.mouse.click(x + 420, y + 200);
    await expect.poll(text).toBe('Commun reçu puis suite');
    const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
    expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
    cut = deaf = false;
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await expect.poll(() => heard).toBeGreaterThan(1);
    await page.waitForTimeout(1500);
    await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0);
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
    expect(await text()).toBe('Commun reçu puis suite');
  } finally { await context.close(); }
});

test('une cellule quittée pendant le renouvellement de la session, puis une manche sans auteurs manquée : le texte revient à son auteur', async ({ page }) => {
  await registerByApi(page, 'Anne Écrit');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Renouvelée', objects: [{ id: randomUUID(), ...item }] } })).json(), path = `/api/boards/${board.id}`;
  let current, away = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (away) return route.close();
    current = route;
    const server = route.connectToServer();
    route.onMessage(raw => server.send(raw));
    server.onMessage(raw => route.send(raw));
  });
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox(), [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.dblclick(x - 100, y - 50);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' secret');
  await page.route('**/api/auth/me', async route => {
    while (away) await new Promise(resolve => { setTimeout(resolve, 50); });
    await route.continue().catch(() => {});
  });
  away = true;
  await current.close({ code: 1008, reason: 'Session renewed' });
  await page.mouse.click(x + 420, y + 200);
  await page.waitForTimeout(300);
  const { round } = await (await page.request.post(`${path}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).json();
  expect((await page.request.post(`${path}/private-workshop`, { data: { action: 'close', roundId: round.id } })).status()).toBe(200);
  away = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  await expect(page.getByTestId('table-cell-editor').or(page.getByRole('dialog').getByRole('textbox')).first()).toHaveValue(/secret/u);
  await page.waitForTimeout(1500);
  expect(JSON.stringify((await (await page.request.get(path)).json()).objects)).not.toContain('secret');
});

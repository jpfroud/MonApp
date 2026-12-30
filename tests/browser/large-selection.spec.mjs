// Plus de 200 objets choisis : copier, coller, doubler et couper, chacun en une seule annulation.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { chooseContextCommand, grantByApi, openAtStartView, redoReady, registerByApi, undoReady, withoutGuides, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));
const count = 260;

test('260 objets se copient, se doublent et se coupent, puis tout s’annule dans le même ordre', async ({ page }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Alix Atelier');
  const shapes = Array.from({ length: count - 1 }, (_, at) => ({ id: randomUUID(), type: at % 2 ? 'rect' : 'sticky', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 300, w: 50, h: 50 }));
  const line = { id: randomUUID(), type: 'arrow', x: 0, y: 0, w: 10, h: 10, fromId: shapes[0].id, toId: shapes.at(-1).id };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier', objects: [...shapes, line] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const total = () => expect.poll(async () => (await all()).length, { timeout: 20_000 });
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const start = await all();
  await page.getByTestId('board-canvas').press('Control+a');

  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await total().toBe(2 * count);
  const copies = (await all()).slice(count), ids = new Set(copies.map(copy => copy.id)), copied = copies.find(({ type }) => type === 'arrow');
  expect([ids.has(copied.fromId), ids.has(copied.toId)]).toEqual([true, true]);
  await undo();
  await total().toBe(count);

  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+d');
  await total().toBe(2 * count);
  await undo();
  await total().toBe(count);

  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+x');
  await total().toBe(0);
  await undo();
  await total().toBe(count);
  const place = objects => objects.map(({ id, x, y, text }) => JSON.stringify([id, x, y, text]));
  // Le serveur rend les objets du fond vers le devant : les rangs d’abord, puis l’ordre de création.
  const back = (await all()).toSorted((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  // La flèche revient après les deux objets qu’elle relie.
  const shapesOnly = objects => objects.filter(({ type }) => type !== 'arrow');
  expect(place(shapesOnly(back))).toEqual(place(shapesOnly(start)));
});

test('260 objets avec une grille, un tableau et des mots en gras se doublent et se collent, chacun en une annulation', async ({ page }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Alix Enrichi');
  const grid = { id: randomUUID(), type: 'frame', text: 'Grille', x: -760, y: 200, w: 560, h: 240 };
  const notes = Array.from({ length: count - 3 }, (_, at) => ({ id: randomUUID(), type: 'sticky', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 400, w: 50, h: 50 }));
  const cells = notes.slice(-4);
  for (const cell of cells) Object.assign(cell, { frameParentId: grid.id, w: 100, h: 100 });
  const layout = layoutGridArea(grid, cells);
  Object.assign(grid, { w: layout.w, h: layout.h });
  for (const { id, x, y } of layout.placements) Object.assign(cells.find(cell => cell.id === id), { x, y });
  const title = { id: randomUUID(), type: 'text', text: 'Plan du mois', x: 0, y: 260, w: 240, h: 40 };
  const table = { id: randomUUID(), type: 'table', text: 'A\tB\n1\t2', x: 0, y: 330, w: 240, h: 90 };
  const { board: { id } } = await (await page.request.post('/api/boards', { data: { name: 'Enrichi' } })).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const format = { version: 1, label: { basis: title.text, runs: [{ start: 0, end: 4, bold: true }] } };
  const posed = await page.request.post(`/api/boards/${id}/scene-placements`, { headers: { 'X-Canevif-Account': user.id }, data: { action: 'place', id: randomUUID(), draftScope,
    scene: { objects: [grid, ...notes, title, table], textFormats: [{ objectId: title.id, format }], gridAreas: [{ objectId: grid.id, noteIds: cells.map(cell => cell.id) }] } } });
  expect(posed.status(), await posed.text()).toBe(201);
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const total = () => expect.poll(async () => (await all()).length, { timeout: 20_000 });
  const canvas = page.getByTestId('board-canvas');
  for (const keys of [['Control+d'], ['Control+c', 'Control+v']]) {
    await canvas.press('Control+a');
    for (const key of keys) await page.keyboard.press(key);
    await total().toBe(2 * count);
    const copies = (await all()).filter(object => ![grid, ...notes, title, table].some(({ id: source }) => source === object.id));
    const copied = copies.find(({ gridArea }) => gridArea);
    expect(copies.filter(({ frameParentId }) => frameParentId === copied.id).map(({ text }) => text).toSorted()).toEqual(cells.map(({ text }) => text).toSorted());
    expect(copies.find(({ type }) => type === 'table').text).toBe(table.text);
    const archive = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } })).text();
    expect(archive.split('"bold":true').length - 1, archive.slice(0, 300)).toBe(2);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await total().toBe(count);
    await redoReady(page);
    await page.keyboard.press('Control+Shift+z');
    await total().toBe(2 * count);
    await undoReady(page);
    // Pendant une mise à jour, un serveur plus ancien refuse cette annulation : l’étape reste, et le second essai aboutit.
    await page.route('**/scene-placements', route => route.fulfill({ status: 400, json: { code: 'invalid_input', message: 'Demande inconnue.' } }), { times: 1 });
    await page.keyboard.press('Control+z');
    await expect(page.getByText('Demande inconnue.', { exact: true })).toBeVisible();
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await total().toBe(count);
  }
});

test('au-delà de 200 objets, une copie garde la couleur d’un texte sur fond coloré', async ({ page }) => {
  await registerByApi(page, 'Alix Fonds');
  const texts = Array.from({ length: 201 }, (_, at) => ({ id: randomUUID(), type: 'text', text: `t${at}`, x: (at % 20) * 70 - 700, y: Math.floor(at / 20) * 50 - 260, w: 60, h: 30 }));
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Fonds', objects: texts } })).json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.8 });
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + (texts[130].x + 10) * 0.8, box.y + box.height / 2 + (texts[130].y + 15) * 0.8);
  await page.getByRole('button', { name: 'Arrière-plan du texte', exact: true }).first().click();
  await page.locator('.canevif-canvas__selection-toolbar').getByRole('button', { name: /Jaune|Bleu|Menthe|Glacier/u }).first().click();
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+d');
  const colored = async () => { const { objects, textBackgrounds } = await (await page.request.get(`/api/boards/${id}`)).json(); return [objects.length, textBackgrounds?.length]; };
  await expect.poll(async () => (await colored())[0], { timeout: 20_000 }).toBe(402);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await colored())[0], { timeout: 20_000 }).toBe(201);
});

/** Une autre page du compte range ces objets dans le groupe « autre ». */
const regroup = (page, id, notes) => page.evaluate(async ({ board, ids }) => {
  const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${board}/live`);
  return new Promise((resolve, reject) => {
    socket.onerror = () => reject(new Error('liaison refusée'));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') {
        const operations = ids.map(objectId => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: { groupId: 'autre' } }));
        socket.send(JSON.stringify({ type: 'op-batch', id: crypto.randomUUID(), draftScope: message.draftScope, operations }));
      } else if (message.type === 'ops') { socket.close(); resolve(message.operations.length); }
    };
  });
}, { board: id, ids: notes.map(note => note.id) });

test('260 objets se groupent, s’annulent et se rétablissent d’un seul geste, sans prendre un groupe fait entre-temps', async ({ page }) => {
  test.setTimeout(120_000);
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    if (typeof payload !== 'string') return;
    const message = JSON.parse(payload);
    if (/^op/u.test(message.type)) sent.push([message.type, message.operations?.length]);
  }));
  await registerByApi(page, 'Alix Groupes');
  const notes = Array.from({ length: count }, (_, at) => ({ id: randomUUID(), type: 'sticky', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 300, w: 50, h: 50 }));
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Groupes', objects: notes } })).json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
  const groups = async () => [...new Set((await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ groupId }) => groupId ?? null))];
  const alone = () => expect.poll(groups, { timeout: 20_000 }).toEqual([null]);
  const together = () => expect.poll(async () => { const found = await groups(); return found.length === 1 && found[0] !== null; }, { timeout: 20_000 }).toBe(true);
  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+g');
  await together();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await alone();
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await together();
  expect(sent).toEqual(Array.from({ length: 3 }, () => ['op-batch-group', count]));

  // Une autre page du compte défait cinq de ces objets : l’annulation ne les reprend pas.
  await undoReady(page);
  const [whole] = await groups();
  const changed = await regroup(page, id, notes.slice(0, 5));
  expect(changed).toBe(5);
  await page.keyboard.press('Control+z');
  await expect(page.getByText(/a changé (cet objet|le groupe)/u).first()).toBeVisible();
  expect((await groups()).toSorted()).toEqual(['autre', whole].toSorted());
});

test('grouper quelques objets ne prend pas un groupe fait au même instant par une autre page', async ({ page, context }) => {
  // La page ne reçoit plus rien pendant ce temps : elle groupe sans savoir.
  let deaf = false;
  const kept = [];
  await page.routeWebSocket(/\/api\/boards\/[^/]+\/live/u, socket => {
    const server = socket.connectToServer();
    server.onMessage(message => { if (deaf) kept.push(() => socket.send(message)); else socket.send(message); });
  });
  await registerByApi(page, 'Alix Voisins');
  const notes = Array.from({ length: 6 }, (_, at) => ({ id: randomUUID(), type: 'sticky', text: `v${at}`, x: at * 150 - 450, y: 0, w: 120, h: 120 }));
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Voisins', objects: notes } })).json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.8 });
  const groups = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.toSorted((a, b) => a.text.localeCompare(b.text)).map(({ groupId }) => groupId ?? null);
  const other = await context.newPage();
  await other.goto('/');
  await page.getByTestId('board-canvas').press('Control+a');
  deaf = true;
  expect(await regroup(other, id, notes.slice(0, 2))).toBe(2);
  await page.keyboard.press('Control+g');
  await expect.poll(() => kept.length).toBeGreaterThan(1);
  deaf = false;
  for (const send of kept) send();
  await expect(page.getByText(/a changé (cet objet|le groupe)/u).first()).toBeVisible();
  expect(await groups()).toEqual(['autre', 'autre', null, null, null, null]);
});

for (const former of [false, true]) {
  test(`un groupe gardé hors connexion repart après rechargement ${former ? 'par l’ancien lot d’un serveur plus ancien' : 'sans prendre celui fait entre-temps'}`, async ({ page, context }) => {
    let held = true, older = false;
    const sent = [];
    await page.routeWebSocket(/\/api\/boards\/[^/]+\/live/u, socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => {
        const data = JSON.parse(String(message));
        if (/^op-batch/u.test(data.type)) { sent.push(data); if (held) return; }
        server.send(message);
      });
      // Un serveur plus ancien n’annonce pas la commande.
      server.onMessage(message => socket.send(older ? String(message).replace('"groupBatches":true', '"groupBatches":false') : message));
    });
    await registerByApi(page, 'Alix Reprise');
    const notes = Array.from({ length: 4 }, (_, at) => ({ id: randomUUID(), type: 'sticky', text: `r${at}`, x: at * 150 - 300, y: 0, w: 120, h: 120 }));
    const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Reprise', objects: notes } })).json();
    await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.8 });
    const groups = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.toSorted((a, b) => a.text.localeCompare(b.text)).map(({ groupId }) => groupId ?? null);
    await page.getByTestId('board-canvas').press('Control+a');
    await page.keyboard.press('Control+g');
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].type).toBe('op-batch-group');
    const groupId = sent[0].operations[0].patch.groupId;
    if (!former) {
      const other = await context.newPage();
      await other.goto('/');
      expect(await regroup(other, id, notes.slice(0, 2))).toBe(2);
    }
    older = former;
    held = false;
    await page.reload();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].id).toBe(sent[0].id);
    if (former) {
      expect(sent[1].type).toBe('op-batch');
      expect(sent[1].operations).toEqual(sent[0].operations.map(({ expectedGroupId, ...operation }) => operation));
      await expect.poll(groups).toEqual(Array(4).fill(groupId));
    } else {
      expect(sent[1].type).toBe('op-batch-group');
      expect(sent[1].operations).toEqual(sent[0].operations);
      await expect(page.getByText(/a changé (cet objet|le groupe)/u).first()).toBeVisible();
      expect(await groups()).toEqual(['autre', 'autre', null, null]);
    }
  });
}

for (const [name, rich] of [['simples', false], ['avec des mots en gras', true]]) {
  test(`260 copies ${name} s’annulent en laissant celle que quelqu’un a changée`, async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    await registerByApi(page, 'Alix Reprise');
    const notes = Array.from({ length: count }, (_, at) => ({ id: randomUUID(), type: at ? 'sticky' : 'text', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 300, w: 50, h: 50 }));
    const { board: { id } } = await (await page.request.post('/api/boards', { data: { name: 'Repris' } })).json();
    const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const textFormats = rich ? [{ objectId: notes[0].id, format: { version: 1, label: { basis: 'n0', runs: [{ start: 0, end: 1, bold: true }] } } }] : [];
    const posed = await page.request.post(`/api/boards/${id}/scene-placements`, { headers: { 'X-Canevif-Account': user.id }, data: { action: 'place', id: randomUUID(), draftScope, scene: { objects: notes, textFormats } } });
    expect(posed.status(), await posed.text()).toBe(201);
    const context = await browser.newContext({ baseURL });
    try {
      const other = await context.newPage();
      await grantByApi(page, id, await registerByApi(other, 'Bruno Repris'), 'editor');
      await other.goto('/');
      await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
      const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
      const total = () => expect.poll(async () => (await all()).length, { timeout: 20_000 });
      await page.getByTestId('board-canvas').press('Control+a');
      await page.keyboard.press('Control+d');
      await total().toBe(2 * count);
      await undoReady(page);
      const copy = (await all()).find(({ id: made, text }) => text === 'n30' && !notes.some(note => note.id === made));
      await writeAs(other, id, { kind: 'update', objectId: copy.id, patch: { text: 'Repris' }, expectedText: 'n30' });
      await page.waitForTimeout(500);
      await undoReady(page);
      // Le message passe : on l’attend pendant l’annulation, pas après.
      const told = expect(page.getByText(/reste (?:tel quel|sur le tableau)/u)).toBeVisible({ timeout: 20_000 });
      await Promise.all([told, page.keyboard.press('Control+z')]);
      await total().toBe(count + 1);
      expect((await all()).find(object => object.id === copy.id).text).toBe('Repris');
    } finally { await context.close(); }
  });
}

test('« Grouper » se propose au clic droit pour 260 objets', async ({ page }) => {
  await registerByApi(page, 'Alix Menu');
  const notes = Array.from({ length: count }, (_, at) => ({ id: randomUUID(), type: 'sticky', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 300, w: 50, h: 50 }));
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Menu', objects: notes } })).json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
  const canvas = page.getByTestId('board-canvas'), box = await canvas.boundingBox();
  await canvas.press('Control+a');
  await page.mouse.click(box.x + box.width / 2 + (notes[133].x + 25) * 0.5, box.y + box.height / 2 + (notes[133].y + 25) * 0.5, { button: 'right' });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Grouper');
  await expect.poll(async () => new Set((await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ groupId }) => groupId ?? null)).size, { timeout: 20_000 }).toBe(1);
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].groupId).toBeTruthy();
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const view = { x: 0, y: 0, zoom: 0.5 };
const item = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });
const area = (text, x, y, w, h, fields) => item('frame', text, x, y, w, h, fields);
const note = (text, x, y, fields) => item('sticky', text, x, y, 100, 100, fields);

async function importBoard(page, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Zones et contenu', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: view })).status()).toBe(200);
  return board.id;
}

async function open(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  // Le canevas reçoit le clavier à l’ouverture ; deux images suffisent ensuite à peindre la vue de départ.
  await expect(canvas).toBeFocused();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return canvas;
}

async function start(page, objects) {
  await registerByApi(page, 'Camille');
  const board = await importBoard(page, objects);
  return { board, canvas: await open(page, board) };
}

async function layout(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  const { objects } = await response.json();
  const names = new Map(objects.map(object => [object.id, object.text]));
  return Object.fromEntries(objects.map(object => [object.text, [Math.round(object.x), Math.round(object.y), names.get(object.frameParentId) ?? null]]));
}

const expectLayout = (page, board, expected) => expect.poll(async () => {
  const all = await layout(page, board);
  return Object.fromEntries(Object.keys(expected).map(name => [name, all[name]]));
}).toEqual(expected);

async function pointer(page, canvas) {
  const box = await canvas.boundingBox();
  const at = ({ x, y }) => [box.x + box.width / 2 + (x - view.x) * view.zoom, box.y + box.height / 2 + (y - view.y) * view.zoom];
  return {
    at,
    click: (point, options) => page.mouse.click(...at(point), options),
    async press(from, to) {
      await page.mouse.move(...at(from));
      await page.mouse.down();
      await page.mouse.move(...at(to), { steps: 8 });
    },
    async drag(from, to) {
      await this.press(from, to);
      await page.mouse.up();
    },
  };
}

/** Un geste de zone attend l’accusé du serveur : l’annulation n’est offerte qu’ensuite. */
const history = { undo: 'Annuler (Ctrl+Z)', redo: 'Rétablir (Ctrl+Maj+Z)' };
async function step(page, name, shortcut, reverse) {
  await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
  await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  await page.keyboard.press(shortcut);
  await expect(page.getByRole('button', { name: reverse, exact: true })).toBeEnabled();
}
const undo = page => step(page, history.undo, 'Control+z', history.redo);
const redo = page => step(page, history.redo, 'Control+Shift+z', history.undo);

/** Couleur du canevas à cet endroit, telle que l’écran la montre. */
async function pixel(page, [x, y]) {
  const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async bytes => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, [...shot]);
}

test('une zone déplacée emporte son contenu, prend ce qu’elle couvre et le rend en une seule annulation', async ({ page, browser, baseURL }) => {
  const zone = area('Zone', -900, -500, 600, 400);
  const { board, canvas } = await start(page, [zone, area('Imbriquée', -640, -460, 300, 300, { frameParentId: zone.id }),
    note('Dedans', -860, -440, { frameParentId: zone.id }), note('Libre', -860, -260), note('Couverte', 300, -300), note('Ailleurs', 700, 300)]);
  const context = await browser.newContext({ baseURL, locale: 'fr-FR' });
  try {
    const watcher = await context.newPage();
    const email = await registerByApi(watcher, 'Alix');
    await grantByApi(page, board, email, 'viewer');
    const batches = [];
    watcher.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type === 'ops') batches.push(message.type === 'ops' ? message.operations.length : 1);
    }));
    await open(watcher, board);
    const mouse = await pointer(page, canvas);
    const before = await layout(page, board);
    await mouse.drag({ x: -700, y: -140 }, { x: 300, y: -140 });
    const after = { Zone: [100, -500, null], Imbriquée: [360, -460, 'Zone'], Dedans: [140, -440, 'Zone'], Libre: [140, -260, 'Zone'],
      Couverte: [300, -300, 'Zone'], Ailleurs: [700, 300, null] };
    await expectLayout(page, board, after);
    await expect.poll(() => batches).toEqual([5]);
    await undo(page);
    await expectLayout(page, board, before);
    await redo(page);
    await expectLayout(page, board, after);
    await expect.poll(() => batches).toEqual([5, 5, 5]);
  } finally { await context.close(); }
});

test('un objet déposé dans une zone y entre, seul, tourné, en groupe ou avec une autre zone, puis en ressort', async ({ page }) => {
  const group = randomUUID();
  const { board, canvas } = await start(page, [area('Zone', -100, -500, 1000, 900), item('rect', 'Tournée', -700, -400, 100, 60, { shape: 'rectangle', rotation: 30, rotationActive: true }),
    note('Groupe A', -800, 0, { groupId: group }), note('Groupe B', -650, 0, { groupId: group }), area('Petite', -800, 200, 200, 200), note('Voisine', -560, 200)]);
  const mouse = await pointer(page, canvas);
  await mouse.drag({ x: -650, y: -370 }, { x: 50, y: -370 });
  await expectLayout(page, board, { Tournée: [0, -400, 'Zone'] });
  await mouse.drag({ x: -750, y: 50 }, { x: 100, y: 50 });
  await expectLayout(page, board, { 'Groupe A': [50, 0, 'Zone'], 'Groupe B': [200, 0, 'Zone'] });
  await mouse.drag({ x: 100, y: 50 }, { x: -90, y: 50 });
  await expectLayout(page, board, { 'Groupe A': [-140, 0, null], 'Groupe B': [10, 0, null] });
  await undo(page);
  await expectLayout(page, board, { 'Groupe A': [50, 0, 'Zone'], 'Groupe B': [200, 0, 'Zone'] });

  await mouse.click({ x: -700, y: 350 });
  await page.keyboard.down('Shift');
  await mouse.click({ x: -510, y: 250 });
  await page.keyboard.up('Shift');
  await mouse.drag({ x: -510, y: 250 }, { x: 390, y: 200 });
  await expectLayout(page, board, { Petite: [100, 150, 'Zone'], Voisine: [340, 150, 'Zone'] });
  await undo(page);
  await expectLayout(page, board, { Petite: [-800, 200, null], Voisine: [-560, 200, null] });
});

test('une zone tracée ou agrandie prend les objets qu’elle entoure, et chaque geste s’annule d’un coup', async ({ page }) => {
  const { board, canvas } = await start(page, [note('A', -600, -300), note('B', -400, -300), note('C', 100, -300), note('Verrouillée', -500, -150, { locked: true })]);
  const mouse = await pointer(page, canvas);
  await canvas.focus();
  await page.keyboard.press('f');
  await mouse.drag({ x: -700, y: -400 }, { x: -100, y: 0 });
  await expect.poll(async () => Object.keys(await layout(page, board)).length).toBe(5);
  const title = Object.keys(await layout(page, board)).find(name => !['A', 'B', 'C', 'Verrouillée'].includes(name));
  await expectLayout(page, board, { A: [-600, -300, title], B: [-400, -300, title], C: [100, -300, null], Verrouillée: [-500, -150, null] });
  await undo(page);
  await expect.poll(async () => Object.keys(await layout(page, board)).length).toBe(4);
  await expectLayout(page, board, { A: [-600, -300, null], B: [-400, -300, null] });
  await redo(page);
  await expectLayout(page, board, { A: [-600, -300, title], B: [-400, -300, title] });

  await mouse.click({ x: -200, y: -50 });
  await mouse.drag({ x: -100, y: 0 }, { x: 300, y: 0 });
  await expectLayout(page, board, { C: [100, -300, title] });
  await undo(page);
  await expectLayout(page, board, { C: [100, -300, null] });
});

test('la zone de destination et les objets pris bleuissent pendant le geste, et la barre s’estompe', async ({ page }) => {
  const { canvas } = await start(page, [area('Zone', -100, -400, 700, 700), note('A', -600, -200)]);
  const mouse = await pointer(page, canvas);
  await mouse.click({ x: -550, y: -150 });
  const bar = page.locator('.canevif-canvas__selection-toolbar');
  await expect(bar).toHaveCSS('opacity', '1');
  const free = await pixel(page, mouse.at({ x: -585, y: -110 }));
  await mouse.press({ x: -550, y: -150 }, { x: -80, y: -150 });
  await expect.poll(() => pixel(page, mouse.at({ x: -115, y: -110 })), 'une note qui dépasse garde sa couleur').toEqual(free);
  await page.mouse.move(...mouse.at({ x: 200, y: -150 }), { steps: 4 });
  await expect(bar).toHaveCSS('opacity', '0.25');
  // L’image suit le geste avec un léger retard, visible sous WebKit : la note bleuie se distingue aussi du fond de la zone.
  await expect.poll(async () => {
    const [red, , blue] = await pixel(page, mouse.at({ x: 165, y: -110 }));
    return blue > free[2] + 20 && red < free[0] - 20;
  }, 'une note prise bleuit').toBe(true);
  await expect.poll(async () => {
    const [red, , blue] = await pixel(page, mouse.at({ x: 250, y: 300 }));
    return blue - red;
  }, 'le bord de la zone est bleu').toBeGreaterThan(100);
  await page.mouse.up();
  await expect(bar).toHaveCSS('opacity', '1');
});

test('un retrait annulé que le mode privé refuse en bloc revient objet par objet, sans rien garder en double', async ({ page }) => {
  let refused = 0;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => {
      const { type, id, operations } = JSON.parse(message.toString());
      if (!refused && operations?.some(({ kind, object }) => kind === 'create' && object.type === 'image')) {
        refused++;
        socket.send(JSON.stringify({ type: 'batch-error', id, code: 'text_private_workshop', message: 'Les images se posent après le mode privé.' }));
      } else if (type) server.send(message);
    });
  });
  const zone = area('Idées', -500, -300, 600, 400);
  const image = { id: crypto.randomUUID(), type: 'image', x: -400, y: -200, w: 100, h: 100, frameParentId: zone.id,
    url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==' };
  const { board, canvas } = await start(page, [zone, image, note('B', -100, -200, { frameParentId: zone.id })]);
  const mouse = await pointer(page, canvas);
  const kinds = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(({ type }) => type).sort();
  await mouse.click({ x: 0, y: 60 });
  await page.keyboard.press('Delete');
  await page.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' }).getByRole('button', { name: 'Zone et son contenu', exact: true }).click();
  await expect.poll(kinds).toEqual([]);
  await undo(page);
  await expect.poll(kinds).toEqual(['frame', 'image', 'sticky']);
  expect(refused).toBe(1);
  await expect(page.getByRole('button', { name: 'Poser mon image', exact: true })).toHaveCount(0);
});

test('supprimer une zone pleine demande quoi faire de son contenu', async ({ page }) => {
  const zone = area('Idées', -500, -300, 600, 400);
  const inner = area('Tri', -450, -250, 300, 300, { frameParentId: zone.id });
  const { board, canvas } = await start(page, [zone, inner, note('A', -400, -200, { frameParentId: inner.id }), note('B', -100, -200, { frameParentId: zone.id }), area('Vide', 300, -300, 300, 300)]);
  const mouse = await pointer(page, canvas);
  const count = async () => Object.keys(await layout(page, board)).length;
  const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' });
  const remove = async choice => {
    await mouse.click({ x: 0, y: 60 });
    await page.keyboard.press('Delete');
    await expect(dialog.locator('.dialog-actions').getByRole('button')).toHaveText(['Zone seule', 'Annuler', 'Zone et son contenu']);
    await dialog.getByRole('button', { name: choice, exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  await remove('Annuler');
  expect(await count()).toBe(5);
  const shown = await pixel(page, mouse.at({ x: 0, y: 60 }));
  await remove('Zone seule');
  await expectLayout(page, board, { Idées: undefined, Tri: [-450, -250, null], A: [-400, -200, 'Tri'], B: [-100, -200, null] });
  await undo(page);
  await expectLayout(page, board, { Idées: [-500, -300, null], Tri: [-450, -250, 'Idées'], B: [-100, -200, 'Idées'] });
  // Le serveur rend la zone avant que la page ne la montre.
  await expect.poll(() => pixel(page, mouse.at({ x: 0, y: 60 }))).toEqual(shown);
  await remove('Zone et son contenu');
  await expect.poll(count).toBe(1);
  await undo(page);
  await expectLayout(page, board, { Idées: [-500, -300, null], Tri: [-450, -250, 'Idées'], A: [-400, -200, 'Tri'], B: [-100, -200, 'Idées'] });

  await mouse.click({ x: 450, y: -50 });
  await page.keyboard.press('Delete');
  await expect.poll(count).toBe(4);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('des zones retirées avec ou sans leur contenu reviennent entières, même au-delà d’un lot', async ({ page }) => {
  const zone = area('Grande', -900, -500, 1800, 900);
  const inner = area('Tri', 600, 0, 200, 200, { frameParentId: zone.id });
  const notes = Array.from({ length: 230 }, (_, index) =>
    note(`N${index}`, -880 + (index % 20) * 70, -480 + Math.floor(index / 20) * 70, { w: 50, h: 50, frameParentId: zone.id }));
  const { board, canvas } = await start(page, [zone, inner, note('Dedans', 650, 50, { frameParentId: inner.id }), ...notes]);
  const mouse = await pointer(page, canvas);
  const initial = await layout(page, board);
  const total = Object.keys(initial).length;
  const count = async () => Object.keys(await layout(page, board)).length;
  const dialog = page.getByRole('dialog');

  await mouse.click({ x: 700, y: -200 });
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: 'Zone et son contenu', exact: true }).click();
  await expect.poll(count).toBe(0);
  await undo(page);
  await expect.poll(count, { timeout: 20_000 }).toBe(total);
  expect(await layout(page, board)).toEqual(initial);

  await mouse.click({ x: 700, y: -200 });
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: 'Zone seule', exact: true }).click();
  await expectLayout(page, board, { Grande: undefined, Tri: [600, 0, null], Dedans: [650, 50, 'Tri'], N0: [-880, -480, null] });
  await undo(page);
  await expect.poll(() => layout(page, board)).toEqual(initial);
});

test('une note créée dans une zone y revient après deux annulations, et survit à une zone disparue', async ({ page, browser, baseURL }) => {
  const { board, canvas } = await start(page, [note('Repère', 700, 300)]);
  const mouse = await pointer(page, canvas);
  await page.keyboard.press('f');
  await mouse.drag({ x: -600, y: -300 }, { x: 0, y: 200 });
  await expect.poll(async () => Object.keys(await layout(page, board)).length).toBe(2);
  await armTool(page, 'n');
  await mouse.click({ x: -300, y: -50 });
  await page.keyboard.type('Neuve');
  await page.keyboard.press('Escape');
  const parent = async () => {
    const { objects } = await (await page.request.get(`/api/boards/${board}`)).json();
    const added = objects.find(object => object.type === 'sticky' && object.text !== 'Repère');
    return added && (objects.find(object => object.id === added.frameParentId)?.type ?? 'libre');
  };
  await expect.poll(parent).toBe('frame');
  const undoButton = page.getByRole('button', { name: history.undo, exact: true });
  const revision = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).revision;
  /** Suit l’historique jusqu’au bout : chaque pas attend sa révision, puis la fin doit être celle prévue. */
  const follow = (control, reached) => expect(async () => {
    if (await control.isDisabled() && await reached()) return;
    const previous = await revision();
    await control.click({ timeout: 2000 });
    await expect.poll(revision).toBeGreaterThan(previous);
    throw new Error('L’historique n’est pas encore au bout.');
  }).toPass({ intervals: [50] });
  await follow(undoButton, async () => Object.keys(await layout(page, board)).join() === 'Repère');
  await expect.poll(async () => Object.keys(await layout(page, board))).toEqual(['Repère']);
  const redoButton = page.getByRole('button', { name: history.redo, exact: true });
  await follow(redoButton, async () => await parent() === 'frame');
  await expect.poll(parent).toBe('frame');

  const { objects } = await (await page.request.get(`/api/boards/${board}`)).json();
  const [zone, added] = ['frame', 'sticky'].map(type => objects.find(object => object.type === type && object.text !== 'Repère'));
  // Au milieu : le coin du post-it porte le bouton de réaction.
  await mouse.click({ x: -220, y: 30 });
  await page.keyboard.press('Delete');
  await expect.poll(parent).toBe(undefined);
  const context = await browser.newContext({ baseURL, locale: 'fr-FR' });
  try {
    const colleague = await context.newPage();
    const email = await registerByApi(colleague, 'Alix');
    await grantByApi(page, board, email, 'editor');
    await open(colleague, board);
    const other = await pointer(colleague, colleague.getByTestId('board-canvas'));
    await other.click({ x: -550, y: 150 });
    await colleague.keyboard.press('Delete');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.some(object => object.id === zone.id)).toBe(false);
  } finally { await context.close(); }
  await undo(page);
  await expect.poll(parent).toBe('libre');
  const restored = (await (await page.request.get(`/api/boards/${board}`)).json()).objects.find(object => object.id === added.id);
  expect(restored.text).toBe(added.text);
});

test('les objets d’une zone s’alignent, et ceux qu’on y crée lui appartiennent', async ({ page }) => {
  const zone = area('Zone', -600, -400, 900, 700);
  const { board, canvas } = await start(page, [zone, note('A', -500, -300, { frameParentId: zone.id }), note('B', -300, -250, { frameParentId: zone.id })]);
  const mouse = await pointer(page, canvas);
  await mouse.click({ x: -450, y: -250 });
  await page.keyboard.down('Shift');
  await mouse.click({ x: -250, y: -200 });
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Aligner la sélection', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aligner en haut', exact: true }).click();
  await expectLayout(page, board, { A: [-500, -300, 'Zone'], B: [-300, -300, 'Zone'] });
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await mouse.click({ x: 0, y: 0 });
  await page.keyboard.type('Nouvelle');
  await mouse.click({ x: 700, y: 400 });
  await expect.poll(async () => (await layout(page, board)).Nouvelle?.[2]).toBe('Zone');
});

test('redimensionner un objet le fait entrer dans la zone qui l’entoure, ou en sortir', async ({ page }) => {
  const { board, canvas } = await start(page, [area('Zone', -300, -300, 600, 500), item('rect', 'Forme', 150, -100, 120, 100, { shape: 'rectangle' })]);
  const mouse = await pointer(page, canvas);
  const corner = async (from, to) => {
    await mouse.click({ x: from.x - 50, y: from.y - 40 });
    await mouse.drag({ x: from.x + 6, y: from.y + 6 }, { x: to.x + 6, y: to.y + 6 });
  };
  await expectLayout(page, board, { Forme: [150, -100, null] });
  await corner({ x: 270, y: 0 }, { x: 250, y: -20 });
  await expectLayout(page, board, { Forme: [150, -100, 'Zone'] });
  await corner({ x: 250, y: -20 }, { x: 420, y: 60 });
  await expectLayout(page, board, { Forme: [150, -100, null] });
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expectLayout(page, board, { Forme: [150, -100, 'Zone'] });
});

test('avec Ctrl, un objet posé sur une zone n’y entre pas', async ({ page }) => {
  const { board, canvas } = await start(page, [area('Zone', -300, -300, 900, 600), note('Libre', -600, 0)]);
  const mouse = await pointer(page, canvas);
  await mouse.press({ x: -550, y: 50 }, { x: 50, y: 150 });
  await page.keyboard.down('Control');
  await page.mouse.move(...mouse.at({ x: 60, y: 150 }));
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(async () => (await layout(page, board)).Libre[2]).toBeNull();
  await expect.poll(async () => (await layout(page, board)).Libre[0]).toBeGreaterThan(-100);
});

test('une zone en grille posée dans une zone la suit, et revient avec elle', async ({ page }) => {
  const zone = area('Zone', -700, -350, 1000, 700);
  const [first, second] = [note('Un', 500, 0), note('Deux', 700, 0)];
  const { board, canvas } = await start(page, [zone, first, second]);
  const { objects } = await (await page.request.get(`/api/boards/${board}`)).json();
  const scope = await page.evaluate(id => new Promise(resolve => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${id}/live`);
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') { resolve({ draftScope: message.draftScope, observedRevision: message.revision }); socket.close(); }
    });
  }), board);
  const { ownerId } = (await (await page.request.get(`/api/boards/${board}`)).json()).board;
  const made = await page.request.post(`/api/boards/${board}/grid-areas`, { headers: { 'X-Canevif-Account': ownerId }, data: { id: randomUUID(), ...scope,
    areas: [{ id: randomUUID(), expected: null, next: { x: -500, y: -200, w: 400, text: 'Grille', noteIds: [first.id, second.id] } }],
    notes: [first, second].map(({ id }) => { const { x, y, w, h } = objects.find(object => object.id === id); return { id, expected: { x, y, w, h, parentId: null } }; }) } });
  expect(made.status()).toBe(200);
  const before = await layout(page, board);
  expect(before.Un[2]).toBe('Grille');
  await open(page, board);
  const mouse = await pointer(page, canvas);
  await mouse.drag({ x: 200, y: 250 }, { x: 300, y: 270 });
  const after = Object.fromEntries(Object.entries(before).map(([name, [x, y, parent]]) => [name, [x + 100, y + 20, parent]]));
  await expectLayout(page, board, after);
  await undo(page);
  await expectLayout(page, board, before);
  await redo(page);
  await expectLayout(page, board, after);
});

test('sans lot de zone sur le serveur, les gestes gardent leur comportement précédent', async ({ page }) => {
  await page.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    server.onMessage(message => {
      const data = JSON.parse(String(message));
      if (data.type === 'snapshot') delete data.areaBatches;
      socket.send(JSON.stringify(data));
    });
  });
  const zone = area('Zone', -600, -300, 500, 400);
  const { board, canvas } = await start(page, [zone, note('Dedans', -560, -260, { frameParentId: zone.id }), note('Libre', -400, -260)]);
  const mouse = await pointer(page, canvas);
  await mouse.drag({ x: -200, y: 60 }, { x: 400, y: 60 });
  await expectLayout(page, board, { Zone: [0, -300, null], Dedans: [40, -260, 'Zone'], Libre: [-400, -260, null] });
  await mouse.click({ x: 400, y: 60 });
  await page.keyboard.press('Delete');
  await expect(page.getByText('Sortez le contenu de la zone avant de la supprimer.')).toBeVisible();
});

test.describe('fluidité', () => {
  // Même échelle dans les trois moteurs. Playwright donne à WebKit un écran Retina : sans carte graphique, deux canevas de cette taille
  // y prennent 46 ms par image dans une page vide, et cachent le coût de l’application.
  test.use({ deviceScaleFactor: 1 });

  test('une zone de 600 objets se déplace sans saccade', async ({ page }) => {
    const zone = area('Zone', -700, -400, 1000, 800);
    const { board, canvas } = await start(page, [zone, ...Array.from({ length: 599 }, (_, index) =>
      item('sticky', `N${index}`, -690 + index % 40 * 24, -350 + Math.floor(index / 40) * 45, 20, 20, { frameParentId: zone.id }))]);
    const mouse = await pointer(page, canvas);
    await mouse.press({ x: 280, y: 380 }, { x: 300, y: 380 });
    const steps = await page.evaluate(() => {
      const gaps = [];
      let last = performance.now();
      globalThis.areaFrames = gaps;
      const tick = now => { gaps.push(now - last); last = now; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      return gaps.length;
    });
    expect(steps).toBe(0);
    // Un mouvement par image, comme une vraie souris : WebKit piloté les recevrait sinon tous avant d’en afficher une seule.
    for (let step = 1; step <= 60; step += 1) {
      await page.mouse.move(...mouse.at({ x: 300 + 400 * step / 60, y: 380 + 100 * step / 60 }));
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    const gaps = await page.evaluate(() => globalThis.areaFrames.slice(1).sort((a, b) => a - b));
    test.info().annotations.push({ type: 'images', description: `médiane ${gaps[Math.floor(gaps.length / 2)]?.toFixed(1)} ms, 95 % ${gaps[Math.floor(gaps.length * .95)]?.toFixed(1)} ms` });
    console.log(test.info().annotations.at(-1).description);
    expect(gaps.length).toBeGreaterThan(50);
    expect(gaps[Math.floor(gaps.length * .95)]).toBeLessThan(100);
    await page.mouse.up();
    await expect.poll(async () => (await layout(page, board)).N598).toEqual([-690 + 38 * 24 + 420, -350 + 14 * 45 + 100, 'Zone']);
  });
});

test('redimensionner deux fois de suite marche même quand l’image suivante tarde', async ({ page }) => {
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    let held;
    window.requestAnimationFrame = callback => held ? held.push(callback) : request(callback);
    window.holdFrames = () => { held = []; };
    window.releaseFrames = () => { const waiting = held; held = undefined; waiting.forEach(callback => request(callback)); };
  });
  const { board, canvas } = await start(page, [area('Zone', -300, -300, 600, 500), item('rect', 'Forme', 150, -100, 120, 100, { shape: 'rectangle' })]);
  const mouse = await pointer(page, canvas);
  await mouse.click({ x: 220, y: -40 });
  await page.evaluate(() => window.holdFrames());
  await mouse.drag({ x: 276, y: 6 }, { x: 256, y: -14 });
  await expectLayout(page, board, { Forme: [150, -100, 'Zone'] });
  // Ce clic ouvre la saisie : posée à l’ancienne taille, elle couvrirait la poignée et avalerait le second geste.
  await mouse.click({ x: 200, y: -60 });
  await expect(page.getByTestId('canvas-text-editor')).toBeAttached();
  await mouse.drag({ x: 256, y: -14 }, { x: 426, y: 66 });
  await page.evaluate(() => window.releaseFrames());
  await expectLayout(page, board, { Forme: [150, -100, null] });
});

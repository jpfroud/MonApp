import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { unpackPreview } from '../../server/board-preview-format.mjs';
import { areaBoard, item, olderServer } from './area-board-support.mjs';
import { openPdf } from './pdf-support.mjs';
import { openAtStartView, registerByApi, registerByApiWithLegacyCanvasLayout, showBoardOptionsGroup, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

const text = rows => `monapp-table/1\n${JSON.stringify(rows)}`;
const grid = [['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', ''], ['Paiement', '', '']];
const field = page => page.getByTestId('table-cell-editor');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
// Adresses de `points` : encre à partir de 10000, texte à partir de 20000.
const formatPoints = object => (object.points ?? []).filter(({ x }) => x >= 10000 * 256);
const address = (row, column, base = 20000) => (base + row * 100 + column) * 256;

async function start(page, fields = {}) {
  await registerByApiWithLegacyCanvasLayout(page, 'Camille');
  const object = { id: randomUUID(), type: 'table', x: -225, y: -120, w: 450, h: 240, text: text(grid), ...fields };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableaux', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom: 1 });
  const objects = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const read = async () => (await objects()).find(({ id }) => id === object.id);
  return {
    board: board.id, objects, read,
    rows: async () => JSON.parse((await read()).text.split('\n').slice(1).join('\n')),
    box: async () => { const { x, y, w, h } = await read(); return { x, y, w, h }; },
    formats: async () => formatPoints(await read()).map(({ x, y }) => [x, y]),
    at: async (x, y) => {
      const box = await page.getByTestId('board-canvas').boundingBox();
      return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    },
  };
}
const undo = async page => { await undoReady(page); await page.keyboard.press('Control+z'); };

/** Tire un point du monde, comme à la main. */
async function drag(page, from, to) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
}

test('la barre met en forme les seules cellules choisies, puis tout le tableau', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(0, 0));
  await expect(field(page)).toHaveAccessibleName('Cellule B2');
  await button(page, 'Gras').click();
  await expect.poll(table.formats).toEqual([[address(1, 1) + 1, 1024]]);
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
  expect((await table.read()).fontWeight ?? 'normal').toBe('normal');

  // La couleur suit le même choix, et chaque réglage s’annule seul.
  await button(page, 'Couleur du texte').click();
  await page.getByRole('button', { name: /rouge/iu }).first().click();
  await expect.poll(async () => (await table.formats()).length).toBe(2);
  expect((await table.formats())[0][0]).toBe(address(1, 1, 10000) + 255);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').focus();
  await undo(page);
  await expect.poll(table.formats).toEqual([[address(1, 1) + 1, 1024]]);

  // Sans cellule choisie, le réglage vaut partout et l’emporte.
  await page.keyboard.press('Escape');
  await page.mouse.click(...await table.at(-224, -119));
  await expect(field(page)).toHaveCount(0);
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'mixed');
  await button(page, 'Gras').click();
  await expect.poll(async () => (await table.read()).fontWeight).toBe('bold');
  expect(await table.formats()).toEqual([]);
});

test('Ctrl+B, Ctrl+I et Ctrl+U visent toutes les cellules choisies, ajoutées ou étendues', async ({ page }) => {
  const table = await start(page);
  await page.mouse.click(...await table.at(-150, 0));
  await page.mouse.click(...await table.at(-150, 0));
  await expect(field(page)).toHaveAccessibleName('Cellule A2');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.down('Control');
  await page.mouse.click(...await table.at(-150, 80));
  await page.keyboard.up('Control');
  await page.keyboard.press('Control+i');
  const cells = [address(1, 0) + 1, address(1, 1) + 1, address(2, 0) + 1];
  await expect.poll(async () => (await table.formats()).sort(([a], [b]) => a - b)).toEqual(cells.map(x => [x, 256]));
  await page.keyboard.press('Control+u');
  await expect.poll(async () => (await table.formats()).sort(([a], [b]) => a - b)).toEqual(cells.map(x => [x, 256 + 128]));
  await page.keyboard.press('Control+i');
  await expect.poll(async () => (await table.formats()).sort(([a], [b]) => a - b)).toEqual(cells.map(x => [x, 128]));
  await page.screenshot({ path: test.info().outputPath('1440.png') });
});

test('une cellule en grand agrandit sa ligne, et le champ prend son aspect', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(0, 0));
  const size = page.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await size.fill('72');
  await size.press('Enter');
  await expect.poll(async () => (await table.box()).h).toBeGreaterThan(250);
  await expect.poll(async () => (await table.formats())[0]).toEqual([address(1, 1) + 1, 720 * 4096]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const { h } = await table.box();
  await page.mouse.dblclick(...await table.at(0, (h - 240) / 2));
  await expect(field(page)).toHaveAccessibleName('Cellule B2');
  await expect.poll(() => field(page).evaluate(input => parseFloat(getComputedStyle(input).fontSize))).toBe(72);
  await page.screenshot({ path: test.info().outputPath('grande.png') });
});

test('un tableau dupliqué se pose à droite, à 28 px, et reste dans sa zone', async ({ page }) => {
  const zone = item('frame', 'Suivi', -640, -300, 1280, 600);
  const table = item('table', text(grid), -600, -120, 450, 240, { frameParentId: zone.id, points: [{ x: address(1, 1) + 1, y: 1024 }] });
  const board = await areaBoard(page, { objects: [zone, table] }, { x: 0, y: 0, zoom: 1 });
  await page.mouse.click(...await board.point({ x: -590, y: -110 }));
  await page.keyboard.press('Control+d');
  await board.expectContents([['Suivi', -640, -300, null], ['Tableau', -600, -120, 'Suivi', {}], ['Tableau', -122, -120, 'Suivi', {}]]);
  const { objects } = await (await page.request.get(`/api/boards/${new URL(page.url()).searchParams.get('board')}`)).json();
  expect(objects.filter(({ type }) => type === 'table').map(({ points }) => points)).toEqual([table.points, table.points]);
  await board.undo();
  await board.expectContents([['Suivi', -640, -300, null], ['Tableau', -600, -120, 'Suivi', {}]]);
});

test('un coin tiré s’arrête au texte, garde le coin opposé et s’annule d’un coup', async ({ page }) => {
  const word = 'Constitutionnel';
  const table = await start(page, { text: text([['Nom', 'Statut', word], ['Accueil', 'En cours', ''], ['Paiement', '', '']]) });
  const before = await table.box();
  await page.mouse.click(...await table.at(-224, -119));
  await drag(page, await table.at(225, 120), await table.at(-150, -90));
  await expect(page.getByTestId('table-tools')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('coin.png') });
  await page.mouse.up();
  await expect(page.getByTestId('table-tools')).toBeVisible();
  await expect.poll(async () => (await table.box()).w).toBeLessThan(330);
  const squeezed = await table.box();
  expect([squeezed.x, squeezed.y]).toEqual([before.x, before.y]);
  const sizes = Object.fromEntries((await table.read()).points.map(({ x, y }) => [Math.floor(x / 256), y]));
  const needed = await page.evaluate(word => {
    const context = document.createElement('canvas').getContext('2d');
    context.font = 'normal 675 15px Inter, Segoe UI, sans-serif';
    return context.measureText(word).width;
  }, word);
  expect(sizes[9002]).toBeGreaterThanOrEqual(needed);
  expect(squeezed.h).toBeGreaterThanOrEqual(3 * 36);
  await page.getByTestId('board-canvas').focus();
  await undo(page);
  await expect.poll(table.box).toEqual(before);
  expect((await table.read()).points ?? []).toEqual([]);

  // Assez large, le coin suit la main.
  await drag(page, await table.at(225, 120), await table.at(285, 180));
  await page.mouse.up();
  await expect.poll(async () => (await table.box()).w).toBeGreaterThan(before.w + 20);
  expect((await table.read()).points ?? []).toEqual([]);
});

/** Un tableau aux colonnes typées, avec un fond rouge sur « Relire ». */
function typed() {
  const fields = ['text', 'date', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  const object = item('table', text([['Tâche', 'Échéance', 'Jours'], ['Dessiner', '2027-01-04', '3'], ['Relire', '', '1']]), -225, -120, 450, 240,
    { points: [{ x: 200 * 256 + 255, y: 0xff0000 }] });
  return { object, fields, rowLayout: { ids: [randomUUID(), randomUUID()], edges: [] } };
}
async function typedBoard(page) {
  const table = typed();
  const board = await areaBoard(page, { objects: [table.object], tables: [table] }, { x: 0, y: 0, zoom: 1 });
  const id = new URL(page.url()).searchParams.get('board');
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0];
  const summary = async () => { const { h, points, text } = await read(); return [text.split('],[').length, h, points.find(({ x }) => x % 256 === 255)?.x]; };
  return { board, summary };
}
const insertRow = async (page, board) => {
  await page.mouse.move(...await board.point({ x: -150, y: -80 }));
  await button(page, 'Insérer une ligne entre 1 et 2').click();
};

test('avec des colonnes typées, une ligne insérée avec sa taille et ses fonds s’annule en une fois', async ({ page }) => {
  const { board, summary } = await typedBoard(page);
  const before = await summary();
  expect(before).toEqual([3, 240, 200 * 256 + 255]);
  await insertRow(page, board);
  await expect.poll(summary).toEqual([4, 320, 300 * 256 + 255]);
  await board.undo();
  await expect.poll(summary).toEqual(before);
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  await board.redo();
  await expect.poll(summary).toEqual([4, 320, 300 * 256 + 255]);
});

test('devant un serveur ancien, la ligne insérée passe encore, en deux écritures', async ({ page }) => {
  await olderServer(page, 'tableLookEdits');
  const { board, summary } = await typedBoard(page);
  await insertRow(page, board);
  await expect.poll(summary).toEqual([4, 320, 300 * 256 + 255]);
});

test('annuler une taille de texte rend celle du tableau, et son cadre', async ({ page }) => {
  const table = await start(page, { text: text([['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', 'un\ndeux\ntrois\nquatre'], ['', '', '']]), h: 300 });
  const before = await table.box();
  await page.mouse.click(...await table.at(-224, -119));
  const size = page.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await expect(size).toHaveValue('15');
  await size.fill('40');
  await size.press('Enter');
  await expect.poll(async () => (await table.box()).h).toBeGreaterThan(before.h);
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').focus();
  await undo(page);
  await expect.poll(async () => (await table.read()).fontSize).toBe(15);
  expect(await table.box()).toEqual(before);
});

test('annuler n’efface pas la mise en forme qu’une autre personne vient d’ajouter', async ({ page }) => {
  const { board, summary } = await typedBoard(page);
  await insertRow(page, board);
  await expect.poll(summary).toEqual([4, 320, 300 * 256 + 255]);
  const id = new URL(page.url()).searchParams.get('board');
  const peer = await page.context().newPage();
  await openAtStartView(peer, id);
  await peer.mouse.dblclick(...await board.point({ x: -150, y: 80 }));
  await expect(field(peer)).toHaveAccessibleName('Cellule A3');
  await peer.keyboard.press('Control+b');
  const formats = async () => formatPoints((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0]).map(({ x, y }) => [x, y]);
  await expect.poll(formats).toEqual([[address(2, 0) + 1, 1024]]);
  await page.bringToFront();
  await undoReady(page);
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await expect(page.getByText('L’aspect du tableau a changé depuis. Cette modification ne peut plus être annulée.')).toBeVisible();
  expect(await formats()).toEqual([[address(2, 0) + 1, 1024]]);
  expect(await summary()).toEqual([4, 320, 300 * 256 + 255]);
});

test('un serveur revenu en arrière ne bloque pas la page : le geste combiné sort de l’historique', async ({ page }) => {
  let older = false;
  const sockets = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    sockets.push(socket);
    const server = socket.connectToServer();
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      socket.send(older && message.type === 'snapshot' ? JSON.stringify({ ...message, tableLookEdits: undefined }) : wire);
    });
  });
  const { board, summary } = await typedBoard(page);
  await insertRow(page, board);
  await expect.poll(summary).toEqual([4, 320, 300 * 256 + 255]);
  await undoReady(page);
  older = true;
  const count = sockets.length;
  await sockets.at(-1).close();
  await expect.poll(() => sockets.length, { timeout: 15_000 }).toBeGreaterThan(count);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  // Les gestes suivants partent toujours.
  await insertRow(page, board);
  await expect.poll(summary).toEqual([5, 400, 400 * 256 + 255]);
});

test('chaque export garde les tailles et la mise en forme, même avec un angle ancien', async ({ page, browser }) => {
  test.setTimeout(90_000);
  await registerByApi(page, 'Inès Export');
  // Colonnes 60, 240 et 150, lignes 40 et 200 : une fois égales, les couleurs ne seraient plus à leur place.
  const colors = ['#1f9d55', '#2459d8', '#d83a3a', '#8a3fd1', '#e08a00', '#0f9fb5'];
  const points = [...colors.map((color, index) => ({ x: (Math.floor(index / 3) * 100 + index % 3) * 256 + 255, y: Number.parseInt(color.slice(1), 16) })),
    ...[60, 240, 150].map((y, index) => ({ x: (9000 + index) * 256 + 1, y })), ...[40, 200].map((y, index) => ({ x: (9100 + index) * 256 + 1, y })),
    // « Relu » : encre blanche, 36 px, gras et souligné.
    { x: address(1, 1, 10000) + 255, y: 0xffffff }, { x: address(1, 1) + 1, y: 360 * 4096 + 1024 + 128 }];
  const fields = { w: 450, h: 240, text: text([['', '', ''], ['', 'Relu', '']]), points };
  const straight = { id: randomUUID(), type: 'table', x: 100, y: 100, ...fields };
  // Le serveur refuse de tourner un tableau ; un angle resté d’un ancien fichier ne change ni l’écran ni l’export.
  const angled = { id: randomUUID(), type: 'table', x: 700, y: 400, ...fields, rotation: 90 };
  const edge = (x, y) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y, w: 40, h: 40, fill: '#333333', strokeWidth: 0 });
  const objects = [edge(0, 0), straight, angled, edge(1160, 660)];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tailles', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, { x: 600, y: 350, zoom: 0.8 });

  // De part et d’autre de chaque trait, à 12 unités : la taille de chaque rang se lit à la couleur.
  const spots = [[30, 20, 0], [48, 28, 0], [72, 28, 1], [288, 20, 1], [312, 20, 2], [48, 52, 3], [72, 52, 4], [288, 228, 4], [312, 52, 5], [440, 228, 5]];
  const wanted = [straight, angled].flatMap(table => spots.map(spot => ({ at: [table.x + spot[0] + 32, table.y + spot[1] + 32], color: colors[spot[2]] })));
  const near = (found, color) => [1, 3, 5].every((offset, index) => Math.abs(found[index] - Number.parseInt(color.slice(offset, offset + 2), 16)) < 16);
  const check = (name, found) => { for (const [index, { color, at }] of wanted.entries()) expect(near(found[index], color), `${name}, ${at} : ${found[index]} au lieu de ${color}`).toBe(true); };
  const paint = (type, bytes) => page.evaluate(async ({ type, data, spots, ink }) => {
    const image = new Image();
    image.src = `data:${type};base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1264; canvas.height = 764;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, 1264, 764);
    const white = ({ x, y, w, h }) => { const { data } = context.getImageData(x, y, w, h); let count = 0; for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 740) count++; return count; };
    return { ratio: image.naturalWidth / image.naturalHeight, colors: spots.map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data]), white: ink.map(white) };
  }, { type, data: Buffer.from(bytes).toString('base64'), spots: wanted.map(({ at }) => at),
    ink: [{ x: 32 + 165, y: 32 + 145, w: 230, h: 60 }, { x: 32 + 765, y: 32 + 445, w: 230, h: 60 }] });

  const exported = async command => {
    await button(page, 'Options du tableau').click();
    const menu = await showBoardOptionsGroup(page, 'Exporter');
    const [file] = await Promise.all([page.waitForEvent('download'), button(menu, command).click()]);
    return readFile(await file.path());
  };
  const images = { 'PNG': ['image/png', await exported('Exporter en PNG')], 'SVG': ['image/svg+xml', await exported('Exporter en SVG')],
    'PowerPoint': ['image/jpeg', unzipSync(await exported('Exporter en PowerPoint'))['ppt/media/slide1.jpg']] };
  for (const [name, [type, bytes]] of Object.entries(images)) {
    const { ratio, colors, white } = await paint(type, bytes);
    expect(ratio, name).toBeCloseTo(1264 / 764, 1);
    check(name, colors);
    for (const count of white) expect(count, `${name} : « Relu » en blanc`).toBeGreaterThan(250);
  }
  const reader = await openPdf(browser, await exported('Exporter en PDF'));
  try { check('PDF', await reader.colors(1, wanted.map(({ at }) => at.map(value => value * 1.5)))); } finally { await reader.close(); }

  const { user } = await (await page.request.get('/api/auth/me')).json();
  const preview = await page.request.get(`/api/boards/${board.id}/preview`, { headers: { 'X-MonApp-Account': user.id } });
  const tables = unpackPreview(await preview.json()).filter(({ type }) => type === 'table');
  expect(tables.map(({ points }) => points)).toEqual([points, points]);
  await page.screenshot({ path: test.info().outputPath('exports.png') });
});

test('à 390 px, une cellule touchée se met en gras depuis la barre', async ({ browser, baseURL, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox ne simule pas un téléphone.');
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const table = await start(page, { x: -170, w: 340, y: -60, h: 160 });
    await page.touchscreen.tap(...await table.at(20, 22));
    await expect(button(page, 'Ajouter une ligne en bas')).toBeVisible();
    await page.touchscreen.tap(...await table.at(20, 22));
    await expect(field(page)).toHaveAccessibleName('Cellule B2');
    await button(page, 'Gras').tap();
    await expect.poll(table.formats).toEqual([[address(1, 1) + 1, 1024]]);
    await page.screenshot({ path: test.info().outputPath('390.png') });
  } finally { await context.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { areaBoard, canvas, gridOf, item } from './area-board-support.mjs';
import { canvasStage, enterVisit, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';
import { chooseContextCommand } from './support.mjs';

// La place d’une copie : à droite de la sélection, même hauteur, écart de 24, comme dans Mural.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', actionTimeout: 10_000 });

const view = { x: 0, y: 0, zoom: 1 };
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const groupId = randomUUID();
const table = (x, y, fields) => item('table', 'canevif/table\n[["Nom","Statut"],["Accueil",""]]', x, y, 200, 120, fields);
const zone = item('frame', 'Zone', -400, -200, 300, 260);
const near = item('sticky', 'A', -400, -100, 100, 100), far = item('sticky', 'B', -200, -40, 100, 100);
const root = item('rect', 'Centre', -400, -100, 160, 56, { mindMapParentId: null, shape: 'rounded-rectangle' });
const grid = gridOf('Grille', -400, -200, 408, ['Un', 'Deux']);
const sources = {
  'un post-it': [item('sticky', 'Idée', -300, -100, 168, 168)],
  'un texte': [item('text', 'Phrase', -300, -100, 180, 36)],
  'une forme': [item('ellipse', 'Forme', -300, -100, 200, 140)],
  'une image': [{ ...item('image', undefined, -300, -100, 120, 90), url: pixel }],
  'un dessin': [{ ...item('pen', undefined, -300, -100, 90, 60), points: [{ x: 0, y: 0 }, { x: 45, y: 60 }, { x: 90, y: 0 }] }],
  'un tableau': [table(-300, -100)],
  'un groupe': [{ ...near, groupId }, { ...far, groupId }],
  'une sélection multiple': [near, item('rect', 'Forme', -200, 60, 140, 80), table(-420, 60)],
  'deux post-it reliés': [near, far, { ...item('connector', undefined, -350, -50, 200, 60), fromId: near.id, toId: far.id }],
  'une zone et son contenu': [zone, item('sticky', 'Dedans', -380, -150, 100, 100, { frameParentId: zone.id }), table(-320, -40, { frameParentId: zone.id })],
  'une carte mentale': [root, item('rect', 'Idée', -180, -100, 140, 56, { mindMapParentId: root.id })],
};

const scene = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json());
const round = value => Math.round(value * 100) / 100;
const placed = objects => objects.map(({ type, text = '', x, y, w, h }) => [type, text, round(x), round(y), w, h].join(' ')).sort();
const moved = (objects, x, y = 0) => objects.map(object => ({ ...object, x: object.x + x, y: object.y + y }));
const widthOf = objects => Math.max(...objects.map(({ x, w }) => x + w)) - Math.min(...objects.map(({ x }) => x));

for (const [name, objects] of Object.entries(sources)) test(`Ctrl+D range les copies à droite : ${name}`, async ({ page }) => {
  const board = await areaBoard(page, { objects }, view);
  const read = async () => placed((await scene(page, board.id)).objects);
  const start = await read();
  const step = widthOf(objects) + 24;
  await canvas(page).focus();
  await page.keyboard.press('Control+a');
  let expected = objects;
  for (const turn of [1, 2]) {
    await page.keyboard.press('Control+d');
    expected = [...expected, ...moved(objects, step * turn)];
    // La copie est la sélection : la suivante part d’elle, et la rangée reste régulière.
    await expect.poll(read).toEqual(placed(expected));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  // Une annulation par copie, et rien d’autre.
  await board.undo();
  await expect.poll(read).toEqual(placed([...objects, ...moved(objects, step)]));
  await board.undo();
  await expect.poll(read).toEqual(start);
});

test('trois Ctrl+D rapides font une rangée, et la vue ne bouge pas', async ({ page }) => {
  const note = item('sticky', 'Idée', -500, -100, 168, 168);
  const board = await areaBoard(page, { objects: [note] }, view);
  await board.select({ x: -416, y: -20 });
  const camera = board.camera();
  for (let turn = 0; turn < 3; turn++) await page.keyboard.press('Control+d');
  await board.expectContents([0, 1, 2, 3].map(rank => ['Idée', -500 + 192 * rank, -100, null]));
  expect(board.camera()).toEqual(camera);
  const bar = await page.locator('.object-bar').boundingBox();
  const [middle] = await board.point({ x: -500 + 192 * 3 + 84, y: 0 });
  expect(Math.abs(bar.x + bar.width / 2 - middle)).toBeLessThan(3);
  await page.screenshot({ path: test.info().outputPath('rangee.png') });
});

test('doubler deux fois le même original ne cache pas la première copie', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Idée', -500, -100, 168, 168), table(-500, 120)] }, view);
  for (let turn = 0; turn < 2; turn++) {
    await board.select({ x: -416, y: -20 });
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await scene(page, board.id)).objects.length).toBe(3 + turn);
    await page.keyboard.press('Escape');
  }
  // Un tableau se copie sur le serveur : la même règle y vaut.
  for (let turn = 0; turn < 2; turn++) {
    await board.select({ x: -480, y: 225 });
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await scene(page, board.id)).objects.length).toBe(5 + turn);
    await page.keyboard.press('Escape');
  }
  const places = (await scene(page, board.id)).objects.map(({ type, x, y }) => [type, x, y]).sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  expect(places).toEqual([...[-500, -308, -116].map(x => ['sticky', x, -100]), ...[-500, -276, -52].map(x => ['table', x, 120])]);
});

test('un objet tourné laisse le même écart, et une place occupée ne pousse rien', async ({ page }) => {
  const turned = item('rect', 'Tournée', -300, -100, 200, 100, { rotation: 90, rotationActive: true });
  const other = item('sticky', 'Voisin', -140, -100, 160, 160);
  const board = await areaBoard(page, { objects: [turned, other] }, view);
  await board.select({ x: -200, y: -50 });
  await page.keyboard.press('Control+d');
  await board.expectContents([['Tournée', -300, -100, null], ['Tournée', -176, -100, null], ['Voisin', -140, -100, null]]);
});

test('le menu et « Dupliquer la zone sans son contenu » posent la copie à la même place', async ({ page }) => {
  const [, note] = sources['une zone et son contenu'];
  const board = await areaBoard(page, { objects: [zone, note] }, view);
  const start = [['Zone', -400, -200, null], ['Dedans', -380, -150, 'Zone']];
  await chooseContextCommand(await board.openMenu({ x: -200, y: 20 }), 'Dupliquer la zone sans son contenu');
  await board.expectContents([...start, ['Zone', -76, -200, null]]);
  await board.undo();
  await board.expectContents(start);
  await page.keyboard.press('Escape');
  await chooseContextCommand(await board.openMenu({ x: -330, y: -100 }), 'Dupliquer');
  await board.expectContents([...start, ['Dedans', -256, -150, 'Zone']]);
});

test('dans une zone, la copie y reste : à droite, dessous s’il le faut, et elle n’en sort que si la zone est pleine', async ({ page }) => {
  const area = item('frame', 'Zone', -400, -300, 300, 300);
  const board = await areaBoard(page, { objects: [area, item('sticky', 'Idée', -380, -250, 100, 100, { frameParentId: area.id })] }, view);
  await board.select({ x: -330, y: -200 });
  const places = [[-380, -250, 'Zone'], [-256, -250, 'Zone'], [-256, -126, 'Zone'], [-132, -126, null]];
  for (let count = 2; count <= places.length; count++) {
    await page.keyboard.press('Control+d');
    await board.expectContents([['Zone', -400, -300, null], ...places.slice(0, count).map(place => ['Idée', ...place])]);
  }
});

test('une zone en grille se double entière à droite, et ses post-it s’y rangent toujours', async ({ page }) => {
  const board = await areaBoard(page, { objects: grid.objects, gridAreas: [grid.area] }, view);
  const start = await board.contents();
  await canvas(page).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+d');
  const [frame, ...notes] = grid.objects;
  const { w } = layoutGridArea(frame, notes);
  const copied = start.map(([name, x, ...rest]) => [name, x + w + 24, ...rest]);
  await board.expectContents([...start, ...copied]);
  await board.undo();
  await board.expectContents(start);
});

test('« Dupliquer la zone sans son contenu » ne couvre pas une grille haute au bord du canevas', async ({ page }) => {
  const tall = gridOf('Haute', 0, -280, 224, ['Un', 'Deux']);
  const [frame] = tall.objects;
  const board = await areaBoard(page, { objects: tall.objects, gridAreas: [tall.area] }, view);
  const { draftScope } = await scene(page, board.id);
  const bounded = await page.request.patch(`/api/boards/${board.id}/appearance/canvas-bounds`, { headers: board.headers,
    data: { expectedVersion: 0, bounds: { width: 460, height: 2000 }, draftScope } });
  expect(bounded.status(), await bounded.text()).toBe(200);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await chooseContextCommand(await board.openMenu({ x: 8, y: -100 }), 'Dupliquer la zone sans son contenu');
  await expect.poll(async () => (await scene(page, board.id)).objects.length).toBe(4);
  const copy = (await scene(page, board.id)).objects.find(({ id, type }) => type === 'frame' && id !== frame.id);
  expect([copy.x, copy.y]).toEqual([0, expect.closeTo(frame.y + frame.h + 24, 0)]);
});

test('un connecteur seul se pose à droite, détaché', async ({ page }) => {
  const line = { ...item('line', undefined, -300, -100, 200, 100), points: [{ x: 0, y: 0 }, { x: 200, y: 100 }] };
  const board = await areaBoard(page, { objects: [line] }, view);
  await canvas(page).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await scene(page, board.id)).objects.length).toBe(2);
  const copy = (await scene(page, board.id)).objects.find(({ id }) => id !== line.id);
  expect(copy.y).toBe(-100);
  // Le trait compte avec son épaisseur.
  expect(copy.x - (line.x + line.w)).toBeGreaterThanOrEqual(24);
  expect(copy.x - (line.x + line.w)).toBeLessThan(40);
});

test('au bord d’un canevas borné, la copie passe dessous, puis reste visible et dedans', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Idée', 300, -100, 160, 160)] }, view);
  const { draftScope } = await scene(page, board.id);
  const bounded = await page.request.patch(`/api/boards/${board.id}/appearance/canvas-bounds`, { headers: board.headers,
    data: { expectedVersion: 0, bounds: { width: 1000, height: 600 }, draftScope } });
  expect(bounded.status(), await bounded.text()).toBe(200);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await board.select({ x: 380, y: -20 });
  const places = [[300, -100], [300, 84], [276, 60], [252, 36]];
  for (let count = 2; count <= places.length; count++) {
    await page.keyboard.press('Control+d');
    await board.expectContents(places.slice(0, count).map(place => ['Idée', ...place, null]));
  }
});

test('une copie sortie de la vue se retrouve : la vue glisse juste assez, à la même échelle', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Idée', 420, -100, 168, 168)] }, { ...view, zoom: 1.5 });
  // À 150 %, la vue s’arrête à 480 du milieu : la copie tombe dehors.
  await board.select({ x: 440, y: -20 });
  await page.keyboard.press('Control+d');
  await board.expectContents([['Idée', 420, -100, null], ['Idée', 612, -100, null]]);
  await expect.poll(() => board.camera()?.x).toBeGreaterThan(250);
  const { x, y, zoom } = board.camera();
  expect(zoom).toBe(1.5);
  expect(Math.abs(y)).toBeLessThan(1);
  const { width } = await canvas(page).boundingBox();
  const right = x + width / 2 / zoom;
  expect(right).toBeGreaterThan(780);
  expect(right).toBeLessThan(860);
});

test('coller trois fois de suite sans viser ne cache aucune copie', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Idée', -500, -100, 160, 160)] }, view);
  await board.select({ x: -420, y: -20 });
  await page.keyboard.press('Control+c');
  for (let turn = 0; turn < 3; turn++) await page.keyboard.press('Control+v');
  const read = async () => (await scene(page, board.id)).objects;
  await expect.poll(async () => (await read()).length).toBe(4);
  const notes = await read();
  for (const [rank, a] of notes.entries()) for (const b of notes.slice(rank + 1)) {
    expect(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, JSON.stringify([a, b])).toBe(true);
  }
});

test.describe('sur un téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('deux copies de suite restent à l’écran', async ({ page }) => {
    const board = await areaBoard(page, { objects: [item('sticky', 'Idée', -150, -100, 160, 160)] }, view);
    await board.select({ x: -70, y: -20 });
    await page.keyboard.press('Control+d');
    await board.expectContents([['Idée', -150, -100, null], ['Idée', 34, -100, null]]);
    await page.keyboard.press('Control+d');
    await board.expectContents([['Idée', -150, -100, null], ['Idée', 34, -100, null], ['Idée', 218, -100, null]]);
    await expect.poll(() => (board.camera()?.x ?? 0) + 195).toBeGreaterThan(218 + 160);
    await page.screenshot({ path: test.info().outputPath('telephone.png') });
  });
});

test('un visiteur double un post-it de grille sans cacher son voisin, et une zone vide sans prendre ce qui est à droite', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const ranged = gridOf('Grille', -500, -200, 408, ['Un', 'Deux']);
  const area = item('frame', 'Vide', -500, 80, 200, 200), loose = item('sticky', 'Libre', -250, 120, 100, 100);
  const board = await visitorBoard(browser, { objects: [...ranged.objects, area, loose], gridAreas: [ranged.area] });
  try {
    const { address } = await board.link();
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const [grid, first] = ranged.objects;
    await stage.click(first.x + 80, first.y + 80);
    await guest.keyboard.press('Control+d');
    const copies = async text => (await board.scene()).objects.filter(object => object.text === text);
    await expect.poll(async () => (await copies('Un')).map(({ x }) => x).sort((a, b) => a - b)).toEqual([first.x, grid.x + grid.w + 24]);
    await guest.keyboard.press('Escape');
    await stage.click(area.x + 100, area.y + 150);
    await guest.keyboard.press('Control+d');
    await expect.poll(async () => (await copies('Vide')).map(({ x }) => x).sort((a, b) => a - b)).toEqual([-500, -276]);
    expect((await copies('Libre'))[0].frameParentId ?? null).toBeNull();
    await guest.keyboard.press('Escape');
    await stage.click(loose.x + 50, loose.y + 70);
    await guest.keyboard.press('Control+d');
    await expect.poll(async () => (await copies('Libre')).length).toBe(2);
    await guest.keyboard.press('Escape');
    await stage.click(loose.x + 50, loose.y + 70);
    await guest.keyboard.press('Control+d');
    await expect.poll(async () => (await copies('Libre')).map(({ x }) => x).sort((a, b) => a - b)).toEqual([-250, -126, -2]);
  } finally { await board.close(); }
});

for (const [size, context] of Object.entries({ 'à 1440 px': undefined, 'au téléphone': phoneContext })) test(`un visiteur double à la même place, en une annulation, ${size}`, async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const note = item('sticky', 'Idée', -170, -100, 120, 120), shape = item('rect', 'Forme', -170, 60, 100, 60);
  const board = await visitorBoard(browser, { objects: [note, shape] });
  try {
    const { address } = await board.link();
    const guest = await board.open(context);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const read = async () => placed((await board.scene()).objects);
    await stage.canvas.focus();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.press('Control+d');
    await expect.poll(read).toEqual(placed([note, shape, ...moved([note, shape], 144)]));
    await guest.keyboard.press('Control+z');
    await expect.poll(read).toEqual(placed([note, shape]));
  } finally { await board.close(); }
});

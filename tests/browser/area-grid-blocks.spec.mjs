import { expect, test } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { areaBoard, gridOf, item, joinBoard, olderServer } from './area-board-support.mjs';
import { openPlan, planBoard } from './planned-board.mjs';
import { withoutGuides } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const node = (text, x, y, parent, fields = {}) => item('rect', text, x, y, 120, 50,
  { shape: 'rounded-rectangle', fill: '#dff8f5', stroke: '#17877f', strokeWidth: 1.5, mindMapParentId: parent?.id ?? null, ...fields });
/** Un sujet et deux idées : 280 × 150 depuis (x, y). */
function mindMap(x, y, fields = {}) {
  const root = node('Projet', x, y + 50, null, fields);
  return [root, node('Idée', x + 160, y, root, fields), node('Suite', x + 160, y + 100, root, fields)];
}
/** Une zone libre avec un post-it et un texte : 260 × 200 depuis (x, y). */
function freeArea(x, y, fields = {}) {
  const area = item('frame', 'Libre', x, y, 260, 200, { fill: '#fdf1dc', ...fields });
  return [area, item('sticky', 'Dedans', x + 20, y + 50, 100, 100, { frameParentId: area.id }), item('text', 'Mot', x + 150, y + 60, 80, 40, { frameParentId: area.id })];
}
const map = ['Projet', 'Idée', 'Suite'], area = ['Libre', 'Dedans', 'Mot'], blocks = [...map, ...area];
/** Trois post-it sur un rang puis un seul : la grille occupe (-600, -350), large de 412. */
const ideas = () => gridOf('Idées', -600, -350, 412, ['Un', 'Deux', 'Trois', 'Quatre'], { size: 100 });
/** Les mêmes, la grille prenant la hauteur qu’il faut pour ces objets posés sous les post-it. */
function holding(grid, others) {
  const [frame, ...notes] = grid.objects;
  const { h } = layoutGridArea(frame, notes, others.filter(({ frameParentId }) => frameParentId === frame.id));
  return [{ ...frame, h }, ...notes, ...others];
}
const view = { x: 0, y: 0, zoom: 1 };
const within = grid => ({ frameParentId: grid.area.objectId });

function hands(page, board) {
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const drag = async (from, to, { selected = false } = {}) => {
    if (!selected) await page.keyboard.press('Escape');
    await page.mouse.move(...await board.point({ x: from[0], y: from[1] }));
    await page.mouse.down();
    await page.mouse.move(...await board.point({ x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 }), { steps: 6 });
    await page.mouse.move(...await board.point({ x: to[0], y: to[1] }), { steps: 6 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.mouse.up();
  };
  /** Place et zone des objets nommés. */
  const places = (...names) => async () => {
    const objects = await read(), titles = new Map(objects.map(({ id, text }) => [id, text]));
    return Object.fromEntries(names.map(name => {
      const object = objects.find(({ text }) => text === name);
      return [name, object && [Math.round(object.x), Math.round(object.y), titles.get(object.frameParentId) ?? null]];
    }));
  };
  const click = async (x, y) => { await page.keyboard.press('Escape'); await page.mouse.click(...await board.point({ x, y })); };
  return { read, drag, places, click };
}
const shifted = (places, dx, dy) => Object.fromEntries(Object.entries(places).map(([name, [x, y, home]]) => [name, [x + dx, y + dy, home]]));

test('une carte mentale lâchée dans une grille y entre entière, sous les post-it, et la grille l’emporte', async ({ page, request, baseURL }, info) => {
  const grid = ideas();
  const board = await areaBoard(page, { objects: [...grid.objects, ...mindMap(150, -100)], gridAreas: [grid.area] }, view);
  const { drag, places } = hands(page, board);
  const here = places(...map), start = await here();
  // Lâchée par son sujet sur les post-it : elle se pose dessous, sans se déformer.
  await drag([160, -25], [-560, -250]);
  const inside = { Projet: [-570, -32, 'Idées'], Idée: [-410, -82, 'Idées'], Suite: [-410, 18, 'Idées'] };
  await expect.poll(here).toEqual(inside);
  await info.attach('carte dans la grille', { body: await page.screenshot(), contentType: 'image/png' });
  await board.undo();
  await expect.poll(here).toEqual(start);
  await board.redo();
  await expect.poll(here).toEqual(inside);

  // La grille l’emporte.
  await drag([-590, 60], [-540, 100]);
  await expect.poll(here).toEqual(shifted(inside, 50, 40));
  await board.undo();
  await expect.poll(here).toEqual(inside);

  // Une autre personne retire un post-it : la carte remonte d’un bloc.
  const other = await joinBoard(page, board.id, request, baseURL);
  expect((await other.operate({ kind: 'delete', objectId: grid.area.noteIds[3] })).type).toBe('op');
  await expect.poll(here).toEqual(shifted(inside, 0, -124));
  await other.close();

  // Une branche se glisse seule ; tirée loin, elle sort la carte entière.
  await drag([-405, -190], [-385, -170]);
  await expect.poll(async () => (await here()).Idée).toEqual([-390, -186, 'Idées']);
  await drag([-385, -170], [300, 200]);
  await expect.poll(async () => Object.values(await here()).map(([, , home]) => home)).toEqual([null, null, null]);
});

test('une zone libre lâchée dans une grille y entre avec son contenu, le suit et en ressort', async ({ page }, info) => {
  const grid = ideas();
  const board = await areaBoard(page, { objects: [...grid.objects, ...freeArea(150, -100)], gridAreas: [grid.area] }, view);
  const { drag, places } = hands(page, board);
  const here = places(...area), start = await here();
  await drag([400, 90], [-300, -100]);
  const inside = { Libre: [-550, -82, 'Idées'], Dedans: [-530, -32, 'Libre'], Mot: [-400, -22, 'Libre'] };
  await expect.poll(here).toEqual(inside);
  await info.attach('zone dans la grille', { body: await page.screenshot(), contentType: 'image/png' });
  await board.undo();
  await expect.poll(here).toEqual(start);
  await board.redo();
  await expect.poll(here).toEqual(inside);
  // Dedans, elle va où on la pose ; tirée sur les post-it, elle s’arrête sous eux.
  await drag([-300, 105], [-280, 145]);
  await expect.poll(here).toEqual(shifted(inside, 20, 40));
  await drag([-280, 145], [-280, 20]);
  await expect.poll(here).toEqual(shifted(inside, 20, 0));
  // La page tient la réponse du serveur avant le geste suivant.
  await drag([-280, 105], [420, 205]);
  await expect.poll(here).toEqual({ Libre: [170, 18, null], Dedans: [190, 68, 'Libre'], Mot: [320, 78, 'Libre'] });
});

test('un post-it passe de la grille à la zone qu’elle tient, puis revient, et chaque geste s’annule', async ({ page }) => {
  const grid = ideas();
  const board = await areaBoard(page, { objects: holding(grid, freeArea(-570, -40, within(grid))), gridAreas: [grid.area] }, view);
  const { drag, places } = hands(page, board);
  const here = places('Quatre', ...area), start = await here();
  // La dernière rangée part : la zone remonte de 124 avec tout ce qu’elle porte, post-it compris.
  await drag([-530, -156], [-370, 100]);
  const inside = { ...shifted(start, 0, -124), Quatre: [-420, -74, 'Libre'] };
  await expect.poll(here).toEqual(inside);
  await board.undo();
  await expect.poll(here).toEqual(start);
  await board.redo();
  await expect.poll(here).toEqual(inside);
  await drag([-370, -24], [-250, -290]);
  await expect.poll(async () => (await here()).Quatre[2]).toBe('Idées');
  await expect.poll(async () => (await here()).Libre).toEqual(start.Libre);
  await board.undo();
  await expect.poll(here).toEqual(inside);
});

test('la grille se double, change de largeur et de disposition, et se supprime avec ces blocs', async ({ page }) => {
  const grid = ideas();
  const board = await areaBoard(page, { gridAreas: [grid.area],
    objects: holding(grid, [...mindMap(-570, -82, within(grid)), ...freeArea(-570, 110, within(grid))]) }, view);
  const { read, places, click, drag } = hands(page, board);
  const here = places(...blocks), start = await here(), scene = await board.contents();
  const count = async () => (await read()).length;
  const total = await count();
  await click(-592, 80);
  await page.keyboard.press('Control+d');
  await expect.poll(count).toBe(total * 2);
  const objects = await read(), byId = new Map(objects.map(object => [object.id, object]));
  const homes = name => objects.filter(({ text }) => text === name).map(({ frameParentId }) => byId.get(frameParentId)?.text);
  expect([homes('Projet'), homes('Libre'), homes('Dedans')]).toEqual([['Idées', 'Idées'], ['Idées', 'Idées'], ['Libre', 'Libre']]);
  await board.undo();
  await expect.poll(() => board.contents()).toEqual(scene);

  // Plus large, les quatre post-it tiennent sur un rang : les deux blocs remontent sans se déformer.
  await click(-592, 80);
  const { w, h, x, y } = (await read()).find(({ text }) => text === 'Idées');
  await drag([x + w, y + h / 2], [x + w + 140, y + h / 2], { selected: true });
  await expect.poll(here).toEqual(shifted(start, 0, -124));
  await board.undo();
  await expect.poll(() => board.contents()).toEqual(scene);

  await click(-592, 80);
  await button(page, 'Disposition de la zone').click();
  await page.getByRole('menuitemradio', { name: 'Disposition libre', exact: true }).click();
  await expect.poll(async () => (await read()).some(object => object.gridArea)).toBe(false);
  await expect.poll(here).toEqual(start);
  await click(-592, 80);
  await button(page, 'Disposition de la zone').click();
  await page.getByRole('menuitemradio', { name: 'Disposition en grille', exact: true }).click();
  await expect.poll(async () => (await read()).some(object => object.gridArea)).toBe(true);
  const ranged = await here(), step = (a, b) => [ranged[a][0] - ranged[b][0], ranged[a][1] - ranged[b][1]];
  expect([step('Idée', 'Projet'), step('Suite', 'Projet'), step('Dedans', 'Libre'), step('Mot', 'Libre')]).toEqual([[160, -50], [160, 50], [20, 50], [150, 60]]);

  const before = await board.contents();
  await click(-592, 80);
  await page.keyboard.press('Delete');
  await button(page.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' }), 'Zone et son contenu').click();
  await expect.poll(count).toBe(0);
  await board.undo();
  await expect.poll(() => board.contents()).toEqual(before);
});

test('une étape masquée cache la carte et la zone que tient sa grille, et les emporte', async ({ page }) => {
  const grid = ideas(), step = item('frame', 'Atelier', -640, -400, 500, 780);
  const board = await areaBoard(page, { gridAreas: [grid.area],
    objects: [step, ...holding(grid, [...mindMap(-570, -82, within(grid)), ...freeArea(-570, 110, within(grid))])] }, view);
  await planBoard(page, board.id, [step]);
  const plan = await openPlan(page, board.id);
  // Le fond d’un nœud, puis celui de la zone libre.
  const seen = async () => [(await board.pixels({ x: -420, y: -57, w: 1, h: 1 })), (await board.pixels({ x: -330, y: 290, w: 1, h: 1 }))];
  const shown = await seen();
  await button(plan, 'Masquer Atelier').click();
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
  await expect.poll(async () => (await seen()).map((pixels, index) => pixels === shown[index])).toEqual([false, false]);
  await button(plan, 'Révéler Atelier').click();
  await expect.poll(seen).toEqual(shown);
  // Un membre emporte la zone d’autour : la grille suit, avec tout ce qu’elle tient.
  const { drag, places } = hands(page, board);
  const here = places(...blocks), start = await here();
  await drag([-170, 350], [-90, 300]);
  await expect.poll(async () => (await here()).Projet[0]).not.toBe(start.Projet[0]);
  const moved = await here(), [dx, dy] = [0, 1].map(axis => moved.Projet[axis] - start.Projet[axis]);
  expect(moved).toEqual(shifted(start, dx, dy));
});

test('face à un serveur d’avant, la carte et la zone restent sur le tableau', async ({ page }) => {
  await olderServer(page, 'gridAreaBlocks');
  const grid = ideas();
  const board = await areaBoard(page, { objects: [...grid.objects, ...mindMap(150, -100)], gridAreas: [grid.area] }, view);
  const { drag, places } = hands(page, board);
  const start = await places(...map)();
  await drag([160, -25], [-560, -250]);
  await expect.poll(places(...map)).toEqual(shifted(start, -720, -225));
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`un visiteur ne sort rien d’une grille, mais l’emporte avec la zone d’autour, à ${viewport.width} px`, async ({ browser }, info) => {
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const zoom = viewport.width < 840 ? 0.4 : 0.6, view = { x: 0, y: 0, zoom };
    const around = item('frame', 'Atelier', -440, -300, 860, 680);
    const grid = gridOf('Idées', -400, -230, 412, ['Un', 'Deux', 'Trois'], { size: 100 });
    const map = [...mindMap(-370, -80, within(grid)), ...freeArea(-370, 90, within(grid))];
    const board = await visitorBoard(browser, { objects: [around, ...holding(grid, map)], gridAreas: [grid.area], viewport, startView: view });
    try {
      const guest = await board.open();
      await withoutGuides(guest);
      await enterVisit(guest, (await board.link()).address, { name: 'Ana' });
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      const box = await guest.getByTestId('board-canvas').boundingBox();
      const at = (x, y) => [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom];
      const drag = async (from, to) => {
        await guest.mouse.move(...at(...from));
        await guest.mouse.down();
        await guest.mouse.move(...at(...to), { steps: 8 });
        await guest.mouse.up();
      };
      const nodes = async () => (await board.scene()).objects.filter(({ text }) => blocks.includes(text))
        .map(({ text, x, y, frameParentId }) => [text, Math.round(x), Math.round(y), frameParentId ?? null]);
      const first = await nodes();
      await info.attach('chez le visiteur', { body: await guest.screenshot(), contentType: 'image/png' });
      // Comme tout objet qu’une grille tient, ni un nœud ni la zone ne se déplacent chez un visiteur.
      await drag([-150, -60], [-100, 0]);
      await guest.keyboard.press('Escape');
      await drag([-130, 270], [200, 0]);
      await guest.keyboard.press('Escape');
      expect(await nodes()).toEqual(first);
      // La zone d’autour emporte la grille et tout ce qu’elle tient, et l’annulation rend chaque place.
      const places = async () => (await board.scene()).objects.map(({ id, x, y, frameParentId }) => [id, Math.round(x), Math.round(y), frameParentId ?? null]).sort();
      const start = await places();
      await drag([200, 200], [230, 160]);
      await expect.poll(async () => (await board.scene()).objects.find(({ text }) => text === 'Atelier').x).not.toBe(-440);
      const after = await places();
      const [dx, dy] = [after[0][1] - start[0][1], after[0][2] - start[0][2]];
      expect(after).toEqual(start.map(([id, x, y, parent]) => [id, x + dx, y + dy, parent]));
      await expect(guest.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
      await guest.keyboard.press('Control+z');
      await expect.poll(places).toEqual(start);
    } finally { await board.close(); }
  });
}

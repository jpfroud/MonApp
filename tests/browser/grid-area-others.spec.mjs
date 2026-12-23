import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item, joinBoard } from './area-board-support.mjs';
import { redoReady, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const shape = (text, x, y, w = 140, h = 60, fields = {}) => item('rect', text, x, y, w, h, { fill: '#dbeafe', ...fields });

/** Souris en coordonnées du tableau, dont l’origine est au centre de la vue. */
async function pointer(page) {
  const box = await canvas(page).boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return {
    click: async (x, y) => { await page.keyboard.press('Escape'); await page.mouse.click(...at(x, y)); await settled(); },
    drag: async (from, to) => {
      await page.keyboard.press('Escape');
      await page.mouse.move(...at(...from));
      await page.mouse.down();
      await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 6 });
      await page.mouse.move(...at(...to), { steps: 6 });
      await settled();
      await page.mouse.up();
    },
  };
}
const undo = async page => { await undoReady(page); await page.keyboard.press('Control+z'); };
const redo = async page => { await redoReady(page); await page.keyboard.press('Control+y'); };
/** Place et zone des objets nommés. */
const places = async (board, ...names) => {
  const rows = await board.contents();
  return Object.fromEntries(names.map(name => [name, rows.find(([text]) => text === name)?.slice(1, 4)]));
};

test('une zone mêlée devient une grille : ses formes passent sous les post-it, et l’annulation les rend', async ({ page }) => {
  const area = item('frame', 'Atelier', -300, -250, 500, 420);
  const inside = { frameParentId: area.id };
  const objects = [area, item('sticky', 'Un', -100, -200, 100, 100, inside), item('sticky', 'Deux', -280, -180, 100, 100, inside),
    shape('Consigne', -280, 60, 140, 60, inside)];
  const board = await areaBoard(page, { objects });
  const before = await board.contents();
  const mouse = await pointer(page);
  await mouse.click(120, 130);
  await page.getByRole('button', { name: 'Disposition de la zone', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Disposition en grille', exact: true }).click();
  await expect(page.getByText('La grille range les post-it. Les autres objets de la zone sont dessous.')).toBeVisible();
  const ranged = { Deux: [-280, -230, 'Atelier'], Un: [-156, -230, 'Atelier'], Consigne: [-280, -106, 'Atelier'] };
  await expect.poll(() => places(board, 'Deux', 'Un', 'Consigne')).toEqual(ranged);
  await page.screenshot({ path: test.info().outputPath('zone-melee.png') });
  await undo(page);
  await expect.poll(() => board.contents()).toEqual(before);
  await redo(page);
  await expect.poll(() => places(board, 'Deux', 'Un', 'Consigne')).toEqual(ranged);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(await places(board, 'Consigne')).toEqual({ Consigne: ranged.Consigne });
});

test('une forme lâchée dans une grille y entre, s’y déplace, en sort, et la grille suit', async ({ page }) => {
  const grid = gridOf('Idées', -500, -300, 420, ['Un', 'Deux', 'Trois'], { size: 100 });
  const board = await areaBoard(page, { objects: [...grid.objects, shape('Note de cadrage', 150, -200), shape('Bandeau', 100, 100, 500, 60)], gridAreas: [grid.area] });
  const mouse = await pointer(page);
  const height = async () => Math.round((await board.archive()).objects.find(({ type }) => type === 'frame').h);
  const here = name => async () => (await places(board, name))[name];
  await expect.poll(height).toBe(140);

  // Lâchée sur les post-it : elle se pose dessous, et la zone s’agrandit.
  await mouse.drag([220, -170], [-380, -230]);
  await expect.poll(here('Note de cadrage')).toEqual([-450, -156, 'Idées']);
  await expect.poll(height).toBe(224);
  // Dedans, elle va où on la pose.
  await mouse.drag([-380, -126], [-280, -100]);
  await expect.poll(here('Note de cadrage')).toEqual([-350, -130, 'Idées']);
  await expect.poll(height).toBe(250);
  await page.screenshot({ path: test.info().outputPath('forme-dans-la-grille.png') });
  // La zone l’emporte.
  await mouse.drag([-480, -60], [-430, -20]);
  await expect.poll(here('Note de cadrage')).toEqual([-300, -90, 'Idées']);
  // La page tient la réponse du serveur : le geste suivant porte sur ce qu’elle montre.
  await undoReady(page);
  // Dehors, elle redevient libre et la zone se referme.
  await mouse.drag([-230, -60], [220, 250]);
  await expect.poll(here('Note de cadrage')).toEqual([150, 220, null]);
  await expect.poll(height).toBe(140);

  for (const expected of [[-300, -90, 'Idées'], [-350, -130, 'Idées'], [-450, -156, 'Idées'], [150, -200, null]]) {
    await undo(page);
    await expect.poll(here('Note de cadrage')).toEqual(expected);
  }
  await redo(page);
  await expect.poll(here('Note de cadrage')).toEqual([-450, -156, 'Idées']);

  // Plus large que la grille : elle reste sur le tableau, et la raison est dite.
  await mouse.drag([350, 130], [-290, -240]);
  await expect(page.getByText('Cet objet est plus large que la zone en grille', { exact: false })).toBeVisible();
  await expect.poll(here('Bandeau')).toEqual([-540, -270, null]);
});

test('à deux : une rangée de post-it disparaît pendant que l’autre personne travaille dessous', async ({ page, request, baseURL }) => {
  const grid = gridOf('Idées', -500, -300, 300, ['Un', 'Deux', 'Trois'], { size: 100 });
  const board = await areaBoard(page, { objects: [...grid.objects, shape('Synthèse', 150, -200)], gridAreas: [grid.area] });
  const mouse = await pointer(page);
  const here = async () => (await places(board, 'Synthèse')).Synthèse;
  await mouse.drag([220, -170], [-390, -50]);
  await expect.poll(here).toEqual([-460, -32, 'Idées']);
  const other = await joinBoard(page, board.id, request, baseURL);
  const answer = await other.operate({ kind: 'delete', objectId: grid.area.noteIds[2] });
  expect(answer.type).toBe('op');
  await expect.poll(here).toEqual([-460, -156, 'Idées']);
  // La page a suivi : la forme se choisit à sa nouvelle place, et la suppression la retire bien.
  await mouse.drag([-390, -126], [-370, -106]);
  await expect.poll(here).toEqual([-440, -136, 'Idées']);
  await undo(page);
  await expect.poll(here).toEqual([-460, -156, 'Idées']);
  await undo(page);
  await expect.poll(here).toEqual([150, -200, null]);
  other.close();
});

test('une grille mêlée se double, se copie et se supprime avec son contenu', async ({ page }) => {
  const grid = gridOf('Idées', -500, -300, 300, ['Un', 'Deux'], { size: 100 });
  const [frame, ...notes] = grid.objects;
  const board = await areaBoard(page, { gridAreas: [grid.area],
    objects: [{ ...frame, h: 320 }, ...notes, shape('Synthèse', -480, -60, 140, 60, { frameParentId: frame.id })] });
  const mouse = await pointer(page);
  const count = async () => { const rows = await board.contents(); return ['Idées', 'Un', 'Deux', 'Synthèse'].map(name => rows.filter(([text]) => text === name).length); };
  const held = async () => (await board.archive()).objects.filter(({ text }) => text === 'Synthèse').map(({ frameParentId }) => Boolean(frameParentId));
  await mouse.click(-220, -100);
  await page.keyboard.press('Control+d');
  await expect.poll(count).toEqual([2, 2, 2, 2]);
  expect(await held()).toEqual([true, true]);
  await undo(page);
  await expect.poll(count).toEqual([1, 1, 1, 1]);
  // Le serveur a retiré le double avant que la page l’apprenne : y cliquer trop tôt choisirait ce double, sur le point de partir.
  await redoReady(page);
  // Un post-it et la forme choisis ensemble partent, puis reviennent à leur place.
  const before = await board.contents();
  await mouse.click(-430, -230);
  await page.keyboard.down('Shift');
  const box = await canvas(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 410, box.y + box.height / 2 - 30);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Delete');
  await expect.poll(count).toEqual([1, 0, 1, 0]);
  await undo(page);
  await expect.poll(() => board.contents()).toEqual(before);
});

test('« Mettre au premier plan » dit pourquoi une zone entourée reste devant', async ({ page }) => {
  const objects = [item('frame', 'Repère', -200, -100, 200, 120, { locked: true }), item('frame', 'Atelier', -300, -200, 500, 400)];
  const board = await areaBoard(page, { objects });
  const mouse = await pointer(page);
  await mouse.click(150, 150);
  await page.keyboard.press('Control+BracketRight');
  await expect(page.getByText('Les zones entourées et les zones en grille restent devant : cette zone les cacherait.')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('premier-plan.png') });
  expect((await board.contents()).length).toBe(2);
});

test('une grille mêlée suit la zone où elle est posée, puis revient, à une échelle quelconque', async ({ page }) => {
  const grid = gridOf('Idées', -400.3, -250.7, 300, ['Un', 'Deux'], { size: 100 });
  const [frame, ...notes] = grid.objects;
  const board = await areaBoard(page, { gridAreas: [grid.area], objects: [item('frame', 'Atelier', -500, -350, 520, 600), { ...frame, h: 320 }, ...notes,
    shape('Synthèse', -380, 0, 140, 49.3, { frameParentId: frame.id })] }, { x: 0, y: 0, zoom: .7 });
  const exact = async () => new Map((await board.archive()).objects.map(({ id, x, y }) => [id, [x, y]]));
  const before = await exact();
  const [from, to] = [await board.point({ x: -50, y: 200 }), await board.point({ x: 87.31, y: 153.87 })];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
  const place = async () => (await exact()).get(frame.id)[0];
  await expect.poll(place).not.toBe(before.get(frame.id)[0]);
  const after = await exact();
  const steps = [...before].map(([id, [x, y]]) => [after.get(id)[0] - x, after.get(id)[1] - y]);
  for (const [x, y] of steps) {
    expect(x).toBeCloseTo(steps[0][0], 5);
    expect(y).toBeCloseTo(steps[0][1], 5);
  }
  await undo(page);
  await expect.poll(async () => Math.round(await place())).toBe(-400);
  for (const [id, [x, y]] of await exact()) {
    expect(x).toBeCloseTo(before.get(id)[0], 5);
    expect(y).toBeCloseTo(before.get(id)[1], 5);
  }
  await redo(page);
  await expect.poll(place).toBeCloseTo(after.get(frame.id)[0], 5);
});

test('« Disposition libre » annulée rend la grille avec ses écarts', async ({ page }) => {
  const grid = gridOf('Idées', -500, -300, 300, ['Un', 'Deux'], { size: 100 });
  const [frame, ...notes] = grid.objects;
  const board = await areaBoard(page, { gridAreas: [grid.area], objects: [{ ...frame, h: 400 }, ...notes, shape('Synthèse', -400, 20, 140, 60, { frameParentId: frame.id })] });
  const mouse = await pointer(page);
  const before = await board.contents();
  await mouse.click(-480, -60);
  await page.getByRole('button', { name: 'Disposition de la zone', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Disposition libre', exact: true }).click();
  await expect.poll(async () => (await board.archive()).gridAreas?.length ?? 0).toBe(0);
  await undo(page);
  await expect.poll(() => board.contents()).toEqual(before);
});

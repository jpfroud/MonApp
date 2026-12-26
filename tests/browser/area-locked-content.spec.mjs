import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { contextCommand, redoReady, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('une zone agrandie prend les objets verrouillés qu’elle recouvre, et les emporte', async ({ page }) => {
  const zone = item('frame', 'Atelier', -400, -250, 300, 300);
  const fixed = item('sticky', 'Règles', 0, -200, 120, 120, { locked: true });
  const inside = item('sticky', 'Consigne', -380, -200, 120, 120, { frameParentId: zone.id, locked: true });
  const board = await areaBoard(page, { objects: [zone, fixed, inside] });
  const box = await canvas(page).boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const drag = async (from, to) => {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 5 });
    await page.mouse.move(...at(...to), { steps: 5 });
    await page.mouse.up();
  };
  const state = async () => Object.fromEntries((await board.contents()).map(([name, ...rest]) => [name, rest]));
  const start = await state();

  await page.mouse.click(...at(-160, 0));
  // Poignée de droite, puis la zone couvre le post-it verrouillé.
  await drag([-95, -100], [205, -100]);
  await expect.poll(async () => (await state()).Règles).toEqual([0, -200, 'Atelier']);
  await page.keyboard.press('Escape');
  await drag([-160, 0], [-110, 60]);
  const carried = { Atelier: [-350, -190, null], Règles: [50, -140, 'Atelier'], Consigne: [-330, -140, 'Atelier'] };
  await expect.poll(state).toEqual(carried);
  expect((await board.archive()).objects.filter(({ locked }) => locked)).toHaveLength(2);
  await page.screenshot({ path: test.info().outputPath('verrouilles.png') });

  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(state).toEqual({ ...start, Règles: [0, -200, 'Atelier'] });
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(state).toEqual(start);
  for (const step of [1, 2]) {
    await redoReady(page);
    await page.keyboard.press('Control+y');
    if (step === 1) await expect.poll(async () => (await state()).Règles).toEqual([0, -200, 'Atelier']);
  }
  await expect.poll(state).toEqual(carried);
  // Seul, le post-it verrouillé ne bouge pas.
  await page.keyboard.press('Escape');
  await drag([110, -80], [300, 100]);
  expect(await state()).toEqual(carried);
});

test('une zone s’agrandit par-dessus un post-it que l’animation retient, et le laisse dehors', async ({ page }) => {
  const zone = item('frame', 'Atelier', -400, -250, 300, 300);
  const held = item('sticky', 'Règles', 0, -200, 120, 120);
  const fixed = item('sticky', 'Consigne', 0, -60, 100, 100, { locked: true });
  const board = await areaBoard(page, { objects: [zone, held, fixed] }, { x: 0, y: 0, zoom: 1 });
  await page.mouse.click(...await board.point({ x: 60, y: -110 }), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, 'Seuls les animateurs peuvent déverrouiller')).press('Enter');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === held.id).locked).toBe(true);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: -160, y: 0 }));
  await page.mouse.move(...await board.point({ x: -95, y: -100 }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 100, y: -100 }), { steps: 5 });
  await page.mouse.move(...await board.point({ x: 205, y: -100 }), { steps: 5 });
  await page.mouse.up();
  const frame = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === zone.id).w;
  await expect.poll(frame).toBe(600);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(frame).toBe(300);
});

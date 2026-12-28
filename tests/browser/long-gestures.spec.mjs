import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
const view = { x: 0, y: 0, zoom: 1 };
const undo = page => page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });

test('une flèche tenue ne prend qu’une étape de l’historique', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('rect', 'Forme', -80, -50, 160, 100)] }, view);
  const x = async () => (await board.archive()).objects[0].x;
  await page.mouse.click(...await board.point({ x: 60, y: 30 }));
  for (let step = 0; step < 60; step += 1) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expect.poll(x).toBe(-20);
  await page.keyboard.press('ArrowRight');
  await expect.poll(x).toBe(-19);
  await undoReady(page);
  await undo(page).click();
  await expect.poll(x).toBe(-20);
  await undoReady(page);
  await undo(page).click();
  await expect.poll(x).toBe(-80);
  await expect(undo(page)).toBeDisabled();
});

test('un trait de plus de 1 800 points continue, et s’annule d’un coup', async ({ page }) => {
  const board = await areaBoard(page, { objects: [] }, view);
  const strokes = async () => (await board.archive()).objects;
  await page.getByRole('button', { name: 'Dessiner (D)', exact: true }).click();
  const [left, top] = await board.point({ x: -300, y: -200 });
  // Chaque moteur numérote la souris à sa façon.
  await canvas(page).evaluate(surface => { surface.addEventListener('pointerdown', event => { surface.dataset.pointer = event.pointerId; }, true); });
  await page.mouse.move(left, top);
  await page.mouse.down();
  // Quatre allers et retours : 2 400 points, envoyés d’un coup comme par un stylet rapide.
  await canvas(page).evaluate((surface, [left, top]) => {
    for (let index = 1; index <= 2400; index += 1) {
      const across = index % 600, back = Math.floor(index / 600) % 2;
      surface.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: Number(surface.dataset.pointer), pointerType: 'mouse', buttons: 1, isPrimary: true,
        clientX: left + (back ? 600 - across : across), clientY: top + Math.floor(index / 600) * 30 }));
    }
  }, [left, top]);
  await page.mouse.move(left + 20, top + 200);
  await page.mouse.up();
  await expect.poll(async () => (await strokes()).length).toBe(2);
  const [first, second] = await strokes();
  expect(first.points.length + second.points.length).toBeGreaterThan(2350);
  expect(first.groupId).toBeTruthy();
  expect(second.groupId).toBe(first.groupId);
  const last = first.points.at(-1), next = second.points[0];
  expect([first.x + last.x, first.y + last.y]).toEqual([second.x + next.x, second.y + next.y]);
  await undoReady(page);
  await undo(page).click();
  await expect.poll(async () => (await strokes()).length).toBe(0);
});

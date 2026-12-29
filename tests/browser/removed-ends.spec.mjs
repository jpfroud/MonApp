// Un objet relié part avec sa zone, son tableau ou un texte mis en forme : la flèche reste où on la voyait, et l’annulation la rend.
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { redoReady, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

const source = item('rect', 'Départ', -500, -100, 100, 80);
/** La flèche garde les points d’avant le déplacement de son objet, 200 unités plus haut. */
const arrow = target => item('arrow', '', -400, -60, 500, 200, { fromId: source.id, toId: target.id, lineRoute: 'elbow', lineAnchors: 'outline',
  points: [{ x: 0, y: 0 }, { x: 500, y: 200 }] });
const zone = item('frame', 'Atelier', 60, -250, 400, 300), inside = item('rect', 'Relié', 100, -200, 100, 80, { frameParentId: zone.id });

const rich = item('sticky', 'Relié', 100, -200, 100, 80);
const bold = { version: 1, label: { basis: 'Relié', runs: [{ start: 0, end: 5, bold: true }] } };

for (const [name, board, click, answer] of [
  ['une zone et son contenu', { objects: [zone, inside, source, arrow(inside)] }, [380, 10], /Supprimer la zone et son contenu|La zone et son contenu|Zone et son contenu|Zone et contenu/u],
  ['une zone seule, elle-même reliée', { objects: [zone, inside, source, arrow(zone)] }, [380, 10], /Zone seule/u],
  ['un texte mis en forme', { objects: [rich, source, arrow(rich)], textFormats: [{ objectId: rich.id, format: bold }] }, [150, -160]],
]) test(`${name} : le bout de la flèche ne saute pas`, async ({ page }) => {
  const { archive } = await areaBoard(page, board);
  const line = async () => (await archive()).objects.find(({ type }) => type === 'arrow');
  const target = board.objects.find(({ id }) => id === board.objects.find(({ type }) => type === 'arrow').toId);
  const before = await line();
  const box = await canvas(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2 + click[0], box.y + box.height / 2 + click[1]);
  await page.keyboard.press('Delete');
  if (answer) await page.getByRole('button', { name: answer }).click();
  await expect.poll(async () => (await archive()).objects.some(({ id }) => id === target.id)).toBe(false);
  const { x, y, points: [start, end] } = await line();
  expect(x + end.x).toBeGreaterThanOrEqual(target.x - 1);
  expect(x + end.x).toBeLessThanOrEqual(target.x + target.w + 1);
  expect(y + end.y).toBeGreaterThanOrEqual(target.y - 1);
  expect(y + end.y).toBeLessThanOrEqual(target.y + target.h + 1);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => { const { x, y, w, h, points, toId } = await line(); return { x, y, w, h, points, toId }; })
    .toEqual((({ x, y, w, h, points, toId }) => ({ x, y, w, h, points, toId }))(before));
  await redoReady(page);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await archive()).objects.some(({ id }) => id === target.id)).toBe(false);
  expect((({ x, y, points }) => ({ x, y, points }))(await line())).toEqual({ x, y, points: [start, end] });
});

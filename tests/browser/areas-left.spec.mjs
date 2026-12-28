import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item } from './area-board-support.mjs';
import { undoReady, withoutGuides } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

const view = { x: 0, y: 0, zoom: 1 };
const undo = page => page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
const note = (text, x, y, fields = {}) => item('sticky', text, x, y, 120, 120, fields);
const parents = async board => Object.fromEntries((await board.archive()).objects.map(({ id, text, type, frameParentId }) => [text || type || id, frameParentId ?? null]));

/** Presse-papiers de page : chaque moteur a ses propres autorisations. */
async function clipboard(page) {
  await page.addInitScript(() => {
    let kept = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async items => { kept = items; }, writeText: async () => {} } });
    window.keptTypes = () => kept.flatMap(entry => [...entry.types]);
  });
  return () => page.evaluate(() => window.keptTypes());
}
const cut = page => canvas(page).evaluate(surface => {
  const event = new ClipboardEvent('cut', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: new DataTransfer() });
  surface.dispatchEvent(event);
});

test('Ctrl+X emporte une zone qui contient une grille, et Annuler rend tout', async ({ page }) => {
  const kept = await clipboard(page);
  const outer = item('frame', 'Planificateur', -300, -250, 560, 480);
  const { area, objects } = gridOf('Colonne', -260, -190, 300, ['Un', 'Deux']);
  const board = await areaBoard(page, { objects: [outer, ...objects, note('Dehors', 320, -100)], gridAreas: [area] }, view);
  await page.mouse.click(...await board.point({ x: 200, y: 200 }));
  await cut(page);
  await expect.poll(async () => (await board.archive()).objects.map(({ text }) => text)).toEqual(['Dehors']);
  expect(await kept()).toContain('text/plain');
  await undoReady(page);
  await undo(page).click();
  await expect.poll(async () => (await board.archive()).objects.length).toBe(5);
  expect((await board.archive()).gridAreas[0].noteIds).toEqual(area.noteIds);
});

test('un objet aligné hors de sa zone la quitte, et y revient si on annule', async ({ page }) => {
  const zone = item('frame', 'Zone', -300, -200, 260, 300);
  const board = await areaBoard(page, { objects: [zone, note('Dedans', -230, -60, { frameParentId: zone.id }), note('Dehors', 200, -60)] }, view);
  await page.mouse.click(...await board.point({ x: 260, y: 0 }));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await board.point({ x: -170, y: 0 }));
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Aligner la sélection', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aligner à droite', exact: true }).click();
  await expect.poll(() => parents(board)).toMatchObject({ Dedans: null });
  await undoReady(page);
  await undo(page).click();
  await expect.poll(() => parents(board)).toMatchObject({ Dedans: zone.id });
});

test('un texte rangé dans une zone s’agrandit par son coin', async ({ page }) => {
  const zone = item('frame', 'Zone', -300, -200, 600, 400);
  const text = item('text', 'Titre à agrandir', -200, -60, 180, 34, { frameParentId: zone.id, fontSize: 20 });
  const board = await areaBoard(page, { objects: [zone, text] }, view);
  const size = async () => (await board.archive()).objects.find(({ id }) => id === text.id).fontSize;
  await page.mouse.click(...await board.point({ x: -160, y: -43 }));
  await page.mouse.move(...await board.point({ x: -20 + 5, y: -26 + 5 }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 100, y: 10 }), { steps: 8 });
  await page.mouse.up();
  await expect.poll(size).toBeGreaterThan(25);
  expect(await parents(board)).toMatchObject({ 'Titre à agrandir': zone.id });
  await undoReady(page);
  await undo(page).click();
  await expect.poll(size).toBe(20);
});

test('Ctrl+C copie une sélection dont un objet est verrouillé', async ({ page }) => {
  const board = await areaBoard(page, { objects: [note('Fixe', -200, -60, { locked: true }), note('Libre', 60, -60)] }, view);
  await page.mouse.click(...await board.point({ x: 120, y: 0 }));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await board.point({ x: -140, y: 0 }));
  await page.keyboard.up('Shift');
  const text = await canvas(page).evaluate(surface => {
    const data = new DataTransfer(), event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
    return data.getData('text/plain');
  });
  expect(text).toContain('Fixe');
  expect(text).toContain('Libre');
});

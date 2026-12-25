import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item, olderServer } from './area-board-support.mjs';
import { gridBoard, names } from './grid-note-support.mjs';
import { chooseContextCommand, openAtStartView } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const bold = basis => ({ version: 1, label: { basis, runs: [{ start: 0, end: basis.length, bold: true }] } });
const orderOf = async (board, name = 'Idées') => (await board.contents()).find(([text, , , , order]) => text === name && order)?.[4];

/** Ce que Ctrl+C a mis dans le presse-papiers, que « Coller ici » lira sans demander de permission. */
async function copyForMenu(page) {
  const text = await canvas(page).evaluate(surface => {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    surface.dispatchEvent(event);
    return clipboardData.getData('application/x-canevif-selection');
  });
  expect(text).not.toBe('');
  await page.evaluate(text => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => text } }), text);
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const area = { x: -400, y: -250, w: 600, size: 160 };
  const view = { x: 0, y: 0, zoom: 1 };

  test('dupliquer un post-it de grille le range juste après l’original, au clavier comme au menu', async ({ page }) => {
    const { id, expectOrder, openMenu, select, undo, redo } = await gridBoard(page, area);
    await openAtStartView(page, id);

    await select('Deux');
    await page.keyboard.press('Control+d');
    const once = ['Un', 'Deux', 'Deux', ...names.slice(2)];
    await expectOrder(...once);
    await undo();
    await expectOrder(...names);
    await redo();
    await expectOrder(...once);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expectOrder(...once);

    await chooseContextCommand(await openMenu('Sept'), 'Dupliquer');
    await expectOrder(...once, 'Sept');
    await undo();
    await expectOrder(...once);

    // Plusieurs à la fois : un bloc après le dernier, en une seule étape d’annulation.
    await select('Cinq', 'Un');
    await page.keyboard.press('Control+d');
    await expectOrder('Un', 'Deux', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Un', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...once);
  });

  test('coller range la copie après le post-it choisi, à la fin de la grille choisie, ou sous le pointeur', async ({ page }) => {
    const { id, expectOrder, point, select, undo } = await gridBoard(page, area);
    await openAtStartView(page, id);

    await select('Six');
    await page.keyboard.press('ControlOrMeta+c');
    await select('Deux');
    await page.keyboard.press('ControlOrMeta+v');
    await expectOrder('Un', 'Deux', 'Six', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);

    // La grille choisie par son bord, sans post-it.
    const [x, y] = await point('Un');
    await page.keyboard.press('Escape');
    await page.mouse.click(x - 90, y);
    await page.keyboard.press('ControlOrMeta+v');
    await expectOrder(...names, 'Six');
    await undo();
    await expectOrder(...names);

    await select('Six');
    await copyForMenu(page);
    await page.keyboard.press('Escape');
    // Entre « Quatre » et « Cinq ».
    const [left, top] = await point('Quatre');
    await page.mouse.click(left + 92, top, { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: /^Actions/ }).first(), 'Coller ici');
    await expectOrder('Un', 'Deux', 'Trois', 'Quatre', 'Six', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);
  });

  test('un post-it mis en forme et un post-it libre entrent dans la grille, un texte reste sur le tableau', async ({ page }) => {
    const grid = gridOf('Idées', -400, -250, 408, ['Un', 'Deux', 'Trois']);
    const free = item('sticky', 'Libre', 200, -250, 160, 160);
    const text = item('text', 'Note', 200, 0, 200, 40);
    const board = await areaBoard(page, { objects: [...grid.objects, free, text], gridAreas: [grid.area],
      textFormats: [{ objectId: grid.area.noteIds[0], format: bold('Un') }] }, view);
    const rows = await board.contents();
    const inner = name => { const [, x, y] = rows.find(([text]) => text === name); return { x: x + 80, y: y + 120 }; };

    await board.select(inner('Un'));
    await page.keyboard.press('Control+d');
    await expect.poll(() => orderOf(board)).toEqual(['Un', 'Un', 'Deux', 'Trois']);
    expect((await board.archive()).textFormats.map(({ format }) => format.label.runs)).toEqual([bold('Un').label.runs, bold('Un').label.runs]);
    await board.undo();
    await board.expectContents(rows);
    await board.redo();
    await expect.poll(() => orderOf(board)).toEqual(['Un', 'Un', 'Deux', 'Trois']);
    expect((await board.archive()).textFormats).toHaveLength(2);
    await board.undo();
    await board.expectContents(rows);

    await board.select(inner('Libre'));
    await page.keyboard.press('ControlOrMeta+c');
    await board.select(inner('Deux'));
    await page.keyboard.press('ControlOrMeta+v');
    await expect.poll(() => orderOf(board)).toEqual(['Un', 'Deux', 'Libre', 'Trois']);
    await board.undo();
    await board.expectContents(rows);

    await board.select({ x: 260, y: 20 });
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await board.contents()).filter(([name]) => name === 'Note').map(([, , , parent]) => parent)).toEqual([null, null]);
    expect(await orderOf(board)).toEqual(['Un', 'Deux', 'Trois']);
  });

  test('un serveur ancien pose encore la copie à côté de l’original, hors de la grille', async ({ page }) => {
    await olderServer(page, 'gridNoteEdits');
    const grid = gridOf('Idées', -400, -250, 408, ['Un', 'Deux', 'Trois']);
    const board = await areaBoard(page, { objects: grid.objects, gridAreas: [grid.area] }, view);
    const rows = await board.contents();
    const [, x, y] = rows.find(([name]) => name === 'Trois');
    await board.select({ x: x + 80, y: y + 120 });
    await page.keyboard.press('Control+d');
    await board.expectContents([...rows, ['Trois', -400 + 408 + 24, y, null]]);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('un post-it de grille se duplique depuis son menu, et une annulation resserre la grille', async ({ page }) => {
    const { id, expectOrder, openMenu, undo } = await gridBoard(page, { x: -170, y: -200, w: 340, size: 80 });
    await openAtStartView(page, id);
    await chooseContextCommand(await openMenu('Trois'), 'Dupliquer');
    await expectOrder('Un', 'Deux', 'Trois', 'Trois', ...names.slice(3));
    await undo();
    await expectOrder(...names);
  });
});

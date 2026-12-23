import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item } from './area-board-support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const field = page => page.getByTestId('canvas-text-editor');

async function titledBoard(page, width) {
  const zone = item('frame', 'Nouveau\n', -width / 2, -220, width, 180);
  const grid = gridOf('Idées', -width / 2, 40, width, ['Un'], { size: 100 });
  const board = await areaBoard(page, { objects: [zone, ...grid.objects], gridAreas: [grid.area] }, { x: 0, y: 0, zoom: 1 });
  return { ...board,
    zone: { x: width / 2 - 20, y: -60 }, grid: { x: width / 2 - 20, y: 160 },
    titles: () => board.archive().then(({ objects }) => objects.filter(({ type }) => type === 'frame').map(({ text }) => text).sort()) };
}

for (const { name, viewport, width } of [
  { name: 'sur un écran large', viewport: { width: 1440, height: 900 }, width: 480 },
  { name: 'sur un écran étroit', viewport: { width: 390, height: 844 }, width: 300 },
]) {
  test.describe(name, () => {
    test.use({ viewport });

    test('Entrée termine le titre d’une zone, libre ou en grille, et une annulation le rend', async ({ page }) => {
      const board = await titledBoard(page, width);
      await board.select(board.zone);
      await page.keyboard.press('Enter');
      // La ligne vide enregistrée avant cette version ne vide plus le champ.
      await expect(field(page)).toHaveValue('Nouveau');
      await page.keyboard.press('Enter');
      await expect(field(page)).toHaveCount(0);
      expect(await board.titles(), 'Sans changement, rien n’est écrit.').toEqual(['Idées', 'Nouveau\n']);

      await page.keyboard.press('Enter');
      await field(page).fill('Atelier');
      await page.keyboard.press('Enter');
      await expect(field(page)).toHaveCount(0);
      await expect(canvas(page)).toBeFocused();
      await expect.poll(board.titles).toEqual(['Atelier', 'Idées']);

      await page.keyboard.press('Enter');
      await field(page).fill('Atelier du matin');
      await page.keyboard.press('Shift+Enter');
      await expect(field(page)).toHaveCount(0);
      await expect.poll(board.titles).toEqual(['Atelier du matin', 'Idées']);
      await board.undo();
      await expect.poll(board.titles).toEqual(['Atelier', 'Idées']);
      // Sur un écran étroit, la barre du haut garde « Annuler » seul.
      if (viewport.width > 390) {
        await board.redo();
        await expect.poll(board.titles).toEqual(['Atelier du matin', 'Idées']);
      }

      await board.select(board.grid);
      await page.keyboard.press('Enter');
      await field(page).fill('Idées gardées');
      await page.keyboard.press('Enter');
      await expect(field(page)).toHaveCount(0);
      await expect.poll(board.titles).toEqual([viewport.width > 390 ? 'Atelier du matin' : 'Atelier', 'Idées gardées']);
    });

    test('Échap, un clic à côté et un texte collé sur deux lignes gardent un titre d’une ligne', async ({ page }) => {
      const board = await titledBoard(page, width);
      await board.select(board.zone);
      await page.keyboard.press('Enter');
      await field(page).fill('Premier\nSecond\n');
      await expect(field(page)).toHaveValue('Premier Second');
      await page.keyboard.press('Escape');
      await expect.poll(board.titles).toEqual(['Idées', 'Premier Second']);

      await page.keyboard.press('Enter');
      await field(page).fill('Dehors');
      await page.mouse.click(...await board.point({ x: 0, y: 330 }));
      await expect(field(page)).toHaveCount(0);
      await expect.poll(board.titles).toEqual(['Dehors', 'Idées']);
    });

    test('des lignes collées au milieu d’un titre laissent le curseur derrière elles', async ({ page }) => {
      const board = await titledBoard(page, width);
      await board.select(board.zone);
      await page.keyboard.press('Enter');
      await field(page).fill('Phase Découvrir');
      await field(page).evaluate(node => node.setSelectionRange(6, 6));
      await page.keyboard.insertText('un\net ');
      await expect(field(page)).toHaveValue('Phase un et Découvrir');
      await page.keyboard.type('deux ');
      await page.keyboard.press('Enter');
      await expect.poll(board.titles).toEqual(['Idées', 'Phase un et deux Découvrir']);
    });
  });
}

test.describe('le dessin', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('un titre enregistré sur plusieurs lignes se dessine comme sur une seule', async ({ page }) => {
    // Un multiple du pas des points du fond, qui passent ainsi au même endroit derrière chaque titre.
    const zones = ['Phase 1\n\nDécouvrir\n', '\nPhase 1 Découvrir', 'Phase 1 Découvrir', 'Phase 2 Découvrir'].map((text, index) => item('frame', text, index * 240 - 480, -96, 180, 120));
    const board = await areaBoard(page, { objects: zones }, { x: 0, y: 0, zoom: 1 });
    await expect.poll(async () => {
      const [lines, blank, single, other] = await Promise.all(zones.map(({ x, y }) => board.pixels({ x, y: y - 36, w: 180, h: 32 })));
      return [lines === single, blank === single, other === single];
    }).toEqual([true, true, false]);
  });
});

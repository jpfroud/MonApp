import { expect, test } from '@playwright/test';
import { frameBox, newFrameStyle } from '../../server/frame-appearance.mjs';
import { areaBoard, frameNamed, gridOf, item } from './area-board-support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const view = { x: 0, y: 0, zoom: 1 };
const field = page => page.getByTestId('canvas-text-editor');
const button = (where, name) => where.getByRole('button', { name, exact: true });

/** Écart entre le coin du titre ouvert et celui de la zone, à l’échelle du tableau. */
async function titleOffset(page, board, corner) {
  const title = await field(page).boundingBox();
  const [x, y] = await board.point(corner);
  return { right: title.x - x, down: title.y - y, bottom: title.y + title.height - y };
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('une zone neuve est blanche avec son titre à l’intérieur, une zone d’avant garde le sien au-dessus', async ({ page }) => {
    const old = item('frame', 'Avant', -620, -200, 300, 220);
    const board = await areaBoard(page, { objects: [old] }, view);
    await page.keyboard.press('f');
    await page.mouse.move(...await board.point({ x: -200, y: -200 }));
    await page.mouse.down();
    await page.mouse.move(...await board.point({ x: 300, y: 140 }), { steps: 6 });
    await page.mouse.up();
    await expect(field(page)).toBeFocused();
    const inside = await titleOffset(page, board, { x: -200, y: -200 });
    expect(Math.abs(inside.right - 20)).toBeLessThan(4);
    expect(Math.abs(inside.down - 16)).toBeLessThan(4);
    await page.keyboard.type('Après');
    await page.keyboard.press('Enter');
    await expect.poll(() => frameNamed(board, 'Après')).toMatchObject({ x: -200, y: -200, w: 500, h: 340, ...newFrameStyle });
    await page.keyboard.press('Escape');
    // Un blanc plein : rien de la trame du tableau ne se voit à travers.
    await expect.poll(async () => new Set((await board.pixels({ x: 0, y: 0, w: 60, h: 60 })).split(',')).size).toBe(1);

    // Un double-clic sur chaque titre l’ouvre là où il se lit.
    await page.mouse.dblclick(...await board.point({ x: -150, y: -160 }));
    await expect(field(page)).toHaveValue('Après');
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(...await board.point({ x: -600, y: -212 }));
    await expect(field(page)).toHaveValue('Avant');
    expect((await titleOffset(page, board, old)).bottom).toBeLessThan(0);
    await page.keyboard.press('Escape');
    expect(await frameNamed(board, 'Avant')).toMatchObject(old);
  });

  test('le haut d’une zone neuve ne bouge pas quand elle devient une grille, puis redevient libre', async ({ page }) => {
    const area = item('frame', 'Idées', -300, -260, 420, 420, newFrameStyle);
    const notes = ['Un', 'Deux'].map((name, index) => item('sticky', name, -260 + index * 180, -120 + index * 60, 140, 140, { frameParentId: area.id }));
    const board = await areaBoard(page, { objects: [area, ...notes] }, view);
    const shown = async () => frameBox(await frameNamed(board, 'Idées')).y;
    const change = async name => {
      await button(page, 'Disposition de la zone').click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
    };
    await page.mouse.click(...await board.point({ x: -290, y: 150 }));
    await change('Disposition en grille');
    await expect.poll(async () => (await board.archive()).gridAreas).toMatchObject([{ objectId: area.id, noteIds: notes.map(({ id }) => id) }]);
    expect(await shown()).toBe(-260);
    // Les post-it commencent sous le titre.
    const ranged = (await board.archive()).objects.filter(({ type }) => type === 'sticky');
    expect(Math.min(...ranged.map(({ y }) => y))).toBeGreaterThanOrEqual(-260 + 64);
    await change('Disposition libre');
    await expect.poll(async () => (await board.archive()).gridAreas ?? []).toEqual([]);
    expect(await shown()).toBe(-260);
    await board.undo();
    await expect.poll(async () => (await board.archive()).gridAreas?.length).toBe(1);
    await board.undo();
    await expect.poll(() => frameNamed(board, 'Idées')).toMatchObject({ x: area.x, y: area.y, w: area.w, h: area.h });
    expect((await board.archive()).objects.filter(({ type }) => type === 'sticky').map(({ x, y }) => [x, y])).toEqual(notes.map(({ x, y }) => [x, y]));
  });

  test('le titre d’une grille fait partie d’elle : on la prend par là, et un post-it lâché dessus s’y range', async ({ page }) => {
    const grid = gridOf('Priorités', -400, -100, 420, ['Un'], { size: 120, fields: newFrameStyle });
    const note = item('sticky', 'Deux', 200, -100, 120, 120);
    const board = await areaBoard(page, { objects: [...grid.objects, note], gridAreas: [grid.area] }, view);
    const drag = async (from, to) => {
      await page.mouse.move(...await board.point(from));
      await page.mouse.down();
      await page.mouse.move(...await board.point(to), { steps: 8 });
      await page.mouse.up();
    };
    await drag({ x: 260, y: -40 }, { x: -200, y: -140 });
    await expect.poll(async () => (await board.archive()).gridAreas[0].noteIds.length).toBe(2);
    await page.keyboard.press('Escape');
    const before = await frameNamed(board, 'Priorités');
    await drag({ x: -330, y: -130 }, { x: -230, y: -50 });
    await expect.poll(() => frameNamed(board, 'Priorités')).toMatchObject({ x: before.x + 100, y: before.y + 80 });
  });

  test('une zone verrouillée reste visible dans celle que l’on trace ou que l’on pose autour d’elle', async ({ page }) => {
    const locked = item('frame', 'Fixe', -100, -60, 240, 200, { ...newFrameStyle, fill: '#bde9e1', locked: true });
    const board = await areaBoard(page, { objects: [locked] }, view);
    const colour = async () => new Set((await board.pixels({ x: 40, y: 60, w: 40, h: 40 })).split(',')).size;
    const seen = await board.pixels({ x: 40, y: 60, w: 40, h: 40 });
    expect(await colour()).toBeGreaterThan(1);
    const drag = async (from, to) => {
      await page.mouse.move(...await board.point(from));
      await page.mouse.down();
      await page.mouse.move(...await board.point(to), { steps: 8 });
      await page.mouse.up();
    };
    await page.keyboard.press('f');
    await drag({ x: -300, y: -200 }, { x: 260, y: 240 });
    await expect(field(page)).toBeFocused();
    await field(page).fill('Autour');
    await field(page).press('Enter');
    await expect.poll(() => frameNamed(board, 'Autour')).toMatchObject({ x: -300, y: -200, w: 560, h: 440 });
    await page.keyboard.press('Escape');
    await expect.poll(() => board.pixels({ x: 40, y: 60, w: 40, h: 40 })).toBe(seen);
    // Ôtée, puis reposée autour d’elle.
    await drag({ x: -280, y: 200 }, { x: -280, y: 420 });
    await expect.poll(() => frameNamed(board, 'Autour')).toMatchObject({ y: 20 });
    await page.keyboard.press('Escape');
    await drag({ x: -280, y: 420 }, { x: -280, y: 200 });
    await expect.poll(() => frameNamed(board, 'Autour')).toMatchObject({ y: -200 });
    await page.keyboard.press('Escape');
    await expect.poll(() => board.pixels({ x: 40, y: 60, w: 40, h: 40 })).toBe(seen);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('le titre d’une zone neuve s’ouvre et se lit en entier dans l’écran', async ({ page }) => {
    const board = await areaBoard(page, { objects: [item('frame', 'Zone', -160, -140, 300, 260, newFrameStyle)] }, view);
    await page.mouse.dblclick(...await board.point({ x: -120, y: -100 }));
    await expect(field(page)).toHaveValue('Zone');
    const box = await field(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const { right, down } = await titleOffset(page, board, { x: -160, y: -140 });
    expect(Math.abs(right - 20)).toBeLessThan(4);
    expect(Math.abs(down - 16)).toBeLessThan(4);
    await field(page).fill('Tri des idées');
    await field(page).press('Enter');
    await expect.poll(() => frameNamed(board, 'Tri des idées')).toMatchObject({ x: -160, y: -140, w: 300, h: 260 });
  });
});

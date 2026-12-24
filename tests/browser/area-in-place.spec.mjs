import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { frameBox, newFrameStyle } from '../../server/frame-appearance.mjs';
import { areaBoard, frameNamed, gridOf, item } from './area-board-support.mjs';
import { chooseContextCommand, contextCommand, showSelectionProperties, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const field = page => page.getByTestId('canvas-text-editor');
const view = { x: 0, y: 0, zoom: 1 };

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('une zone lâchée loin du centre s’ouvre sous la souris, sans que la vue bouge', async ({ page }) => {
    const board = await areaBoard(page, { objects: [item('sticky', 'Libre', -500, -250, 160, 160)] }, view);
    await button(page, 'Tableaux et zones').click();
    const tile = await button(page.locator('#tables-panel'), 'Zone').boundingBox();
    await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
    await page.mouse.down();
    await page.mouse.move(1050, 720, { steps: 8 });
    await page.mouse.up();
    await expect(field(page)).toBeFocused();
    expect(board.camera()).toMatchObject(view);
    await expect.poll(() => frameNamed(board, 'Zone')).toBeDefined();
    // La zone telle qu’on la voit, sa bande de titre comprise.
    const grid = frameBox(await frameNamed(board, 'Zone'));
    const [x, y] = await board.point(grid);
    expect(Math.abs(x + grid.w / 2 - 1050)).toBeLessThan(2);
    expect(Math.abs(y + grid.h / 2 - 720)).toBeLessThan(2);
    const title = await field(page).boundingBox();
    expect(title.x).toBeGreaterThanOrEqual(x);
    expect(title.x).toBeLessThan(x + 40);
    await field(page).press('Escape');
    // La zone posée est choisie : Suppr la retire.
    await page.keyboard.press('Delete');
    await expect.poll(() => frameNamed(board, 'Zone')).toBeUndefined();
    expect(board.camera()).toMatchObject(view);
  });

  test('« Ajouter à › Zone » entoure un groupe, un croquis, un tableau et une note d’une autre zone, et une annulation les rend', async ({ page }) => {
    const group = randomUUID();
    const other = item('frame', 'Ailleurs', -620, -340, 300, 300);
    const ranged = item('sticky', 'Rangé', -540, -260, 120, 120, { frameParentId: other.id });
    const left = item('sticky', 'Gauche', -260, -260, 120, 120, { groupId: group });
    const right = item('rect', 'Droite', -120, -260, 120, 120, { groupId: group });
    const drawing = item('pen', undefined, 40, -260, 100, 100, { points: [{ x: 0, y: 0 }, { x: 100, y: 100 }], stroke: '#283350', strokeWidth: 4 });
    const table = item('table', 'canevif-table-v1\n[["Tâche","Date"],["Dessiner",""]]', 180, -260, 240, 160);
    const link = item('connector', undefined, 0, 0, 1, 1, { fromId: ranged.id, toId: left.id });
    const board = await areaBoard(page, { objects: [other, ranged, left, right, drawing, table, link] }, view);
    const parents = async () => Object.fromEntries((await board.archive()).objects.map(({ id, frameParentId }) => [id, frameParentId ?? null]));
    const before = await parents();

    // Le bord d’une zone la choisirait ; le cadre de sélection commence sur le tableau et n’entoure pas « Ailleurs ».
    await board.select({ x: -480, y: -170 }, { x: -200, y: -170 }, { x: 90, y: -210 }, { x: 420, y: -180 });
    await chooseContextCommand(await board.openMenu({ x: -200, y: -170 }), 'Zone');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('Zone');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(board.camera()).toMatchObject(view);
    await page.keyboard.type('Ensemble');
    await page.keyboard.press('Enter');
    await expect.poll(() => frameNamed(board, 'Ensemble')).toMatchObject({ x: -572, w: 1024 });
    const { id } = await frameNamed(board, 'Ensemble');
    expect(await parents()).toEqual({ ...before, [id]: null, [ranged.id]: id, [left.id]: id, [right.id]: id, [drawing.id]: id, [table.id]: id });
    expect(board.camera()).toMatchObject(view);

    // Le titre, puis la zone : la note retrouve la sienne.
    await board.undo();
    await expect.poll(() => frameNamed(board, 'Zone')).toBeTruthy();
    await board.undo();
    await expect.poll(parents).toEqual(before);
  });

  test('Maj ou Ctrl+clic sur le bord d’un tableau de cellules l’ajoute à la sélection, puis le retire', async ({ page }) => {
    const notes = ['Un', 'Deux'].map((text, rank) => item('sticky', text, -400 + rank * 160, -100, 120, 120));
    const table = item('table', 'canevif-table-v1\n[["Tâche","Date"],["Dessiner",""]]', 0, -100, 240, 160);
    const board = await areaBoard(page, { objects: [...notes, table] }, view);
    const several = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }).getByRole('button', { name: 'Filtrer par type', exact: true });
    const chosen = async () => {
      await several.click();
      const names = await page.getByRole('menuitem').allTextContents();
      await page.keyboard.press('Escape');
      return names;
    };
    for (const key of ['Shift', 'Control']) for (const place of [{ x: 240, y: -40 }, { x: 120, y: -100 }]) {
      await board.select({ x: -340, y: -40 }, { x: -180, y: -40 });
      await expect(several).toHaveCount(0);
      const at = await board.point(place);
      // Les traits à tirer paraissent sous la souris : l’appui tombe sur eux, plus sur le canevas.
      await page.mouse.move(...at);
      await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, at)).toContain('table-tools__');
      await page.keyboard.down(key);
      await page.mouse.down();
      await page.mouse.up();
      await expect(several).toBeVisible();
      expect(await chosen()).toEqual(['Post-it (2)', 'Tableaux (1)']);
      await page.mouse.move(...at);
      await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, at)).toContain('table-tools__');
      await page.mouse.down();
      await page.mouse.up();
      await page.keyboard.up(key);
      await expect(several).toHaveCount(0);
      await expect(button(page, 'Ranger la sélection')).toBeVisible();
    }
  });

  test('« Ajouter à › Zone » reste dans la zone de l’objet tant que le titre y tient, et dit quand elle en sort', async ({ page }) => {
    const host = item('frame', 'Hôte', -500, -300, 640, 520, newFrameStyle);
    const near = item('sticky', 'Près du bord', -488, -224, 120, 120, { frameParentId: host.id });
    const high = item('sticky', 'Trop haut', -240, -290, 120, 120, { frameParentId: host.id });
    const board = await areaBoard(page, { objects: [host, near, high] }, view);
    const parent = async name => (await board.contents()).find(([label]) => label === name)?.[3];
    const parted = page.getByText('Ces objets ont quitté leur ancienne zone', { exact: false });
    const surround = async (place, name) => {
      await board.select(place);
      await chooseContextCommand(await board.openMenu(place), 'Zone');
      await expect(field(page)).toBeFocused();
      await field(page).fill(name);
      await field(page).press('Enter');
    };

    await surround({ x: -430, y: -160 }, 'Dedans');
    await expect.poll(() => frameNamed(board, 'Dedans')).toMatchObject({ x: -500, y: -300, w: 164, h: 228 });
    expect([await parent('Dedans'), await parent('Près du bord')]).toEqual(['Hôte', 'Dedans']);
    await expect(parted).toHaveCount(0);

    await page.keyboard.press('Escape');
    await surround({ x: -180, y: -230 }, 'Dehors');
    await expect(parted).toBeVisible();
    await expect.poll(() => frameNamed(board, 'Dehors')).toMatchObject({ x: -272, y: -374 });
    expect([await parent('Dehors'), await parent('Trop haut')]).toEqual([null, 'Dehors']);
  });

  test('un seul objet, une grille ou un objet verrouillé s’entourent aussi, pas un post-it d’une grille', async ({ page }) => {
    const grid = gridOf('Idées', -500, -200, 344, ['Un', 'Deux'], { size: 140 });
    const free = item('sticky', 'Libre', 0, -200, 140, 140);
    const locked = item('sticky', 'Fixe', 240, -200, 140, 140, { locked: true });
    const board = await areaBoard(page, { objects: [...grid.objects, free, locked], gridAreas: [grid.area] }, view);
    const rows = await board.contents();
    const command = async place => contextCommand(await board.openMenu(place), 'Zone');

    await board.select({ x: 70, y: -90 });
    await (await command({ x: 70, y: -90 })).click();
    await field(page).press('Escape');
    await expect.poll(async () => (await board.contents()).find(([name]) => name === 'Libre')[3]).toBe('Zone');
    await board.undo();
    await board.expectContents(rows);

    await board.select({ x: -500, y: -100 });
    await (await command({ x: -498, y: -100 })).click();
    await field(page).press('Escape');
    // Une grille se pose dans la zone sans lui être rattachée, et la suit quand elle bouge.
    const [, , top] = rows.find(([name]) => name === 'Idées');
    await expect.poll(() => frameNamed(board, 'Zone')).toMatchObject({ x: -532 });
    const zone = await frameNamed(board, 'Zone');
    const [x, y] = await board.point({ x: zone.x + zone.w / 2, y: zone.y + zone.h });
    await page.mouse.move(x, y - 8);
    await page.mouse.down();
    await page.mouse.move(x, y + 92, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await board.contents()).filter(([name]) => ['Idées', 'Un', 'Deux'].includes(name)).map(([, , y]) => y - top)).toEqual([120, 100, 120]);

    await page.keyboard.press('Escape');
    await expect(await command({ x: -420, y: 10 })).toHaveCount(0);
    for (let index = 0; index < 3; index++) await page.keyboard.press('Escape');

    // L’objet verrouillé entre dans la zone sans bouger, et garde son verrou.
    const fixed = (await board.contents()).find(([name]) => name === 'Fixe');
    await (await command({ x: 310, y: -90 })).click();
    await field(page).press('Escape');
    await expect.poll(async () => (await board.contents()).find(([name]) => name === 'Fixe')).toEqual([...fixed.slice(0, 3), 'Zone']);
    expect((await board.archive()).objects.find(({ text }) => text === 'Fixe').locked).toBe(true);
  });

  test('ranger une sélection dans une grille ne déplace pas la vue', async ({ page }) => {
    const board = await areaBoard(page, { objects: [item('sticky', 'Un', 260, 120, 120, 120), item('sticky', 'Deux', 420, 180, 120, 120)] }, view);
    await page.keyboard.press('Control+a');
    await showSelectionProperties(page);
    const before = board.camera();
    await button(page, 'Créer une zone en grille avec la sélection').click();
    await expect.poll(async () => (await board.contents()).find(([name]) => name === 'Zone en grille')?.[4]).toEqual(['Un', 'Deux']);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(board.camera()).toEqual(before);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('deux objets s’entourent depuis leur menu, le titre s’ouvre et la vue ne bouge pas', async ({ page }) => {
    const board = await areaBoard(page, { objects: [item('sticky', 'Un', -130, -60, 100, 100), item('text', 'Deux', 20, -40, 100, 40)] }, view);
    await page.keyboard.press('Control+a');
    await chooseContextCommand(await board.openMenu({ x: -80, y: 20 }), 'Zone');
    await expect(field(page)).toBeFocused();
    expect(board.camera()).toMatchObject(view);
    await field(page).fill('Ensemble');
    await field(page).press('Enter');
    await expect.poll(async () => (await board.contents()).map(([name, , , parent]) => [name, parent])).toEqual([['Deux', 'Ensemble'], ['Ensemble', null], ['Un', 'Ensemble']]);
    expect(board.camera()).toMatchObject(view);
  });
});

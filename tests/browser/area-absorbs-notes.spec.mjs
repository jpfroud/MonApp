import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item, joinBoard } from './area-board-support.mjs';
import { plannedBoard } from './planned-board.mjs';
import { choosePaletteCommand, openAtStartView, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const note = (text, x, y, fields = {}) => item('sticky', text, x, y, 160, 160, fields);
/** Trois post-it en colonne, comme trois lignes collées. */
const column = (x = 60, y = -200) => ['Un', 'Deux', 'Trois'].map((text, index) => note(text, x, y + index * 92, { h: 80 }));

async function scene(page) {
  const id = new URL(page.url()).searchParams.get('board');
  return (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
}
/** Zone où se trouve chaque post-it, par son nom. */
const homes = async page => {
  const objects = await scene(page);
  const names = new Map(objects.map(({ id, text }) => [id, text]));
  return Object.fromEntries(objects.filter(({ type }) => type === 'sticky').map(({ text, frameParentId }) => [text, names.get(frameParentId) ?? null]));
};
const named = async (page, text) => (await scene(page)).find(object => object.text === text);

async function at(page, { x, y }, zoom) {
  const box = await canvas(page).boundingBox();
  return [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom];
}
async function press(page, from, to, zoom) {
  await page.mouse.move(...await at(page, from, zoom));
  await page.mouse.down();
  await page.mouse.move(...await at(page, to, zoom), { steps: 10 });
}
/** Couleur du post-it près de son coin, loin de son texte. */
async function tone(page, point, zoom) {
  const [x, y] = await at(page, point, zoom);
  const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async bytes => {
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' })), 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, [...shot]);
}
const bluish = ([red, , blue]) => blue > red + 30;

for (const zoom of [1, 0.5]) for (const chosen of [true, false]) {
  test(`une grille ${chosen ? 'choisie' : 'non choisie'}, déplacée sur des post-it, les teinte puis les range, à ${zoom * 100} %`, async ({ page }, info) => {
    const { area, objects } = gridOf('Grille', -500, -190, 420, ['Déjà là']);
    await areaBoard(page, { objects: [...objects, ...column()], gridAreas: [area] }, { x: 0, y: 0, zoom });
    // Le fond de la grille, à droite de son seul post-it.
    const grip = { x: -120, y: -60 };
    if (chosen) await page.mouse.click(...await at(page, grip, zoom));
    const corner = { x: 64, y: -196 };
    expect(bluish(await tone(page, corner, zoom))).toBe(false);
    await press(page, grip, { x: grip.x + 540, y: grip.y }, zoom);
    await expect.poll(async () => bluish(await tone(page, corner, zoom))).toBe(true);
    await info.attach('pendant le geste', { body: await page.screenshot(), contentType: 'image/png' });
    await page.mouse.up();
    const inside = { 'Déjà là': 'Grille', Un: 'Grille', Deux: 'Grille', Trois: 'Grille' };
    await expect.poll(() => homes(page)).toEqual(inside);
    const grid = await named(page, 'Grille');
    expect(grid.gridArea.noteIds).toHaveLength(4);

    // Au déplacement suivant, ils partent avec elle.
    const before = await named(page, 'Deux');
    await undoReady(page);
    const free = { x: grid.x + 390, y: grid.y + grid.h - 60 };
    await press(page, free, { x: free.x - 200, y: free.y }, zoom);
    await page.mouse.up();
    await expect.poll(async () => Math.round((await named(page, 'Deux')).x - before.x)).toBe(-200);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => Math.round((await named(page, 'Deux')).x - before.x)).toBe(0);
    // Une seule annulation rend tous les post-it à leur place.
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => homes(page)).toEqual({ 'Déjà là': 'Grille', Un: null, Deux: null, Trois: null });
    expect(await named(page, 'Trois')).toMatchObject({ x: 60, y: -16 });
    await redoReady(page);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => homes(page)).toEqual(inside);
  });
}

test('une grille agrandie prend les post-it qu’elle atteint, et Ctrl les laisse', async ({ page }) => {
  const { area, objects } = gridOf('Grille', -400, -100, 220, ['Déjà là']);
  await areaBoard(page, { objects: [...objects, note('À côté', -120, -60)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const grid = await named(page, 'Grille');
  const grip = { x: grid.x + 210, y: grid.y + grid.h - 6 };
  await page.keyboard.down('Control');
  await page.keyboard.up('Control');
  await page.mouse.click(...await at(page, grip, 1));
  const edge = { x: grid.x + grid.w, y: grid.y + grid.h / 2 };
  await press(page, edge, { x: 80, y: edge.y }, 1);
  await page.mouse.up();
  await expect.poll(() => homes(page)).toEqual({ 'Déjà là': 'Grille', 'À côté': 'Grille' });
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => homes(page)).toEqual({ 'Déjà là': 'Grille', 'À côté': null });

  await page.mouse.move(...await at(page, grip, 1));
  await page.mouse.down();
  await page.mouse.move(...await at(page, { x: grip.x + 250, y: grip.y }, 1), { steps: 8 });
  await page.keyboard.down('Control');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(async () => Math.round((await named(page, 'Grille')).x)).not.toBe(-400);
  expect(await homes(page)).toEqual({ 'Déjà là': 'Grille', 'À côté': null });
});

test('groupés, verrouillés ou dans une autre zone, des post-it restent où ils sont sous une grille', async ({ page }) => {
  const { area, objects } = gridOf('Grille', -560, -200, 420, []);
  const other = item('frame', 'Autre', 200, -260, 180, 180);
  await areaBoard(page, { objects: [...objects, other, note('Tenu', 210, -250, { frameParentId: other.id }), note('Verrouillé', 20, -200, { locked: true }),
    note('Groupé', 20, -20, { groupId: 'g' }), note('Lié', 200, -20, { groupId: 'g' }), note('Libre', 110, -110)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  await press(page, { x: -200, y: -150 }, { x: 370, y: 10 }, 1);
  await page.mouse.up();
  await expect.poll(() => homes(page)).toEqual({ Tenu: 'Autre', Verrouillé: null, Groupé: null, Lié: null, Libre: 'Grille' });
});

test('trois post-it collés tiennent dans une zone libre neuve, posée depuis le panneau puis déplacée dessus', async ({ page }, info) => {
  await areaBoard(page, { objects: ['Un', 'Deux', 'Trois'].map((text, index) => note(text, 300, -300 + index * 184)) }, { x: 0, y: 0, zoom: 0.5 });
  await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click();
  const choice = await page.getByRole('button', { name: 'Zone', exact: true }).boundingBox();
  await page.mouse.move(choice.x + choice.width / 2, choice.y + choice.height / 2);
  await page.mouse.down();
  await page.mouse.move(...await at(page, { x: -500, y: 0 }, 0.5), { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await scene(page)).find(({ type }) => type === 'frame')).toMatchObject({ w: 750, h: 635 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await undoReady(page);
  await press(page, { x: -500, y: 200 }, { x: 360, y: 150 }, 0.5);
  await expect.poll(async () => bluish(await tone(page, { x: 306, y: 30 }, 0.5))).toBe(true);
  await info.attach('zone libre pendant le geste', { body: await page.screenshot(), contentType: 'image/png' });
  await page.mouse.up();
  await expect.poll(async () => Object.values(await homes(page))).toEqual(['Zone', 'Zone', 'Zone']);
});

test('une grille posée depuis le panneau range les post-it qu’elle recouvre', async ({ page }) => {
  await areaBoard(page, { objects: [note('Un', -180, -100), note('Deux', 10, -100), note('Loin', 500, 200)] }, { x: 0, y: 0, zoom: 1 });
  await choosePaletteCommand(page, 'Zone en grille');
  await expect.poll(() => homes(page)).toEqual({ Un: 'Zone en grille', Deux: 'Zone en grille', Loin: null });
  await undoReady(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => homes(page)).toEqual({ Un: null, Deux: null, Loin: null });
});

test('élargie, une grille de trois post-it ne prend pas ce que sa nouvelle hauteur ne couvre plus', async ({ page }) => {
  const { area, objects } = gridOf('Grille', -400, -280, 220, ['A', 'B', 'C']);
  await areaBoard(page, { objects: [...objects, note('En haut', -150, -260), note('Plus bas', -150, 120)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const grid = await named(page, 'Grille');
  await page.mouse.click(...await at(page, { x: grid.x + 210, y: grid.y + grid.h - 6 }, 1));
  const edge = { x: grid.x + grid.w, y: grid.y + grid.h / 2 };
  await press(page, edge, { x: 340, y: edge.y }, 1);
  await page.mouse.up();
  await expect.poll(() => homes(page)).toEqual({ A: 'Grille', B: 'Grille', C: 'Grille', 'En haut': 'Grille', 'Plus bas': null });
});

test('au clavier, une grille prend le post-it qu’elle atteint', async ({ page }) => {
  const { area, objects } = gridOf('Grille', -400, -100, 420, ['Déjà là']);
  await areaBoard(page, { objects: [...objects, note('Au bord', -55, -90)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  await page.mouse.click(...await at(page, { x: -150, y: 60 }, 1));
  await canvas(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => homes(page)).toEqual({ 'Déjà là': 'Grille', 'Au bord': 'Grille' });
});

test('un post-it sous une étape masquée y reste quand une grille passe dessus', async ({ page }) => {
  const curtain = item('frame', 'Secret', 60, -250, 450, 450);
  await registerByApi(page, 'Alix');
  const board = await plannedBoard(page, [curtain, note('Caché', 80, -100), note('Libre', -90, -60)], [curtain]);
  await board.cover('hide', curtain);
  await openAtStartView(page, board.id);
  await choosePaletteCommand(page, 'Zone en grille');
  await expect.poll(() => homes(page)).toEqual({ Caché: null, Libre: 'Zone en grille' });
  expect(await named(page, 'Caché')).toMatchObject({ x: 80, y: -100 });
});

test('des post-it à peine collés entrent dans la grille posée aussitôt dessus', async ({ page }) => {
  await areaBoard(page, { objects: [] }, { x: 0, y: 0, zoom: 1 });
  await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).waitFor();
  await canvas(page).evaluate(surface => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Un\nDeux\nTrois');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    surface.dispatchEvent(event);
  });
  await page.getByRole('button', { name: 'Coller en post-it', exact: true }).click();
  await choosePaletteCommand(page, 'Zone en grille');
  await expect.poll(() => homes(page)).toEqual({ Un: 'Zone en grille', Deux: 'Zone en grille', Trois: 'Zone en grille' });
});

test('pris par une zone sans fond, un texte se teinte en restant lisible', async ({ page }) => {
  const zone = item('frame', 'Zone', -500, -150, 300, 300, { fill: '#00000000' });
  await areaBoard(page, { objects: [zone, item('text', 'Lisible', 60, -40, 160, 60)] }, { x: 0, y: 0, zoom: 1 });
  await press(page, { x: -300, y: 100 }, { x: 190, y: 100 }, 1);
  await expect.poll(async () => bluish(await tone(page, { x: 212, y: 14 }, 1))).toBe(true);
  // Un voile clair, pas un pavé : le fond reste bien plus clair que le bleu du contour.
  expect((await tone(page, { x: 212, y: 14 }, 1))[0]).toBeGreaterThan(150);
  await page.mouse.up();
});

test('un post-it tenu au-dessus d’une grille écarte les autres, montre sa place et cerne la grille', async ({ page }, info) => {
  const { area, objects } = gridOf('Grille', -400, -200, 420, ['A', 'B']);
  await areaBoard(page, { objects: [...objects, note('C', 200, -180)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const grid = await named(page, 'Grille');
  const yellow = ([red, , blue]) => red > blue + 40;
  // Sous « A » : la deuxième rangée n’existe pas encore.
  const second = { x: -372, y: grid.y + 20 + 184 + 8 };
  expect(yellow(await tone(page, second, 1))).toBe(false);
  await press(page, { x: 280, y: -100 }, { x: -340, y: -100 }, 1);
  await expect.poll(async () => yellow(await tone(page, second, 1))).toBe(true);
  expect(bluish(await tone(page, { x: grid.x + 415 + 5, y: grid.y + 300 }, 1))).toBe(true);
  await info.attach('grille pendant le geste', { body: await page.screenshot(), contentType: 'image/png' });
  await page.mouse.up();
  await expect.poll(async () => (await named(page, 'Grille')).gridArea.noteIds.length).toBe(3);
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(text => named(page, text)));
  expect([c.x, a.x, b.x, b.y - a.y]).toEqual([a.x - 184, c.x + 184, c.x, 184]);
});

test('la place montrée sous une rangée pleine se vise et se lâche, et tient ce que l’aperçu annonçait', async ({ page }, info) => {
  const { area, objects } = gridOf('Grille', -400, -200, 420, ['A', 'B']);
  await areaBoard(page, { objects: [...objects, note('C', 200, -180)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const grid = await named(page, 'Grille');
  const outline = { x: grid.x + 210, y: grid.y + grid.h };
  // Sur la moitié droite de « B » : la grille s’agrandit pour une deuxième rangée.
  await press(page, { x: 280, y: -100 }, { x: -60, y: -100 }, 1);
  await expect.poll(async () => bluish(await tone(page, outline, 1))).toBe(false);
  // Puis dans cette rangée, sous l’ancien bord de la grille.
  await page.mouse.move(...await at(page, { x: -300, y: grid.y + grid.h + 80 }, 1), { steps: 10 });
  await info.attach('deuxième rangée visée', { body: await page.screenshot(), contentType: 'image/png' });
  await page.mouse.up();
  await expect.poll(async () => (await homes(page)).C).toBe('Grille');
  const [a, c] = await Promise.all(['A', 'C'].map(text => named(page, text)));
  expect([c.x, c.y - a.y]).toEqual([a.x, 184]);
});

test('l’aperçu suit une grille que quelqu’un d’autre change, pointeur immobile', async ({ page, request, baseURL }) => {
  const { area, objects } = gridOf('Grille', -400, -200, 420, ['A', 'B']);
  await areaBoard(page, { objects: [...objects, note('C', 200, -180)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const other = await joinBoard(page, new URL(page.url()).searchParams.get('board'), request, baseURL);
  const { id } = await named(page, 'A');
  const grid = await named(page, 'Grille');
  const yellow = ([red, , blue]) => red > blue + 40;
  const second = { x: -372, y: grid.y + 20 + 184 + 8 };
  await press(page, { x: 280, y: -100 }, { x: -340, y: -100 }, 1);
  await expect.poll(async () => yellow(await tone(page, second, 1))).toBe(true);
  // Sans « A », « B » remonte à côté de « C » : la deuxième rangée disparaît sans que la souris bouge.
  await other.operate({ kind: 'delete', objectId: id });
  await expect.poll(async () => yellow(await tone(page, second, 1))).toBe(false);
  other.close();
  await page.mouse.up();
  await expect.poll(async () => (await homes(page)).C).toBe('Grille');
});

test('un post-it tenu au-dessus d’une grille qui le refusera n’écarte rien', async ({ page }) => {
  const { area, objects } = gridOf('Grille', -400, -200, 420, ['A', 'B']);
  await areaBoard(page, { objects: [...objects.map(object => object.text === 'B' ? { ...object, locked: true } : object), note('C', 200, -180)], gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  const grid = await named(page, 'Grille');
  await press(page, { x: 280, y: -100 }, { x: -340, y: -100 }, 1);
  await expect.poll(async () => bluish(await tone(page, { x: grid.x + 210, y: grid.y + grid.h }, 1))).toBe(true);
  await page.mouse.up();
  await expect(page.getByText('Un post-it de la zone est indisponible ou verrouillé.')).toBeVisible();
  expect((await homes(page)).C).toBe(null);
});

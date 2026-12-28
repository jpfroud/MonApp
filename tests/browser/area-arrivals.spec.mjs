// Ce qui entre dans une zone : plusieurs post-it dans une grille, une zone devenue grille pendant le geste, une réponse lente ; et un croquis converti.
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, frameNamed, gridOf, item } from './area-board-support.mjs';
import { redoReady, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));
const at = async (page, x, y) => {
  const box = await canvas(page).boundingBox();
  return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
};
const names = async (board, title) => {
  const { gridArea } = await frameNamed(board, title), { objects } = await board.archive();
  return gridArea?.noteIds.map(id => objects.find(object => object.id === id)?.text);
};

test('plusieurs post-it lâchés ensemble dans une grille s’y rangent à la case visée, en une annulation', async ({ page }) => {
  const grid = gridOf('Idées', -500, -300, 420, ['Un', 'Deux', 'Trois'], { size: 100 });
  const board = await areaBoard(page, { gridAreas: [grid.area], objects: [...grid.objects, item('sticky', 'A', 100, -200, 100, 100), item('sticky', 'B', 220, -200, 100, 100)] });
  const before = await board.contents();
  const [, second] = grid.objects.slice(1);
  await page.mouse.move(...await at(page, 60, -240));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 360, -60), { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(...await at(page, 150, -150));
  await page.mouse.down();
  await page.mouse.move(...await at(page, second.x + 30, second.y + 50), { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => names(board, 'Idées')).toEqual(['Un', 'A', 'B', 'Deux', 'Trois']);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.contents()).toEqual(before);
  await redoReady(page);
  await page.keyboard.press('Control+y');
  await expect.poll(() => names(board, 'Idées')).toEqual(['Un', 'A', 'B', 'Deux', 'Trois']);
});

test('un post-it lâché dans une zone devenue grille pendant le geste s’y range', async ({ page, context }) => {
  const zone = item('frame', 'Atelier', -500, -250, 460, 420);
  const board = await areaBoard(page, { objects: [zone, item('sticky', 'Un', -470, -200, 100, 100, { frameParentId: zone.id }), item('sticky', 'Libre', 150, -100, 100, 100)] });
  const other = await context.newPage();
  await withoutGuides(other);
  await other.goto(page.url());
  await expect(other.locator('#connection-status')).toContainText('En direct');
  await page.bringToFront();
  await page.mouse.move(...await at(page, 200, -50));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 60, -50), { steps: 5 });
  await other.mouse.click(...await at(other, -150, 120));
  await other.getByRole('button', { name: 'Disposition de la zone', exact: true }).click();
  await other.getByRole('menuitemradio', { name: 'Disposition en grille', exact: true }).click();
  await expect.poll(() => names(board, 'Atelier')).toEqual(['Un']);
  await page.waitForTimeout(400);
  await page.mouse.move(...await at(page, -250, -150), { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await names(board, 'Atelier'))?.toSorted()).toEqual(['Libre', 'Un']);
});

test('une note glissée dans une zone juste dessinée y reste, même quand le serveur répond tard', async ({ page }) => {
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => { setTimeout(() => socket.send(wire), 900); });
  });
  const board = await areaBoard(page, { objects: [item('sticky', 'Note', 250, -100, 100, 100)] });
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await page.mouse.move(...await at(page, -500, -250));
  await page.mouse.down();
  await page.mouse.move(...await at(page, -100, 150), { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.mouse.move(...await at(page, 300, -50));
  await page.mouse.down();
  await page.mouse.move(...await at(page, -300, -50), { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await board.archive()).objects.find(({ text }) => text === 'Note').x, { timeout: 12_000 }).toBeLessThan(-300);
  await page.waitForTimeout(2_500);
  const { objects } = await board.archive();
  expect(objects.find(({ text }) => text === 'Note')).toMatchObject({ x: -350, frameParentId: objects.find(({ type }) => type === 'frame').id });
});

test('un tracé converti en forme avance avec son croquis', async ({ page }) => {
  const board = await areaBoard(page, { objects: [] });
  const draw = async points => {
    await page.mouse.move(...await at(page, ...points[0]));
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(...await at(page, ...point), { steps: 8 });
    await page.mouse.up();
  };
  await page.keyboard.press('d');
  await page.getByRole('button', { name: 'Réglages du dessin', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Convertir les tracés réguliers en formes' }).check();
  await page.keyboard.press('Escape');
  await draw([[-100, -100], [100, -100], [100, 100], [-100, 100], [-100, -98]]);
  await expect.poll(async () => (await board.archive()).objects.length).toBe(1);
  await draw([[-60, -40], [-30, 30], [0, -40], [20, 40], [50, -30], [30, 10]]);
  await expect.poll(async () => (await board.archive()).objects.length).toBe(2);
  const { objects } = await board.archive();
  expect(objects.map(({ type }) => type)).toEqual(['rect', 'pen']);
  expect(objects[0].groupId).toBeTruthy();
  expect(objects[1].groupId).toBe(objects[0].groupId);
});

test('deux notes glissées ensemble, l’une dans une zone juste dessinée, arrivent toutes les deux quand le serveur répond tard', async ({ page }) => {
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => { setTimeout(() => socket.send(wire), 900); });
  });
  const board = await areaBoard(page, { objects: [item('sticky', 'Dehors', 100, -330, 80, 80), item('sticky', 'Dedans', 100, -100, 80, 80)] });
  await page.keyboard.press('f');
  await page.mouse.move(...await at(page, -500, -200));
  await page.mouse.down();
  await page.mouse.move(...await at(page, -100, 150), { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.mouse.move(...await at(page, 60, -360));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 240, 20), { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(...await at(page, 140, -60));
  await page.mouse.down();
  await page.mouse.move(...await at(page, -260, -60), { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(5_000);
  const { objects } = await board.archive(), named = text => objects.find(object => object.text === text);
  expect([named('Dehors').x, named('Dedans').x]).toEqual([-300, -300]);
  expect(named('Dedans').frameParentId).toBe(objects.find(({ type }) => type === 'frame').id);
  expect(named('Dehors').frameParentId ?? null).toBe(null);
});

test('une zone vidée, supprimée puis rendue pendant une coupure ne retient pas la suite', async ({ page }) => {
  let deaf = false, cut = () => {};
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (deaf) deaf = false;
    const server = socket.connectToServer();
    socket.onMessage(wire => { if (!deaf) server.send(wire); });
    server.onMessage(wire => { if (!deaf) socket.send(wire); });
    cut = () => socket.close({ code: 1011 });
  });
  const zone = item('frame', 'Départ', -500, -250, 300, 300);
  const board = await areaBoard(page, { objects: [zone, item('sticky', 'Note', -450, -150, 100, 100, { frameParentId: zone.id }), item('sticky', 'Ailleurs', 250, 150, 100, 100)] });
  deaf = true;
  await page.mouse.move(...await at(page, -400, -100));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 100, -100), { steps: 8 });
  await page.mouse.up();
  await page.mouse.click(...await at(page, -350, 30));
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  await page.mouse.move(...await at(page, 300, 200));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 300, 300), { steps: 5 });
  await page.mouse.up();
  await cut();
  const place = async name => { const { x, y } = (await board.archive()).objects.find(({ text }) => text === name); return [x, y]; };
  await expect.poll(() => place('Ailleurs'), { timeout: 15_000 }).toEqual([250, 250]);
  await expect.poll(() => place('Note')).toEqual([50, -150]);
});

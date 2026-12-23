import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const note = (id, x, y, fill) => ({ id, type: 'sticky', x, y, w: 140, h: 140, text: '', color: fill, fill });

async function openLinked(page, line = {}, { narrow = false } = {}) {
  await registerByApi(page, 'Alix Trait');
  const [from, to, id] = [randomUUID(), randomUUID(), randomUUID()];
  const objects = [narrow ? { ...note(from, -180, -90, '#ffe08a'), w: 90, h: 90 } : note(from, -360, -120, '#ffe08a'),
    narrow ? { ...note(to, 90, 60, '#bfe3ff'), w: 90, h: 90 } : note(to, 160, 60, '#bfe3ff'),
    { id, type: 'connector', x: -290, y: -50, w: 520, h: 180, points: [{ x: 0, y: 0 }, { x: 520, y: 180 }], fromId: from, toId: to,
      lineAnchors: 'outline', lineRoute: 'elbow', stroke: '#176a56', strokeWidth: 2.5, ...line }];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Connecteur façonné', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  const read = async (key = id) => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === key);
  const at = async (x, y) => {
    const box = await canvas.boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  const cursor = () => canvas.evaluate(element => element.style.cursor);
  /** Le trait passe-t-il par ce point, dans cette couleur ? */
  const drawn = (x, y, wanted) => canvas.evaluate((element, { x, y, wanted }) => {
    const ratio = element.width / element.clientWidth;
    const { data } = element.getContext('2d').getImageData((element.clientWidth / 2 + x - 3) * ratio, (element.clientHeight / 2 + y - 3) * ratio, 6 * ratio, 6 * ratio);
    for (let index = 0; index < data.length; index += 4) if (wanted.every((value, channel) => Math.abs(data[index + channel] - value) < 24)) return true;
    return false;
  }, { x, y, wanted });
  const pull = async (from, to, during) => {
    await page.mouse.move(...await at(...from));
    await page.mouse.down();
    await page.mouse.move(...await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 });
    await page.mouse.move(...await at(...to), { steps: 4 });
    await during?.();
    await page.mouse.up();
  };
  return { id, board: board.id, from, to, read, at, cursor, drawn, pull };
}

const green = [23, 106, 86], hovered = [27, 70, 168];
const sides = line => line.points.slice(2, 4).map(({ x, y }) => [x, y]);

test('la suite de gestes de la vidéo : chaque segment se tire sans poignée, jusqu’à la forme en S', async ({ page }) => {
  const board = await openLinked(page);
  let shot = 0;
  const look = name => process.env.HAND_ROUTE_SHOTS && page.screenshot({ path: `${process.env.HAND_ROUTE_SHOTS}/${++shot}-${name}.png` });
  const bar = page.getByRole('button', { name: 'Épaisseur du trait', exact: true });

  // Survol : tout le trait se colore et le curseur dit le sens permis.
  await page.mouse.move(...await board.at(-30, 40));
  await expect.poll(board.cursor).toBe('ew-resize');
  await expect.poll(() => board.drawn(-150, -50, hovered)).toBe(true);
  await expect.poll(() => board.drawn(80, 130, hovered)).toBe(true);
  await look('survol');
  await page.mouse.move(...await board.at(-150, -50));
  await expect.poll(board.cursor).toBe('ns-resize');
  await page.mouse.move(...await board.at(0, 260));
  await expect.poll(() => board.drawn(-150, -50, green)).toBe(true);

  // Un connecteur pas encore choisi se façonne du premier geste ; sa barre attend la fin.
  await board.pull([-30, 40], [-130, 40], async () => {
    await expect(bar).toBeHidden();
    await expect.poll(() => board.drawn(-130, 40, hovered)).toBe(true);
    await look('milieu-pendant');
  });
  await expect(bar).toBeVisible();
  await expect.poll(async () => (await board.read()).handRoute?.turns?.length).toBe(1);
  await look('milieu-apres');
  await board.pull([-130, 40], [60, 40]);
  await expect.poll(() => board.drawn(60, 0, hovered)).toBe(true);

  // Le bout glisse le long du côté gauche, puis passe sous l’objet.
  await board.pull([110, 130], [110, 180], () => look('arrivee-glisse'));
  await expect.poll(async () => { const line = await board.read(); return [sides(line)[1], line.handRoute.to > .8]; }).toEqual([[-1, 0], true]);
  await board.pull([110, 180], [110, 250], async () => {
    await expect.poll(() => board.drawn(230, 235, hovered)).toBe(true);
    await look('arrivee-dessous-pendant');
  });
  await expect.poll(async () => sides(await board.read())[1]).toEqual([0, 1]);
  await look('arrivee-dessous');

  // Le départ passe par le dessous, puis par le dessus dans le même geste.
  const [x, y] = [-100, -50];
  await page.mouse.move(...await board.at(x, y));
  await page.mouse.down();
  await page.mouse.move(...await board.at(x, 60), { steps: 5 });
  await expect.poll(() => board.drawn(-290, 40, hovered)).toBe(true);
  await look('depart-dessous');
  await page.mouse.move(...await board.at(x, -170), { steps: 8 });
  await expect.poll(() => board.drawn(-290, -150, hovered)).toBe(true);
  await page.mouse.up();
  await expect.poll(async () => sides(await board.read())).toEqual([[0, -1], [0, 1]]);
  await look('depart-dessus');
  await board.pull([60, 40], [-60, 40]);
  await expect.poll(async () => { const { turns } = (await board.read()).handRoute; return turns.length; }).toBe(3);
  await page.mouse.move(...await board.at(0, -260));
  await expect.poll(() => board.drawn(-60, 100, green)).toBe(true);
  expect(await board.drawn(-200, -170, green)).toBe(true);
  expect(await board.drawn(80, 250, green)).toBe(true);
  await look('forme-en-s');

  // Un geste, une annulation.
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.drawn(60, 100, green)).toBe(true);
});

test('un clic sans bouger choisit le connecteur, Échap abandonne le geste', async ({ page }) => {
  const board = await openLinked(page);
  await page.mouse.click(...await board.at(-30, 40));
  await expect(page.getByRole('button', { name: 'Épaisseur du trait', exact: true })).toBeVisible();
  await page.mouse.move(...await board.at(-30, 60));
  await page.mouse.down();
  await page.mouse.move(...await board.at(70, 60), { steps: 5 });
  await expect.poll(() => board.drawn(70, 0, hovered)).toBe(true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.mouse.move(...await board.at(0, 260));
  await expect.poll(() => board.drawn(-30, 0, green)).toBe(true);
  expect((await board.read()).handRoute).toBeUndefined();
});

test('flèches du clavier, bout rattaché au bord, puis « Tracé automatique »', async ({ page }) => {
  const board = await openLinked(page);
  await page.mouse.click(...await board.at(-30, 40));
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await board.read()).handRoute?.turns?.length).toBe(1);
  await page.keyboard.press('Shift+ArrowRight');
  await page.mouse.move(...await board.at(0, 260));
  await expect.poll(() => board.drawn(-10, 0, green)).toBe(true);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(async () => (await board.read()).handRoute.from ?? (await board.read()).handRoute.to).toBeLessThan(.5);
  // Le bout d’arrivée se lâche sur le bord du haut, entre deux points.
  const { to } = (await board.read()).handRoute;
  await board.pull([160, 60 + 140 * (to ?? .5)], [195, 66]);
  await expect.poll(async () => { const line = await board.read(); return [sides(line)[1], Math.round(line.handRoute.to * 100)]; }).toEqual([[0, -1], 25]);
  await page.getByRole('button', { name: 'Tracé automatique', exact: true }).click();
  await expect.poll(async () => { const line = await board.read(); return [line.handRoute, line.points.length]; }).toEqual([undefined, 2]);
  await expect(page.getByRole('button', { name: 'Tracé automatique', exact: true })).toBeHidden();
});

test('une autre personne voit le tracé changer pendant le geste', async ({ page, browser }) => {
  const board = await openLinked(page);
  const other = await browser.newContext({ storageState: await page.context().storageState(), viewport: page.viewportSize() });
  const second = await other.newPage();
  await withoutGuides(second);
  await openAtStartView(second, board.board);
  const canvas = second.getByTestId('board-canvas');
  const seen = (x, y) => canvas.evaluate((element, { x, y, wanted }) => {
    const ratio = element.width / element.clientWidth;
    const { data } = element.getContext('2d').getImageData((element.clientWidth / 2 + x - 3) * ratio, (element.clientHeight / 2 + y - 3) * ratio, 6 * ratio, 6 * ratio);
    for (let index = 0; index < data.length; index += 4) if (wanted.every((value, channel) => Math.abs(data[index + channel] - value) < 24)) return true;
    return false;
  }, { x, y, wanted: green });
  await expect.poll(() => seen(-30, 40)).toBe(true);
  await board.pull([-30, 40], [70, 40], async () => {
    await expect.poll(() => seen(70, 40)).toBe(true);
    expect((await board.read()).handRoute).toBeUndefined();
  });
  await expect.poll(() => seen(70, 40)).toBe(true);
  await other.close();
});

test.describe('au doigt', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test('le segment d’un connecteur choisi se tire, avec une prise plus large', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Les touchers simulés passent par CDP.');
    const board = await openLinked(page, {}, { narrow: true });
    await page.touchscreen.tap(...await board.at(0, 30));
    await expect(page.getByRole('button', { name: 'Épaisseur du trait', exact: true })).toBeVisible();
    const touch = await page.context().newCDPSession(page);
    const send = async (type, ...point) => { const [x, y] = point.length ? await board.at(...point) : []; await touch.send('Input.dispatchTouchEvent', { type, touchPoints: point.length ? [{ x, y }] : [] }); };
    await send('touchStart', 10, 30);
    for (const x of [18, 28, 40, 50]) await send('touchMove', x, 30);
    if (process.env.HAND_ROUTE_SHOTS) await page.screenshot({ path: `${process.env.HAND_ROUTE_SHOTS}/doigt.png` });
    await send('touchEnd');
    await expect.poll(async () => (await board.read()).handRoute?.turns?.length).toBe(1);
  });
});

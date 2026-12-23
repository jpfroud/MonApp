import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openAtStartView, openExport, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const button = (where, name) => where.getByRole('button', { name, exact: true });
const choose = async (page, menu, choice) => {
  await button(page, menu).click();
  await page.getByRole('menuitemradio', { name: choice, exact: true }).click();
};

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Trait');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Traits et formes', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const read = async key => (await all()).find(object => object.id === key);
  const at = async (x, y) => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  /** Pixels opaques d’une couleur autour d’un point du canevas. */
  const painted = async (x, y, [red, green, blue], radius = 3) => page.getByTestId('board-canvas').evaluate((canvas, { x, y, wanted, radius }) => {
    const ratio = canvas.width / canvas.clientWidth, size = Math.round(2 * radius * ratio);
    const { data } = canvas.getContext('2d').getImageData((canvas.clientWidth / 2 + x - radius) * ratio, (canvas.clientHeight / 2 + y - radius) * ratio, size, size);
    let count = 0;
    for (let index = 0; index < data.length; index += 4) if (wanted.every((value, channel) => Math.abs(data[index + channel] - value) < 24)) count++;
    return count / (data.length / 4);
  }, { x, y, wanted: [red, green, blue], radius });
  return { id, all, read, at, painted };
}

const link = more => ({ id: randomUUID(), type: 'connector', x: -200, y: 0, w: 400, h: 0, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], stroke: '#176a56', strokeWidth: 2.5, ...more });

test('une liaison prend un bout varié et des tirets espacés, puis revient', async ({ page }) => {
  const line = link();
  const { read, at, painted } = await openBoard(page, [line]);
  await page.mouse.click(...await at(-100, 0));
  await choose(page, 'Arrivée du trait', 'Cercle');
  await expect.poll(async () => (await read(line.id)).endTip).toBe('circle');
  await choose(page, 'Départ du trait', 'Triangle vide');
  await choose(page, 'Style du trait', 'Tirets espacés');
  await expect.poll(() => read(line.id)).toMatchObject({ lineStartArrow: 'arrow', startTip: 'open-triangle', lineEndArrow: 'arrow', endTip: 'circle', linePattern: 'dashed', dashGap: 'wide' });
  await page.mouse.click(...await at(0, 260));
  await expect.poll(() => painted(194, 0, [23, 106, 86], 2), 'le cercle est plein').toBeGreaterThan(0.8);
  await expect.poll(() => painted(-191, 0, [23, 106, 86], 1), 'le triangle est vide').toBeLessThan(0.2);
  await page.mouse.click(...await at(-100, 0));
  await choose(page, 'Arrivée du trait', 'Flèche');
  await expect.poll(async () => (await read(line.id)).endTip).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(line.id)).endTip).toBe('circle');
  for (let step = 0; step < 3; step++) await page.keyboard.press('Control+z');
  await expect.poll(async () => { const { startTip, endTip, dashGap } = await read(line.id); return [startTip, endTip, dashGap]; }).toEqual([undefined, undefined, undefined]);
});

test('une courbe se tire par son milieu, s’annule d’un coup et se règle sans glisser', async ({ page }) => {
  const line = link({ lineRoute: 'curve' });
  const { read, at, painted } = await openBoard(page, [line]);
  await page.mouse.click(...await at(-100, 0));
  await expect(button(page, 'Courbure')).toBeVisible();
  const pull = async (from, to) => {
    await page.mouse.move(...await at(...from));
    await page.mouse.down();
    await page.mouse.move(...await at(...to), { steps: 5 });
  };
  await pull([0, 0], [0, 120]);
  await page.mouse.up();
  await expect.poll(async () => (await read(line.id)).bend?.y).toBeCloseTo(0.3, 1);
  expect(await read(line.id)).toMatchObject({ x: -200, y: 0, w: 400, h: 0 });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(line.id)).bend).toBeUndefined();
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await read(line.id)).bend?.y).toBeCloseTo(0.3, 1);
  // Échap ne garde rien ; relâchée près de son tracé d’origine, la courbe y revient.
  const { bend } = await read(line.id);
  await pull([0, 120], [0, -80]);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect((await read(line.id)).bend).toEqual(bend);
  await pull([0, 120], [2, 3]);
  await page.mouse.up();
  await expect.poll(async () => (await read(line.id)).bend).toBeUndefined();
  await choose(page, 'Courbure', 'Bombée d’un côté');
  await expect.poll(async () => (await read(line.id)).bend).toEqual({ x: 0, y: -0.35 });
  await page.mouse.click(...await at(0, 260));
  await expect.poll(() => painted(0, -140, [23, 106, 86], 1)).toBeGreaterThan(0.5);
});

test('les bouts d’une ligne choisie sont pleins sur un objet et blancs dans le vide', async ({ page }) => {
  const box = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -300, y: -50, w: 100, h: 100, fill: '#ffffff', stroke: '#334455' };
  const line = link({ fromId: box.id, lineAnchors: 'outline' });
  const { at, painted } = await openBoard(page, [box, line]);
  await page.mouse.click(...await at(-60, 0));
  await expect(button(page, 'Arrivée du trait')).toBeVisible();
  await expect.poll(() => painted(-200, 0, [47, 102, 232], 2)).toBeGreaterThan(0.8);
  await expect.poll(() => painted(200, 0, [255, 255, 255], 2)).toBeGreaterThan(0.8);
});

test('un cylindre se cherche, se pose, se change en bulle et s’exporte', async ({ page }) => {
  const { all } = await openBoard(page, []);
  await button(page, 'Formes et connecteurs').click();
  const panel = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
  await panel.getByRole('searchbox', { name: 'Rechercher une forme' }).fill('database');
  await button(panel, 'Cylindre').click();
  await expect.poll(async () => (await all())[0]).toMatchObject({ type: 'rect', shape: 'rectangle', figure: 'cylinder', w: 120, h: 136 });
  await button(page, 'Changer de type').click();
  await button(page.getByRole('group', { name: 'Bulles, flèches et bannières', exact: true }), 'Bulle ronde, pointe à gauche').click();
  await expect.poll(async () => (await all())[0]).toMatchObject({ shape: 'ellipse', figure: 'bubble-round-left' });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all())[0]).toMatchObject({ shape: 'rectangle', figure: 'cylinder' });
  await button(page, 'Changer de type').click();
  await button(page.getByRole('group', { name: 'Formes', exact: true }), 'Étoile').click();
  await expect.poll(async () => { const [{ shape, figure }] = await all(); return [shape, figure]; }).toEqual(['star', undefined]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all())[0].figure).toBe('cylinder');
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter en SVG');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/<polygon[^>]*>[\s\S]*<polyline[^>]*fill="none"/u);
});

test('les familles de formes sont complètes ; des accolades se posent sans fond et une flèche garde sa pointe', async ({ page }) => {
  const { all } = await openBoard(page, []);
  await button(page, 'Formes et connecteurs').click();
  const panel = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
  const search = panel.getByRole('searchbox', { name: 'Rechercher une forme' });
  await search.fill('accolades');
  await button(panel, 'Accolades avec texte').click();
  await expect.poll(async () => (await all())[0]).toMatchObject({ type: 'rect', shape: 'rectangle', figure: 'braces', fill: '#ffffff00' });
  await button(page, 'Changer de type').click();
  for (const [family, count] of [['Formes', 12], ['Organigramme', 20], ['Bulles, flèches et bannières', 19]]) {
    await expect(page.getByRole('group', { name: family, exact: true }).getByRole('button')).toHaveCount(count);
  }
  await button(page.getByRole('group', { name: 'Bulles, flèches et bannières', exact: true }), 'Flèche vers la gauche').click();
  await expect.poll(async () => (await all())[0]).toMatchObject({ shape: 'rectangle', figure: 'arrow-left' });
  await button(page, 'Changer de type').click();
  await button(page.getByRole('group', { name: 'Organigramme', exact: true }), 'Documents').click();
  await expect.poll(async () => (await all())[0].figure).toBe('documents');
  for (const format of ['SVG', 'PNG', 'PDF']) {
    await button(page, 'Options du tableau').click();
    await openExport(page, `Exporter en ${format}`);
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, `Exporter en ${format}`).click()]);
    const file = await readFile(await download.path());
    expect(file.length).toBeGreaterThan(500);
    if (format === 'SVG') expect(file.toString()).toMatch(/<polygon[^>]*>[\s\S]*<polyline[^>]*fill="none"/u);
  }
});

test('un symbole d’infrastructure se cherche, puis se pose comme une icône reconnue', async ({ page }) => {
  const { all } = await openBoard(page, []);
  await button(page, 'Formes et connecteurs').click();
  const panel = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
  await panel.locator('summary', { hasText: 'Infrastructure' }).click();
  await expect(panel.getByRole('group', { name: 'Infrastructure', exact: true }).locator('button:has(svg)')).toHaveCount(28);
  await panel.getByRole('searchbox', { name: 'Rechercher une forme' }).fill('firewall');
  await expect(panel.getByText('Aucune forme trouvée.')).toHaveCount(0);
  await button(panel, 'Pare-feu').click();
  await expect.poll(async () => (await all())[0]).toMatchObject({ type: 'image', imageAlt: 'Pare-feu', w: 72, h: 72 });
  await expect(button(page, 'Couleur du pictogramme')).toBeVisible();
});

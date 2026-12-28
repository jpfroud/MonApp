// Gestes attendus de qui vient de Mural : verrous, fond d’atelier, raccourcis de création, post-it dessiné, plan.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const shape = (type, text, x, extra = {}) => ({ id: randomUUID(), type, text, x, y: -60, w: 120, h: 120, ...extra });
async function open(page, objects, name = 'Camille') {
  await registerByApi(page, name);
  const created = await page.request.post('/api/boards/import', { data: { name: 'Gestes', objects } });
  expect(created.status(), await created.text()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id, at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects,
    find: async text => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.text === text) };
}
const drag = async (page, from, to) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + 20, from[1] + 10, { steps: 2 });
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
};

test('Maj et glisser depuis un fond verrouillé trace un cadre ; sans mouvement, le fond se choisit', async ({ page }) => {
  const b = await open(page, [shape('rect', 'Fond', -400, { y: -300, w: 800, h: 600, locked: true }), shape('sticky', 'A', -200), shape('sticky', 'B', 40)]);
  await page.keyboard.down('Shift');
  await drag(page, b.at(-300, -150), b.at(200, 150));
  await page.keyboard.up('Shift');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => [(await b.find('A')).x > -200, (await b.find('B')).x > 40, (await b.find('Fond')).x]).toEqual([true, true, -400]);
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift');
  await page.mouse.click(...b.at(-350, -250));
  await page.keyboard.up('Shift');
  await expect(page.locator('.object-bar').getByRole('button', { name: 'Options de verrouillage', exact: true })).toBeVisible();
});

test('Ctrl+Maj+clic suffit à qui anime pour déplacer un objet verrouillé ; un membre reste devant le verrou', async ({ page, browser }) => {
  const b = await open(page, [shape('rect', 'Décor', -300, { locked: true })]);
  const pick = async (view, point) => { await view.keyboard.down('Control'); await view.keyboard.down('Shift'); await view.mouse.click(...point); await view.keyboard.up('Shift'); await view.keyboard.up('Control'); };
  await pick(page, b.at(-240, 0));
  await drag(page, b.at(-240, 0), b.at(-40, 160));
  await expect.poll(async () => { const { x, y, locked } = await b.find('Décor'); return [Math.abs(x + 100) < 12, Math.abs(y - 100) < 12, locked]; }).toEqual([true, true, true]);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    await grantByApi(page, b.id, await registerByApi(member, 'Membre'), 'editor');
    await openAtStartView(member, b.id, undefined, page);
    const before = await b.find('Décor');
    await pick(member, b.at(-40, 160));
    await drag(member, b.at(-40, 160), b.at(200, 0));
    await expect(member.locator('.toast')).toContainText('verrouillé');
    expect(await b.find('Décor')).toMatchObject({ x: before.x, y: before.y });
    // Couper lui est refusé aussi, avec un message.
    await member.keyboard.press('Escape');
    await member.mouse.click(...b.at(-40, 160));
    await member.keyboard.press('Control+x');
    await expect(member.getByRole('status').filter({ hasText: 'Déverrouillez les objets pour couper la sélection.' })).toBeVisible();
    expect(await b.find('Décor')).toMatchObject({ x: before.x, y: before.y, locked: true });
  } finally { await context.close(); }
});

test('Ctrl+X coupe un objet verrouillé pour qui anime, et Ctrl+V le rend', async ({ page }) => {
  const b = await open(page, [shape('rect', 'Décor', -300, { locked: true })]);
  await page.mouse.click(...b.at(-240, 0));
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await b.objects()).length).toBe(0);
  await page.mouse.move(...b.at(200, 100));
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await b.objects()).map(({ text }) => text)).toEqual(['Décor']);
});

test('Ctrl+Alt+N répété pose des post-it côte à côte ; deux traits non plus ne se cachent pas', async ({ page }) => {
  const b = await open(page, []);
  for (const wanted of [1, 2, 3]) {
    await page.getByTestId('board-canvas').press('Control+Alt+n');
    await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
    await page.keyboard.type(`Note ${wanted}`);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await b.objects()).filter(({ text }) => text === `Note ${wanted}`).length).toBe(1);
  }
  const notes = await b.objects();
  for (const [index, one] of notes.entries()) for (const other of notes.slice(index + 1)) {
    expect(one.x + one.w <= other.x || other.x + other.w <= one.x || one.y + one.h <= other.y || other.y + other.h <= one.y, JSON.stringify([one, other])).toBe(true);
  }
  await page.keyboard.press('Escape');
  for (const wanted of [1, 2]) {
    await page.getByTestId('board-canvas').press('Control+Alt+l');
    await expect.poll(async () => (await b.objects()).length).toBe(3 + wanted);
  }
  const [first, second] = (await b.objects()).filter(({ type }) => type !== 'sticky');
  expect([first.x, first.y]).not.toEqual([second.x, second.y]);
});

test('la barre d’un post-it dessiné ouvre son croquis au lieu de la mise en forme d’un texte', async ({ page }) => {
  const b = await open(page, [shape('sticky', '', -60, { stickySketch: [[[200, 200], [800, 800]]] })]);
  await page.mouse.click(...b.at(0, 40));
  const bar = page.locator('.object-bar');
  await expect(bar.getByRole('button', { name: 'Modifier le croquis', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Gras', exact: false })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('barre-croquis.png') });
  await bar.getByRole('button', { name: 'Modifier le croquis', exact: true }).click();
  await expect(page.getByRole('button', { name: /Gomme/u }).first()).toBeVisible();
});

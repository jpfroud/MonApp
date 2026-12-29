import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, openAtStartView, registerByApi } from './support.mjs';
import { fingers } from './touch-support.mjs';

const phone = { width: 390, height: 844 };
test.use({ viewport: phone, hasTouch: true, serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', locale: 'fr-FR' });
const canvas = page => page.getByTestId('board-canvas');
const chromium = page => page.context().browser().browserType().name() === 'chromium';

async function board(page, objects) {
  await registerByApi(page, 'Anne Doigt');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Doigt', objects } })).json();
  await openAtStartView(page, id);
  const box = await canvas(page).boundingBox();
  return { id, at: (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y }),
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects,
    view: () => page.evaluate(id => { const key = Object.keys(localStorage).find(name => name.startsWith('canevif:last-views:')); return key && JSON.parse(localStorage.getItem(key))[id]?.slice(0, 2).map(Math.round); }, id) };
}
async function drag(page, from, to) {
  const touch = await fingers(page);
  await touch.down(from);
  for (const step of [.2, .5, .8, 1]) { await touch.move({ x: from.x + (to.x - from.x) * step, y: from.y + (to.y - from.y) * step }); await page.waitForTimeout(20); }
  await touch.up();
}

test('glisser depuis un objet verrouillé déplace la vue et ne choisit rien (H58)', async ({ page }) => {
  const { at, view, objects } = await board(page, [{ id: randomUUID(), type: 'rect', x: -600, y: -600, w: 1200, h: 1200, text: 'Fond', locked: true }]);
  await drag(page, at(60, 80), at(-60, -80));
  await expect.poll(async () => { const [x, y] = await view() ?? []; return Math.abs(x - 120) < 14 && Math.abs(y - 160) < 14; }).toBe(true);
  await expect(page.locator('.canevif-canvas__selection-toolbar')).toHaveCount(0);
  expect((await objects())[0]).toMatchObject({ x: -600, y: -600 });
  // Un simple toucher le choisit toujours.
  await page.touchscreen.tap(at(0, 0).x, at(0, 0).y);
  await expect(page.locator('.canevif-canvas__selection-toolbar')).toBeVisible();
});

test('glisser depuis le trait d’une branche de carte mentale déplace la vue (H18)', async ({ page }) => {
  const root = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x: -160, y: -40, w: 100, h: 80, text: 'Racine', mindMapParentId: null };
  const { at, view } = await board(page, [root, { ...root, id: randomUUID(), x: 60, text: 'Idée', mindMapParentId: root.id }]);
  await drag(page, at(0, 0), at(-90, -140));
  await expect.poll(async () => { const [x, y] = await view() ?? []; return Math.abs(x - 90) < 14 && Math.abs(y - 140) < 14; }).toBe(true);
});

for (const [name, tile] of [['Formes et connecteurs', page => page.locator('#shapes-panel .tool-panel__grid button').nth(1)], ['Images', page => page.locator('#images-panel .tool-panel__grid--emoji button').nth(1)]]) {
  test(`balayer depuis une tuile de « ${name} » fait défiler, sans rien poser (H79)`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 560 });
    const { objects, at } = await board(page, []);
    await page.getByRole('button', { name, exact: true }).click();
    // Toutes les rubriques ouvertes, la liste dépasse le volet.
    await page.evaluate(() => { for (const section of document.querySelectorAll('.tool-panel details')) section.open = true; });
    if (name === 'Images') await page.getByRole('button', { name: 'Émojis', exact: true }).click();
    const start = tile(page);
    await start.scrollIntoViewIfNeeded();
    const list = start.locator('xpath=ancestor::*[contains(@class,"tool-panel__body")]');
    const before = await list.evaluate(element => element.scrollTop);
    expect(await list.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeGreaterThan(60);
    const box = await start.boundingBox();
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await drag(page, from, { x: from.x + 4, y: Math.max(20, from.y - 130) });
    if (chromium(page)) await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(before + 30);
    await drag(page, await (async () => { const next = await start.boundingBox(); return { x: next.x + next.width / 2, y: Math.max(next.y + next.height / 2, 60) }; })(), at(0, 0));
    await page.waitForTimeout(300);
    expect(await objects()).toEqual([]);
  });
}

test('la paume posée pendant un croquis au stylet ne coupe ni ne ferme rien (H11)', async ({ page }) => {
  const note = { id: randomUUID(), type: 'sticky', text: '', x: -100, y: -160, w: 200, h: 200, color: '#f4d284', stickySketch: [[[100, 100], [400, 100]]] };
  await page.setViewportSize({ width: 1024, height: 900 });
  const { at, objects } = await board(page, [note]);
  const menuAt = at(0, -60);
  await page.mouse.click(menuAt.x, menuAt.y, { button: 'right' });
  await (await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le croquis')).click();
  const tools = page.getByRole('group', { name: 'Outils du croquis sur le post-it', exact: true });
  await expect(tools).toBeVisible();
  const send = (type, kind, point) => canvas(page).evaluate((surface, { type, kind, point }) => {
    if (!surface.palmReady) Object.assign(surface, { palmReady: true, setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} });
    surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: kind, pointerId: kind === 'pen' ? 91 : 71, isPrimary: true,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: point.x, clientY: point.y }));
  }, { type, kind, point });
  const stroke = async (y, palm) => {
    await send('pointerdown', 'pen', at(-70, y));
    if (palm) await palm();
    for (const x of [-40, 0, 40, 70]) await send('pointermove', 'pen', at(x, y + 8));
    await send('pointerup', 'pen', at(70, y + 8));
  };
  await stroke(-60);
  // La paume arrive d’abord, hors de la note ; le stylet écrit ; la paume repart.
  await send('pointerdown', 'touch', at(220, 60));
  await stroke(-20);
  await send('pointerup', 'touch', at(220, 60));
  await expect(tools).toBeVisible();
  await tools.getByRole('button', { name: /^Terminer/u }).click();
  await expect.poll(async () => (await objects())[0].stickySketch.length).toBe(3);
  expect((await objects())[0].stickySketch.at(-1).length).toBeGreaterThan(2);
});

test('les commandes du guide de démarrage tiennent dans la fenêtre au doigt (H19)', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 844 });
  await board(page, []);
  await page.getByRole('button', { name: 'Aide', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Guide de démarrage' }).click();
  const guide = page.getByRole('region', { name: 'Guide de démarrage', exact: true });
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const [outer, next] = await Promise.all([guide.boundingBox(), guide.getByRole('button', { name: 'Suivant', exact: true }).boundingBox()]);
    expect(next.x + next.width, `${width} px`).toBeLessThanOrEqual(outer.x + outer.width);
    expect(outer.x + outer.width).toBeLessThanOrEqual(width);
  }
});

test('au doigt, les modèles s’ouvrent sans le clavier et parlent de toucher (H62)', async ({ page }) => {
  await board(page, []);
  await page.getByRole('button', { name: /^Plus d’outils/u }).click();
  await page.getByRole('button', { name: 'Modèles', exact: true }).or(page.getByRole('menuitem', { name: 'Modèles', exact: true })).first().click();
  const dialog = page.getByRole('dialog', { name: 'Modèles', exact: true });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.activeElement.matches('input, textarea'))).toBe(false);
  await expect(dialog.getByText('Cliquez')).toHaveCount(0);
});

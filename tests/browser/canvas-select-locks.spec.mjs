import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, registerByApi, selectFromSearch, showObjectProperties } from './support.mjs';

test('select all separates editable objects from explicitly included locks', async ({ page }) => {
  await registerByApi(page, 'Malo Sélection');
  const groupId = randomUUID();
  const note = (text, x, details = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: -70, w: 105, h: 95, ...details });
  const objects = [
    note('Proposition', -380), note('Question ouverte', -250),
    note('Consigne verrouillée', -120, { locked: true }),
    note('Élément du groupe', 20, { groupId }),
    note('Verrou du groupe', 150, { groupId, locked: true }),
    note('Hors du canevas', 7900),
    note('Transparent', 380, { opacity: 0 }),
  ];
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Sélection et verrous', objects },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const bounded = await page.request.patch(path + '/appearance/canvas-bounds', {
    headers: { 'X-Canevif-Account': user.id },
    data: { expectedVersion: 0, bounds: { width: 12000, height: 6000 }, draftScope },
  });
  expect(bounded.status()).toBe(200);
  const before = await (await page.request.get(path)).json();

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await selectFromSearch(page, /Proposition/);
  const properties = await showObjectProperties(page);
  await canvas.press('Control+a');
  await expect(properties.getByText('2 objets', { exact: true })).toBeVisible();
  await canvas.press('Control+Shift+a');
  await expect(properties.getByText('5 objets', { exact: true })).toBeVisible();
  await canvas.press('Control+a');
  await expect(properties.getByText('2 objets', { exact: true })).toBeVisible();
  const after = await (await page.request.get(path)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('Ctrl and Command toggle complete groups and extend a marquee without implicit locks', async ({ page }) => {
  await page.setViewportSize({ width: 1540, height: 900 });
  await registerByApi(page, 'Sélection au pointeur');
  const groupId = randomUUID();
  const guarded = randomUUID();
  const note = (x, extra = {}) => ({ id: randomUUID(), type: 'sticky', text: 'Idée', x, y: -45, w: 80, h: 90, ...extra });
  const objects = [note(-440), note(-320), note(-200, { groupId }), note(-80, { groupId }),
    note(40, { locked: true }), note(160, { groupId: guarded }), note(280, { groupId: guarded, locked: true }),
    note(400, { opacity: 0 })];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Gestes de sélection', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = '/api/boards/' + board.id;
  const snapshot = async () => (await page.request.get(path)).json();
  const start = await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  const before = await snapshot();
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  const count = async n => {
    if (!await properties.isVisible()) {
      // Un pointeur resté sous le menu ouvrirait un autre sous-menu.
      await page.mouse.move(700, 150);
      await canvas.press('Shift+F10');
      await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
    }
    await expect(properties.getByText(n + ' objets', { exact: true })).toBeVisible();
  };
  const center = async () => {
    const box = await canvas.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const modified = async (keys, run) => {
    for (const key of keys) await page.keyboard.down(key);
    try { await run(); }
    finally { for (const key of [...keys].reverse()) await page.keyboard.up(key); }
  };
  const click = (index, keys = []) => modified(keys, async () => {
    const point = await center();
    await page.mouse.click(point.x + objects[index].x + 40, point.y);
  });
  const marquee = (left, right, keys = []) => modified(keys, async () => {
    const point = await center();
    await page.mouse.move(point.x + left, point.y - 145);
    await page.mouse.down();
    try { await page.mouse.move(point.x + right, point.y + 120, { steps: 6 }); }
    finally { await page.mouse.up(); }
  });

  await click(0);
  await showObjectProperties(page);
  await click(1, ['Control']);
  await count(2);
  await modified(['Control'], async () => {
    const point = await center();
    const x = point.x + objects[0].x + 40;
    await page.mouse.move(x, point.y);
    await page.mouse.down();
    try {
      await page.mouse.move(x, point.y + 75, { steps: 3 });
      await page.mouse.move(x, point.y, { steps: 3 });
    } finally { await page.mouse.up(); }
  });
  await count(2);
  await click(2, ['Meta']);
  await count(4);
  await click(3, ['Control']);
  await count(2);
  await marquee(-225, -100, ['Meta']);
  await count(4);
  await marquee(-465, 490);
  await count(4);
  await marquee(15, 267, ['Control', 'Shift']);
  await count(7);
  await marquee(-465, -220);
  await count(2);
  await marquee(-225, 490, ['Control']);
  await count(4);
  await click(4, ['Meta', 'Shift']);
  await count(5);
  await click(4, ['Control', 'Shift']);
  await count(4);
  const after = await snapshot();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('un survol en attente ne referme pas le sous-menu ouvert au clavier', async ({ page }) => {
  await registerByApi(page, 'Lou Menu');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Sous-menu au clavier',
    objects: [{ id: randomUUID(), type: 'sticky', text: 'Consigne', x: 0, y: 0, w: 160, h: 160 }] } });
  expect(imported.status()).toBe(201);
  await page.goto(`/?board=${(await imported.json()).board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await selectFromSearch(page, /Consigne/);
  await page.getByTestId('board-canvas').press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  const folder = menu.getByRole('menuitem', { name: 'Organiser', exact: true });
  // Le survol et la touche partent dans la même tâche : le délai du survol est encore en attente.
  await folder.evaluate(element => {
    const link = [...element.closest('[role=menu]').querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Copier le lien');
    link.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    element.focus();
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  });
  const submenu = menu.getByRole('menu', { name: 'Organiser', exact: true });
  await expect(submenu).toBeVisible();
  // Au-delà des 260 ms du survol.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
  await expect(submenu).toBeVisible();
});

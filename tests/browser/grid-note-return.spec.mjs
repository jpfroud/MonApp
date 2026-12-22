import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { gridBoard, names } from './grid-note-support.mjs';
import { openAtStartView } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const area = { x: -400, y: -250, w: 600, size: 160 };
const without = (...texts) => names.filter(name => !texts.includes(name));

test('un post-it revient à côté d’une grille verrouillée depuis, et dans le tableau si elle a disparu', async ({ page, request, baseURL }) => {
  const f = await gridBoard(page, area);
  await openAtStartView(page, f.id);
  const other = await f.guest(request, baseURL);
  const grid = await f.find('Idées');

  await f.select('Deux');
  await page.keyboard.press('Delete');
  await f.expectOrder(...without('Deux'));
  expect((await other.operate({ kind: 'update', objectId: grid.id, patch: { locked: true } })).type).toBe('op');
  await f.undo();
  await expect.poll(async () => (await f.find('Deux'))?.x).toBeGreaterThanOrEqual(grid.x + grid.w);
  expect((await f.find('Deux')).frameParentId).toBeUndefined();
  await expect(page.getByText('La zone en grille ne peut pas reprendre cet objet : il est revenu à côté.')).toBeVisible();
  await f.expectOrder(...without('Deux'));
  expect((await other.operate({ kind: 'update', objectId: grid.id, patch: { locked: false } })).type).toBe('op');

  // Plusieurs à la fois, puis la grille redevient une zone libre et part : une seule annulation les rend tous.
  await f.select('Un', 'Trois');
  await page.keyboard.press('Delete');
  await f.expectOrder(...without('Un', 'Deux', 'Trois'));
  const { draftScope, revision, objects } = await f.read();
  const current = objects.find(object => object.id === grid.id);
  const removed = await page.request.post(`${f.path}/grid-areas`, { headers: { 'X-MonApp-Account': f.user.id }, data: { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: grid.id, expected: { x: current.x, y: current.y, w: current.w, h: current.h, text: current.text, noteIds: current.gridArea.noteIds }, next: null }],
    notes: current.gridArea.noteIds.map(id => { const { x, y, w, h } = objects.find(object => object.id === id);
      return { id, expected: { x, y, w, h, parentId: grid.id }, outside: { x, y, parentId: null } }; }) } });
  expect(removed.status(), await removed.text()).toBe(200);
  await f.undo();
  await expect.poll(async () => (await f.read()).objects.map(object => object.text).sort()).toEqual([...names].sort());
  await f.redo();
  await expect.poll(async () => (await f.read()).objects.map(object => object.text).sort()).toEqual(without('Un', 'Trois').sort());
  await other.close();
});

test('un post-it en gras se supprime, se coupe et revient avec son style, même sans sa grille', async ({ page, request, baseURL }) => {
  const f = await gridBoard(page, area);
  await openAtStartView(page, f.id);
  const other = await f.guest(request, baseURL);
  const bold = async () => (await page.evaluate(({ id, account }) => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${id}/live?account=${account}&richText=1`);
    setTimeout(() => reject(new Error('instantané absent')), 4000);
    socket.addEventListener('message', ({ data }) => { const entry = JSON.parse(data); if (entry.type === 'snapshot') { socket.close(); resolve(entry.textFormats); } });
  }), { id: f.id, account: f.user.id })).filter(entry => entry.format.label.runs.some(run => run.bold)).map(entry => entry.objectId);
  const { id } = await f.find('Trois');
  await page.mouse.dblclick(...await f.point('Trois'));
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(page.getByRole('button', { name: 'Gras', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect.poll(bold).toEqual([id]);

  for (const keys of ['Delete', 'ControlOrMeta+x']) {
    await f.select('Trois');
    await page.keyboard.press(keys);
    await f.expectOrder(...without('Trois'));
    await f.undo();
    await f.expectOrder(...names);
    expect(await bold()).toEqual([id]);
  }
  await f.select('Trois');
  await page.keyboard.press('Delete');
  await f.expectOrder(...without('Trois'));
  const grid = await f.find('Idées');
  expect((await other.operate({ kind: 'update', objectId: grid.id, patch: { locked: true } })).type).toBe('op');
  await f.undo();
  await expect.poll(async () => (await f.find('Trois'))?.x).toBeGreaterThanOrEqual(grid.x + grid.w);
  expect(await bold()).toEqual([id]);
  await expect(page.getByText('La zone ne peut pas reprendre ce contenu : il est revenu à côté.')).toBeVisible();
  await other.close();
});

test('rétablir une suppression retire les post-it encore là quand quelqu’un en a déjà retiré un', async ({ page, request, baseURL }) => {
  const f = await gridBoard(page, area);
  await openAtStartView(page, f.id);
  const other = await f.guest(request, baseURL);
  await f.select('Un', 'Quatre', 'Sept');
  await page.keyboard.press('Delete');
  await f.expectOrder(...without('Un', 'Quatre', 'Sept'));
  await f.undo();
  await f.expectOrder(...names);
  expect((await other.operate({ kind: 'delete', objectId: (await f.find('Quatre')).id })).type).toBe('op');
  await f.expectOrder(...without('Quatre'));
  await f.redo();
  await f.expectOrder(...without('Un', 'Quatre', 'Sept'));
  await f.undo();
  await f.expectOrder(...names);
  await other.close();
});

test('l’une supprime pendant que l’autre déplace : les deux gestes restent', async ({ page, request, baseURL }) => {
  const f = await gridBoard(page, area);
  await openAtStartView(page, f.id);
  const other = await f.guest(request, baseURL);
  const grid = await f.find('Idées');
  const dragWhileRemoving = async ([fromX, fromY], [toX, toY], text) => {
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 4 });
    expect((await other.operate({ kind: 'delete', objectId: (await f.find(text)).id })).type).toBe('op');
    await page.mouse.move(toX, toY, { steps: 4 });
    await page.mouse.up();
  };
  // La grille entière, prise par sa bordure.
  const [x, y] = await f.point('Un');
  await dragWhileRemoving([x - 95, y], [x - 45, y + 40], 'Deux');
  await expect.poll(async () => { const moved = await f.find('Idées'); return [moved.x - grid.x, moved.y - grid.y]; }).toEqual([50, 40]);
  await f.expectOrder(...without('Deux'));
  // Un post-it de la grille, posé après le dernier, qui avance d’une case pendant le geste.
  const [left, top] = await f.point('Six');
  await dragWhileRemoving(await f.point('Quatre'), [left + 30, top], 'Trois');
  await f.expectOrder('Un', 'Cinq', 'Six', 'Sept', 'Quatre');
  await expect(page.getByText('L’objet a changé. Vérifiez sa position et réessayez.')).toHaveCount(0);
  await other.close();
});

test('sans connexion, la suppression et l’annulation attendent au lieu de se perdre', async ({ page, context }) => {
  const f = await gridBoard(page, area);
  let cut = () => {};
  let refused = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (refused) { socket.close({ code: 1001 }); return; }
    socket.connectToServer();
    cut = () => { refused = true; socket.close({ code: 1001 }); };
  });
  await openAtStartView(page, f.id);
  await f.select('Deux');
  await page.keyboard.press('Delete');
  await f.expectOrder(...without('Deux'));
  await context.route('**/api/health', route => route.continue());
  cut();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await f.undo();
  await expect(page.getByText('Reconnectez le tableau pour rendre sa place à ce post-it dans la grille.')).toBeVisible();
  await f.select('Quatre');
  await page.keyboard.press('Delete');
  await expect(page.getByText('Reconnectez le tableau pour supprimer un post-it de la grille.')).toBeVisible();
  refused = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 15_000 });
  await f.expectOrder(...without('Deux'));
  await f.undo();
  await f.expectOrder(...names);
});

test('annuler l’ajout d’un post-it retire ce post-it, même si la grille a changé depuis', async ({ page, request, baseURL }) => {
  const f = await gridBoard(page, area);
  await openAtStartView(page, f.id);
  const other = await f.guest(request, baseURL);
  await page.mouse.dblclick(...await f.point('Sept'));
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await f.find('Idées')).gridArea.noteIds.length).toBe(names.length + 1);
  await page.keyboard.type('Huit');
  await page.keyboard.press('Escape');
  await f.expectOrder(...names, 'Huit');
  expect((await other.operate({ kind: 'delete', objectId: (await f.find('Un')).id })).type).toBe('op');
  await f.expectOrder(...without('Un'), 'Huit');
  await f.undo();
  await expect.poll(async () => (await f.find('Huit'))?.text).toBeUndefined();
  await f.undo();
  await f.expectOrder(...without('Un'));
  await f.redo();
  await expect.poll(async () => (await f.find('Idées')).gridArea.noteIds.length).toBe(names.length);
  await f.redo();
  await f.expectOrder(...without('Un'), 'Huit');
  await other.close();
});

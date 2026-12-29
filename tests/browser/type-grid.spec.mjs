import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const choice = (page, name) => bar(page).getByRole('menuitem', { name, exact: true });
const openTypes = page => button(bar(page), 'Changer de type').click();

async function openBoard(page, objects) {
  await registerByApi(page, 'Camille Types');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Types', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  const scene = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { scene, click: (x, y) => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 + y) };
}

test('un titre devient n’importe quelle forme depuis la grille, puis un post-it, et tout s’annule', async ({ page }) => {
  const title = { id: randomUUID(), type: 'text', text: 'Titre', fontSize: 40, x: -90, y: -40, w: 180, h: 80 };
  const { scene, click } = await openBoard(page, [title]);
  const [before] = await scene();
  await click(0, 0);
  await openTypes(page);
  const grid = page.getByRole('menu', { name: 'Changer de type', exact: true });
  await expect(grid.getByRole('menuitemradio', { name: 'Paragraphe', exact: true })).toBeChecked();
  for (const [family, count] of [['Formes', 12], ['Organigramme', 20], ['Bulles, flèches et bannières', 19]]) {
    await expect(grid.getByRole('group', { name: family, exact: true }).getByRole('menuitem')).toHaveCount(count);
  }
  await page.screenshot({ path: test.info().outputPath('types-titre.png') });
  await choice(page, 'Nuage').click();
  await expect.poll(async () => (await scene())[0]).toMatchObject({ type: 'rect', shape: 'ellipse', figure: 'cloud', text: 'Titre', fontSize: 40 });
  await openTypes(page);
  await expect(button(page.getByRole('group', { name: 'Changer la forme', exact: true }), 'Nuage')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('types-forme.png') });
  await choice(page, 'Post-it carré').click();
  await expect.poll(async () => (await scene())[0].type).toBe('sticky');
  expect((await scene())[0].figure).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await scene())[0].figure).toBe('cloud');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await scene())[0]).toEqual(before);
});

test('la grille se parcourt aux flèches d’une famille à l’autre', async ({ page }) => {
  const { scene, click } = await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'Idée', x: -80, y: -80, w: 160, h: 160 }]);
  await click(0, 0);
  await button(bar(page), 'Changer de type').press('Enter');
  const radio = name => bar(page).getByRole('menuitemradio', { name, exact: true });
  await expect(radio('Post-it carré')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(choice(page, 'Ellipse')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(radio('Post-it carré')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(radio('Post-it rectangulaire')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(choice(page, 'Losange')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await scene())[0]).toMatchObject({ type: 'rect', shape: 'diamond' });
});

test('un post-it, un texte et une forme changent de type ensemble et reviennent en une annulation', async ({ page }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -320, y: -80, w: 160, h: 160, tags: [] };
  const text = { id: randomUUID(), type: 'text', text: 'Texte', x: -90, y: -40, w: 180, h: 80 };
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Forme', x: 160, y: -80, w: 160, h: 160 };
  const link = { id: randomUUID(), type: 'connector', fromId: note.id, toId: text.id, x: -160, y: 0, w: 70, h: 1 };
  const { scene, click } = await openBoard(page, [note, text, shape, link]);
  const before = await scene();
  const types = async () => (await scene()).filter(({ type }) => type !== 'connector').map(({ type, shape = null, figure = null }) => [type, shape, figure]);
  await page.keyboard.down('Shift');
  for (const [x, y] of [[-240, 55], [-60, -22], [240, 0]]) await click(x, y);
  await page.keyboard.up('Shift');
  await openTypes(page);
  await page.screenshot({ path: test.info().outputPath('types-selection.png') });
  await choice(page, 'Document').click();
  await expect.poll(types).toEqual(Array(3).fill(['rect', 'rectangle', 'document']));
  expect((await scene()).find(({ id }) => id === link.id)).toMatchObject({ fromId: note.id, toId: text.id });
  await openTypes(page);
  await expect(button(page.getByRole('group', { name: 'Changer la forme', exact: true }), 'Document')).toHaveAttribute('aria-pressed', 'true');
  await button(page.getByRole('group', { name: 'Formes', exact: true }), 'Étoile').click();
  await expect.poll(types).toEqual(Array(3).fill(['rect', 'star', null]));
  await page.keyboard.press('Control+z');
  await expect.poll(types).toEqual(Array(3).fill(['rect', 'rectangle', 'document']));
  await page.keyboard.press('Control+z');
  await expect.poll(scene).toEqual(before);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(types).toEqual(Array(3).fill(['rect', 'rectangle', 'document']));
});

/** Un premier objet change seul, puis deux autres ensemble : la seconde étape cache la première. */
async function twoSteps(page) {
  const notes = [-320, -90, 160].map((x, index) => ({ id: randomUUID(), type: 'sticky', text: `Idée ${index}`, x, y: -80, w: 160, h: 160 }));
  const board = await openBoard(page, notes);
  const types = async () => new Map((await board.scene()).map(({ id, type }) => [id, type]));
  await board.click(-240, 55);
  await openTypes(page);
  await choice(page, 'Rectangle').click();
  await expect.poll(async () => (await types()).get(notes[0].id)).toBe('rect');
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift');
  for (const x of [-10, 240]) await board.click(x, 55);
  await page.keyboard.up('Shift');
  await openTypes(page);
  await choice(page, 'Étoile').click();
  await expect.poll(async () => [...(await types()).values()]).toEqual(['rect', 'rect', 'rect']);
  await undoReady(page);
  return { ...board, notes, types };
}

test('un objet supprimé par quelqu’un d’autre ne bloque pas les étapes plus anciennes', async ({ page, browser, baseURL }) => {
  const { notes, types } = await twoSteps(page);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  try {
    const peer = await context.newPage();
    const email = await registerByApi(peer, 'Jo Voisin');
    const id = new URL(page.url()).searchParams.get('board');
    await grantByApi(page, id, email, 'editor');
    await openAtStartView(peer, id, undefined, page);
    const box = await peer.getByTestId('board-canvas').boundingBox();
    await peer.mouse.click(box.x + box.width / 2 + 240, box.y + box.height / 2);
    await peer.keyboard.press('Delete');
    await expect.poll(async () => (await types()).has(notes[2].id)).toBe(false);
  } finally { await context.close(); }
  await page.keyboard.press('Control+z');
  // Celui qui reste reprend son type ; le geste d’avant s’annule ensuite.
  await expect(page.getByText('Un objet changé ou supprimé depuis reste tel quel.')).toBeVisible();
  await expect.poll(async () => (await types()).get(notes[1].id)).toBe('sticky');
  expect((await types()).get(notes[0].id)).toBe('rect');
  expect((await types()).has(notes[2].id)).toBe(false);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await types()).get(notes[0].id)).toBe('sticky');
});

test('un serveur revenu en arrière garde les étapes qu’il sait défaire', async ({ page }) => {
  let older = false;
  const sockets = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    sockets.push(socket);
    socket.connectToServer().onMessage(wire => {
      const message = JSON.parse(String(wire));
      socket.send(older && message.type === 'snapshot' ? JSON.stringify({ ...message, objectConversionLooks: undefined }) : wire);
    });
  });
  const { notes, types } = await twoSteps(page);
  older = true;
  const count = sockets.length;
  await sockets.at(-1).close();
  await expect.poll(() => sockets.length).toBeGreaterThan(count);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await undoReady(page);
  await page.getByTestId('board-canvas').press('Control+z');
  await expect.poll(async () => (await types()).get(notes[0].id)).toBe('sticky');
  expect((await types()).get(notes[1].id)).toBe('rect');
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { plannedBoard } from './planned-board.mjs';
import { armTool, createBoardByApi, grantByApi, openFacilitation, registerByApi, showBoardOptionsGroup } from './support.mjs';

const map = page => page.getByRole('group', { name: 'Mini-carte du tableau', exact: true });
const toggle = page => page.getByRole('button', { name: 'Vue d’ensemble', exact: true });
const note = (x, y, color) => ({ id: randomUUID(), type: 'sticky', text: 'Note', x, y, w: 160, h: 160, color });
const yellow = '#fff1a8', pink = '#ffb3c1', green = '#9fe0b5', diamond = '#fff1d5', frame = '#2f66e8';
/** Rideau d’une étape, ou place d’une note privée des autres. */
const curtain = '#dee6ec';

/** Centre et nombre des pixels d’une couleur sur la carte, à un léger mélange près. */
const spot = (page, color, tolerance = 14) => map(page).locator('canvas').evaluate((canvas, { color, tolerance }) => {
  const wanted = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let count = 0, x = 0, y = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (wanted.some((value, channel) => Math.abs(data[index + channel] - value) > tolerance)) continue;
    count++;
    x += (index / 4) % width;
    y += Math.floor(index / 4 / width);
  }
  return count ? { count, x: x / count / width, y: y / count / height } : { count };
}, { color, tolerance });

/** La couleur en un point de la carte, à quelques unités près : le papier voilé, hors de la vue, est proche d’un rideau. */
const near = (page, { x, y }, color) => map(page).locator('canvas').evaluate((canvas, { x, y, color }) => {
  const pixel = canvas.getContext('2d').getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), 1, 1).data;
  return [1, 3, 5].every((offset, channel) => Math.abs(pixel[channel] - Number.parseInt(color.slice(offset, offset + 2), 16)) <= 4);
}, { x, y, color });

async function openBoard(page, objects, viewport = { width: 1440, height: 900 }) {
  await page.setViewportSize(viewport);
  await registerByApi(page, 'Camille Carte');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableau à parcourir', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await toggle(page).click();
  await expect(map(page)).toBeVisible();
  return board.id;
}

/** Bords du tableau, posés par une autre page de la même personne. */
async function bound(page, id, bounds) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const bounded = await page.request.patch(`/api/boards/${id}/appearance/canvas-bounds`, {
    headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds, draftScope },
  });
  expect(bounded.status()).toBe(200);
}

test.use({ reducedMotion: 'reduce', locale: 'fr-FR' });

test('the map shows each object in its colour at its place and follows what is added', async ({ page }) => {
  await openBoard(page, [note(-500, 0, yellow), note(500, -300, pink)]);
  await expect.poll(async () => (await spot(page, yellow)).count).toBeGreaterThan(20);
  const [left, right] = [await spot(page, yellow), await spot(page, pink)];
  expect(right.count).toBeGreaterThan(20);
  expect(left.x).toBeLessThan(right.x);
  expect(left.y).toBeGreaterThan(right.y);
  expect((await spot(page, green)).count).toBe(0);

  // Un objet posé par une autre connexion arrive sur la carte ouverte.
  const id = new URL(page.url()).searchParams.get('board');
  await page.evaluate(async ({ id, object }) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${id}/live`);
    const op = { id: crypto.randomUUID(), kind: 'create', object };
    await new Promise((resolve, reject) => {
      socket.addEventListener('error', reject);
      socket.addEventListener('message', ({ data }) => {
        const entry = JSON.parse(data);
        if (entry.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: entry.draftScope, op }));
        if (entry.type === 'error') reject(new Error(data));
        if ((entry.type === 'ops' ? entry.operations : [entry]).some(item => item.op?.id === op.id)) resolve();
      });
    });
    socket.close();
  }, { id, object: note(0, 500, green) });
  await expect.poll(async () => (await spot(page, green)).count).toBeGreaterThan(8);
  const added = await spot(page, green);
  expect(added.y).toBeGreaterThan((await spot(page, yellow)).y);
});

test('dragging the frame of the map moves the view without changing the zoom', async ({ page }) => {
  await openBoard(page, [note(-1500, -800, yellow), note(1500, 800, pink)]);
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Control+Alt+0');
  const zoom = page.locator('.zoom-percent');
  await expect(zoom).toHaveText('100%');
  await expect.poll(async () => (await spot(page, frame, 40)).count).toBeGreaterThan(40);
  const before = await spot(page, frame, 40);
  const box = await map(page).boundingBox();
  const start = { x: box.x + 3 + before.x * (box.width - 6), y: box.y + 3 + before.y * (box.height - 6) };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 20, { steps: 6 });
  await page.mouse.up();
  // Cinq pixels près, sur les deux axes.
  await expect.poll(async () => {
    const after = await spot(page, frame, 40);
    return [Math.abs((after.x - before.x) * (box.width - 6) - 40) < 5, Math.abs((after.y - before.y) * (box.height - 6) - 20) < 5];
  }).toEqual([true, true]);
  await expect(zoom).toHaveText('100%');
});

test('an empty board, a lone note and a very distant one stay readable on the map', async ({ page }) => {
  await openBoard(page, [note(0, 0, yellow), note(60_000, 24_000, pink)]);
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBeGreaterThan(3);
  const [near, far] = [await spot(page, yellow, 30), await spot(page, pink, 30)];
  expect(near.count).toBeGreaterThan(3);
  expect(near.x).toBeLessThan(0.2);
  expect(far.x).toBeGreaterThan(0.8);

  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Alt+End');
  await canvas.press('Delete');
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBe(0);
  // Seule, la note reprend toute la place : Origine y ramène la vue.
  await map(page).press('Home');
  await expect.poll(async () => (await spot(page, yellow, 30)).count).toBeGreaterThan(10 * near.count);
  const alone = await spot(page, yellow, 30);
  expect([alone.x, alone.y].map(at => Math.round(at * 10))).toEqual([5, 5]);

  await canvas.press('Control+a');
  await canvas.press('Delete');
  await expect.poll(async () => (await spot(page, yellow, 30)).count).toBe(0);
  // Le cadre de la vue reste là, seul.
  expect((await spot(page, frame, 40)).count).toBeGreaterThan(40);
});

test('the map shows the edges of a bounded board', async ({ page }) => {
  const id = await openBoard(page, [note(0, 0, yellow)]);
  /** Proportions et centre de ce qui se détache du fond de la carte : le papier, ou le cadre de la vue s’il n’a pas de bords. */
  const paper = () => map(page).locator('canvas').evaluate(canvas => {
    const context = canvas.getContext('2d');
    const extent = (length, at) => {
      const colors = Array.from({ length }, (_, index) => [...context.getImageData(...at(index), 1, 1).data].join());
      const inside = colors.map(color => color !== colors[0]);
      return { size: inside.lastIndexOf(true) - inside.indexOf(true) + 1, center: (inside.lastIndexOf(true) + inside.indexOf(true)) / 2 / length };
    };
    const across = extent(canvas.width, index => [index, canvas.height / 2]);
    const down = extent(canvas.height, index => [canvas.width / 8, index]);
    return { ratio: across.size / down.size, centers: [across.center, down.center] };
  });
  await expect.poll(async () => (await spot(page, yellow)).count).toBeGreaterThan(20);
  expect((await paper()).ratio).toBeLessThan(2);
  await bound(page, id, { width: 12000, height: 3000 });
  // Un pixel mélangé à chaque bord fausse un peu la mesure.
  await expect.poll(async () => Math.abs((await paper()).ratio - 4)).toBeLessThan(0.25);
  for (const center of (await paper()).centers) expect(Math.abs(center - 0.5), String(center)).toBeLessThan(0.02);
});

test('in a workshop group held to its area the map shows that area alone', async ({ page: host, browser, baseURL }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Groupe du matin', x: -400, y: -250, w: 800, h: 500 };
  const other = { ...area, id: randomUUID(), text: 'Groupe du soir', x: 600 };
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const guest = await context.newPage();
    const id = await openBoard(host, [area, other, { ...note(-300, -80, yellow), frameParentId: area.id }, { ...note(900, -80, pink), frameParentId: other.id }]);
    await grantByApi(host, id, await registerByApi(guest, 'Sacha Carte'), 'editor');
    await guest.goto(`/?board=${id}`);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await toggle(guest).click();
    await expect.poll(async () => (await spot(guest, pink, 30)).count).toBeGreaterThan(20);

    await openFacilitation(host, 'Groupes d’atelier');
    const groups = host.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const { text } of [area, other]) await groups.getByRole('checkbox', { name: text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de Sacha Carte', exact: true }).selectOption(area.id);
    await groups.getByRole('button', { name: 'Démarrer les groupes', exact: true }).click();
    await expect.poll(async () => (await spot(guest, pink, 30)).count).toBe(0);
    // Le post-it du groupe garde sa place dans la zone, qui remplit la carte.
    const own = await spot(guest, yellow, 30);
    expect(own.count).toBeGreaterThan(20);
    expect(Math.abs(own.x - 0.28), `place : ${JSON.stringify(own)}`).toBeLessThan(0.1);
    expect((await spot(host, pink, 30)).count, 'la carte de qui anime reste entière').toBeGreaterThan(20);
  } finally { await context.close(); }
});

test('the map stands beside an open panel, never behind it', async ({ page }) => {
  await openBoard(page, [note(-500, 0, yellow)]);
  const panel = page.getByRole('complementary', { name: 'Commentaires', exact: true });
  const alone = await map(page).boundingBox();
  await page.getByRole('button', { name: 'Commentaires', exact: true }).click();
  await expect(panel).toBeVisible();
  await expect.poll(async () => { const [box, side] = [await map(page).boundingBox(), await panel.boundingBox()]; return side.x - box.x - box.width; }).toBeGreaterThan(0);
  await map(page).click();
  await panel.getByRole('button', { name: 'Fermer le volet', exact: true }).click();
  await expect.poll(() => map(page).boundingBox()).toEqual(alone);
});

test('the map shows what the view can reach: neither a transparent object, nor one out of bounds', async ({ page }) => {
  const id = await openBoard(page, [note(-400, 0, yellow), note(5000, 0, pink), { ...note(200, 0, green), opacity: 0 }]);
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBeGreaterThan(8);
  expect((await spot(page, green, 30)).count).toBe(0);
  await bound(page, id, { width: 3000, height: 2000 });
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBe(0);
  expect((await spot(page, yellow, 30)).count).toBeGreaterThan(20);

  const view = await showBoardOptionsGroup(page, 'Affichage');
  await view.getByRole('button', { name: 'Voir hors limites', exact: true }).click();
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBeGreaterThan(8);
  expect((await spot(page, green, 30)).count).toBe(0);
});

test('the map shows a curtain on a hidden step, and nothing of what it covers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Pat Propriétaire');
  const area = { id: randomUUID(), type: 'frame', text: 'Décision', x: -600, y: -300, w: 420, h: 300 };
  const board = await plannedBoard(page, [area, { ...note(-540, -220, pink), frameParentId: area.id }, note(200, 0, green)], [area]);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await toggle(page).click();
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBeGreaterThan(8);
  const place = await spot(page, pink, 30);
  for (const [action, shown] of [['hide', false], ['reveal', true]]) {
    await board.cover(action, area);
    await expect.poll(async () => (await spot(page, pink, 30)).count > 0, action).toBe(shown);
    expect((await spot(page, green, 30)).count, action).toBeGreaterThan(8);
    if (!shown) await expect.poll(() => near(page, place, curtain), action).toBe(true);
  }
});

test('during a private round the map shows my own notes, and only the place of the others', async ({ page: host, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const guest = await context.newPage();
    const id = await openBoard(host, [note(-700, -300, green)]);
    await grantByApi(host, id, await registerByApi(guest, 'Sacha Carte'), 'editor');
    await guest.goto(`/?board=${id}`);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await toggle(guest).click();
    await openFacilitation(host, 'Mode privé');
    await host.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
    for (const page of [host, guest]) await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();

    expect((await spot(guest, curtain, 4)).count).toBe(0);
    await armTool(host, 'n');
    await host.getByTestId('board-canvas').click({ position: { x: 900, y: 520 } });
    await expect(host.getByRole('group', { name: /^Mon post-it privé/u })).toHaveCount(1);
    await host.keyboard.type('Secret');
    await host.keyboard.press('Escape');
    await expect(guest.getByTestId('private-outline')).toHaveCount(1);
    await expect.poll(async () => (await spot(host, yellow, 30)).count).toBeGreaterThan(8);
    await expect.poll(async () => (await spot(guest, curtain, 4)).count).toBeGreaterThan(8);
    expect((await spot(guest, yellow, 30)).count).toBe(0);
  } finally { await context.close(); }
});

test('a linked copy takes the colour of its original, and a new diagram joins the open map', async ({ page }) => {
  const id = await openBoard(page, [note(-500, 0, yellow)]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const original = note(0, 0, pink);
  const { board: source } = await (await page.request.post('/api/boards/import', { data: { name: 'Origine de la copie', objects: [original] } })).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const copied = await page.request.post(`/api/boards/${id}/synced-copies`, { headers: { 'X-Canevif-Account': user.id }, data: {
    id: randomUUID(), draftScope, sourceBoardId: source.id, sourceObjectId: original.id, x: 500, y: 0,
  } });
  expect(copied.status(), await copied.text()).toBe(201);
  // Hors de la vue, un voile assombrit un peu les couleurs.
  await expect.poll(async () => (await spot(page, pink, 30)).count, { timeout: 16_000 }).toBeGreaterThan(20);
  expect((await spot(page, pink, 30)).x).toBeGreaterThan((await spot(page, yellow, 30)).x);

  // Un losange de diagramme a une couleur à lui, proche du bord estompé d’un post-it jaune : elle se cherche presque exacte.
  expect((await spot(page, diamond, 2)).count).toBe(0);
  const title = 'Insérer un diagramme Mermaid';
  const insertion = page.getByRole('dialog', { name: title, exact: true });
  await (await showBoardOptionsGroup(page, 'Insérer et importer')).getByRole('button', { name: title, exact: true }).click();
  await insertion.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill('flowchart LR\nA{Demande} --> B{Livraison}');
  await insertion.getByRole('button', { name: 'Prévisualiser', exact: true }).click();
  await insertion.getByRole('button', { name: 'Insérer le diagramme', exact: true }).click();
  await expect(insertion).toHaveCount(0);
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.length).toBe(5);
  await expect(map(page)).toBeVisible();
  await expect.poll(async () => (await spot(page, diamond, 2)).count).toBeGreaterThan(8);
  expect((await spot(page, pink, 30)).count).toBeGreaterThan(8);
});

test('on a phone the map opens from « Trouver une action », in Help, and closes the same way', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Téléphone');
  await page.goto(`/?board=${await createBoardByApi(page, 'Tableau de poche')}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(toggle(page)).toHaveCount(0);
  const choose = async name => {
    await page.getByRole('button', { name: /^Plus de commandes/u }).click();
    await page.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Aide', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trouver une action', exact: true }).click();
    const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
    await actions.getByRole('button', { name, exact: true }).click();
    await expect(actions).toHaveCount(0);
  };
  await choose('Afficher la vue d’ensemble');
  await expect(map(page)).toBeInViewport({ ratio: 1 });
  await choose('Masquer la vue d’ensemble');
  await expect(map(page)).toHaveCount(0);
});

for (const count of [24, 2000]) test(`${count} objects are all drawn, and the map still leads the view`, async ({ page }) => {
  const columns = count === 24 ? 6 : 50;
  await openBoard(page, Array.from({ length: count }, (_, index) => note((index % columns) * 200, Math.floor(index / columns) * 200, index % columns < columns / 2 ? yellow : pink)));
  await expect.poll(async () => (await spot(page, pink, 40)).count).toBeGreaterThan(300);
  const [left, right] = [await spot(page, yellow, 40), await spot(page, pink, 40)];
  expect(left.x).toBeLessThan(right.x);
  expect(Math.min(left.count, right.count) / Math.max(left.count, right.count)).toBeGreaterThan(0.8);
  const before = await spot(page, frame, 40);
  await map(page).press('Shift+ArrowRight');
  await expect.poll(async () => (await spot(page, frame, 40)).x).not.toBe(before.x);
});

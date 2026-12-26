import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, makeBoard, openAtStartView, register } from './support.mjs';

const drawBar = page => page.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
const tool = (page, name) => drawBar(page).getByRole('button', { name, exact: true });
const startDrawing = page => page.getByRole('button', { name: 'Dessiner (D)', exact: true }).click();
const finish = page => tool(page, 'Terminer le dessin').click();
const reader = (page, id) => async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;

/** Trace depuis le milieu du canevas, en pixels. */
async function pencil(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  const move = (x, y, options) => page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y, options);
  return { move, async drag(from, to) {
    await move(...from);
    await page.mouse.down();
    await move(...to, { steps: 8 });
    await page.mouse.up();
  } };
}

/** Milieu d’un objet dans une vue à 100 %, centrée sur l’origine. */
async function centre(page, { x, y, w, h }) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { x: box.width / 2 + x + w / 2, y: box.height / 2 + y + h / 2 };
}

const stroke = (y, extra) => ({ id: randomUUID(), type: 'pen', x: -200, y, w: 400, h: 0, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], strokeWidth: 4, ...extra });

async function imported(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Dessins', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await openAtStartView(page, board.id);
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  return board.id;
}

test('strokes drawn before the tool closes form one sketch that moves, grows and undoes as a whole', async ({ page }) => {
  await register(page, 'Ariane Croquis');
  const read = reader(page, await makeBoard(page, 'Croquis'));
  const { drag } = await pencil(page);
  await startDrawing(page);
  await drag([-150, -60], [-30, -60]);
  await expect.poll(async () => (await read()).length).toBe(1);
  expect((await read())[0].groupId).toBeUndefined();
  await drag([-150, 0], [-30, 0]);
  await drag([-150, 60], [-30, 60]);
  await expect.poll(async () => (await read()).length).toBe(3);
  const groups = async () => new Set((await read()).map(({ groupId }) => groupId ?? null));
  await expect.poll(async () => (await groups()).size).toBe(1);
  expect((await groups()).has(null)).toBe(false);
  // Un trait annulé quitte le croquis sans défaire le reste, et y revient.
  await tool(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await read()).length).toBe(2);
  expect((await groups()).size).toBe(1);
  await tool(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await read()).length).toBe(3);
  expect((await groups()).size).toBe(1);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toHaveCount(0);
  await finish(page);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();

  const before = await read();
  await drag([-90, 0], [10, 40]);
  await expect.poll(async () => Math.round((await read())[0].x - before[0].x)).toBe(100);
  const moved = await read();
  for (const [index, object] of moved.entries()) expect(Math.round(object.y - before[index].y)).toBe(40);
  // Le coin bas droit du cadre, à huit pixels du dessin.
  const right = Math.max(...moved.map(({ x, w }) => x + w));
  const bottom = Math.max(...moved.map(({ y, h }) => y + h));
  const shift = { x: -150 + 100 - moved[0].x, y: -60 + 40 - moved[0].y };
  await drag([right + shift.x + 8, bottom + shift.y + 8], [right + shift.x + 128, bottom + shift.y + 128]);
  await expect.poll(async () => (await read())[0].w).toBeGreaterThan(before[0].w * 1.5);
  const grown = await read();
  const scale = grown[0].w / before[0].w;
  for (const [index, { points }] of grown.entries()) expect(points.at(-1).x / before[index].points.at(-1).x).toBeCloseTo(scale, 1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.round((await read())[0].w)).toBe(Math.round(before[0].w));
});

test('a lone stroke grows from its corner', async ({ page }) => {
  await register(page, 'Basile Trait');
  const line = stroke(0, { w: 400, h: 100, points: [{ x: 0, y: 0 }, { x: 400, y: 100 }] });
  const read = reader(page, await imported(page, [line]));
  const { move, drag } = await pencil(page);
  const origin = await page.evaluate(() => document.querySelector('.zoom-percent').textContent);
  expect(origin).toBe('100%');
  await move(0, 50);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  await drag([210, 110], [410, 160]);
  await expect.poll(async () => (await read())[0].w).toBeGreaterThan(520);
  const [grown] = await read();
  expect(grown.points.at(-1).x).toBeCloseTo(grown.w, 1);
  expect(grown.h / grown.w).toBeCloseTo(0.25, 1);
});

test('the eraser removes only what it touches, in one undo, and never a locked stroke', async ({ page }) => {
  await register(page, 'Clélia Gomme');
  const locked = stroke(60, { locked: true });
  const objects = [...Array.from({ length: 10 }, (_, index) => stroke(-90 + index * 12)), locked];
  const read = reader(page, await imported(page, objects));
  const { drag } = await pencil(page);
  await startDrawing(page);
  await tool(page, 'Gomme').click();
  await drag([0, -120], [0, 90]);
  await expect.poll(async () => (await read()).length).toBe(21);
  const after = await read();
  expect(after.find(({ id }) => id === locked.id)).toMatchObject({ w: 400, locked: true });
  for (const original of objects.slice(0, 10)) {
    const kept = after.find(({ id }) => id === original.id);
    const pieces = after.filter(({ groupId }) => groupId && groupId === kept.groupId);
    expect(pieces).toHaveLength(2);
    // Sept pixels de gomme et deux d’épaisseur de chaque côté.
    for (const piece of pieces) expect(piece.w).toBeCloseTo(191, 0);
  }
  await tool(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await read()).length).toBe(11);
  expect((await read()).every(({ w, groupId }) => w === 400 && !groupId)).toBe(true);
  await tool(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await read()).length).toBe(21);
});

test('the eraser keeps its size on screen, zoomed out and zoomed in', async ({ page }) => {
  await register(page, 'Hugo Loupe');
  const canvas = page.getByTestId('board-canvas');
  const percent = async () => parseInt(await page.locator('.zoom-percent').textContent(), 10);
  for (const [wheel, reached] of [[200, zoom => zoom <= 30], [-200, zoom => zoom >= 350]]) {
    const read = reader(page, await imported(page, [stroke(0)]));
    const { move, drag } = await pencil(page);
    await move(0, 0);
    await page.keyboard.down('Control');
    for (let turn = 0; turn < 40 && !reached(await percent()); turn += 1) {
      await page.mouse.wheel(0, wheel);
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Control');
    await startDrawing(page);
    await tool(page, 'Gomme').click();
    await expect(canvas).toBeVisible();
    await drag([0, -40], [0, 40]);
    await expect.poll(async () => (await read()).length).toBe(2);
    // Le zoom s’anime : il se lit une fois arrêté.
    const zoom = await percent();
    expect(reached(zoom), `zoom ${zoom}`).toBe(true);
    const left = (await read()).reduce((total, { w }) => total + w, 0);
    // Quatorze pixels d’écran, et l’épaisseur du trait qui, elle, suit le zoom.
    expect((400 - left - 4) * zoom / 100).toBeGreaterThan(13);
    expect((400 - left - 4) * zoom / 100).toBeLessThan(15);
    await finish(page);
  }
});

test('two people erasing the same stroke never duplicate what is left', async ({ page, browser, baseURL }) => {
  await register(page, 'Dorian Premier');
  const id = await imported(page, [stroke(0)]);
  const read = reader(page, id);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await register(other, 'Élise Seconde'), 'editor');
    await openAtStartView(other, id, undefined, page);
    await expect(other.locator('.zoom-percent')).toHaveText('100%');
    const pages = [page, other];
    const pencils = await Promise.all(pages.map(pencil));
    for (const view of pages) { await startDrawing(view); await tool(view, 'Gomme').click(); }
    for (const [index, x] of [-100, 100].entries()) {
      await pencils[index].move(x, -20);
      await pages[index].mouse.down();
      await pencils[index].move(x, 20, { steps: 4 });
    }
    await Promise.all(pages.map(view => view.mouse.up()));
    await expect.poll(async () => (await read()).length).toBeGreaterThan(1);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    // Une seule des deux gommes passe, ou les deux l’une après l’autre : deux ou trois morceaux, exactement ce qui reste du trait.
    const lengths = async () => (await read()).map(({ w }) => Math.round(w)).sort((a, b) => a - b).join(' ');
    await expect.poll(lengths).toMatch(/^(91 291|91 91 182)$/u);
    await page.waitForTimeout(500);
    expect(await lengths()).toMatch(/^(91 291|91 91 182)$/u);
  } finally { await context.close(); }
});

test('a stroke cut by someone during the pass is never doubled by an outdated cut', async ({ page, browser, baseURL }) => {
  await register(page, 'Karim Premier');
  const id = await imported(page, [stroke(0)]);
  const read = reader(page, id);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await register(other, 'Lina Seconde'), 'editor');
    await openAtStartView(other, id, undefined, page);
    const [first, second] = await Promise.all([page, other].map(pencil));
    for (const view of [page, other]) { await startDrawing(view); await tool(view, 'Gomme').click(); }
    await second.move(-100, -20);
    await other.mouse.down();
    await second.move(-100, 20, { steps: 4 });
    // La première coupe arrive chez la seconde personne, gomme encore appuyée, qui continue son geste.
    await first.drag([100, -20], [100, 20]);
    await expect.poll(async () => (await read()).length).toBe(2);
    await other.waitForTimeout(500);
    await second.move(-100, -20, { steps: 4 });
    await other.mouse.up();
    await other.waitForTimeout(500);
    expect((await read()).map(({ w }) => Math.round(w)).sort((a, b) => a - b)).toEqual([91, 291]);
    // Le geste suivant part du tracé à jour.
    await second.drag([-100, -20], [-100, 20]);
    await expect.poll(async () => (await read()).map(({ w }) => Math.round(w)).sort((a, b) => a - b)).toEqual([91, 91, 182]);
  } finally { await context.close(); }
});

test('the last nib and the eraser come back after a reload', async ({ page }) => {
  await register(page, 'Fanny Marqueur');
  const read = reader(page, await makeBoard(page, 'Pointes'));
  const { drag } = await pencil(page);
  await startDrawing(page);
  await tool(page, 'Marqueur').click();
  await tool(page, 'Couleur du tracé').click();
  await page.getByRole('button', { name: 'Violet', exact: true }).click();
  await drag([-100, 0], [100, 10]);
  await expect.poll(async () => (await read()).map(({ strokeWidth, opacity, color }) => [strokeWidth, opacity, color])).toEqual([[8, 1, '#7b52d3']]);
  await tool(page, 'Gomme').click();
  await tool(page, 'Réglages de la gomme : fine').click();
  await page.getByRole('dialog', { name: 'Réglages de la gomme' }).getByRole('button', { name: 'Large', exact: true }).click();
  await page.keyboard.press('Escape');
  await finish(page);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await startDrawing(page);
  await expect(tool(page, 'Marqueur')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(page, 'Épaisseur : 8 px')).toBeVisible();
  await tool(page, 'Gomme').click();
  await expect(tool(page, 'Réglages de la gomme : large')).toBeVisible();
});

test('shapes and connectors answer to everyday words in both languages', async ({ page }) => {
  await register(page, 'Gaspard Cherche');
  await makeBoard(page, 'Recherche de formes');
  await page.getByRole('button', { name: 'Formes et connecteurs', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Formes et connecteurs' }).or(page.locator('#shapes-panel'));
  const search = panel.getByRole('searchbox', { name: 'Rechercher une forme' });
  const shape = name => panel.getByRole('button', { name, exact: true });
  for (const [query, ...names] of [['RECTANGLE', 'Carré', 'Rectangle arrondi', 'Processus'], ['circle', 'Cercle'], ['rond', 'Cercle'], ['etoile', 'Étoile'],
    ['diamond', 'Losange', 'Décision'], ['fleche', 'Flèche droite', 'Flèche pleine', 'Connecteur coudé'], ['arrow', 'Connecteur courbe'], ['liaison', 'Ligne']]) {
    await search.fill(query);
    for (const name of names) await expect(shape(name).first(), `${query} trouve ${name}`).toBeVisible();
  }
  await search.fill('cercle');
  await expect(shape('Carré')).toHaveCount(0);
});

test('a cut someone changed is not undone over them, and the step before stays reachable', async ({ page }) => {
  await register(page, 'Irène Annule');
  const id = await imported(page, [stroke(0), stroke(80)]);
  const read = reader(page, id);
  const { drag } = await pencil(page);
  await startDrawing(page);
  await tool(page, 'Gomme').click();
  await drag([0, 60], [0, 100]);
  await expect.poll(async () => (await read()).length).toBe(3);
  await drag([0, -20], [0, 20]);
  await expect.poll(async () => (await read()).length).toBe(4);
  const piece = (await read()).find(({ x, y }) => x > 0 && y === 0);
  // Une autre page du même compte recolore un des morceaux.
  const other = await page.context().newPage();
  await openAtStartView(other, id, undefined, page);
  await other.getByTestId('board-canvas').click({ position: await centre(other, piece) });
  await other.keyboard.press('ArrowDown');
  await expect.poll(async () => (await read()).find(object => object.id === piece.id).y).not.toBe(0);
  const moved = (await read()).find(object => object.id === piece.id);
  await other.close();
  await tool(page, 'Annuler (Ctrl+Z)').click();
  await expect(page.getByText('Ce dessin a changé depuis. Ce passage de gomme ne peut plus être annulé.', { exact: true })).toBeVisible();
  expect((await read()).find(object => object.id === piece.id)).toEqual(moved);
  await tool(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await read()).length).toBe(3);
});

test('a locked area keeps its stroke whole while the same pass cuts the others', async ({ page }) => {
  await register(page, 'Jeanne Zone');
  const zone = { id: randomUUID(), type: 'frame', x: -300, y: 40, w: 600, h: 200, text: 'Zone', locked: true };
  const inside = stroke(140, { frameParentId: zone.id });
  const read = reader(page, await imported(page, [stroke(-60), zone, inside]));
  const { drag } = await pencil(page);
  await startDrawing(page);
  await tool(page, 'Gomme').click();
  await drag([0, -90], [0, 180]);
  await expect.poll(async () => (await read()).filter(({ type }) => type === 'pen').length).toBe(3);
  expect((await read()).find(({ id }) => id === inside.id).w).toBe(400);
  await expect(page.getByText('Une zone verrouillée ou pleine garde ses traits entiers. Choisissez « Trait entier » pour les effacer.', { exact: true })).toBeVisible();
});

test('during a private round the eraser is not offered, by its button or its key, and the board keeps its strokes', async ({ page }) => {
  await register(page, 'Ariane Manche');
  const [upper, lower] = [stroke(-60), stroke(60)];
  const id = await imported(page, [upper, lower]);
  const read = reader(page, id);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const started = await page.request.post(`/api/boards/${id}/private-workshop`, { headers: { 'X-Canevif-Account': user.id },
    data: { action: 'start', anonymous: true, allowOthersToClose: false } });
  expect(started.ok()).toBe(true);
  await expect(page.getByText(/mode privé/iu).first()).toBeVisible();
  const { drag } = await pencil(page);
  await startDrawing(page);
  await expect(tool(page, 'Crayon').or(tool(page, 'Stylo')).first()).toBeVisible();
  await expect(tool(page, 'Gomme')).toHaveCount(0);
  await finish(page);
  await page.keyboard.press('e');
  await drag([0, -90], [0, 90]);
  expect(await read()).toEqual([upper, lower].map(object => expect.objectContaining(object)));
});

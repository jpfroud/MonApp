import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { isPlannerColumn, plannersOf } from '../../server/planner.mjs';
import { grantByApi, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const startView = { x: 600, y: 300, zoom: 1 };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const sticky = (text, x, y, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 160, h: 160, ...fields });
const editor = page => page.getByTestId('canvas-text-editor');

async function openBoard(page, objects = [], view = startView) {
  await registerByApi(page, 'Anne Suivi');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: view })).status()).toBe(200);
  await visit(page, id);
  return id;
}

// Dernière révision reçue par chaque page : le geste suivant part de ce qu’elle montre, même quand le direct tarde.
const revisions = new WeakMap();

async function visit(page, id) {
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const { type, revision, operations } = JSON.parse(String(payload));
    const latest = type === 'ops' ? operations.at(-1).revision : revision;
    if (latest) revisions.set(page, Math.max(revisions.get(page) ?? 0, latest));
  }));
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function read(page, id) {
  const { objects, revision } = await (await page.request.get(`/api/boards/${id}`)).json();
  const byId = new Map(objects.map(object => [object.id, object]));
  const planner = plannersOf(objects)[0];
  return { objects, byId, planner, x: planner?.zone.x, columns: objects.filter(isPlannerColumn).length, shown: revisions.get(page) >= revision, titles: planner?.columns.map(({ text }) => text),
    held: planner?.columns.map(({ gridArea }) => gridArea.noteIds.map(noteId => `${byId.get(noteId).text} · ${(byId.get(noteId).tags ?? []).join(', ')}`)) };
}

/** Point de l’écran d’un point du tableau, à la vue de départ. */
async function at(page, { x, y }, view = startView) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { x: box.x + box.width / 2 + (x - view.x) * view.zoom, y: box.y + box.height / 2 + (y - view.y) * view.zoom };
}

async function drag(page, from, to) {
  const [start, end] = [await at(page, from), await at(page, to)];
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const title = column => ({ x: column.x + 60, y: column.y - 20 });

/** Pose un planificateur depuis son panneau, son coin à (100, 50). */
async function place(page, id) {
  await button(page, 'Tableaux et zones').click();
  const tile = await button(page.locator('#tables-panel'), 'Planificateur').boundingBox();
  const target = await at(page, { x: 428, y: 325 });
  await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();
  await titles(page, id).toEqual(['À faire', 'En cours', 'Fait']);
  await expect(page.locator('#tables-panel')).toHaveCount(0);
  // Son volet s’ouvre à la pose : fermé, il laisse libre la partie droite du tableau.
  await expect(page.getByRole('region', { name: 'Planificateur', exact: true })).toBeVisible();
  await button(page, 'Fermer le volet').click();
  return (await read(page, id)).planner;
}

const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
/** L’état du tableau, une fois arrivé sur la page. */
const shown = field => (page, id) => expect.poll(async () => { const state = await read(page, id); return state.shown ? state[field] : 'en route'; });
const [held, titles] = [shown('held'), shown('titles')];

test('un planificateur se pose, se remplit, et une note change d’étiquette avec sa colonne', async ({ page, browser }) => {
  const id = await openBoard(page, [sticky('Devis', 1000, 60)]);
  const other = await (await browser.newContext()).newPage();
  await withoutGuides(other);
  const email = await registerByApi(other, 'Camille Suivi');
  await grantByApi(page, id, email, 'editor');
  await visit(other, id);
  const { columns: [todo, doing] } = await place(page, id);

  // Double-clic dans une colonne : un post-it, prêt à écrire.
  const inside = await at(page, { x: todo.x + 100, y: todo.y + 250 });
  await page.mouse.dblclick(inside.x, inside.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Plan');
  await page.keyboard.press('Escape');
  await held(page, id).toEqual([['Plan · À faire'], [], []]);

  await drag(page, { x: 1080, y: 140 }, { x: doing.x + 100, y: doing.y + 100 });
  await held(page, id).toEqual([['Plan · À faire'], ['Devis · En cours'], []]);
  await drag(page, { x: doing.x + 100, y: doing.y + 100 }, { x: todo.x + 100, y: todo.y + 300 });
  await held(page, id).toEqual([['Plan · À faire', 'Devis · À faire'], [], []]);

  await page.keyboard.press('Control+z');
  await held(page, id).toEqual([['Plan · À faire'], ['Devis · En cours'], []]);
  await page.keyboard.press('Control+z');
  await held(page, id).toEqual([['Plan · À faire'], [], []]);
  expect((await read(page, id)).objects.find(({ text }) => text === 'Devis')).toMatchObject({ x: 1000, y: 60, tags: [] });
  await page.keyboard.press('Control+Shift+z');
  await held(page, id).toEqual([['Plan · À faire'], ['Devis · En cours'], []]);

  await shot(page, 'rempli');
  await expect.poll(async () => (await read(other, id)).shown).toBe(true);
  // L’autre personne range en même temps, sur la même page de travail.
  await drag(other, { x: todo.x + 100, y: todo.y + 100 }, { x: doing.x + 100, y: doing.y + 300 });
  await held(page, id).toEqual([[], ['Devis · En cours', 'Plan · En cours'], []]);
  await other.context().close();
});

test('les colonnes s’ajoutent, se renomment, se déplacent et se suppriment', async ({ page }) => {
  const id = await openBoard(page, [sticky('Devis', 1000, 60)]);
  const { zone, columns: [todo] } = await place(page, id);
  await drag(page, { x: 1080, y: 140 }, { x: todo.x + 100, y: todo.y + 100 });
  await held(page, id).toEqual([['Devis · À faire'], [], []]);

  const name = await at(page, title(todo));
  // La barre du post-it posé passe un instant sur le titre avant de se ranger dessous.
  await expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid') ?? null, name)).toBe('board-canvas');
  await page.mouse.dblclick(name.x, name.y);
  await expect(editor(page)).toHaveValue('À faire');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Prêt');
  await page.keyboard.press('Enter');
  await held(page, id).toEqual([['Devis · Prêt'], [], []]);
  await page.keyboard.press('Control+z');
  await held(page, id).toEqual([['Devis · À faire'], [], []]);
  await page.keyboard.press('Control+Shift+z');
  await titles(page, id).toEqual(['Prêt', 'En cours', 'Fait']);

  await page.mouse.click(name.x, name.y);
  await expect(button(page, 'Déplacer la colonne à gauche')).toHaveCount(0);
  await button(page, 'Déplacer la colonne à droite').click();
  await titles(page, id).toEqual(['En cours', 'Prêt', 'Fait']);
  await expect(button(page, 'Déplacer la colonne à gauche')).toBeVisible();

  await button(page, 'Ajouter une colonne').click();
  await titles(page, id).toEqual(['En cours', 'Prêt', 'Fait', 'Colonne 4']);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Bloqué');
  await page.keyboard.press('Enter');
  await titles(page, id).toEqual(['En cours', 'Prêt', 'Fait', 'Bloqué']);

  // Glisser la dernière colonne par son titre la range en tête.
  let { planner } = await read(page, id);
  expect(planner.zone.w).toBeGreaterThan(zone.w);
  await drag(page, title(planner.columns[3]), title(planner.columns[0]));
  await titles(page, id).toEqual(['Bloqué', 'En cours', 'Prêt', 'Fait']);
  ({ planner } = await read(page, id));
  const third = await at(page, title(planner.columns[2]));
  await page.mouse.click(third.x, third.y);
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Zone seule' }).click();
  await titles(page, id).toEqual(['Bloqué', 'En cours', 'Fait']);
  const after = await read(page, id);
  const free = after.objects.find(({ text }) => text === 'Devis');
  expect(free.y).toBeGreaterThan(after.planner.zone.y + after.planner.zone.h);
  await shot(page, 'supprimee');
  await page.keyboard.press('Control+z');
  await held(page, id).toEqual([[], [], ['Devis · Prêt'], []]);
  await shot(page, 'rendue');
});

test('une colonne et la zone qu’elle tient, supprimées sans leur contenu, le reprennent à l’annulation', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', text: 'Libre', x: 900, y: 100, w: 170, h: 170 };
  const inner = { id: randomUUID(), type: 'text', text: 'Dedans', x: 930, y: 140, w: 90, h: 40, frameParentId: zone.id };
  const id = await openBoard(page, [zone, inner]);
  const { columns: [todo] } = await place(page, id);
  // Par son bord, loin de son contenu.
  await drag(page, { x: 1050, y: 250 }, { x: todo.x + 190, y: todo.y + 260 });
  const holder = async objectId => (await read(page, id)).byId.get(objectId)?.frameParentId ?? null;
  await expect.poll(() => holder(zone.id)).toBe(todo.id);
  const { byId } = await read(page, id);
  const offset = objects => ['x', 'y'].map(axis => Math.round(objects.get(inner.id)[axis] - objects.get(zone.id)[axis]));
  await expect.poll(async () => (await read(page, id)).shown).toBe(true);
  const [column, area] = [byId.get(todo.id), byId.get(zone.id)];
  for (const [index, point] of [title(column), { x: area.x + area.w - 15, y: area.y + area.h - 15 }].entries()) {
    const { x, y } = await at(page, point);
    if (index) await page.keyboard.down('Shift');
    await page.mouse.click(x, y);
  }
  await page.keyboard.up('Shift');
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: /seules?$/u }).click();
  const freed = () => expect.poll(async () => {
    const { byId: now, planner } = await read(page, id);
    return [now.has(todo.id), now.has(zone.id), now.get(inner.id).frameParentId ?? null, now.get(inner.id).y >= planner.zone.y + planner.zone.h];
  }).toEqual([false, false, null, true]);
  await freed();
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => [await holder(zone.id), await holder(inner.id)]).toEqual([todo.id, zone.id]);
  expect(offset((await read(page, id)).byId)).toEqual(offset(byId));
  await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();
  await page.keyboard.press('Control+Shift+z');
  await freed();
});

test('le planificateur se déplace d’un bloc, se double, se supprime et se rend', async ({ page }) => {
  const id = await openBoard(page, [sticky('Devis', 1000, 60)]);
  const { zone, columns: [todo] } = await place(page, id);
  // Posé, il est choisi seul : ses commandes sont là.
  await expect(button(page, 'Ajouter une colonne')).toBeVisible();
  await expect(button(page, 'Disposition de la zone')).toHaveCount(0);
  await drag(page, { x: 1080, y: 140 }, { x: todo.x + 100, y: todo.y + 100 });
  await held(page, id).toEqual([['Devis · À faire'], [], []]);
  const before = await read(page, id);
  await drag(page, { x: zone.x + 80, y: zone.y + 35 }, { x: zone.x + 180, y: zone.y + 5 });
  await shown('x')(page, id).toBeCloseTo(zone.x + 100, 0);
  const moved = await read(page, id);
  for (const [index, column] of moved.planner.columns.entries()) {
    expect(column.x - moved.planner.zone.x).toBeCloseTo(before.planner.columns[index].x - zone.x, 1);
    expect(column.y - moved.planner.zone.y).toBeCloseTo(before.planner.columns[index].y - zone.y, 1);
  }
  await held(page, id).toEqual([['Devis · À faire'], [], []]);
  await page.keyboard.press('Control+d');
  await shown('columns')(page, id).toBe(6);
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Zone et son contenu' }).click();
  await shown('columns')(page, id).toBe(3);
  await page.keyboard.press('Control+z');
  await shown('columns')(page, id).toBe(6);
  await held(page, id).toEqual([['Devis · À faire'], [], []]);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('un planificateur se pose et tient dans son panneau', async ({ page }) => {
    const id = await openBoard(page, [], { x: 300, y: 300, zoom: .5 });
    await button(page, 'Plus d’outils').tap();
    await page.locator('#more-tools-panel').getByRole('button', { name: /^Tableaux et zones/ }).tap();
    await shot(page, 'panneau-390');
    await button(page.locator('#tables-panel'), 'Planificateur').tap();
    await expect.poll(async () => (await read(page, id)).titles).toEqual(['À faire', 'En cours', 'Fait']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await shot(page, 'pose-390');
  });
});

test('dans une colonne, une carte lâchée sous une autre vient après elle, même à gauche', async ({ page }) => {
  const id = await openBoard(page);
  const { columns } = await place(page, id);
  const write = async (column, text) => {
    const point = await at(page, { x: column.x + 100, y: column.y + 300 });
    await page.mouse.dblclick(point.x, point.y);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
  };
  const held = async () => (await read(page, id)).held.map(cards => cards.map(card => card.split(' · ')[0]));
  await write(columns[0], 'Une');
  await expect.poll(held).toEqual([['Une'], [], []]);
  await write(columns[1], 'Deux');
  await expect.poll(held).toEqual([['Une'], ['Deux'], []]);
  await expect.poll(async () => (await read(page, id)).shown).toBe(true);
  // Lâchée sur le bas de la première carte, un peu à gauche de son milieu.
  await drag(page, { x: columns[1].x + 100, y: columns[1].y + 100 }, { x: columns[0].x + 85, y: columns[0].y + 150 });
  await expect.poll(held).toEqual([['Une', 'Deux'], [], []]);
});

test('la barre d’une carte laisse voir le titre de sa colonne et la place de la carte suivante ; le planificateur se présente en une étape', async ({ page }) => {
  const id = await openBoard(page, [sticky('Une carte', 1000, 100)]);
  await place(page, id);
  await expect.poll(async () => (await read(page, id)).columns).toBe(3);
  const card = (await read(page, id)).objects.find(({ text }) => text === 'Une carte');
  const [first] = (await read(page, id)).planner.columns;
  await drag(page, centre(card), { x: first.x + 100, y: first.y + 100 });
  await expect.poll(async () => (await read(page, id)).held[0].length).toBe(1);
  await page.keyboard.press('Escape');
  const { byId, planner } = await read(page, id);
  const held = byId.get(card.id);
  const target = await at(page, { x: held.x + held.w / 2, y: held.y + held.h - 12 });
  await page.mouse.click(target.x, target.y);
  const bar = page.locator('.canvas-selection-toolbar, [data-positioned]').filter({ has: button(page, 'Couleur du post-it') }).first();
  await expect(bar).toBeVisible();
  const box = await bar.boundingBox();
  const next = await at(page, { x: held.x, y: held.y + held.h + 24 });
  const top = await at(page, held);
  const title = await at(page, planner.zone);
  expect(box.y >= next.y + held.h || box.y + box.height <= next.y, 'la place suivante reste libre').toBe(true);
  expect(box.y >= top.y || box.y + box.height <= title.y, 'les titres restent libres').toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-barre.png' });

  await page.keyboard.press('Escape');
  await button(page, 'Présenter').first().click();
  await expect(page.locator('.is-presenting')).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-etape.png' });
  await expect(page.getByText(/1 ?\/ ?1/u).first()).toBeVisible();
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = page => page.getByTestId('canvas-text-editor');
const canvasOf = page => page.getByTestId('board-canvas');
const node = (text, x, y, parent = null, more = {}) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y, w: 176, h: 56, text,
  mindMapParentId: parent?.id ?? null, ...more });

/** Un tableau importé, vu à 100 % autour de l’origine. */
async function openBoard(page, objects, { zoom = 1, x = 0, y = 0 } = {}) {
  await registerByApi(page, 'Camille Racine');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Carte mentale', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await page.request.put(`/api/boards/${id}/start-view`, { data: { x, y, zoom } });
  return { id, ...await openView(page, id, { zoom, x, y }) };
}

async function openView(page, id, { zoom, x, y }) {
  const views = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const frame = String(payload).startsWith('{') ? JSON.parse(String(payload)) : {};
    if (frame.type === 'view') views.push(frame.view);
  }));
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x, y, zoom });
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  /** Point du tableau à l’écran, d’après la vue du moment. */
  const at = async (left, top) => {
    const box = await canvasOf(page).boundingBox();
    const view = views.at(-1);
    return [box.x + box.width / 2 + (left - view.x) * view.zoom, box.y + box.height / 2 + (top - view.y) * view.zoom];
  };
  const named = async text => (await read()).find(object => object.text === text);
  return {
    read, at, named,
    /** Un coin du nœud, à l’écart de son texte. */
    spot: async text => { const { x, y } = await named(text); return at(x + 12, y + 12); },
  };
}

const overlapping = objects => objects.flatMap((a, index) => objects.slice(index + 1)
  .filter(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map(b => `${a.text} × ${b.text}`));
const places = objects => Object.fromEntries(objects.map(({ text, x, y }) => [text, [Math.round(x), Math.round(y)]]).sort());

/** La saisie en cours est entièrement visible, sous les barres de l’écran. */
async function expectFieldInView(page) {
  await expect.poll(async () => {
    const [box, surface] = [await field(page).boundingBox(), await canvasOf(page).boundingBox()];
    return Boolean(box && box.x >= surface.x && box.y >= surface.y && box.x + box.width <= surface.x + surface.width && box.y + box.height <= surface.y + surface.height);
  }).toBe(true);
}

test('forty nodes grow from the keyboard without ever overlapping or leaving the view', async ({ page }) => {
  test.slow();
  const { read, spot } = await openBoard(page, [node('Centre', -88, -28)]);
  await page.mouse.click(...await spot('Centre'));
  // Neuf branches de trois idées, plus la dernière : Tab descend, Entrée ajoute à côté, les flèches remontent.
  const add = async (key, text) => {
    await page.keyboard.press(key);
    await expect(field(page)).toHaveValue('');
    await expectFieldInView(page);
    await page.keyboard.insertText(text);
  };
  await add('Tab', 'B1');
  for (let branch = 1; branch <= 10; branch++) {
    await add('Tab', `B${branch}.1`);
    await add('Enter', `B${branch}.2 avec un texte assez long pour passer à la ligne plusieurs fois dans le nœud`);
    await add('Enter', `B${branch}.3`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowLeft');
    if (branch < 10) await add('Enter', `B${branch + 1}`);
  }
  await expect.poll(async () => (await read()).filter(object => object.text).length, { timeout: 15_000 }).toBe(41);
  // Le dernier texte donne sa taille au nœud juste après son enregistrement.
  await expect.poll(async () => (await read()).filter(object => object.w > 280 && object.w <= 320 && object.h > 56).length).toBe(10);
  const objects = await read();
  expect(overlapping(objects)).toEqual([]);
  const root = objects.find(object => object.text === 'Centre');
  expect(objects.filter(object => object.mindMapParentId === root.id)).toHaveLength(10);
  expect(objects.every(object => object.id === root.id || object.x > root.x + root.w)).toBe(true);
});

const sides = { top: 'Ajouter un nœud enfant au-dessus', right: 'Ajouter un nœud enfant à droite', bottom: 'Ajouter un nœud enfant en dessous', left: 'Ajouter un nœud enfant à gauche' };

/** Flèche qui ramène au parent. */
const back = { top: 'ArrowDown', bottom: 'ArrowUp', left: 'ArrowRight', right: 'ArrowLeft' };

test('forty nodes grow from the buttons of the four sides, and the small one adds a neighbour', async ({ page }) => {
  test.slow();
  const { read, spot, named } = await openBoard(page, [node('Centre', -88, -28)]);
  const write = async text => {
    await expect(field(page)).toHaveValue('');
    await expectFieldInView(page);
    await page.keyboard.insertText(text);
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect.poll(async () => Boolean(await named(text))).toBe(true);
  };
  await page.mouse.click(...await spot('Centre'));
  for (const [side, label] of Object.entries(sides)) {
    await expect(button(page, 'Ajouter un nœud au même niveau')).toHaveCount(0);
    await button(page, label).click();
    await write(`${side} 1`);
    for (const branch of [1, 2, 3]) {
      if (branch > 1) { await button(page, 'Ajouter un nœud au même niveau').click(); await write(`${side} ${branch}`); }
      await button(page, label).click();
      await write(`${side} ${branch}.1`);
      await button(page, 'Ajouter un nœud au même niveau').click();
      await write(`${side} ${branch}.2`);
      await page.keyboard.press(back[side]);
    }
    await page.keyboard.press(back[side]);
  }
  const objects = await read();
  expect(objects).toHaveLength(37);
  expect(overlapping(objects)).toEqual([]);
  const by = text => objects.find(object => object.text === text);
  const centre = by('Centre');
  for (const rank of [1, 2, 3]) {
    expect(by(`top ${rank}`).y + by(`top ${rank}`).h).toBeLessThan(centre.y);
    expect(by(`bottom ${rank}`).y).toBeGreaterThan(centre.y + centre.h);
    expect(by(`left ${rank}`).x + by(`left ${rank}`).w).toBeLessThan(centre.x);
    expect(by(`right ${rank}`).x).toBeGreaterThan(centre.x + centre.w);
  }
});

const family = () => {
  const root = node('Centre', -300, -28);
  const middle = node('Milieu', -56, -68, root);
  const other = node('Autre', -56, 12, root);
  const leaf = node('Feuille', 188, -108, middle);
  const second = node('Seconde', 188, -28, middle);
  return { root, middle, other, leaf, second, all: [root, middle, other, leaf, second] };
};
const moved = (before, names, dx, dy) => Object.fromEntries(Object.entries(before).map(([text, [x, y]]) => [text, names.includes(text) ? [x + dx, y + dy] : [x, y]]));

test('a node takes its descendants when it moves or goes, in one undo', async ({ page }) => {
  const { read, spot } = await openBoard(page, family().all);
  const now = async () => places(await read());
  const before = await now();
  const drag = async (text, dx, dy) => {
    const [x, y] = await spot(text);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
  };
  const everyone = Object.keys(before);
  const branch = ['Milieu', 'Feuille', 'Seconde'];
  await drag('Milieu', 40, -90);
  await expect.poll(now).toEqual(moved(before, branch, 40, -90));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
  await drag('Centre', 30, 60);
  await expect.poll(now).toEqual(moved(before, everyone, 30, 60));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);

  // Repliée, la branche suit de la même façon. La barre suit l’annulation à l’image d’après : avant, elle couvre encore ce nœud.
  const [left, top] = await spot('Milieu');
  await expect.poll(async () => { const { y, height } = await page.locator('.object-bar').boundingBox(); return y + height; }).toBeLessThan(top);
  await page.mouse.click(left, top);
  await button(page, 'Replier cette branche').click();
  await expect(button(page, 'Afficher 2 nœuds cachés')).toBeVisible();
  await drag('Milieu', 20, 30);
  await expect.poll(now).toEqual(moved(before, branch, 20, 30));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(now).toEqual(moved(before, branch, 0, -10));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);

  await expect(button(page, 'Afficher 2 nœuds cachés')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(now).toEqual({ Autre: before.Autre, Centre: before.Centre });
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
  const parents = Object.fromEntries((await read()).map(({ id, text }) => [id, text]));
  expect((await read()).filter(({ mindMapParentId }) => parents[mindMapParentId] === 'Milieu').map(({ text }) => text).sort()).toEqual(['Feuille', 'Seconde']);

  await page.keyboard.press('Escape');
  await page.mouse.click(...await spot('Centre'));
  await page.keyboard.press('Delete');
  await expect.poll(now).toEqual({});
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
});

test('deleting a formatted branch takes it whole, and one undo brings it back', async ({ page }) => {
  const { read, spot } = await openBoard(page, family().all);
  const now = async () => places(await read());
  const before = await now();
  await page.mouse.dblclick(...await spot('Feuille'));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+Enter');
  await expect(field(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await spot('Milieu'));
  await page.keyboard.press('Delete');
  await expect.poll(async () => Object.keys(await now())).toEqual(['Autre', 'Centre']);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Object.keys(await now())).toEqual(Object.keys(before));
});

for (const way of ['keyboard', 'menu']) test(`cutting a formatted node from the ${way} takes its branch, which can be pasted back`, async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium' && way === 'menu', 'Seul Chromium accorde ici le presse-papiers au menu.');
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { read, spot, named } = await openBoard(page, family().all);
  const texts = async () => (await read()).map(({ text }) => text).sort();
  await page.mouse.dblclick(...await spot('Milieu'));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+Enter');
  await expect(field(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await spot('Milieu'), { button: way === 'menu' ? 'right' : 'left' });
  if (way === 'menu') await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Couper');
  else await page.keyboard.press('Control+x');
  await expect.poll(texts).toEqual(['Autre', 'Centre']);
  await canvasOf(page).press('Control+z');
  await expect.poll(texts).toEqual(['Autre', 'Centre', 'Feuille', 'Milieu', 'Seconde']);
  expect((await named('Feuille')).mindMapParentId).toBe((await named('Milieu')).id);
  if (way === 'keyboard') {
    await page.keyboard.press('Control+v');
    await expect.poll(texts).toEqual(['Autre', 'Centre', 'Feuille', 'Feuille', 'Milieu', 'Milieu', 'Seconde', 'Seconde']);
  }
});

test('a branch moves while someone else writes in it, and their text stays', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  try {
    const { id, read, spot, named } = await openBoard(page, family().all);
    const before = places(await read());
    const guest = await other.newPage();
    await withoutGuides(guest);
    await grantByApi(page, id, await registerByApi(guest, 'Lou Partage'), 'editor');
    const seen = await openView(guest, id, { x: 0, y: 0, zoom: 1 });
    await guest.mouse.dblclick(...await seen.spot('Feuille'));
    await expect(field(guest)).toBeFocused();
    await guest.keyboard.press('End');
    await guest.keyboard.insertText(' verte');
    await page.mouse.click(...await spot('Milieu'));
    await page.keyboard.press('Shift+ArrowUp');
    await expect.poll(async () => (await named('Seconde')).y).toBe(before.Seconde[1] - 10);
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await named('Feuille verte'))?.y).toBe(before.Feuille[1] - 10);
  } finally { await other.close(); }
});

test('a map larger than an area may hold still moves by its main node', async ({ page }) => {
  const root = node('Centre', -88, -28);
  const many = Array.from({ length: 620 }, (_, index) => node(`N${index}`, 400 + index % 25 * 200, -800 + Math.floor(index / 25) * 80, root));
  const { read, spot } = await openBoard(page, [root, ...many]);
  const [x, y] = await spot('Centre');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(x - 40, y + 30, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => { const now = places(await read()); return [now.Centre, now.N0, now.N619]; }, { timeout: 20_000 })
    .toEqual([[-128, 2], [360, -770], [400 + 19 * 200 - 40, -800 + 24 * 80 + 30]]);
});

test('a locked descendant stays where it is and keeps its branch from being deleted', async ({ page }) => {
  const { root, middle, other, leaf, second } = family();
  const { read, spot } = await openBoard(page, [root, middle, other, { ...leaf, locked: true }, second]);
  const now = async () => places(await read());
  const before = await now();
  await page.mouse.click(...await spot('Milieu'));
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(now).toEqual(moved(before, ['Milieu', 'Seconde'], 0, 10));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
  await page.keyboard.press('Delete');
  await expect(page.getByText('Déverrouillez les nœuds de la branche avant de la supprimer.')).toBeVisible();
  expect(await now()).toEqual(before);
});

test('two buttons lay the whole map out, and arrows walk through it', async ({ page }) => {
  const { read, spot } = await openBoard(page, family().all);
  const now = async () => places(await read());
  const before = await now();
  await page.mouse.click(...await spot('Centre'));
  await expect(button(page, 'Disposition horizontale')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Disposition verticale').click();
  await expect(button(page, 'Disposition verticale')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await read()).filter(({ text }) => ['Milieu', 'Autre'].includes(text)).every(({ y }) => y === 96)).toBe(true);
  const objects = await read();
  expect(overlapping(objects)).toEqual([]);
  expect(places(objects).Centre).toEqual(before.Centre);
  await canvasOf(page).press('ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => Object.entries(await now()).filter(([text, [x]]) => x !== places(objects)[text][0]).length).toBeGreaterThan(0);
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(places(objects));
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(before);
});

test('double-clicking a branch line leaves no sticky behind', async ({ page }) => {
  const { read, at, named, spot } = await openBoard(page, family().all);
  // Milieu de la liaison entre « Centre » et « Autre », entre les deux nœuds.
  await page.mouse.dblclick(...await at(-90, 16));
  await expect(field(page)).toHaveCount(0);
  // Un déplacement enregistré ensuite montre que rien d’autre n’est parti avant lui.
  await page.mouse.click(...await spot('Feuille'));
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await named('Feuille')).y).toBe(-98);
  expect(await read()).toHaveLength(5);
});

test('the bar of a chosen node never covers another node', async ({ page }) => {
  const { all } = family();
  const { spot, at } = await openBoard(page, all);
  for (const { text } of all) {
    await page.keyboard.press('Escape');
    await page.mouse.click(...await spot(text));
    await expect(button(page, 'Ajouter un nœud enfant')).toBeVisible();
    await expect.poll(async () => {
      const bar = await page.locator('.canevif-canvas__selection-toolbar').boundingBox();
      const covered = [];
      for (const other of all) {
        const [x, y] = await at(other.x, other.y);
        if (bar.x < x + other.w && x < bar.x + bar.width && bar.y < y + other.h && y < bar.y + bar.height) covered.push(other.text);
      }
      return covered;
    }, { message: text }).toEqual([]);
  }
});

test('a node grows with its text, first in width and then in height', async ({ page }) => {
  const { named, spot, read } = await openBoard(page, family().all);
  await page.mouse.dblclick(...await spot('Autre'));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('Une idée un peu plus longue');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await named('Une idée un peu plus longue'))?.w ?? 0).toBeGreaterThan(176);
  const wide = await named('Une idée un peu plus longue');
  expect(wide.w).toBeLessThanOrEqual(320);
  expect(wide).toMatchObject({ x: -56, h: 56 });
  const long = 'Une idée bien plus longue, qui demande plusieurs lignes pour tenir dans la largeur du nœud sans être coupée';
  await page.mouse.dblclick(...await spot('Une idée un peu plus longue'));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(long);
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await named(long))?.h ?? 0).toBeGreaterThan(56);
  expect((await named(long)).w).toBeGreaterThan(280);
  expect((await named(long)).w).toBeLessThanOrEqual(320);
  expect(overlapping(await read())).toEqual([]);
});

test('a folded branch survives a reload, for this person only, and readers get no buttons to add', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const { id, spot, at } = await openBoard(page, family().all);
    await page.mouse.click(...await spot('Milieu'));
    await button(page, 'Replier cette branche').click();
    await page.reload();
    await expect(button(page, 'Afficher 2 nœuds cachés')).toBeVisible();

    const reader = await readerContext.newPage();
    await withoutGuides(reader);
    const email = await registerByApi(reader, 'Lou Lecture');
    await grantByApi(page, id, email, 'viewer');
    await openView(reader, id, { x: 0, y: 0, zoom: 1 });
    await reader.mouse.move(...await at(0, -40));
    await reader.mouse.click(...await at(0, -40));
    await expect(reader.locator('.mind-map-tools__add')).toHaveCount(0);
    await expect(button(reader, 'Afficher 2 nœuds cachés')).toHaveCount(0);

    await button(page, 'Afficher 2 nœuds cachés').click();
    await expect(button(page, 'Afficher 2 nœuds cachés')).toHaveCount(0);
  } finally { await readerContext.close(); }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('buttons around the chosen node stay reachable', async ({ page }) => {
    const { spot, read } = await openBoard(page, [node('Centre', -88, -28)]);
    await page.mouse.click(...await spot('Centre'));
    await button(page, sides.bottom).click();
    await expect(field(page)).toBeFocused();
    await expectFieldInView(page);
    await page.keyboard.insertText('Dessous');
    await button(page, 'Ajouter un nœud au même niveau').click();
    await expect(field(page)).toHaveValue('');
    await expectFieldInView(page);
    await page.keyboard.insertText('À côté');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read()).filter(({ text }) => text).length).toBe(3);
    expect(overlapping(await read())).toEqual([]);
  });
});

const longIdea = 'Une idée bien plus longue, qui demande plusieurs lignes pour tenir dans la largeur du nœud, sans être coupée ni recouvrir ses voisines du dessous';

test('undoing a long text gives the neighbours their place back, and a grown node shrinks after a reload', async ({ page }) => {
  const centre = node('Centre', -300, -28), first = node('Première', 0, -120, centre), next = node('Suivante', 0, -40, centre);
  const { id, read, spot, named } = await openBoard(page, [centre, first, next]);
  const start = places(await read());
  const write = async (from, text) => {
    await page.mouse.dblclick(...await spot(from));
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
    await page.keyboard.press('Control+Enter');
    await expect(field(page)).toHaveCount(0);
  };
  await write('Première', longIdea);
  await expect.poll(async () => (await named('Suivante')).y).toBeGreaterThan(-40);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => places(await read())).toEqual(start);
  expect(await named('Première')).toMatchObject({ w: 176, h: 56 });

  await write('Première', longIdea);
  await expect.poll(async () => (await named(longIdea))?.h ?? 0).toBeGreaterThan(56);
  await openView(page, id, { zoom: 1, x: 0, y: 0 });
  await write(longIdea, 'Court');
  await expect.poll(async () => { const { w, h } = await named('Court') ?? {}; return [w, h]; }).toEqual([176, 56]);
  expect(overlapping(await read())).toEqual([]);
});

// Le nœud du milieu grandit au-delà du suivant : celui-ci doit rester en dessous, puis tout revient, même si la carte est poussée au même instant.
test('a long text keeps the order of the branches, and a nudge right after its undo leaves none of them apart', async ({ page }) => {
  const centre = node('Centre', -300, -28), first = node('Première', 0, -120, centre), middle = node('Milieu', 0, -40, centre), last = node('Dernière', 0, 40, centre);
  const { read, spot, named } = await openBoard(page, [centre, first, middle, last]);
  const start = places(await read());
  await page.mouse.dblclick(...await spot('Milieu'));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(`${longIdea} `.repeat(3).trim());
  await page.keyboard.press('Control+Enter');
  await expect(field(page)).toHaveCount(0);
  await expect.poll(async () => (await named('Dernière')).y).toBeGreaterThan(120);
  expect((await named('Première')).y).toBe(-120);
  expect(overlapping(await read())).toEqual([]);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('ArrowRight');
  const pushed = async () => { const moved = await named('Dernière'); return [moved.x, moved.y]; };
  await expect.poll(pushed).toEqual([1, 40]);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => places(await read())).toEqual(start);
});

test('a branch dropped on another node joins it with its descendants, in one undo', async ({ page }) => {
  const { all } = family();
  const { id, read, spot, named } = await openBoard(page, all);
  const revision = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).revision;
  const parents = async () => {
    const nodes = await read(), names = new Map(nodes.map(({ id, text }) => [id, text]));
    return Object.fromEntries(nodes.map(({ text, mindMapParentId }) => [text, names.get(mindMapParentId) ?? null]).sort());
  };
  const before = { places: places(await read()), parents: await parents() };
  const drag = async (from, to, key) => {
    await page.mouse.move(...await spot(from));
    await page.mouse.down();
    if (key) await page.keyboard.down(key);
    await page.mouse.move(...await spot(to), { steps: 8 });
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
  };
  await drag('Milieu', 'Autre');
  await expect.poll(parents).toEqual({ ...before.parents, Milieu: 'Autre' });
  await expect.poll(async () => overlapping(await read())).toEqual([]);
  const [middle, other, leaf] = [await named('Milieu'), await named('Autre'), await named('Feuille')];
  expect(middle.x).toBeGreaterThan(other.x + other.w);
  expect(leaf.x - middle.x).toBe(244);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => ({ places: places(await read()), parents: await parents() })).toEqual(before);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(parents).toEqual({ ...before.parents, Milieu: 'Autre' });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => ({ places: places(await read()), parents: await parents() })).toEqual(before);

  // Annuler sans attendre la réponse du serveur.
  const written = await revision();
  await drag('Milieu', 'Autre');
  await page.keyboard.press('Control+z');
  // La liaison et trois places, puis leur retour.
  await expect.poll(revision).toBe(written + 8);
  await expect.poll(async () => ({ places: places(await read()), parents: await parents() })).toEqual(before);

  // Avec Ctrl, la branche se déplace seulement.
  await drag('Feuille', 'Autre', 'Control');
  await expect.poll(async () => places(await read()).Feuille).not.toEqual(before.places.Feuille);
  expect(await parents()).toEqual(before.parents);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => places(await read())).toEqual(before.places);

  // Sans glisser : la branche, puis le nœud qui la reçoit.
  await page.keyboard.press('Escape');
  await page.mouse.click(...await spot('Seconde'));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await spot('Autre'));
  await page.keyboard.up('Shift');
  await page.mouse.click(...await spot('Autre'), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Rattacher à « Autre »');
  await expect.poll(parents).toEqual({ ...before.parents, Seconde: 'Autre' });
  await expect.poll(async () => overlapping(await read())).toEqual([]);
});

test('a refused attachment puts the branch and its neighbours back', async ({ page }) => {
  let refused = 0;
  await page.routeWebSocket(/./u, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => {
      const frame = String(message).startsWith('{') ? JSON.parse(String(message)) : {};
      // Comme si quelqu’un avait changé cette liaison juste avant.
      if (frame.op?.expectedMindMapLink) {
        frame.op.expectedMindMapLink.parentId = null;
        refused++;
        server.send(JSON.stringify(frame));
      } else server.send(message);
    });
  });
  const { id, read, spot } = await openBoard(page, family().all);
  const revision = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).revision;
  const before = places(await read()), written = await revision();
  await page.mouse.move(...await spot('Milieu'));
  await page.mouse.down();
  await page.mouse.move(...await spot('Autre'), { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText('La liaison de carte mentale a changé. Vérifiez-la avant de réessayer.')).toBeVisible();
  // Trois places écrites, puis rendues.
  await expect.poll(revision).toBe(written + 6);
  expect(places(await read())).toEqual(before);
  expect(refused).toBe(1);
  await expect(page.getByRole('button', { name: /^Annuler/u })).toBeDisabled();
});

test('a branch label being typed when a private round starts comes back to its author, never to the board', async ({ page }) => {
  const root = node('Racine', -300, -28);
  const child = node('Enfant', 60, -28, root);
  const { id, at, read } = await openBoard(page, [root, child]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.mouse.click(...await at(-26, 0));
  await page.getByRole('button', { name: 'Étiqueter la liaison', exact: true }).click();
  await page.getByLabel('Étiquette de la liaison').fill('car');
  const started = await page.request.post(`/api/boards/${id}/private-workshop`, { headers: { 'X-Canevif-Account': user.id }, data: { action: 'start', anonymous: false, allowOthersToClose: false } });
  expect(started.ok(), await started.text()).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('car');
  expect(JSON.stringify(await read())).not.toContain('"car"');
});

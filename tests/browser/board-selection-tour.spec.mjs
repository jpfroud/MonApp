import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const surface = page => page.getByTestId('board-canvas');
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const editor = page => page.getByTestId('canvas-text-editor');

async function setup(page, objects = []) {
  await registerByApi(page, 'Anne Sélection');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Gestes de sélection', objects } });
  expect(imported.status()).toBe(201);
  const path = '/api/boards/' + (await imported.json()).board.id;
  const views = await openAtStartView(page, path.split('/').at(-1));
  const box = await surface(page).boundingBox();
  const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
  return { at, views, scene: async () => (await page.request.get(path)).json() };
}

/** Ce que le tableau peint à des points de l’écran : bleu de sélection, blanc, vide (le fond est derrière le canevas) ou la couleur. */
async function marks(page, points) {
  return surface(page).evaluate((canvas, places) => {
    const box = canvas.getBoundingClientRect(), scale = canvas.width / box.width, context = canvas.getContext('2d');
    return places.map(({ x, y }) => {
      const [red, green, strong, alpha] = context.getImageData(Math.round((x - box.x) * scale), Math.round((y - box.y) * scale), 1, 1).data;
      if (alpha < 40) return 'vide';
      if (red > 250 && green > 250 && strong > 250) return 'blanc';
      return strong > red + 60 ? 'bleu' : [red, green, strong, alpha].join(' ');
    });
  }, points);
}

test('la sélection se lit à son contour bleu, ses poignées et ses points de connexion', async ({ page }) => {
  const note = { id: randomUUID(), type: 'sticky', x: -260, y: -80, w: 160, h: 160, text: 'Idée', fill: '#fceca3' };
  const shape = { id: randomUUID(), type: 'rect', x: 80, y: -60, w: 160, h: 120, fill: '#d6f0ff' };
  const line = { id: randomUUID(), type: 'connector', x: -200, y: 200, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], stroke: '#29263d' };
  const { at, scene } = await setup(page, [note, shape, line]);
  const painted = (points, expected) => expect.poll(() => marks(page, points)).toEqual(points.map(() => expected));
  const corners = (object, gap) => [[object.x - gap, object.y - gap], [object.x + object.w + gap, object.y - gap],
    [object.x - gap, object.y + object.h + gap], [object.x + object.w + gap, object.y + object.h + gap]].map(([x, y]) => at(x, y));
  const sides = (object, gap) => [[object.x + object.w / 2, object.y - gap], [object.x + object.w + gap, object.y + object.h / 2],
    [object.x + object.w / 2, object.y + object.h + gap], [object.x - gap, object.y + object.h / 2]].map(([x, y]) => at(x, y));

  // Rien de choisi : ni contour, ni poignée, ni point.
  await painted([...corners(note, 5), ...sides(note, 16)], 'vide');

  const middle = at(note.x + note.w / 2, note.y + note.h / 2);
  await page.mouse.click(middle.x, middle.y);
  await expect(bar(page)).toBeVisible();
  await page.mouse.move(at(0, 300).x, at(0, 300).y);
  // Quatre poignées blanches aux coins et quatre points blancs en face des côtés, cernés de bleu.
  await painted([...corners(note, 5), ...sides(note, 16)], 'blanc');
  await painted(sides(note, 16).map(({ x, y }, index) => index % 2 ? { x, y: y - 5 } : { x: x - 5, y }), 'bleu');
  await painted([at(note.x - 5, note.y + 30), at(note.x + 30, note.y - 5)], 'bleu');

  // Tirer un point jusqu’à une forme trace la liaison, et une annulation la retire.
  const [, right] = sides(note, 16);
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(at(shape.x + 20, 0).x, at(shape.x + 20, 0).y, { steps: 8 });
  await page.mouse.up();
  const links = async () => (await scene()).objects.filter(object => object.type === 'connector' && object.id !== line.id);
  await expect.poll(links).toHaveLength(1);
  expect((await links())[0]).toMatchObject({ fromId: note.id, toId: shape.id });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(links).toEqual([]);

  // Une ligne libre montre un rond blanc cerné de bleu à chaque bout, sans cadre autour d’elle.
  const end = at(line.x + 150, line.y);
  await page.mouse.click(end.x, end.y);
  await expect(bar(page)).toBeVisible();
  await page.mouse.move(at(0, 300).x, at(0, 300).y);
  await painted([at(line.x, line.y), at(line.x + line.w, line.y)], 'blanc');
  await painted([at(line.x, line.y - 6), at(line.x + line.w, line.y - 6)], 'bleu');
  await painted([at(line.x + 60, line.y - 5), at(line.x + 60, line.y + 5)], 'vide');

  // Plusieurs objets : un contour pointillé, collé à eux, les réunit, sans point de connexion.
  await page.mouse.click(middle.x, middle.y);
  const other = at(shape.x + shape.w / 2, shape.y + shape.h / 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(other.x, other.y);
  await page.keyboard.up('Shift');
  await expect(button(bar(page), 'Filtrer par type')).toBeVisible();
  await page.mouse.move(at(0, 300).x, at(0, 300).y);
  await painted([sides(note, 16)[0]], 'vide');
  const dots = await marks(page, Array.from({ length: 60 }, (_, index) => at(note.x + 40 + index, note.y - 5)));
  expect(dots.filter(mark => mark === 'bleu').length).toBeGreaterThan(10);
  expect(dots.filter(mark => mark === 'vide').length).toBeGreaterThan(20);
});

test('la molette zoome et le pavé tactile déplace la vue, sans réglage', async ({ page }) => {
  const { at, views } = await setup(page);
  const point = at(90, -40);
  await page.mouse.move(point.x, point.y);
  const view = () => views.at(-1);
  // Une molette avance par crans de 100 ou 120.
  await page.mouse.wheel(0, -120);
  await expect.poll(() => view().zoom).toBeGreaterThan(1.05);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => view().zoom).toBeCloseTo(1, 3);
  // Le geste suivant est reconnu dès que la molette s’est tue un quart de seconde.
  const before = view();
  await expect(async () => {
    await page.mouse.wheel(6, 9);
    expect(view().x).toBeGreaterThan(before.x + 20);
  }).toPass();
  expect(view().y).toBeGreaterThan(before.y + 20);
  expect(view().zoom).toBeCloseTo(1, 5);
  // Pincer, que le navigateur annonce avec Ctrl, zoome aussi au pavé tactile.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -30);
  await page.keyboard.up('Control');
  await expect.poll(() => view().zoom).toBeGreaterThan(1.05);
});

test('un post-it naît carré et jaune, Échap garde son texte et Tab enchaîne', async ({ page }) => {
  const { at, scene } = await setup(page);
  await surface(page).press('n');
  await page.mouse.click(at(-150, 0).x, at(-150, 0).y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Première idée');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  const notes = async () => (await scene()).objects.map(({ type, text, w, h, color, fill }) => ({ type, text, w, h, color: fill ?? color }));
  await expect.poll(notes).toEqual([{ type: 'sticky', text: 'Première idée', w: 160, h: 160, color: '#fff1a5' }]);

  // La note reste choisie : Entrée reprend le texte gardé, Tab valide et ouvre la note suivante du même style.
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('Première idée');
  await page.keyboard.press('End');
  await page.keyboard.type(' relue');
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Deuxième idée');
  await page.keyboard.press('Escape');
  await expect.poll(notes).toEqual(['Première idée relue', 'Deuxième idée'].map(text => ({ type: 'sticky', text, w: 160, h: 160, color: '#fff1a5' })));
});

test('« Carte mentale » pose un sujet, Tab ajoute une branche et Entrée une voisine', async ({ page }) => {
  const { at, scene } = await setup(page);
  await button(page, 'Carte mentale').click();
  const place = at(-120, 40);
  await page.mouse.click(place.x, place.y);
  const nodes = async () => (await scene()).objects.map(({ text, mindMapParentId }) => ({ text, mindMapParentId }));
  await expect(editor(page)).toBeFocused();
  await expect.poll(nodes).toEqual([{ text: '', mindMapParentId: null }]);
  const [root] = (await scene()).objects;
  await page.keyboard.type('Sujet');
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Branche');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Voisine');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(nodes).toEqual([{ text: 'Sujet', mindMapParentId: null }, { text: 'Branche', mindMapParentId: root.id },
    { text: 'Voisine', mindMapParentId: root.id }]);
});

test('« Filtrer par type » ne garde que le type choisi, sans rien écrire', async ({ page }) => {
  const notes = [-300, -120].map(x => ({ id: randomUUID(), type: 'sticky', x, y: -80, w: 140, h: 140, text: 'Note ' + x }));
  const shape = { id: randomUUID(), type: 'rect', x: 80, y: -80, w: 140, h: 140 };
  const text = { id: randomUUID(), type: 'text', x: 80, y: 120, w: 200, h: 36, text: 'Légende' };
  const { scene } = await setup(page, [...notes, shape, text]);
  const before = await scene();
  await surface(page).press('Control+a');
  const filter = button(bar(page), 'Filtrer par type');
  const menu = bar(page).getByRole('menu', { name: 'Filtrer par type', exact: true });
  await filter.press('Enter');
  await expect.poll(async () => (await menu.getByRole('menuitem').allInnerTexts()).sort()).toEqual(['Formes (1)', 'Post-it (2)', 'Textes (1)']);
  await menu.getByRole('menuitem', { name: 'Post-it (2)', exact: true }).press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(filter).toHaveCount(0);
  expect((await scene()).revision).toBe(before.revision);
  // La commande suivante ne touche que les deux notes gardées.
  await surface(page).press('Delete');
  await expect.poll(async () => (await scene()).objects.map(object => object.id).sort()).toEqual([shape.id, text.id].sort());
});

test('la barre d’objet tient sur une ligne pour chaque famille, et un réglage s’ouvre juste dessous', async ({ page }) => {
  const place = (type, column, row, extra = {}) => ({ id: randomUUID(), type, x: -420 + column * 280, y: -160 + row * 240, w: 160, h: 120, ...extra });
  const root = place('rect', 2, 1, { mindMapParentId: null, w: 176, h: 56, text: 'Sujet' });
  const families = {
    'post-it': place('sticky', 0, 0, { h: 160, text: 'Idée' }), texte: place('text', 1, 0, { h: 36, text: 'Titre' }), forme: place('rect', 2, 0),
    zone: place('frame', 0, 1, { w: 220, h: 160, text: 'Zone' }), 'nœud de carte': root,
    'objet verrouillé': place('sticky', 1, 1, { h: 160, text: 'Fixe', locked: true }),
  };
  const { scene } = await setup(page, Object.values(families));
  const before = await scene();
  const id = new URL(page.url()).searchParams.get('board');
  for (const [family, object] of Object.entries(families)) {
    await page.goto(`/?board=${id}#object=${object.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const line = object.locked ? page.getByRole('group', { name: 'Actions de la note verrouillée', exact: true }) : bar(page);
    await expect(line, family).toBeVisible();
    const middles = await line.getByRole('button').evaluateAll(buttons => buttons.filter(node => node.offsetParent)
      .map(node => node.getBoundingClientRect()).map(({ y, height }) => Math.round(y + height / 2)));
    expect(middles.length, family).toBeGreaterThan(object.locked ? 0 : 4);
    expect(Math.max(...middles) - Math.min(...middles), family).toBeLessThanOrEqual(1);
    if (object.locked) continue;
    const setting = line.locator('button[aria-expanded="false"]').first();
    await setting.press('Enter');
    const panel = line.locator('.object-bar__panel, .object-bar__menu');
    await expect(panel, family).toHaveCount(1);
    const [shown, control] = [await panel.boundingBox(), await line.boundingBox()];
    expect(Math.min(Math.abs(shown.y - control.y - control.height), Math.abs(control.y - shown.y - shown.height)), family).toBeLessThan(24);
    await page.keyboard.press('Escape');
    await expect(panel, family).toHaveCount(0);
  }
  expect((await scene()).revision).toBe(before.revision);
});

test('glisser dans le vide trace un cadre de sélection, Espace ou la main déplacent la vue', async ({ page }) => {
  const notes = [-200, 20].map(x => ({ id: randomUUID(), type: 'sticky', x, y: -60, w: 120, h: 120, text: 'Note ' + x }));
  const apart = { id: randomUUID(), type: 'sticky', x: 260, y: -60, w: 120, h: 120, text: 'À part' };
  const { at, views, scene } = await setup(page, [...notes, apart]);
  const before = await scene();
  const drag = async (from, to) => {
    await page.mouse.move(at(...from).x, at(...from).y);
    await page.mouse.down();
    await page.mouse.move(at(...to).x, at(...to).y, { steps: 8 });
    await page.mouse.up();
  };
  const view = () => views.at(-1);
  // Le cadre prend ce qu’il entoure et ne déplace rien.
  await drag([-240, -110], [170, 110]);
  await expect(button(bar(page), 'Ranger la sélection')).toBeVisible();
  expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });
  await surface(page).press('Escape');
  await expect(bar(page)).toHaveCount(0);

  await page.keyboard.down('Space');
  await expect(surface(page)).toHaveCSS('cursor', 'grab');
  await drag([-240, 160], [-140, 200]);
  await page.keyboard.up('Space');
  await expect.poll(view).toMatchObject({ x: -100, y: -40, zoom: 1 });
  await expect(bar(page)).toHaveCount(0);

  await button(page, 'Déplacer la vue (H)').click();
  await drag([-240, 160], [-340, 120]);
  await expect.poll(view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  await button(page, 'Sélection (V)').click();
  await expect(surface(page)).toHaveCSS('cursor', 'default');

  // Le cadre avait bien pris les deux notes, et elles seules.
  await drag([-240, -110], [170, 110]);
  await surface(page).press('Delete');
  await expect.poll(async () => (await scene()).objects.map(object => object.id)).toEqual([apart.id]);
  expect((await scene()).revision).toBe(before.revision + 2);
});

test('le dessin remplace les barres par la sienne, et « Terminer le dessin » les rend', async ({ page }) => {
  const { at, scene } = await setup(page);
  const bars = [page.locator('.board-toolbar'), page.locator('.board-identity')];
  for (const shown of bars) await expect(shown).toBeVisible();
  await button(page, 'Dessiner (D)').click();
  const tools = page.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
  await expect(tools).toBeVisible();
  for (const shown of bars) await expect(shown).toBeHidden();
  const box = await tools.boundingBox(), canvas = await surface(page).boundingBox();
  expect(Math.abs(box.x + box.width / 2 - canvas.x - canvas.width / 2)).toBeLessThan(2);
  expect(box.y).toBeLessThan(40);

  await page.mouse.move(at(-120, 0).x, at(-120, 0).y);
  await page.mouse.down();
  await page.mouse.move(at(120, 60).x, at(120, 60).y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await scene()).objects.map(object => object.type)).toEqual(['pen']);
  await expect(tools).toBeVisible();
  await button(tools, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await scene()).objects).toEqual([]);
  await button(tools, 'Terminer le dessin').click();
  await expect(tools).toHaveCount(0);
  for (const shown of bars) await expect(shown).toBeVisible();
  await expect(surface(page)).toBeFocused();
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { fullContent } from '../product/portable-content.mjs';
import { chooseContextCommand, contextCommand, createBoardByApi, expectBoardFocused, grantByApi, openAtStartView,
  redoReady, registerByApi, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const toolbar = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
const panel = page => page.getByRole('group', { name: 'Bibliothèque de contenu', exact: true });
const tiles = page => panel(page).locator('[data-library-item]');
const tile = (page, name) => tiles(page).filter({ hasText: name });
const naming = page => page.getByRole('dialog', { name: 'Ajouter à la bibliothèque', exact: true });
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const preview = page => page.getByTestId('placement-preview');

const note = (text, more = {}) => ({ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text, fill: '#fff2a8', ...more });
const boardPath = id => `/api/boards/${id}`;
const objectsOf = async (page, id) => (await (await page.request.get(boardPath(id))).json()).objects;
const textsOf = async (page, id) => (await objectsOf(page, id)).map(({ text }) => text).sort();

async function headersOf(page) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  return { 'X-MonApp-Account': user.id };
}
/** Contenus de la personne connectée, tels que le serveur les garde. */
async function kept(page) {
  const { items } = await (await page.request.get('/api/content-library', { headers: await headersOf(page) })).json();
  return items;
}
async function keep(page, boardId, name, scene) {
  const id = randomUUID();
  const response = await page.request.put(`/api/content-library/${id}`, { headers: await headersOf(page), data: { name, boardId, scene } });
  expect(response.status(), await response.text()).toBe(201);
  return id;
}
async function boardWith(page, name, objects, stickyTags) {
  const response = await page.request.post('/api/boards/import', { headers: await headersOf(page),
    data: stickyTags ? { format: 'canevif-board', version: 3, name, scene: { objects, textFormats: [], gridAreas: [], stickyTags } } : { name, objects } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).board.id;
}
/** Place d’un point du tableau à l’écran, vue centrée sur l’origine à 100 %. */
async function open(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  const box = await canvas(page).boundingBox();
  return (x, y) => ({ x: Math.round(box.x + box.width / 2) + x, y: Math.round(box.y + box.height / 2) + y });
}
/** Ouvre le tableau de quelqu’un d’autre, dont on ne règle pas la vue de départ. */
async function join(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}
/** Choisit « Ajouter à › Bibliothèque de contenu » pour tout le tableau, au clavier. */
async function addAll(page) {
  await canvas(page).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+F10');
  await (await contextCommand(selectionMenu(page), 'Bibliothèque de contenu')).press('Enter');
  const field = naming(page).getByLabel('Nom du contenu');
  await expect(field).toBeFocused();
  return field;
}
async function openLibrary(page) {
  await button(toolbar(page), 'Bibliothèque de contenu').click();
  await expect(panel(page)).toBeVisible();
  return panel(page);
}
/** Choisit « Ajouter à › Bibliothèque de contenu » au clic droit sur ce point. */
async function addFrom(page, { x, y }) {
  await page.mouse.click(x, y, { button: 'right' });
  await chooseContextCommand(selectionMenu(page), 'Bibliothèque de contenu');
  await expect(naming(page)).toBeVisible();
  return naming(page).getByLabel('Nom du contenu');
}
const middle = ({ x, y, w, h }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });

/** Le même contenu sous des identifiants et à une place quelconques : il ne reste que ce que la personne voit et relie. */
function canonical({ objects, ...sidecars }) {
  const left = Math.min(...objects.map(({ x }) => x));
  const top = Math.min(...objects.map(({ y }) => y));
  const near = value => Math.round(value * 100) / 100;
  // Une copie arrive déverrouillée : « non verrouillé » et « rien » disent la même chose. L’ordre des champs ne compte pas.
  const plain = value => Array.isArray(value) ? value.map(plain) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([field, entry]) => field !== 'locked' || entry).sort(([a], [b]) => a < b ? -1 : 1).map(([field, entry]) => [field, plain(entry)]))
    : value;
  // Le tracé d’une liaison suit ses extrémités : il se recalcule sans changer le contenu.
  const placed = objects.map(({ x, y, w, h, points, ...object }) => object.fromId || object.toId ? { ...object, sides: points?.slice(2) ?? [] }
    : { ...object, ...(points && { points }), box: [near(x - left), near(y - top), w, h] })
    .sort((a, b) => JSON.stringify([a.type, a.text ?? '', a.box ?? '']).localeCompare(JSON.stringify([b.type, b.text ?? '', b.box ?? ''])));
  const rank = new Map(placed.map(({ id }, index) => [id, index]));
  const lists = ['textFormats', 'gridAreas', 'tableFields', 'tableFormulas', 'tableRowLayouts', 'tableTextFormats']
    .map(name => [name, [...sidecars[name] ?? []].sort((a, b) => rank.get(a.objectId) - rank.get(b.objectId))]);
  lists.push(['stickyTags', sidecars.stickyTags ?? []]);
  const names = new Map();
  const name = id => names.get(id) ?? names.set(id, `n${names.size}`).get(id);
  for (const { id } of placed) name(id);
  return JSON.parse(JSON.stringify(plain({ objects: placed.map(object => ({ ...object, ...(object.groupId && { groupId: name(object.groupId) }) })), ...Object.fromEntries(lists) }))
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, name));
}
/** Tout ce que garde un tableau, mises en forme et colonnes comprises. */
async function wholeBoard(page, id) {
  const response = await page.request.get(`${boardPath(id)}/native-archive`, { headers: { ...await headersOf(page), 'X-MonApp-Native-Archive-Version': '3',
    'X-MonApp-Native-Archive-Links': '1', 'X-MonApp-Native-Archive-Shape-Labels': '1', 'X-MonApp-Native-Archive-Cell-Formats': '1' } });
  expect(response.status()).toBe(200);
  return response.json();
}

test('un clic droit enregistre l’objet sous son premier texte, et la bibliothèque montre ce qu’il contient', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await boardWith(page, 'Origine', [note('Parcours client', { tags: ['Terrain'] })], [{ label: 'Terrain', color: '#2266cc' }]);
  const at = await open(page, id);
  const name = await addFrom(page, at(0, 0));
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Parcours client');
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  await expect(page.getByText('« Parcours client » est dans votre bibliothèque.', { exact: true })).toBeVisible();
  await button(page, 'Ouvrir la bibliothèque').click();
  await expect(tile(page, 'Parcours client')).toHaveAccessibleName('Parcours client, 1 objet');
  const drawing = tile(page, 'Parcours client').locator('img');
  await expect(drawing).toBeVisible();
  // Le dessin est celui du post-it jaune et de son étiquette bleue, pas une image générique.
  expect(await drawing.evaluate(async image => {
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight }).getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight).data;
    let yellow = 0;
    let blue = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [r, g, b, a] = pixels.subarray(index, index + 4);
      if (r > 245 && g > 230 && b < 190 && a > 250) yellow += 4;
      if (Math.abs(r - 0x22) + Math.abs(g - 0x66) + Math.abs(b - 0xcc) < 24) blue += 4;
    }
    return [yellow / pixels.length > .3, blue / pixels.length > .005];
  })).toEqual([true, true]);
  expect(await kept(page)).toMatchObject([{ name: 'Parcours client', objects: 1 }]);
});

test('une zone emporte son contenu, une branche repliée ses nœuds masqués', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const zone = { id: randomUUID(), type: 'frame', x: -420, y: -200, w: 360, h: 300, text: 'Entretien', fill: '#eef3ff' };
  const topic = { id: randomUUID(), type: 'rect', x: 40, y: -40, w: 180, h: 64, text: 'Sujet', mindMapParentId: null };
  const idea = { ...topic, id: randomUUID(), x: 280, text: 'Idée', mindMapParentId: topic.id };
  const detail = { ...topic, id: randomUUID(), x: 520, text: 'Détail', mindMapParentId: idea.id };
  const id = await boardWith(page, 'Origine', [zone, note('Question', { x: -320, y: -100, frameParentId: zone.id }), topic, idea, detail]);
  const at = await open(page, id);
  await page.mouse.click(...Object.values(at(370, -8)));
  await button(page, 'Masquer les nœuds enfants').click();
  await expect(await addFrom(page, at(370, -8))).toHaveValue('Idée');
  await page.keyboard.type('Branche');
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  await expect(await addFrom(page, at(-400, 80))).toHaveValue('Entretien');
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  expect(await kept(page)).toMatchObject([{ name: 'Entretien', objects: 2 }, { name: 'Branche', objects: 2 }]);
});

test('un clic pose le contenu au centre, sélectionné ; il se retire et revient en un geste', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const pair = [note('Avant', { x: 900, y: 700 }), note('Après', { x: 1100, y: 700 })];
  await keep(page, await createBoardByApi(page, 'Origine'), 'Duo', { objects: pair });
  const id = await boardWith(page, 'Arrivée', [note('Déjà là', { x: -600, y: -400 })]);
  await open(page, id);
  await openLibrary(page);
  await tile(page, 'Duo').click();
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => textsOf(page, id)).toEqual(['Après', 'Avant', 'Déjà là']);
  const added = async () => (await objectsOf(page, id)).filter(({ text }) => text !== 'Déjà là').sort((a, b) => a.x - b.x);
  const [first, second] = await added();
  expect([first.text, second.x - first.x, second.y - first.y]).toEqual(['Avant', 200, 0]);
  expect([Math.round(first.x + 180), Math.round(first.y + 80)]).toEqual([0, 0]);
  expect(pair.map(({ id }) => id)).not.toContain(first.id);

  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => textsOf(page, id)).toEqual(['Déjà là']);
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(added).toMatchObject([{ id: first.id, x: first.x, y: first.y }, { id: second.id }]);
  // La copie revient sélectionnée : une touche l’efface entière.
  await undoReady(page);
  await page.keyboard.press('Delete');
  await expect.poll(() => textsOf(page, id)).toEqual(['Déjà là']);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => textsOf(page, id)).toEqual(['Après', 'Avant', 'Déjà là']);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(await textsOf(page, id)).toEqual(['Après', 'Avant', 'Déjà là']);
});

test('glisser pose le contenu là où on le lâche, dans la zone qui s’y trouve', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  await keep(page, await createBoardByApi(page, 'Origine'), 'Fiche', { objects: [note('Fiche', { x: 5000, y: 5000, w: 200, h: 120 })] });
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: -200, w: 420, h: 400, text: 'Accueil', fill: '#eef3ff' };
  const id = await boardWith(page, 'Arrivée', [zone]);
  const at = await open(page, id);
  await openLibrary(page);
  await expect(tile(page, 'Fiche').locator('img')).toBeVisible();
  const box = await tile(page, 'Fiche').boundingBox();
  const target = at(210, 40);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await expect(preview(page)).toBeVisible();
  await expect(async () => {
    const shown = middle(await preview(page).boundingBox().then(({ x, y, width: w, height: h }) => ({ x, y, w, h })));
    expect(Math.abs(shown.x - target.x) + Math.abs(shown.y - target.y)).toBeLessThan(4);
  }).toPass({ timeout: 5000 });
  await page.mouse.up();
  await expect(preview(page)).toHaveCount(0);
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  const placed = (await objectsOf(page, id)).find(({ type }) => type === 'sticky');
  expect(placed).toMatchObject({ text: 'Fiche', w: 200, h: 120, frameParentId: zone.id });
  expect(middle(placed)).toEqual({ x: 210, y: 40 });
});

test('zones, grille, tableaux, cartes, croquis et liaisons reviennent à l’identique, dans les deux sens', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const source = fullContent();
  await keep(page, await createBoardByApi(page, 'Origine'), 'Tout', source);
  const id = await createBoardByApi(page, 'Arrivée');
  await open(page, id);
  await openLibrary(page);
  await tile(page, 'Tout').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(source.objects.length);
  expect(canonical(await wholeBoard(page, id))).toEqual(canonical(source));

  await undoReady(page);
  await (await addAll(page)).fill('Tout, repris');
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  const [{ id: again, name }] = await kept(page);
  expect(name).toBe('Tout, repris');
  const { scene } = await (await page.request.get(`/api/content-library/${again}`, { headers: await headersOf(page) })).json();
  expect(canonical(scene)).toEqual(canonical(source));
});

test('un schéma de quarante formes et trois photos lourdes se pose, se retire et revient', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const origin = await createBoardByApi(page, 'Origine');
  const id = await createBoardByApi(page, 'Arrivée');
  await open(page, id);
  const photos = await page.evaluate(() => Array.from({ length: 3 }, () => {
    const context = Object.assign(document.createElement('canvas'), { width: 400, height: 400 }).getContext('2d');
    const noise = context.createImageData(400, 400);
    for (let start = 0; start < noise.data.length; start += 65_536) crypto.getRandomValues(noise.data.subarray(start, start + 65_536));
    for (let alpha = 3; alpha < noise.data.length; alpha += 4) noise.data[alpha] = 255;
    context.putImageData(noise, 0, 0);
    return context.canvas.toDataURL('image/png');
  }));
  expect(photos.join('').length).toBeGreaterThan(1.8 * 1024 * 1024);
  const shapes = Array.from({ length: 40 }, (_, index) => ({ id: randomUUID(), type: 'rect', x: 200 * (index % 8), y: 140 * Math.floor(index / 8), w: 140, h: 80, text: `Étape ${index + 1}` }));
  const links = shapes.slice(1).map((shape, index) => ({ id: randomUUID(), type: 'connector', x: shape.x, y: shape.y, w: 60, h: 0, fromId: shapes[index].id, toId: shape.id }));
  const images = photos.map((url, index) => ({ id: randomUUID(), type: 'image', x: 420 * index, y: 800, w: 400, h: 400, url }));
  const objects = [...shapes, ...links, ...images];
  await keep(page, origin, 'Processus', { objects });
  await openLibrary(page);
  await expect(tile(page, 'Processus').locator('img')).toBeVisible();
  await tile(page, 'Processus').click();
  const count = async () => (await objectsOf(page, id)).length;
  await expect.poll(count).toBe(objects.length);
  expect(canonical(await wholeBoard(page, id))).toEqual(canonical({ objects }));
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(count).toBe(0);
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(count).toBe(objects.length);
});

test('chercher, renommer et retirer un contenu', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Origine');
  for (const name of ['Persona', 'Carte d’empathie', 'Rétrospective']) await keep(page, id, name, { objects: [note(name)] });
  await open(page, id);
  await openLibrary(page);
  await expect(tiles(page)).toHaveText(['Rétrospective', 'Carte d’empathie', 'Persona']);
  const search = panel(page).getByLabel('Rechercher dans la bibliothèque');
  await search.fill('retro');
  await expect(tiles(page)).toHaveText(['Rétrospective']);
  await search.fill('budget');
  await expect(panel(page).getByText('Aucun contenu ne porte ce nom.', { exact: true })).toBeVisible();
  await search.fill('');
  await expect(tiles(page)).toHaveCount(3);

  const actions = name => button(panel(page), `Actions pour ${name}`);
  const choose = async (name, action) => {
    await actions(name).click();
    await page.getByRole('menu', { name: `Actions pour ${name}`, exact: true }).getByRole('menuitem', { name: action, exact: true }).click();
  };
  await choose('Persona', 'Renommer');
  const field = page.getByRole('dialog', { name: 'Renommer le contenu', exact: true }).getByLabel('Nom', { exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Persona');
  await page.keyboard.type('Fiche persona');
  await page.keyboard.press('Enter');
  await expect(tiles(page)).toHaveText(['Rétrospective', 'Carte d’empathie', 'Fiche persona']);
  await expect(tile(page, 'Fiche persona')).toBeFocused();

  await choose('Carte d’empathie', 'Retirer de la bibliothèque');
  const warning = page.getByRole('dialog', { name: 'Retirer « Carte d’empathie » ?', exact: true });
  await expect(button(warning, 'Annuler')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(warning).toHaveCount(0);
  await expect(actions('Carte d’empathie')).toBeFocused();
  await choose('Carte d’empathie', 'Retirer de la bibliothèque');
  await button(warning, 'Retirer').click();
  await expect(tiles(page)).toHaveText(['Rétrospective', 'Fiche persona']);
  await expect(tile(page, 'Fiche persona')).toBeFocused();
  expect((await kept(page)).map(({ name }) => name)).toEqual(['Rétrospective', 'Fiche persona']);
  // Le dernier contenu parti, le clavier reste dans le panneau.
  for (const name of ['Fiche persona', 'Rétrospective']) {
    await choose(name, 'Retirer de la bibliothèque');
    await page.getByRole('dialog', { name: `Retirer « ${name} » ?`, exact: true }).getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(tile(page, name)).toHaveCount(0);
  }
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('un contenu enregistré dans un onglet se retrouve dans l’autre ; retiré ailleurs, il le dit', async ({ page, context }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await boardWith(page, 'Origine', [note('Partagé entre onglets')]);
  const at = await open(page, id);
  const other = await context.newPage();
  await open(other, await createBoardByApi(page, 'Autre tableau'));
  await openLibrary(other);
  await expect(panel(other).getByText('Retrouvez ici ce que vous réutilisez.', { exact: true })).toBeVisible();
  await other.keyboard.press('Escape');
  await addFrom(page, at(0, 0));
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  await openLibrary(other);
  await expect(tiles(other)).toHaveText(['Partagé entre onglets']);

  const [{ id: item }] = await kept(page);
  expect((await page.request.delete(`/api/content-library/${item}`, { headers: await headersOf(page) })).status()).toBe(200);
  await button(panel(other), 'Actions pour Partagé entre onglets').click();
  await other.getByRole('menuitem', { name: 'Renommer', exact: true }).click();
  await other.keyboard.type('Trop tard');
  await other.keyboard.press('Enter');
  await expect(tiles(other)).toHaveCount(0);
  await expect(panel(other).getByText('Ce contenu n’est plus dans votre bibliothèque.', { exact: true })).toBeAttached();
});

test('enregistrer, chercher et poser se font au clavier', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await boardWith(page, 'Origine', [note('Au clavier')]);
  await keep(page, id, 'Plus ancien', { objects: [note('Plus ancien')] });
  await open(page, id);
  await addAll(page);
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  await expectBoardFocused(page);

  const tool = button(toolbar(page), 'Bibliothèque de contenu');
  await tool.press('Enter');
  await expect(tiles(page)).toHaveText(['Au clavier', 'Plus ancien']);
  await panel(page).getByLabel('Rechercher dans la bibliothèque').press('ArrowDown');
  await expect(tile(page, 'Au clavier')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tile(page, 'Plus ancien')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(panel(page), 'Actions pour Plus ancien')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Renommer', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Renommer le contenu', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(panel(page), 'Actions pour Plus ancien')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect.poll(() => textsOf(page, id)).toEqual(['Au clavier', 'Plus ancien']);
  await expectBoardFocused(page);
  await tool.press('Enter');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(tool).toBeFocused();
});

test('un lecteur garde une copie de ce qu’il voit, dans sa propre bibliothèque', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(reader, 'Lou Lecture')]);
    const id = await boardWith(page, 'Origine', [note('À reprendre')]);
    await grantByApi(page, id, email, 'viewer');
    await join(reader, id);
    await expect(button(toolbar(reader), 'Bibliothèque de contenu')).toHaveCount(0);
    await addAll(reader);
    await reader.keyboard.press('Enter');
    await expect(reader.getByText('« À reprendre » est dans votre bibliothèque.', { exact: true })).toBeVisible();
    await expect(button(reader, 'Ouvrir la bibliothèque')).toHaveCount(0);
    expect((await kept(reader)).map(({ name }) => name)).toEqual(['À reprendre']);
    expect(await kept(page)).toEqual([]);

    const own = await createBoardByApi(reader, 'Le mien');
    await open(reader, own);
    await openLibrary(reader);
    await tile(reader, 'À reprendre').click();
    await expect.poll(() => textsOf(reader, own)).toEqual(['À reprendre']);
  } finally { await context.close(); }
});

test('images retirées pendant l’atelier : un contenu qui en contient ne se pose pas', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
    const image = fullContent().objects.find(({ type }) => type === 'image');
    await keep(member, await createBoardByApi(member, 'Origine'), 'Illustration', { objects: [{ ...image, frameParentId: undefined }, note('Légende')] });
    const id = await createBoardByApi(page, 'Atelier');
    await grantByApi(page, id, email, 'editor');
    await join(member, id);
    const { draftScope } = await (await page.request.get(boardPath(id))).json();
    const limited = await page.request.patch(`${boardPath(id)}/workshop/tools`, { headers: await headersOf(page),
      data: { draftScope, expectedVersion: 0, active: true, images: false, drawing: true } });
    expect(limited.status(), await limited.text()).toBe(200);
    await expect(button(toolbar(member), 'Images')).toHaveCount(0);
    await openLibrary(member);
    await tile(member, 'Illustration').click();
    await expect(member.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect(await objectsOf(page, id)).toEqual([]);
  } finally { await context.close(); }
});

test.describe('quand le réseau tombe', () => {
  // Le service worker relaierait les requêtes sans passer par la coupure.
  test.use({ serviceWorkers: 'block' });

  test('la liste illisible propose de réessayer', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Origine');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    let down = true;
    await page.route(url => url.pathname === '/api/content-library', route => down ? route.abort() : route.continue());
    await open(page, id);
    await openLibrary(page);
    await expect(panel(page).getByRole('alert')).toBeVisible();
    down = false;
    await button(panel(page), 'Réessayer').click();
    await expect(tiles(page)).toHaveText(['Persona']);
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  });

  test('une confirmation perdue n’enregistre et ne pose qu’une fois', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Origine', [note('Une seule fois', { x: -500 })]);
    const at = await open(page, id);
    const requests = [];
    let losses = 1;
    await page.route(url => /^\/api\/(?:content-library\/|boards\/[^/]+\/scene-placements$)/u.test(url.pathname), async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.continue();
      const response = await route.fetch();
      requests.push([request.method(), response.status()]);
      if (losses > 0) { losses -= 1; return route.abort(); }
      return route.fulfill({ response });
    });
    await addFrom(page, at(-420, 0));
    await page.keyboard.press('Enter');
    await expect(naming(page).getByRole('alert')).toBeVisible();
    // Changer d’avis sur le nom entre deux essais ne crée pas un second contenu.
    await naming(page).getByLabel('Nom du contenu').fill('Une fois');
    await page.keyboard.press('Enter');
    await expect(naming(page)).toHaveCount(0);
    expect(requests).toEqual([['PUT', 201], ['PUT', 200], ['PATCH', 200]]);
    expect(await kept(page)).toMatchObject([{ name: 'Une fois' }]);

    losses = 1;
    await openLibrary(page);
    await tile(page, 'Une fois').click();
    await expect.poll(() => requests.slice(3)).toEqual([['POST', 201], ['POST', 200]]);
    await undoReady(page);
    expect(await textsOf(page, id)).toEqual(['Une seule fois', 'Une seule fois']);
    await page.keyboard.press('Control+z');
    await expect.poll(() => textsOf(page, id)).toEqual(['Une seule fois']);
  });

  test('une pose sans réseau attend, puis arrive une fois', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    await open(page, id);
    let down = true;
    await page.route(url => url.pathname.endsWith('/scene-placements'), route => down ? route.abort() : route.continue());
    await openLibrary(page);
    await tile(page, 'Persona').click();
    await expect(page.getByText('La pose attend le retour de la connexion.', { exact: true })).toBeVisible();
    expect(await objectsOf(page, id)).toEqual([]);
    down = false;
    await button(page, 'Réessayer').click();
    await expect.poll(() => textsOf(page, id)).toEqual(['Persona']);
    await expect(page.getByText('La pose attend le retour de la connexion.', { exact: true })).toHaveCount(0);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => objectsOf(page, id)).toEqual([]);
  });
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('enregistrer depuis le menu de l’objet, puis reposer depuis « Plus d’outils »', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Origine', [note('Mobile', { x: -60, y: -60, w: 120, h: 120 })]);
    for (let index = 1; index <= 8; index += 1) await keep(page, id, `Fiche ${index}`, { objects: [note(`Fiche ${index}`)] });
    const at = await open(page, id);
    const { x, y } = at(0, 0);
    await page.touchscreen.tap(x, y);
    await button(page, 'Plus d’actions pour la note').tap();
    await selectionMenu(page).getByRole('menuitem', { name: 'Ajouter à', exact: true }).tap();
    await selectionMenu(page).getByRole('menuitem', { name: 'Bibliothèque de contenu', exact: true }).tap();
    await button(naming(page), 'Enregistrer').tap();
    await expect(naming(page)).toHaveCount(0);

    await button(toolbar(page), 'Plus d’outils').tap();
    await button(page.getByRole('group', { name: 'Plus d’outils', exact: true }), 'Bibliothèque de contenu').tap();
    await expect(tiles(page)).toHaveCount(9);
    // Neuf contenus dépassent la hauteur : la liste défile, et la barre d’outils reste libre.
    const [shown, bar] = await Promise.all([panel(page).boundingBox(), toolbar(page).boundingBox()]);
    expect(shown.y + shown.height).toBeLessThanOrEqual(bar.y);
    expect(shown.x).toBeGreaterThanOrEqual(0);
    expect(shown.x + shown.width).toBeLessThanOrEqual(390);
    await tile(page, 'Mobile').tap();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => textsOf(page, id)).toEqual(['Mobile', 'Mobile']);
    const [, placed] = await objectsOf(page, id);
    const corner = at(placed.x, placed.y);
    expect(corner.y).toBeGreaterThan(54);
    expect(corner.y + placed.h).toBeLessThan(bar.y);
  });
});

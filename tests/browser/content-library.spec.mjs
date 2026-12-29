import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { fullContent } from '../product/portable-content.mjs';
import { libraryIcon } from '../support/icons.mjs';
import { plannedBoard } from './planned-board.mjs';
import { chooseContextCommand, contextCommand, createBoardByApi, expectBoardFocused, grantByApi, openAtStartView, openFacilitation,
  redoReady, registerByApi, showObjectProperties, slowReceipts, undoReady, writeAs } from './support.mjs';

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
  return { 'X-Canevif-Account': user.id };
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
/** Part de cette couleur dans une image. WebKit rend parfois une image vide à la première lecture, même décodée : la relire avec `expect.poll`. */
const share = (image, color) => image.evaluate(async (element, [red, green, blue]) => {
  await element.decode();
  const context = Object.assign(document.createElement('canvas'), { width: element.naturalWidth, height: element.naturalHeight }).getContext('2d');
  context.drawImage(element, 0, 0);
  const pixels = context.getImageData(0, 0, element.naturalWidth, element.naturalHeight).data;
  let found = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (Math.abs(pixels[index] - red) + Math.abs(pixels[index + 1] - green) + Math.abs(pixels[index + 2] - blue) < 24 && pixels[index + 3] > 250) found += 4;
  }
  return found / pixels.length;
}, color);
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
  const response = await page.request.get(`${boardPath(id)}/native-archive`, { headers: { ...await headersOf(page), 'X-Canevif-Native-Archive-Version': '3',
    'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Cell-Formats': '1' } });
  expect(response.status()).toBe(200);
  return response.json();
}
/** Fonds des textes : seule la liaison en direct les donne. */
async function backgroundsOf(page, id) {
  const account = (await headersOf(page))['X-Canevif-Account'];
  return page.evaluate(path => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}${path}`);
    socket.addEventListener('error', () => reject(new Error('Lecture interrompue')));
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type !== 'snapshot') return;
      socket.close();
      resolve(message.textBackgrounds);
    });
  }), `${boardPath(id)}/live?account=${account}&textBackgrounds=1`);
}
const revisionOf = async (page, id) => (await (await page.request.get(boardPath(id))).json()).revision;
/** De quoi agir sur un objet du tableau, désigné par son texte ou son type. */
function hands(page, id, at) {
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  /** Place à l’écran d’un point de l’objet, en part de sa largeur et de sa hauteur. */
  const spot = async (name, across = 0.5, down = 0.5) => {
    const { x, y, w, h } = (await objectsOf(page, id)).find(({ type, text }) => type === name || text === name);
    return at(Math.round(x + w * across), Math.round(y + h * down));
  };
  const click = async (...target) => { const { x, y } = await spot(...target); await page.mouse.click(x, y); };
  const command = async (text, name, folder) => {
    const { x, y } = await spot(text);
    await page.mouse.click(x, y, { button: 'right' });
    await chooseContextCommand(selectionMenu(page), name, folder);
  };
  /** Ouvre l’éditeur de cet objet et y écrit. */
  const type = async (editor, target, text) => {
    const { x, y } = await spot(...target);
    await page.mouse.dblclick(x, y);
    await expect(page.getByTestId(editor)).toBeFocused();
    await page.keyboard.type(text);
  };
  return { bar, spot, click, command, type };
}
/**
 * Fait ces gestes sur le contenu qui vient d’être posé, annule tout, puis rétablit tout : le tableau repasse par les mêmes états.
 * `kept` : textes des objets déjà là, qui ne bougent pas quand le contenu s’en va.
 */
async function replay(page, id, gestures, kept = []) {
  /** Le tableau sans l’heure ni le numéro de ses écritures. Un réglage annulé sur un objet déjà là revient vide au lieu d’absent. */
  const state = async () => {
    const { objects, textFormats = [], tableTextFormats = [] } = await wholeBoard(page, id);
    return JSON.stringify([objects, textFormats, tableTextFormats, await backgroundsOf(page, id)].map(list => [...list].sort((a, b) => (a.id ?? a.objectId).localeCompare(b.id ?? b.objectId))),
      (_, value) => value === null || Array.isArray(value) && !value.length ? undefined : value);
  };
  const step = async gesture => {
    const before = await revisionOf(page, id);
    await gesture();
    await expect.poll(() => revisionOf(page, id)).toBeGreaterThan(before);
  };
  const states = [['pose', await state()]];
  for (const [name, gesture] of Object.entries(gestures)) await test.step(name, async () => {
    await step(gesture);
    await undoReady(page);
    const changed = await state();
    expect(changed).not.toBe(states.at(-1)[1]);
    states.push([name, changed]);
    await page.keyboard.press('Escape');
  });
  for (const [name] of states.toReversed()) await test.step(`annuler : ${name}`, () => step(async () => { await undoReady(page); await page.keyboard.press('Control+z'); }));
  await expect.poll(() => textsOf(page, id)).toEqual(kept);
  for (const [name, expected] of states) await test.step(`rétablir : ${name}`, async () => {
    await step(async () => { await redoReady(page); await page.keyboard.press('Control+Shift+z'); });
    await expect.poll(state).toBe(expected);
  });
}

test('un clic droit enregistre l’objet sous son premier texte, et la bibliothèque montre ce qu’il contient', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await boardWith(page, 'Origine', [note('Parcours client', { tags: ['Terrain'] })], [{ label: 'Terrain', color: '#2266cc' }]);
  const at = await open(page, id);
  const name = await addFrom(page, at(0, 0));
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Parcours client');
  // La fenêtre montre ce que l’on garde avant de l’enregistrer.
  const preview = naming(page).getByRole('img', { name: 'Aperçu du contenu', exact: true });
  await expect(preview).toBeVisible();
  await expect.poll(() => share(preview, [0xff, 0xf2, 0xa8])).toBeGreaterThan(0.3);
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  await expect(page.getByText('« Parcours client » est dans votre bibliothèque.', { exact: true })).toBeVisible();
  await button(page, 'Ouvrir la bibliothèque').click();
  await expect(tile(page, 'Parcours client')).toHaveAccessibleName('Parcours client, 1 objet');
  const drawing = tile(page, 'Parcours client').locator('img');
  await expect(drawing).toBeVisible();
  // Le dessin est celui du post-it jaune et de son étiquette bleue, pas une image générique.
  await expect.poll(() => share(drawing, [0xff, 0xf2, 0xa8])).toBeGreaterThan(0.3);
  await expect.poll(() => share(drawing, [0x22, 0x66, 0xcc])).toBeGreaterThan(0.005);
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
  // La barre ouvre aussi la bibliothèque : le message qui la propose n’a plus de raison d’être.
  const saved = page.getByText('« Entretien » est dans votre bibliothèque.', { exact: true });
  await expect(saved).toBeVisible();
  await openLibrary(page);
  await expect(saved).toHaveCount(0);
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
  // 390 pixels : à 400, ce bruit dépasse parfois sous WebKit les 750 000 caractères admis pour une image.
  const photos = await page.evaluate(() => Array.from({ length: 3 }, () => {
    const context = Object.assign(document.createElement('canvas'), { width: 390, height: 390 }).getContext('2d');
    const noise = context.createImageData(390, 390);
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

test('des gestes annulés ne retiennent pas un contenu posé', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Arrivée');
  const make = (type, more) => ({ id: randomUUID(), type, ...more });
  const [from, to] = [220, 460].map((x, index) => make('rect', { x, y: 0, w: 120, h: 80, text: `Étape ${index + 1}` }));
  const dark = make('text', { x: 460, y: 140, w: 200, h: 40, text: 'Surligné' });
  await keep(page, id, 'Fiche', { objects: [note('Note', { x: 0, y: 0, w: 140, h: 140 }), from, to,
    make('connector', { x: 340, y: 40, w: 120, h: 0, fromId: from.id, toId: to.id }), make('text', { x: 220, y: 140, w: 200, h: 40, text: 'Titre' }),
    dark, make('text', { x: 420, y: 240, w: 160, h: 60, text: 'Pivoté', rotation: 30, rotationActive: true }),
    make('table', { x: 0, y: 220, w: 320, h: 120, text: serializeTableText([['A', 'B'], ['1', '2']]) })], textBackgrounds: [{ objectId: dark.id, color: '#29263d' }] });
  const at = await open(page, id);
  await openLibrary(page);
  await tile(page, 'Fiche').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(8);
  await undoReady(page);
  await page.keyboard.press('Escape');

  const { bar, spot, click, command, type } = hands(page, id, at);
  const gestures = {
    couleur: async () => { await click('Note'); await button(bar, 'Couleur du post-it').click(); await button(bar, 'Appliquer la couleur Menthe').click(); },
    'premier plan': () => command('Étape 1', 'Mettre au premier plan'),
    'forme reliée déplacée': async () => {
      // Le bout de la liaison occupe le centre de la forme.
      const { x, y } = await spot('Étape 1', 0.2, 0.8);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 20, y - 90, { steps: 6 });
      await page.mouse.up();
    },
    gras: async () => { await click('Titre'); await button(bar, 'Gras').click(); },
    'texte pivoté en gras': async () => { await click('Pivoté'); await button(bar, 'Gras').click(); },
    'encre d’un texte surligné': async () => { await click('Surligné'); await button(bar, 'Couleur du texte').click(); await button(bar, 'Appliquer la couleur Rouge').click(); },
    'texte modifié': async () => { await type('canvas-text-editor', ['Note'], 'Autre'); await page.keyboard.press('Escape'); },
    'cellule modifiée': async () => { await type('table-cell-editor', ['table', 0.25, 0.75], '9'); await page.keyboard.press('Escape'); },
    verrou: () => command('Étape 2', 'Tout membre peut déverrouiller'),
  };
  const revision = () => revisionOf(page, id);
  for (const [name, gesture] of Object.entries(gestures)) await test.step(name, async () => {
    const before = await revision();
    await gesture();
    await expect.poll(revision).toBeGreaterThan(before);
    await undoReady(page);
    const changed = await revision();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(revision).toBeGreaterThan(changed);
    await undoReady(page);
  });
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual([]);
});

test('les gestes faits sur un contenu se rétablissent après lui', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Arrivée');
  await keep(page, id, 'Fiche', { objects: [note('Note', { x: 0, y: 0, w: 140, h: 140 }), { id: randomUUID(), type: 'text', x: 240, y: 0, w: 200, h: 40, text: 'Titre' }] });
  const at = await open(page, id);
  await openLibrary(page);
  await tile(page, 'Fiche').click();
  await expect.poll(() => textsOf(page, id)).toEqual(['Note', 'Titre']);
  await page.keyboard.press('Escape');
  const { bar, click, command, type } = hands(page, id, at);
  const background = async () => { await click('text'); return button(bar, 'Arrière-plan du texte'); };
  await replay(page, id, {
    'texte en gras': async () => {
      await type('canvas-text-editor', ['sticky'], 'Autre');
      for (const keys of ['Control+a', 'Control+b', 'Escape']) await page.keyboard.press(keys);
    },
    rotation: async () => {
      await command('sticky', 'Rotation du post-it');
      await page.getByRole('dialog', { name: 'Rotation du post-it', exact: true }).getByLabel('Angle en degrés').fill('30');
      await page.keyboard.press('Enter');
    },
    'fond de texte': async () => { await (await background()).click(); await button(bar, 'Appliquer la couleur Menthe').click(); },
  });
  await page.keyboard.press('Escape');
  await expect(await background()).toHaveAccessibleDescription(/menthe/iu);
});

test('cellules, verrous, niveaux, icône et prototype se rétablissent après leur contenu', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Arrivée');
  const make = (type, more) => ({ id: randomUUID(), type, ...more });
  const [first, second] = ['Écran 1', 'Écran 2'].map((text, index) => make('frame', { x: 460, y: 190 * index, w: 200, h: 160, text }));
  const [grid, plan] = ['Cadrer', 'Livrer'].map((text, index) => make('table', { x: 230 * index, y: 0, w: 220, h: 120, text: serializeTableText([['Tâche', 'Fin'], [text, '2026-12-04']]) }));
  await keep(page, id, 'Atelier', { objects: [grid, plan, note('Un', { x: 0, y: 160, w: 120, h: 120 }), note('Deux', { x: 140, y: 160, w: 120, h: 120 }),
    make('rect', { x: 0, y: 310, w: 160, h: 90, text: 'Dessous' }), make('rect', { x: 120, y: 340, w: 160, h: 90, text: 'Dessus', layer: 1 }),
    make('image', { x: 330, y: 170, w: 90, h: 90, url: libraryIcon('rocket', '#243e52'), imageAlt: 'Fusée' }), first, second,
    make('rect', { x: 490, y: 60, w: 140, h: 60, text: 'Continuer', frameParentId: first.id })],
  ...portableTableFields([grid, plan].map(table => ({ objectId: table.id, fields: ['text', 'date'].map(kind => ({ id: randomUUID(), kind })), rowLayout: { ids: [randomUUID()], edges: [] } }))) });
  const at = await open(page, id);
  await openLibrary(page);
  await tile(page, 'Atelier').click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(10);
  await page.keyboard.press('Escape');
  const { bar, click, command, type } = hands(page, id, at);
  /** Règle un objet dans son volet, puis rend toute sa place au canevas. */
  const adjust = async (target, change) => {
    await click(...target);
    const properties = await showObjectProperties(page);
    await change(properties);
    await button(properties, 'Fermer le volet').click();
  };
  const paint = async color => { await click('image'); await button(bar, 'Couleur du pictogramme').click(); await button(bar, `Appliquer la couleur ${color}`).click(); };
  await replay(page, id, {
    'cellule mise en forme': () => adjust([plan.text, 0.99, 0.5], async properties => {
      await properties.getByRole('textbox', { name: 'Cellule A2', exact: true }).focus();
      await button(properties, 'Mettre en forme la cellule A2').click();
      const draft = properties.getByRole('region', { name: 'Mise en forme de la cellule A2', exact: true });
      await draft.getByRole('textbox', { name: 'Cellule A2', exact: true }).press('Control+a');
      await button(draft, 'Gras').click();
      await button(draft, 'Terminer').click();
      await expect(draft).toHaveCount(0);
    }),
    'cellule d’une colonne typée': async () => { await type('table-cell-editor', ['table', 0.25, 0.75], ' tout'); await page.keyboard.press('Escape'); },
    'deux verrous': async () => {
      await click('Un');
      await page.keyboard.down('Shift');
      await click('Deux');
      await page.keyboard.up('Shift');
      await command('Deux', 'Tout membre peut déverrouiller', 'Verrouiller');
    },
    'un niveau plus haut': () => command('Dessous', 'Avancer d’un niveau'),
    'icône déplacée': async () => { await click('image'); await page.keyboard.press('ArrowDown'); },
    'icône bleue': () => paint('Bleu'),
    'puis jaune': () => paint('Jaune'),
    'écran suivant': () => adjust(['Continuer'], properties =>
      properties.getByRole('combobox', { name: 'Écran cible du prototype', exact: true }).selectOption({ label: 'Écran 2' })),
  });
});

test('un geste commun à un contenu et à un objet resté en place se rétablit, la suppression d’un texte mis en forme aussi', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await boardWith(page, 'Arrivée', [note('Resté', { x: -460, y: -80 })]);
  const styled = note('Mis en forme', { x: 200, y: 0 });
  await keep(page, id, 'Fiche', { objects: [note('Revenu', { x: 0, y: 0 }), styled],
    textFormats: [{ objectId: styled.id, format: { version: 1, label: { basis: styled.text, runs: [{ start: 0, end: 3, bold: true }] } } }] });
  const at = await open(page, id);
  await openLibrary(page);
  await tile(page, 'Fiche').click();
  await expect.poll(() => textsOf(page, id)).toEqual(['Mis en forme', 'Resté', 'Revenu']);
  await page.keyboard.press('Escape');
  const { bar, click } = hands(page, id, at);
  const both = async () => {
    await click('Resté');
    await page.keyboard.down('Shift');
    await click('Revenu');
    await page.keyboard.up('Shift');
  };
  await replay(page, id, {
    couleur: async () => { await both(); await button(bar, 'Couleur des post-it').click(); await button(bar, 'Appliquer la couleur Menthe').click(); },
    gras: async () => { await both(); await button(bar, 'Gras').click(); },
    taille: async () => {
      await both();
      const size = bar.getByRole('spinbutton', { name: 'Taille du texte des post-it sélectionnés', exact: true });
      await size.fill('40');
      await size.press('Enter');
    },
    suppression: async () => { await click('Mis en forme'); await page.keyboard.press('Delete'); },
  }, ['Resté']);
});

test('rien ne se pose sous une étape masquée du plan', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const area = { id: randomUUID(), type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Décision' };
  const board = await plannedBoard(page, [area], [area]);
  await keep(page, board.id, 'Persona', { objects: [note('Persona')] });
  await board.cover('hide', area);
  await open(page, board.id);
  await openLibrary(page);
  await tile(page, 'Persona').click();
  // Sans viser, le contenu se range à côté de l’étape masquée, jamais dessous.
  await expect.poll(() => textsOf(page, board.id)).toEqual(['Décision', 'Persona']);
  const outside = (await objectsOf(page, board.id)).find(({ text }) => text === 'Persona');
  expect(outside.frameParentId ?? null).toBe(null);
  expect(outside.x >= area.x + area.w || outside.x + outside.w <= area.x || outside.y >= area.y + area.h || outside.y + outside.h <= area.y).toBe(true);
  await board.cover('reveal', area);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(0);
  await openLibrary(page);
  await tile(page, 'Persona').click();
  await expect.poll(() => textsOf(page, board.id)).toEqual(['Décision', 'Persona', 'Persona']);
  expect((await objectsOf(page, board.id)).find(({ id, text }) => text === 'Persona' && id !== outside.id).frameParentId).toBe(area.id);
});

test('un contenu que l’on retire ne reçoit plus la frappe, sans attendre le serveur', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Arrivée');
  await keep(page, id, 'Persona', { objects: [note('Persona')] });
  const live = await slowReceipts(page);
  await open(page, id);
  await openLibrary(page);
  await tile(page, 'Persona').click();
  await undoReady(page);
  live.hold();
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual([]);
  // La lettre choisit l’outil au lieu de s’écrire dans le post-it, encore à l’écran.
  await page.keyboard.press('n');
  await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toBeVisible();
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  live.resume();
});

test('annuler la couleur d’une carte la rend blanche ; la même, choisie par quelqu’un d’autre, retient le contenu', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
    const id = await createBoardByApi(page, 'Arrivée');
    await grantByApi(page, id, email, 'editor');
    await keep(page, id, 'Tâche', { objects: [{ id: randomUUID(), type: 'card', x: 0, y: 0, w: 240, h: 130, text: 'Cadrer', cardStatus: 'todo' }] });
    const at = await open(page, id);
    await openLibrary(page);
    await tile(page, 'Tâche').click();
    await expect.poll(() => textsOf(page, id)).toEqual(['Cadrer']);
    await undoReady(page);
    await page.keyboard.press('Escape');
    const fill = async () => (await objectsOf(page, id))[0].fill;
    await hands(page, id, at).click('card');
    const properties = await showObjectProperties(page, 'Apparence et format du texte');
    await button(properties.getByRole('group', { name: 'Couleur', exact: true }), 'Menthe').click();
    await expect.poll(fill).toBe('#bde9e1');
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(fill).toBe('#fff');

    await join(member, id);
    const [{ id: objectId }] = await objectsOf(page, id);
    const revision = await writeAs(member, id, { kind: 'update', objectId, patch: { fill: '#bde9e1' } });
    await expect.poll(() => revisionOf(page, id)).toBe(revision);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('status').filter({ hasText: 'Ce contenu a changé depuis sa pose. Il reste sur le tableau.' })).toBeVisible();
    expect(await fill()).toBe('#bde9e1');
  } finally { await context.close(); }
});

test('un fond de texte est gardé, posé et retiré avec son texte', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Origine');
  const text = { id: randomUUID(), type: 'text', x: 0, y: 0, w: 220, h: 44, text: 'Titre surligné' };
  await keep(page, id, 'Surligné', { objects: [text], textBackgrounds: [{ objectId: text.id, color: '#ffe08a' }] });
  await open(page, id);
  await openLibrary(page);
  const drawing = tile(page, 'Surligné').locator('img');
  await expect(drawing).toBeVisible();
  await expect.poll(() => share(drawing, [0xff, 0xe0, 0x8a])).toBeGreaterThan(0.05);
  await tile(page, 'Surligné').click();
  await expect.poll(() => textsOf(page, id)).toEqual(['Titre surligné']);
  await undoReady(page);
  const [placed] = await objectsOf(page, id);
  // Le fond posé se relit sur le tableau : l’enregistrer de nouveau le retrouve.
  const field = await addAll(page);
  await field.fill('Copie');
  await page.keyboard.press('Enter');
  await expect(naming(page)).toHaveCount(0);
  const [copy] = await kept(page);
  const { scene } = await (await page.request.get(`/api/content-library/${copy.id}`, { headers: await headersOf(page) })).json();
  expect(scene.textBackgrounds).toEqual([{ objectId: placed.id, color: '#ffe08a' }]);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual([]);
});

test('rétablir des cartes liées puis le geste suivant agit sur les cartes revenues', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const id = await createBoardByApi(page, 'Arrivée');
  const card = (text, x) => ({ id: randomUUID(), type: 'card', x, y: 0, w: 220, h: 120, text, cardStatus: 'todo' });
  const [first, next] = [card('Cadrer', 0), card('Livrer', 300)];
  await keep(page, id, 'Plan', { objects: [first, next, { id: randomUUID(), type: 'connector', x: 220, y: 60, w: 80, h: 0, fromId: first.id, toId: next.id, cardDependency: true }] });
  const at = await open(page, id);
  await openLibrary(page);
  await tile(page, 'Plan').click();
  const find = async text => (await objectsOf(page, id)).find(object => object.text === text);
  await expect.poll(() => find('Livrer')).toBeTruthy();
  await undoReady(page);
  await page.keyboard.press('Escape');
  const start = await find('Livrer');
  // Le bout de la dépendance occupe le centre de la carte.
  const point = at(Math.round(start.x + 40), Math.round(start.y + 95));
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 40, point.y + 160, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await find('Livrer')).y).toBeGreaterThan(start.y + 100);
  const moved = await find('Livrer');
  const step = async (keys, ready, settled) => {
    await ready(page);
    await page.keyboard.press(keys);
    await expect.poll(settled).toBe(true);
  };
  await step('Control+z', undoReady, async () => (await find('Livrer')).y === start.y);
  await step('Control+z', undoReady, async () => !await find('Livrer'));
  await step('Control+Shift+z', redoReady, async () => Boolean(await find('Livrer')));
  const again = await find('Livrer');
  expect(again.id).not.toBe(start.id);
  await step('Control+Shift+z', redoReady, async () => (await find('Livrer')).y === moved.y);
  expect(await find('Livrer')).toMatchObject({ id: again.id, x: moved.x });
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
  const spoken = panel(page).getByRole('status');
  await expect(spoken).toHaveText('Contenu renommé « Fiche persona ».');
  await search.fill('persona');
  await expect(spoken).toHaveText('1 résultat');
  await search.fill('');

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

test('une vidéo et une copie liée restent sur leur tableau, et la fenêtre le dit', async ({ page }) => {
  await registerByApi(page, 'Anne Contenu');
  const original = note('Original', { x: 0, y: 0 });
  const sourceBoardId = await boardWith(page, 'Source', [original]);
  const video = { id: randomUUID(), type: 'video', x: -80, y: 160, w: 160, h: 90, text: 'Entretien', attachmentId: null };
  const id = await boardWith(page, 'Origine', [note('À garder', { x: -380 }), video]);
  const { draftScope } = await (await page.request.get(boardPath(id))).json();
  const linked = await page.request.post(`${boardPath(id)}/synced-copies`, { headers: await headersOf(page),
    data: { id: randomUUID(), sourceBoardId, sourceObjectId: original.id, draftScope, x: 300, y: 0 } });
  expect(linked.status(), await linked.text()).toBe(201);
  expect(await objectsOf(page, id)).toHaveLength(3);
  const at = await open(page, id);

  await expect(await addAll(page)).toHaveValue('À garder');
  await expect(naming(page).getByText('2 vidéos ou copies liées de la sélection restent sur ce tableau.', { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('« À garder » est dans votre bibliothèque.', { exact: true })).toBeVisible();
  const [item] = await kept(page);
  const { scene } = await (await page.request.get(`/api/content-library/${item.id}`, { headers: await headersOf(page) })).json();
  expect(scene.objects.map(({ type, text }) => [type, text])).toEqual([['sticky', 'À garder']]);

  // Seule, une vidéo n’a rien à enregistrer.
  await page.keyboard.press('Escape');
  const place = at(0, 205);
  await page.mouse.click(place.x, place.y, { button: 'right' });
  await expect(selectionMenu(page)).toBeVisible();
  await expect(await contextCommand(selectionMenu(page), 'Bibliothèque de contenu')).toHaveCount(0);
});

test('la copie réservée au propriétaire retire l’enregistrement, pas la pose', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
    const { user } = await (await member.request.get('/api/auth/me')).json();
    const send = async (from, method, route, data) => {
      const response = await from.request.fetch(route, { method, headers: await headersOf(from), data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const { organization } = await send(page, 'POST', '/api/organizations', { name: 'Organisation de recette' });
    const root = `/api/organizations/${organization.id}`;
    const { space } = await send(page, 'POST', `${root}/spaces`, { name: 'Espace de recette' });
    const { token } = await send(page, 'POST', `${root}/invites`);
    await send(member, 'POST', '/api/organization-invites/redeem', { token });
    await send(page, 'PUT', `/api/spaces/${space.id}/members/${user.id}`, { role: 'editor' });
    const labels = [{ id: 'team', name: 'Interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true }];
    const { state } = await send(page, 'PUT', `${root}/classification`, { expectedVersion: 0, catalog: { labels, defaultId: 'team' } });
    await send(page, 'POST', `${root}/classification/publish`, { expectedVersion: state.version });
    const { board } = await send(page, 'POST', '/api/boards', { name: 'Classé', spaceId: space.id });
    const own = await createBoardByApi(member, 'Le mien');
    await keep(member, own, 'Mon contenu', { objects: [note('Apporté')] });

    await join(member, board.id);
    await openLibrary(member);
    await tile(member, 'Mon contenu').click();
    await expect.poll(() => textsOf(member, board.id)).toEqual(['Apporté']);
    await undoReady(member);
    await canvas(member).focus();
    await member.keyboard.press('Control+a');
    await member.keyboard.press('Shift+F10');
    await expect(await contextCommand(selectionMenu(member), 'Bibliothèque de contenu')).toHaveCount(0);

    await join(page, board.id);
    await expect(await addAll(page)).toHaveValue('Apporté');
    await page.keyboard.press('Enter');
    await expect(page.getByText('« Apporté » est dans votre bibliothèque.', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('images retirées pendant l’atelier : un contenu qui en contient ne se pose pas', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
    const image = fullContent().objects.find(({ type }) => type === 'image');
    const origin = await createBoardByApi(member, 'Origine');
    const illustration = { ...image, frameParentId: undefined };
    await keep(member, origin, 'Illustration', { objects: [illustration, note('Légende')] });
    const card = more => ({ id: randomUUID(), type: 'card', y: 400, w: 220, h: 120, text: 'Étape', fill: '#ffffff', ...more });
    const [first, next] = [card({ x: 0 }), card({ x: 300 })];
    await keep(member, origin, 'Suivi', { objects: [illustration, first, next,
      { id: randomUUID(), type: 'connector', x: 220, y: 460, w: 80, h: 0, fromId: first.id, toId: next.id, cardDependency: true }] });
    const id = await createBoardByApi(page, 'Atelier');
    await grantByApi(page, id, email, 'editor');
    await join(member, id);
    const { draftScope } = await (await page.request.get(boardPath(id))).json();
    const images = async (allowed, expectedVersion) => {
      const response = await page.request.patch(`${boardPath(id)}/workshop/tools`, { headers: await headersOf(page),
        data: { draftScope, expectedVersion, active: true, images: allowed, drawing: true } });
      expect(response.status(), await response.text()).toBe(200);
    };
    await images(false, 0);
    await expect(button(toolbar(member), 'Images')).toHaveCount(0);
    await openLibrary(member);
    await tile(member, 'Illustration').click();
    const refused = member.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true });
    await expect(refused).toBeVisible();
    expect(await objectsOf(page, id)).toEqual([]);

    const count = async () => (await objectsOf(page, id)).length;
    const placedThenUndone = async (name, objects) => {
      await expect(button(toolbar(member), 'Images')).toBeVisible();
      await openLibrary(member);
      await tile(member, name).click();
      await expect.poll(count).toBe(objects);
      await undoReady(member);
      await member.keyboard.press('Control+z');
      await expect.poll(count).toBe(0);
    };
    // Rétablir remet les mêmes objets : comme après une suppression, l’outil retiré ne l’empêche pas.
    await images(true, 1);
    await placedThenUndone('Illustration', 2);
    await images(false, 2);
    await expect(button(toolbar(member), 'Images')).toHaveCount(0);
    await redoReady(member);
    await member.keyboard.press('Control+Shift+z');
    await expect.poll(count).toBe(2);
    await undoReady(member);
    await member.keyboard.press('Control+z');
    await expect.poll(count).toBe(0);

    // Des cartes liées reviennent sous de nouveaux identifiants : c’est un ajout. Refusé, il se rétablit quand l’outil revient.
    await images(true, 3);
    await placedThenUndone('Suivi', 4);
    await images(false, 4);
    await expect(button(toolbar(member), 'Images')).toHaveCount(0);
    await redoReady(member);
    await member.keyboard.press('Control+Shift+z');
    await expect(refused).toBeVisible();
    expect(await count()).toBe(0);
    await images(true, 5);
    await expect(button(toolbar(member), 'Images')).toBeVisible();
    await redoReady(member);
    await member.keyboard.press('Control+Shift+z');
    await expect.poll(count).toBe(4);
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
    await button(panel(page), 'Réessayer').press('Enter');
    await expect(panel(page)).toBeFocused();
    await expect(tiles(page)).toHaveText(['Persona']);
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  });

  test('une confirmation perdue n’enregistre et ne pose qu’une fois', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Origine', [note('Une seule fois', { x: -500 })]);
    const at = await open(page, id);
    const requests = [];
    let losses = 1;
    let busy = 1;
    await page.route(url => /^\/api\/(?:content-library\/|boards\/[^/]+\/scene-placements$)/u.test(url.pathname), async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.continue();
      if (request.method() === 'PATCH' && busy > 0) {
        busy -= 1;
        requests.push(['PATCH', 429]);
        return route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Trop de demandes. Réessayez dans un instant.' } });
      }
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
    await expect(naming(page).getByRole('alert')).toHaveText('Trop de demandes. Réessayez dans un instant.');
    await page.keyboard.press('Enter');
    await expect(naming(page)).toHaveCount(0);
    expect(requests.splice(0)).toEqual([['PUT', 201], ['PUT', 200], ['PATCH', 429], ['PUT', 200], ['PATCH', 200]]);
    expect(await kept(page)).toMatchObject([{ name: 'Une fois' }]);

    losses = 1;
    await openLibrary(page);
    await tile(page, 'Une fois').click();
    await expect.poll(() => requests).toEqual([['POST', 201], ['POST', 200]]);
    await undoReady(page);
    expect(await textsOf(page, id)).toEqual(['Une seule fois', 'Une seule fois']);
    // Le retrait suit la même règle, et se rétablit ensuite.
    losses = 1;
    await page.keyboard.press('Control+z');
    await expect.poll(() => requests.slice(2)).toEqual([['POST', 201], ['POST', 200]]);
    await redoReady(page);
    expect(await textsOf(page, id)).toEqual(['Une seule fois']);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => textsOf(page, id)).toEqual(['Une seule fois', 'Une seule fois']);
  });

  test('un enregistrement repris annonce toujours ce que le plan masquait au premier essai', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const area = { id: randomUUID(), type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Décision' };
    const secret = note('Montant réservé', { frameParentId: area.id });
    const board = await plannedBoard(page, [area, secret], [secret]);
    await board.cover('hide', secret);
    let losses = 1;
    await page.route(url => url.pathname.startsWith('/api/content-library/'), async route => {
      if (route.request().method() !== 'PUT' || losses === 0) return route.continue();
      losses -= 1;
      expect((await route.fetch()).status()).toBe(201);
      return route.abort();
    });
    await open(page, board.id);
    await addAll(page);
    const left = naming(page).getByText('Le contenu que le plan masque n’est pas enregistré.', { exact: true });
    await expect(left).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(naming(page).getByRole('alert')).toBeVisible();
    // L’étape s’ouvre entre-temps, mais le même envoi repart : il ne contient toujours pas ce qu’elle cachait.
    await board.cover('reveal', secret);
    await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(0);
    await expect(left).toBeVisible();
    await button(naming(page), 'Enregistrer').press('Enter');
    await expect(naming(page)).toHaveCount(0);
    const [{ id }, ...others] = await kept(page);
    expect(others).toEqual([]);
    const { scene } = await (await page.request.get(`/api/content-library/${id}`, { headers: await headersOf(page) })).json();
    expect(scene.objects.map(({ text }) => text)).toEqual(['Décision']);
  });

  test('l’aperçu suit ce que le plan masque pendant que la fenêtre est ouverte', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const area = { id: randomUUID(), type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Décision' };
    const secret = note('Montant réservé', { frameParentId: area.id });
    const board = await plannedBoard(page, [area, secret], [secret]);
    await open(page, board.id);
    await addAll(page);
    const preview = naming(page).getByRole('img', { name: 'Aperçu du contenu', exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => share(preview, [0xff, 0xf2, 0xa8])).toBeGreaterThan(0.01);
    await board.cover('hide', secret);
    await expect(naming(page).getByText('Le contenu que le plan masque n’est pas enregistré.', { exact: true })).toBeVisible();
    await expect(preview).toBeVisible();
    await expect.poll(() => share(preview, [0xff, 0xf2, 0xa8])).toBeLessThan(0.001);
  });

  test('renoncer à l’enregistrement ne laisse rien dans la bibliothèque, même après une réponse perdue', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Origine', [note('Une idée', { x: -500 })]);
    const at = await open(page, id);
    let silent = false;
    await page.route(url => /^\/api\/content-library\/./u.test(url.pathname), async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      if (silent) return;
      await route.fetch();
      await route.abort();
    });
    await addFrom(page, at(-420, 0));
    await page.keyboard.press('Enter');
    await expect(naming(page).getByRole('alert')).toBeVisible();
    expect(await kept(page)).toHaveLength(1);
    await button(naming(page), 'Annuler').click();
    await expect(naming(page)).toHaveCount(0);
    await expect.poll(() => kept(page)).toEqual([]);

    // Rien n’est encore parti : un clic à côté referme simplement la fenêtre.
    const abandoned = page.getByRole('status').filter({ hasText: 'Enregistrement abandonné.' });
    await expect(abandoned).toHaveCount(0);
    await addFrom(page, at(-420, 0));
    await page.mouse.click(5, 5);
    await expect(naming(page)).toHaveCount(0);
    await expect(abandoned).toHaveCount(0);

    // Pendant l’envoi, il ne jette pas le contenu ; Échap y renonce, même devant un serveur muet, et le dit.
    silent = true;
    await addFrom(page, at(-420, 0));
    await page.keyboard.press('Enter');
    await expect(button(naming(page), 'Enregistrement…')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(button(naming(page), 'Enregistrement…')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(naming(page)).toHaveCount(0);
    await expect(abandoned).toBeVisible();
    expect(await kept(page)).toEqual([]);
  });

  test('un enregistrement abandonné qui atteint quand même le serveur en est retiré', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Origine', [note('Une idée', { x: -500 })]);
    await page.clock.install();
    const at = await open(page, id);
    const saving = Promise.withResolvers();
    await page.route(url => /^\/api\/content-library\/./u.test(url.pathname), route => {
      if (route.request().method() !== 'PUT') return route.continue();
      saving.resolve(route.request());
    });
    await addFrom(page, at(-420, 0));
    await page.keyboard.press('Enter');
    const sent = await saving.promise;
    const withdrawn = page.waitForResponse(response => response.request().method() === 'DELETE');
    await page.keyboard.press('Escape');
    expect((await withdrawn).status()).toBe(404);
    // Sorti du navigateur avant d’être coupé, l’envoi arrive après ce retrait.
    const late = await page.request.put(sent.url(), { headers: await headersOf(page), data: sent.postDataJSON() });
    expect(late.status()).toBe(201);
    await expect.poll(async () => { await page.clock.fastForward(10_000); return kept(page); }).toEqual([]);
  });

  /** Coupe et rend les envois de pose, et la liaison en direct avec eux si on le demande. `lost` : la demande arrive au serveur, sa réponse se perd. */
  async function network(page, snapshot = message => message) {
    const state = { down: false, lost: false, sockets: [], cut() { state.down = true; state.sockets.splice(0).forEach(socket => socket.close({ code: 1012 })); } };
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), client => {
      if (state.down) { client.close({ code: 1012 }); return; }
      const server = client.connectToServer();
      server.onMessage(message => client.send(snapshot(String(message))));
      state.sockets.push(client);
    });
    await page.route(url => url.pathname.endsWith('/scene-placements'), async route => {
      if (state.lost) await route.fetch();
      return state.down || state.lost ? route.abort() : route.continue();
    });
    return state;
  }
  /**
   * Annonce deux contenus si lourds qu’ils ne restent pas ensemble en mémoire, et les rend l’un après l’autre : le premier lu se relit au
   * moment de le poser. `answer` répond aux lectures.
   */
  async function crowded(page) {
    const state = { reads: [], async answer(route) { await route.fulfill({ response: await route.fetch() }); } };
    await page.route(url => url.pathname === '/api/content-library', async route => {
      const response = await route.fetch();
      const { items } = await response.json();
      await route.fulfill({ response, json: { items: items.map(item => ({ ...item, bytes: 40 * 1024 * 1024 })) } });
    });
    await page.route(url => /^\/api\/content-library\/./u.test(url.pathname), async route => {
      state.reads.push(route.request().url().split('/').at(-1));
      // La bibliothèque oublie le premier arrivé, pas le premier demandé : les deux lectures ne doivent pas se croiser.
      if (state.reads.length === 2) await expect(tiles(page).locator('img')).toHaveCount(1);
      await state.answer(route);
    });
    return state;
  }
  const leaves = page => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  const waiting = (page, text) => page.getByRole('status').filter({ hasText: text });
  const unanswered = 'Le serveur n’a pas confirmé la pose.';

  test('une pose sans réponse se reprend ou s’abandonne, et retient la page', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    for (const name of ['Premier', 'Second']) await keep(page, id, name, { objects: [note(name)] });
    await open(page, id);
    const link = await network(page);
    link.down = true;
    const place = async name => { await openLibrary(page); await tile(page, name).click(); };
    await place('Premier');
    await expect(waiting(page, unanswered)).toBeVisible();
    expect(await objectsOf(page, id)).toEqual([]);
    expect(await leaves(page)).toBe(false);
    link.down = false;
    await button(page, 'Réessayer').click();
    await expect.poll(() => textsOf(page, id)).toEqual(['Premier']);
    await expect(waiting(page, unanswered)).toHaveCount(0);
    await expect.poll(() => leaves(page)).toBe(true);

    link.down = true;
    await place('Second');
    await expect(waiting(page, unanswered)).toBeVisible();
    await button(page, 'Abandonner').click();
    await expect(button(page, 'Réessayer')).toHaveCount(0);
    await expect(waiting(page, 'Pose abandonnée.')).toBeVisible();
    expect(await leaves(page)).toBe(true);
    link.down = false;
    // L’historique n’est plus retenu : l’étape d’avant s’annule.
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => objectsOf(page, id)).toEqual([]);

    // Un retrait abandonné reste à refaire, qu’il soit arrivé au serveur ou non : rien ne se retire deux fois.
    for (const [cut, left] of [['down', ['Premier']], ['lost', []]]) await test.step(`retrait ${cut}`, async () => {
      await redoReady(page);
      await page.keyboard.press('Control+Shift+z');
      await expect.poll(() => textsOf(page, id)).toEqual(['Premier']);
      await undoReady(page);
      link[cut] = true;
      await page.keyboard.press('Control+z');
      await expect(waiting(page, 'Le serveur n’a pas confirmé le retrait.')).toBeVisible();
      await button(page, 'Abandonner').click();
      await expect(waiting(page, 'Retrait abandonné.')).toBeVisible();
      expect(await textsOf(page, id)).toEqual(left);
      link[cut] = false;
      await undoReady(page);
      await page.keyboard.press('Control+z');
      await expect.poll(() => objectsOf(page, id)).toEqual([]);
    });
    await redoReady(page);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => textsOf(page, id)).toEqual(['Premier']);
  });

  test('la réponse du serveur précède parfois les objets : la pose les attend, et s’annule si l’on n’attend pas', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    for (const name of ['Persona', 'Départ']) await keep(page, id, name, { objects: [note(name)] });
    const live = await slowReceipts(page);
    await open(page, id);
    await openLibrary(page);
    await tile(page, 'Départ').click();
    await expect.poll(() => textsOf(page, id)).toEqual(['Départ']);
    const answered = async gesture => {
      const response = page.waitForResponse(reply => reply.url().endsWith('/scene-placements'));
      await gesture();
      expect((await response).ok()).toBe(true);
    };
    await undoReady(page);
    await openLibrary(page);
    live.hold();
    await answered(() => tile(page, 'Persona').click());
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    expect(await leaves(page)).toBe(false);
    await button(page, 'Abandonner').click();
    await expect(waiting(page, 'Ce contenu est déjà posé. Annulez pour le retirer.')).toBeVisible();
    expect(await leaves(page)).toBe(true);
    live.resume();
    await undoReady(page);
    live.hold();
    let sent = 0;
    page.on('request', demand => { if (demand.url().endsWith('/scene-placements')) sent += 1; });
    await answered(() => page.keyboard.press('Control+z'));
    await expect(waiting(page, 'Retrait du contenu…')).toBeVisible();
    // Tant que le retrait n’est pas à l’écran, un second geste d’historique ne part pas ; il suit dès que le premier s’affiche.
    await page.keyboard.press('Control+z');
    expect(await textsOf(page, id)).toEqual(['Départ']);
    expect(sent).toBe(1);
    live.resume();
    await expect.poll(() => textsOf(page, id)).toEqual([]);
    expect(sent).toBe(2);
    await expect(waiting(page, 'Retrait du contenu…')).toHaveCount(0);
    for (const texts of [['Départ'], ['Départ', 'Persona']]) {
      await redoReady(page);
      await page.keyboard.press('Control+Shift+z');
      await expect.poll(() => textsOf(page, id)).toEqual(texts);
    }
  });

  test('un retrait attend les modifications encore en route, et le dit', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    const live = await slowReceipts(page);
    await page.clock.install();
    const at = await open(page, id);
    await openLibrary(page);
    await tile(page, 'Persona').click();
    await undoReady(page);
    await page.keyboard.press('Escape');
    live.hold();
    const { x, y } = at(-60, -60);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await objectsOf(page, id))[0].x).toBeGreaterThan(0);
    // Le déplacement s’annule tout de suite ; le retrait attend que le serveur ait confirmé les deux.
    for (const pressed of [1, 2]) await test.step(`annuler ${pressed}`, () => page.keyboard.press('Control+z'));
    await expect(waiting(page, 'Retrait du contenu…')).toBeVisible();
    await page.clock.fastForward(8000);
    await expect(waiting(page, 'Vos dernières modifications de ce contenu ne sont pas encore enregistrées.')).toBeVisible();
    expect(await textsOf(page, id)).toEqual(['Persona']);
    live.resume();
    await button(page, 'Réessayer').click();
    await expect.poll(() => objectsOf(page, id)).toEqual([]);
  });

  test('un serveur muet n’immobilise pas l’historique : la pose en route s’abandonne', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    for (const name of ['Premier', 'Second']) await keep(page, id, name, { objects: [note(name)] });
    let silent = false;
    await page.route(url => url.pathname.endsWith('/scene-placements'), route => silent ? undefined : route.continue());
    await open(page, id);
    const place = async name => { await openLibrary(page); await tile(page, name).click(); };
    await place('Premier');
    await expect.poll(() => textsOf(page, id)).toEqual(['Premier']);
    await undoReady(page);
    silent = true;
    await place('Second');
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    await expect(button(page, 'Réessayer')).toHaveCount(0);
    expect(await leaves(page)).toBe(false);
    await button(page, 'Abandonner').click();
    await expect(waiting(page, 'Pose abandonnée.')).toBeVisible();
    await expect(waiting(page, 'Les gestes suivants')).toHaveCount(0);
    expect(await leaves(page)).toBe(true);
    for (const name of ['Second', 'Premier']) await place(name);
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    await button(page, 'Abandonner').click();
    await expect(waiting(page, 'Pose abandonnée. Si le contenu apparaît quand même, supprimez-le du tableau. Les gestes suivants sont abandonnés aussi.')).toBeVisible();
    silent = false;
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => objectsOf(page, id)).toEqual([]);
  });

  test('une pose peut-être écrite attend la fin d’un refus passager, sans doublon', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    const answers = ['perdue', 'perdue', 'refus'];
    const statuses = [];
    await page.route(url => url.pathname.endsWith('/scene-placements'), async route => {
      const answer = answers.shift();
      if (answer === 'refus') return route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Réessayez dans une minute.' } });
      const response = await route.fetch();
      statuses.push(response.status());
      return answer ? route.abort() : route.fulfill({ response });
    });
    await open(page, id);
    await openLibrary(page);
    await tile(page, 'Persona').click();
    await expect(waiting(page, unanswered)).toBeVisible();
    await button(page, 'Réessayer').click();
    await expect(waiting(page, `${unanswered} Réessayez dans une minute.`)).toBeVisible();
    await button(page, 'Réessayer').click();
    await expect(waiting(page, unanswered)).toHaveCount(0);
    await expect.poll(() => statuses).toEqual([201, 200, 200]);
    expect(await textsOf(page, id)).toEqual(['Persona']);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => objectsOf(page, id)).toEqual([]);
  });

  test('un contenu relu au moment de la pose s’annonce, s’abandonne ou dit pourquoi il manque', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    const names = new Map();
    for (const name of ['Premier', 'Second']) names.set(await keep(page, id, name, { objects: [note(name)] }), name);
    const library = await crowded(page);
    const { answer, reads } = library;
    await open(page, id);
    await openLibrary(page);
    await expect(tiles(page).locator('img')).toHaveCount(2);
    const [older, newer] = reads.map(read => names.get(read));
    let held;
    library.answer = route => { held = route; };
    await tile(page, older).click();
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    expect(await leaves(page)).toBe(false);
    await button(page, 'Abandonner').click();
    await expect(waiting(page, 'Pose abandonnée.')).toBeVisible();
    expect(await leaves(page)).toBe(true);
    // La lecture finit plus tard : elle sert au prochain clic, sans rien poser d’elle-même.
    library.answer = answer;
    const finished = page.waitForResponse(response => response.url() === held.request().url());
    await held.continue();
    await (await finished).finished();
    await openLibrary(page);
    await tile(page, older).click();
    await expect.poll(() => textsOf(page, id)).toEqual([older]);
    expect(reads).toHaveLength(3);

    library.answer = route => route.fulfill({ status: 404, json: { code: 'library_item_not_found', message: 'Ce contenu n’est plus dans votre bibliothèque.' } });
    await undoReady(page);
    await openLibrary(page);
    await tile(page, newer).click();
    await expect(waiting(page, 'Ce contenu n’est plus dans votre bibliothèque.')).toBeVisible();
    await expect.poll(() => leaves(page)).toBe(true);
    expect(await textsOf(page, id)).toEqual([older]);
  });

  test('une pose en attente patiente pendant un vote, puis repart seule', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Atelier', [note('Commun', { x: -500 })]);
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    const link = await network(page);
    await open(page, id);
    link.down = true;
    await openLibrary(page);
    await tile(page, 'Persona').click();
    await expect(waiting(page, unanswered)).toBeVisible();
    const vote = await page.request.post(`${boardPath(id)}/voting`, { headers: await headersOf(page),
      data: { action: 'start', id: randomUUID(), name: 'Que garder ?', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null } });
    expect(vote.ok(), await vote.text()).toBe(true);
    const voting = page.getByRole('region', { name: 'Vote en cours', exact: true });
    await button(page, 'Commencer à voter').click();
    await expect(waiting(page, 'La pose attend que le tableau soit de nouveau modifiable.')).toBeVisible();
    await expect(button(page, 'Réessayer')).toHaveCount(0);
    link.down = false;
    expect(await textsOf(page, id)).toEqual(['Commun']);
    await button(voting, 'Revenir au tableau').click();
    await expect.poll(() => textsOf(page, id)).toEqual(['Commun', 'Persona']);
    await expect(waiting(page, 'La pose attend')).toHaveCount(0);
  });

  test('un vote rejoint pendant la lecture ou l’envoi d’un contenu ne perd pas la pose', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await boardWith(page, 'Atelier', [note('Commun', { x: -500 })]);
    const names = new Map();
    for (const name of ['Premier', 'Second']) names.set(await keep(page, id, name, { objects: [note(name)] }), name);
    const library = await crowded(page);
    const { answer, reads } = library;
    const [reading, sending] = [Promise.withResolvers(), Promise.withResolvers()];
    let sent = 0;
    await page.route(url => url.pathname.endsWith('/scene-placements'), async route => {
      sent += 1;
      if (sent > 2) return route.continue();
      await sending.promise;
      return route.abort();
    });
    await open(page, id);
    await openLibrary(page);
    await expect(tiles(page).locator('img')).toHaveCount(2);
    const older = names.get(reads[0]);
    library.answer = async route => { await reading.promise; await answer(route); };
    await tile(page, older).click();
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    const vote = await page.request.post(`${boardPath(id)}/voting`, { headers: await headersOf(page),
      data: { action: 'start', id: randomUUID(), name: 'Que garder ?', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null } });
    expect(vote.ok(), await vote.text()).toBe(true);
    const voting = page.getByRole('region', { name: 'Vote en cours', exact: true });
    await button(page, 'Commencer à voter').click();
    reading.resolve();
    await expect(waiting(page, 'La pose attend que le tableau soit de nouveau modifiable.')).toBeVisible();
    expect(sent).toBe(0);
    await button(voting, 'Revenir au tableau').click();
    await expect.poll(() => sent).toBe(1);
    // De retour pendant l’envoi, la personne n’a pas à réessayer une demande restée sans réponse.
    await button(voting, 'Participer').click();
    await button(voting, 'Revenir au tableau').click();
    sending.resolve();
    await expect.poll(() => textsOf(page, id)).toEqual(['Commun', older]);
    expect(sent).toBe(3);
  });

  test('une pose attend la fin du travail en groupes', async ({ page, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
    try {
      const member = await context.newPage();
      const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
      const areas = ['Groupe A', 'Groupe B'].map((text, index) => ({ id: randomUUID(), type: 'frame', x: 700 * index, y: 0, w: 600, h: 400, text }));
      const id = await boardWith(page, 'Atelier', areas);
      await grantByApi(page, id, email, 'editor');
      await keep(member, id, 'Persona', { objects: [note('Persona')] });
      const link = await network(member);
      await Promise.all([join(page, id), join(member, id)]);
      link.down = true;
      await openLibrary(member);
      await tile(member, 'Persona').click();
      await expect(waiting(member, unanswered)).toBeVisible();
      await openFacilitation(page, 'Groupes d’atelier');
      const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
      for (const { text } of areas) await groups.getByRole('checkbox', { name: text, exact: true }).check();
      await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
      await groups.getByRole('combobox', { name: 'Groupe de Mia Membre', exact: true }).selectOption(areas[0].id);
      await button(groups, 'Démarrer les groupes').click();
      await expect(waiting(member, 'La pose attend que le tableau soit de nouveau modifiable.')).toBeVisible();
      await expect(button(member, 'Réessayer')).toHaveCount(0);
      link.down = false;
      expect(await textsOf(page, id)).toEqual(['Groupe A', 'Groupe B']);
      await button(groups, 'Terminer les groupes').click();
      await expect.poll(() => textsOf(page, id)).toEqual(['Groupe A', 'Groupe B', 'Persona']);
      await expect(waiting(member, 'La pose attend')).toHaveCount(0);
    } finally { await context.close(); }
  });

  test('une pose coupée en route repart seule au retour de la liaison', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    const link = await network(page);
    await open(page, id);
    await openLibrary(page);
    link.down = true;
    await tile(page, 'Persona').click();
    await expect(waiting(page, unanswered)).toBeVisible();
    link.cut();
    await expect(waiting(page, 'La pose attend le retour de la connexion.')).toBeVisible();
    await expect(button(page, 'Réessayer')).toHaveCount(0);
    link.down = false;
    await expect.poll(() => textsOf(page, id), { timeout: 20_000 }).toEqual(['Persona']);
    await expect(waiting(page, 'La pose attend')).toHaveCount(0);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => objectsOf(page, id)).toEqual([]);
  });

  test('revenu sur un serveur sans bibliothèque, l’historique oublie les poses', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    await keep(page, id, 'Persona', { objects: [note('Persona')] });
    let old = false;
    const link = await network(page, message => old ? message.replace('"contentLibrary":true', '"contentLibrary":false') : message);
    await open(page, id);
    await openLibrary(page);
    await tile(page, 'Persona').click();
    await undoReady(page);
    old = true;
    link.cut();
    link.down = false;
    await expect(button(toolbar(page), 'Bibliothèque de contenu')).toHaveCount(0, { timeout: 20_000 });
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    expect(await textsOf(page, id)).toEqual(['Persona']);
  });

  test('un contenu se clique ou se glisse avant d’être lu ; un refus passager le garde dans la liste', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Arrivée');
    for (const name of ['Cliqué', 'Glissé']) await keep(page, id, name, { objects: [note(name, { w: 200, h: 120 })] });
    const reading = Promise.withResolvers();
    let refusal;
    await page.route(url => /^\/api\/content-library\/./u.test(url.pathname), async route => {
      await reading.promise;
      if (refusal) await route.fulfill({ status: 403, json: refusal });
      else await route.continue();
    });
    const at = await open(page, id);
    await openLibrary(page);
    const box = await tile(page, 'Glissé').boundingBox();
    const target = at(210, 40);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 6 });
    // Le dessin manque encore, pas la taille.
    await expect.poll(async () => { const { width, height } = await preview(page).boundingBox(); return [width, height]; }).toEqual([200, 120]);
    await expect(preview(page).locator('img')).toHaveCount(0);
    await page.mouse.up();
    await expect(waiting(page, 'Pose du contenu…')).toBeVisible();
    await openLibrary(page);
    await tile(page, 'Cliqué').click();
    expect(await objectsOf(page, id)).toEqual([]);
    reading.resolve();
    await expect.poll(() => textsOf(page, id)).toEqual(['Cliqué', 'Glissé']);
    const places = (await objectsOf(page, id)).map(object => [object.text, middle(object)]);
    expect(Object.fromEntries(places)).toEqual({ Glissé: { x: 210, y: 40 }, Cliqué: { x: 0, y: 0 } });

    // Le compte a changé dans un autre onglet : ce contenu existe toujours, il n’est que refusé.
    await keep(page, id, 'Refusé', { objects: [note('Refusé')] });
    refusal = { code: 'library_account_changed', message: 'Le compte actif a changé. Rouvrez la bibliothèque avec ce compte.' };
    await openLibrary(page);
    await tile(page, 'Refusé').click();
    await expect(waiting(page, refusal.message)).toBeVisible();
    await openLibrary(page);
    await expect(tiles(page)).toHaveText(['Refusé', 'Glissé', 'Cliqué']);
  });

  test('le mode privé retient une pose et masque la bibliothèque ; des droits retirés l’effacent', async ({ page, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
    try {
      const member = await context.newPage();
      const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
      await keep(member, await createBoardByApi(member, 'Origine'), 'Persona', { objects: [note('Persona')] });
      const id = await boardWith(page, 'Atelier', [note('Commun', { x: -500 })]);
      await grantByApi(page, id, email, 'editor');
      const link = await network(member);
      await join(member, id);
      const place = async () => { await openLibrary(member); await tile(member, 'Persona').click(); await expect(waiting(member, unanswered)).toBeVisible(); };
      link.down = true;
      await place();
      const round = async data => {
        const response = await page.request.post(`${boardPath(id)}/private-workshop`, { headers: await headersOf(page), data });
        expect(response.status(), await response.text()).toBe(200);
        return (await response.json()).round;
      };
      const { id: roundId } = await round({ action: 'start', anonymous: true, allowOthersToClose: false });
      await expect(waiting(member, 'La pose attend la fin du mode privé.')).toBeVisible();
      await expect(button(toolbar(member), 'Bibliothèque de contenu')).toHaveCount(0);
      await canvas(member).focus();
      await member.keyboard.press('Control+a');
      await member.keyboard.press('Shift+F10');
      await expect(selectionMenu(member).or(member.getByRole('menu')).first()).toBeVisible();
      await expect(member.getByRole('menuitem', { name: 'Ajouter à', exact: true })).toHaveCount(0);
      await member.keyboard.press('Escape');
      link.down = false;
      expect(await textsOf(page, id)).toEqual(['Commun']);
      await round({ action: 'close', roundId });
      await expect.poll(() => textsOf(page, id)).toEqual(['Commun', 'Persona']);
      await expect(waiting(member, 'La pose attend')).toHaveCount(0);

      link.down = true;
      await place();
      await grantByApi(page, id, email, 'viewer');
      await expect(waiting(member, 'Vous ne pouvez plus modifier ce tableau.')).toBeVisible();
      await expect(button(member, 'Abandonner')).toHaveCount(0);
      link.down = false;
      expect(await textsOf(page, id)).toEqual(['Commun', 'Persona']);
    } finally { await context.close(); }
  });

  test('des droits retirés puis rendus pendant une coupure : une pose peut-être écrite ne repart pas', async ({ page, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
    try {
      const member = await context.newPage();
      const [, email] = await Promise.all([registerByApi(page, 'Anne Contenu'), registerByApi(member, 'Mia Membre')]);
      const id = await boardWith(page, 'Atelier', [note('Commun', { x: -500 })]);
      await grantByApi(page, id, email, 'editor');
      await keep(member, id, 'Persona', { objects: [note('Persona')] });
      const link = await network(member);
      await join(member, id);
      link.lost = true;
      await openLibrary(member);
      await tile(member, 'Persona').click();
      await expect(waiting(member, unanswered)).toBeVisible();
      link.cut();
      await expect(waiting(member, 'La pose attend le retour de la connexion.')).toBeVisible();
      for (const role of ['viewer', 'editor']) await grantByApi(page, id, email, role);
      Object.assign(link, { down: false, lost: false });
      await expect(waiting(member, 'Vos droits sur ce tableau ont changé. Regardez si ce geste est déjà fait avant de le recommencer.')).toBeVisible({ timeout: 20_000 });
      expect(await textsOf(page, id)).toEqual(['Commun', 'Persona']);
    } finally { await context.close(); }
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
    await button(page, 'Plus d’actions pour le post-it').tap();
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

  test('balayer fait défiler la liste, maintenir un contenu permet de le glisser vers le tableau', async ({ page }) => {
    await registerByApi(page, 'Anne Contenu');
    const id = await createBoardByApi(page, 'Origine');
    await keep(page, id, 'Persona', { objects: [note('Persona', { w: 120, h: 120 })] });
    const at = await open(page, id);
    await button(toolbar(page), 'Plus d’outils').tap();
    await button(page.getByRole('group', { name: 'Plus d’outils', exact: true }), 'Bibliothèque de contenu').tap();
    const persona = tile(page, 'Persona');
    await expect(persona.locator('img')).toBeVisible();
    const box = await persona.boundingBox();
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    /** Un geste sans temps mort : une machine chargée n’en fait pas un appui maintenu. */
    const touch = (...steps) => persona.evaluate((element, moves) => {
      // Un pointeur simulé ne peut pas être capturé par le navigateur.
      element.setPointerCapture = () => {};
      for (const [type, clientX, clientY] of moves) element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true,
        pointerType: 'touch', pointerId: 41, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX, clientY }));
    }, steps);

    // Le tableau est au-dessus de la liste : un balayage vers le haut ne doit rien poser.
    await touch(['pointerdown', start.x, start.y], ['pointermove', start.x, start.y - 40], ['pointermove', 200, 220]);
    await expect(persona).not.toHaveAttribute('data-held');
    await expect(preview(page)).toHaveCount(0);
    await touch(['pointerup', 200, 220]);
    await expect(panel(page)).toBeVisible();
    expect(await objectsOf(page, id)).toEqual([]);

    await touch(['pointerdown', start.x, start.y]);
    await expect(persona).toHaveAttribute('data-held', 'true');
    await touch(['pointermove', 200, 220]);
    await expect(preview(page)).toBeVisible();
    await touch(['pointerup', 200, 220]);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => textsOf(page, id)).toEqual(['Persona']);
    const [placed] = await objectsOf(page, id);
    const center = at(placed.x + placed.w / 2, placed.y + placed.h / 2);
    expect(center.x).toBeCloseTo(200, 0);
    expect(center.y).toBeCloseTo(220, 0);
  });
});

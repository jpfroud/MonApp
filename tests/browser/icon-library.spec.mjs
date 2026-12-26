import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { iconPaths } from '../../server/icons/library.mjs';
import { iconCategories } from '../../src/icon-library/catalog.ts';
import { temporaryDatabase } from '../product/support.mjs';
import { encodeCroppedIcon } from '../../server/icons/png.mjs';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { createBoardByApi, grantByApi, openAtStartView, registerByApi, openExport } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const button = (where, name) => where.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('group', { name: 'Pictogrammes', exact: true });
const grid = (page, name) => panel(page).getByRole('group', { name, exact: true });
/** Une catégorie, sous son titre dans la liste unique. Elle se remplit quand on l’approche. */
const category = (page, name) => panel(page).locator('.icons-panel__category').filter({ has: page.getByRole('heading', { name: new RegExp('^' + name) }) });
const reach = (page, name) => category(page, name).evaluate(section => section.scrollIntoView());
const search = page => page.getByRole('searchbox', { name: 'Rechercher un pictogramme' });
const canvas = page => page.getByTestId('board-canvas');
const image = (id, url, x) => ({ id, type: 'image', imageAlt: 'Repère', x, y: -60, w: 120, h: 120, url, fill: '#00000000', strokeWidth: 0 });

async function open(page, objects) {
  await registerByApi(page, 'Atelier des icônes');
  let id;
  if (objects) {
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Repères', objects } });
    expect(imported.status()).toBe(201);
    id = (await imported.json()).board.id;
  } else id = await createBoardByApi(page, 'Repères');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  return async () => (await (await page.request.get('/api/boards/' + id)).json()).objects;
}
/** Retient les scripts de ce nom jusqu’à l’appel rendu. Demande une page sans service worker : sous WebKit, il chargerait les scripts à sa place. */
async function hold(page, name) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(new RegExp('/assets/' + name + '-[^/]+[.]js$', 'u'), async route => { await gate; await route.continue(); });
  return release;
}
async function show(page) {
  await button(page, 'Icônes').click();
  await expect(button(grid(page, 'Courantes'), 'Ampoule')).toBeEnabled();
}
/** Au téléphone, l’outil est rangé dans « Plus d’outils ». */
async function showOnPhone(page) {
  await button(page, 'Plus d’outils').tap();
  await button(page, 'Icônes').tap();
}
/** Noms des scripts chargés, sans leur empreinte. */
const scripts = page => page.evaluate(() => performance.getEntriesByType('resource')
  .map(entry => /\/assets\/(.+)-[\w-]{8}\.js$/u.exec(new URL(entry.name).pathname)?.[1]).filter(Boolean));

test('ouvrir un tableau et recolorer une icône ne charge pas la bibliothèque, puis chaque catégorie arrive quand on l’approche', async ({ page }) => {
  const scene = await open(page, [image('fusee', libraryIcon('rocket', '#243e52'), -60)]);
  await canvas(page).click();
  await button(page, 'Couleur du pictogramme').click();
  await button(page, 'Appliquer la couleur Bleu').click();
  await expect.poll(async () => (await scene())[0].url).toBe(libraryIcon('rocket', '#cbdcfa'));
  const icons = async () => (await scripts(page)).filter(name => ['IconBrowser', 'courantes', 'transports', 'nature', 'travail'].includes(name));
  expect(await icons()).toEqual([]);
  await page.keyboard.press('Escape');
  await show(page);
  expect((await icons()).sort()).toEqual(['IconBrowser', 'courantes']);
  await reach(page, 'Transports');
  await expect(button(grid(page, 'Transports'), 'Voiture')).toBeEnabled();
  expect(await icons()).toContain('transports');
  // Sauter à une catégorie ne charge pas celles qui sont loin d’elle.
  expect(await icons()).not.toContain('travail');
  const { length } = iconCategories.find(({ id }) => id === 'transports').icons;
  await expect(category(page, 'Transports')).toContainText(length + ' icônes');
  await expect(grid(page, 'Transports').getByRole('button')).toHaveCount(length);
});

test('une icône posée depuis une catégorie ou la recherche a exactement les octets que le serveur attend', async ({ page }) => {
  const scene = await open(page);
  const placed = [
    ['car', 'Voiture', 'Sarcelle', '#087b74', async () => reach(page, 'Transports')],
    ['fingerprint-pattern', 'Empreinte digitale', 'Corail', '#d03a54', async () => search(page).fill('empreinte digitale')],
    ['tb-windmill', 'Moulin à vent', 'Encre', '#243e52', async () => search(page).fill('moulin')],
  ];
  for (const [index, [id, label, name, color, find]] of placed.entries()) {
    await show(page);
    await button(panel(page), 'Couleur ' + name).click();
    await find();
    await button(panel(page), label).click();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene())[index]).toMatchObject({ type: 'image', imageAlt: label, w: 72, h: 72, url: libraryIcon(id, color) });
  }
});

test('glisser le bouton Icônes pose un sourire sans charger la bibliothèque, puis la dernière icône choisie', async ({ page }) => {
  const scene = await open(page);
  const tool = button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Icônes');
  const area = await canvas(page).boundingBox();
  const middle = { x: Math.round(area.x + area.width / 2), y: Math.round(area.y + area.height / 2) };
  const drag = async (x, index, expected) => {
    const from = await tool.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(middle.x + x, middle.y, { steps: 5 });
    await expect(page.getByTestId('placement-preview')).toBeVisible();
    // Le tracé du sourire arrive pendant le geste : il se pose là où on lâche, même si la vue bouge aussitôt après.
    await expect.poll(() => scripts(page)).toContain('personnes');
    await page.mouse.up();
    await expect.poll(async () => (await scene())[index]).toMatchObject({ type: 'image', w: 72, h: 72, ...expected });
    const placed = (await scene())[index];
    expect([placed.x + 36, placed.y + 36].map(Math.round)).toEqual([x, 0]);
  };
  const smile = iconCategories.flatMap(({ icons }) => icons).find(({ id }) => id === 'face-slightly-smiling');
  await drag(-180, 0, { imageAlt: smile.label, url: libraryIcon(smile.id, '#243e52') });
  expect(await scripts(page)).not.toContain('IconBrowser');
  await show(page);
  await button(panel(page), 'Couleur Corail').click();
  await button(grid(page, 'Courantes'), 'Fusée').click();
  await expect(panel(page)).toHaveCount(0);
  await drag(180, 2, { imageAlt: 'Fusée', url: libraryIcon('rocket', '#d03a54') });
});

test('une couleur très claire se voit dans le panneau, sur des boutons foncés', async ({ page }) => {
  await open(page);
  await show(page);
  const tile = button(grid(page, 'Courantes'), 'Ampoule');
  await expect(tile).toHaveCSS('background-color', 'rgb(244, 247, 250)');
  await panel(page).getByLabel('Couleur personnalisée du pictogramme').fill('#fdf6b2');
  await expect(tile).toHaveCSS('background-color', 'rgb(82, 106, 122)');
  await expect(tile).toHaveCSS('color', 'rgb(253, 246, 178)');
  /** Contraste entre l’icône et le bouton qui la porte, tels qu’affichés. */
  const contrast = () => tile.evaluate(element => {
    const context = document.createElement('canvas').getContext('2d');
    const { color, backgroundColor } = getComputedStyle(element);
    const [light, dark] = [color, backgroundColor].map(paint => {
      context.fillStyle = paint;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return red * 0.2126 + green * 0.7152 + blue * 0.0722;
    }).sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  });
  expect(await contrast()).toBeGreaterThan(4.5);
  const idle = await tile.evaluate(element => getComputedStyle(element).backgroundColor);
  await tile.hover();
  await expect(tile).not.toHaveCSS('background-color', idle);
  expect(await contrast()).toBeGreaterThan(4.5);
});

test('la recherche classe, prolonge à la demande, propose les plus proches et pose la première icône avec Entrée', async ({ page }) => {
  const scene = await open(page);
  await show(page);
  await search(page).press('Enter');
  await search(page).fill('   ');
  await expect(button(grid(page, 'Courantes'), 'Ampoule')).toBeVisible();
  await search(page).fill('fleches');
  const results = grid(page, 'Résultats').getByRole('button');
  await expect(results).toHaveCount(60);
  await button(panel(page), 'Afficher plus d’icônes').click();
  await expect(results).toHaveCount(120);
  await expect(results.nth(60)).toBeFocused();
  await search(page).fill('réunion zoologique');
  await expect(panel(page)).toContainText('Aucune icône ne réunit tous ces mots. Voici les plus proches.');
  await expect(results.first()).toHaveAccessibleName('Équipe');
  await search(page).fill('zzzzzz');
  await expect(panel(page)).toContainText('Aucune icône trouvée.');
  expect(await scene()).toEqual([]);
  // Les tracés de cette catégorie ne sont pas encore là : la touche Entrée les attend.
  await search(page).fill('éoliennes');
  await search(page).press('Enter');
  await expect.poll(async () => (await scene()).map(object => object.imageAlt)).toEqual(['Éolienne']);
});

test('Entrée pose une seule fois la première icône dès qu’elle arrive, jamais celle d’une recherche abandonnée', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const scene = await open(page);
    const labels = async () => (await scene()).map(object => object.imageAlt);
    const deliverLibrary = await hold(page, 'IconBrowser');
    await button(page, 'Icônes').click();
    await expect(panel(page)).toContainText('Chargement…');
    await search(page).fill('voiture');
    await search(page).press('Enter');
    await button(page, 'Fermer les pictogrammes').click();
    await button(page, 'Icônes').click();
    await search(page).fill('moulin à vent');
    await search(page).press('Enter');
    await search(page).press('Enter');
    deliverLibrary();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(labels).toEqual(['Moulin à vent']);

    // Une recherche abandonnée avant l’arrivée de son tracé ne pose rien.
    const deliverCars = await hold(page, 'transports');
    const asked = page.waitForRequest(/\/assets\/transports-/u);
    await show(page);
    await search(page).fill('voiture');
    await search(page).press('Enter');
    await asked;
    await search(page).fill('');
    deliverCars();
    await reach(page, 'Transports');
    await expect(button(grid(page, 'Transports'), 'Voiture')).toBeEnabled();
    // Prolonger la liste abandonne aussi la demande.
    const deliverFiles = await hold(page, 'documents');
    const askedFiles = page.waitForRequest(/\/assets\/documents-/u);
    await search(page).fill('fichier');
    await search(page).press('Enter');
    await askedFiles;
    await button(page, 'Afficher plus d’icônes').click();
    deliverFiles();
    await expect(button(grid(page, 'Résultats'), 'Fichier')).toBeEnabled();
    expect(await labels()).toEqual(['Moulin à vent']);
    await search(page).fill('voiture');
    await search(page).press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(labels).toEqual(['Moulin à vent', 'Voiture']);
  } finally { await context.close(); }
});

test('quand l’animateur retire les images, le panneau des icônes encore ouvert se ferme et la page dit pourquoi', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Animation des icônes'), registerByApi(editor, 'Participation')]);
    const id = await createBoardByApi(page, 'Atelier sans images');
    await grantByApi(page, id, email, 'editor');
    await editor.goto('/?board=' + id);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await show(editor);
    const scene = async () => (await page.request.get('/api/boards/' + id)).json();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const limited = await page.request.patch(`/api/boards/${id}/workshop/tools`, { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: (await scene()).draftScope, expectedVersion: 0, active: true, images: false, drawing: true } });
    expect(limited.status()).toBe(200);
    await expect(button(editor, 'Icônes')).toHaveCount(0);
    await expect(grid(editor, 'Courantes')).toHaveCount(0);
    await expect(editor.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect((await scene()).objects).toEqual([]);
  } finally { await context.close(); }
});

test('devant un serveur plus ancien, seules les 81 premières icônes proposent leur couleur', async ({ page }) => {
  let announced;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    route.connectToServer().onMessage(raw => {
      const { iconLibrary, ...message } = JSON.parse(String(raw));
      if (message.type === 'snapshot') announced = iconLibrary;
      route.send(JSON.stringify(message));
    });
  });
  await open(page, [image('nouvelle', libraryIcon('rocket', '#243e52'), -200), image('ancienne', firstIcon('star', '#243e52'), 80)]);
  const box = await canvas(page).boundingBox();
  const select = x => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2);
  await select(-140);
  await expect(button(page, 'Recadrer l’image')).toBeVisible();
  await expect(button(page, 'Couleur du pictogramme')).toHaveCount(0);
  await select(140);
  await expect(button(page, 'Couleur du pictogramme')).toBeVisible();
  expect(announced).toBe(true);
});

test('après un retour à un serveur plus ancien, annuler passe les couleurs qu’il refuserait', async ({ page }) => {
  let older = false, resumed = 0, confirmed = 0, live;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    live = route;
    route.connectToServer().onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (older) delete message.iconLibrary;
      route.send(JSON.stringify(message));
      if (message.type === 'op') confirmed++;
      if (older && message.type === 'snapshot') resumed++;
    });
  });
  const scene = await open(page, [image('ancienne', firstIcon('star', '#243e52'), -200), image('nouvelle', libraryIcon('rocket', '#243e52'), 80)]);
  const urls = async () => (await scene()).map(object => object.url);
  const box = await canvas(page).boundingBox();
  const select = x => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2);
  /** Le changement n’entre dans l’historique qu’une fois confirmé à la page. */
  const recolor = async (x, expected) => {
    const before = confirmed;
    await select(x);
    await button(page, 'Couleur du pictogramme').click();
    await button(page, 'Appliquer la couleur Bleu').click();
    await expect.poll(urls).toEqual(expected);
    await expect.poll(() => confirmed).toBe(before + 1);
  };
  await recolor(-140, [firstIcon('star', '#cbdcfa'), libraryIcon('rocket', '#243e52')]);
  await recolor(140, [firstIcon('star', '#cbdcfa'), libraryIcon('rocket', '#cbdcfa')]);
  older = true;
  await live.close();
  await expect.poll(() => resumed).toBe(1);
  await select(-140);
  await expect(button(page, 'Couleur du pictogramme')).toBeVisible();
  await select(140);
  await expect(button(page, 'Couleur du pictogramme')).toHaveCount(0);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await undo.click();
  await expect.poll(urls).toEqual([firstIcon('star', '#243e52'), libraryIcon('rocket', '#cbdcfa')]);
  await expect(undo).toBeDisabled();
});

test('de loin, une icône ou une forme sans fond garde son dessin, seule ou parmi des centaines d’objets', async ({ page }) => {
  await registerByApi(page, 'Atelier des icônes');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const icon = url => ({ ...image('icone', url, -36), y: -36, w: 72, h: 72 });
  const crowd = Array.from({ length: 320 }, (_, index) => ({ id: 'forme-' + index, type: 'rect', x: 200 + index % 20 * 50, y: Math.floor(index / 20) * 50, w: 40, h: 40, fill: '#cbdcfa' }));
  // Une forme sans remplissage, telle que l’écrit un import Draw.io ou Visio.
  const outline = { id: 'contour', type: 'rect', x: -36, y: -36, w: 72, h: 72, fill: 'transparent', stroke: '#d03a54', strokeWidth: 4 };
  for (const objects of [[icon(libraryIcon('rocket', '#d03a54'))], [icon(firstIcon('star', '#d03a54')), ...crowd], [outline]]) {
    const imported = await page.request.post('/api/boards/import', { data: { name: 'De loin', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const view = await page.request.put(`/api/boards/${board.id}/start-view`, { headers: { 'X-Canevif-Account': user.id }, data: { x: 0, y: 0, zoom: 0.3 } });
    expect(view.status()).toBe(200);
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const inked = () => canvas(page).evaluate(surface => {
      const { data } = surface.getContext('2d').getImageData(0, 0, surface.width, surface.height);
      let count = 0;
      for (let at = 0; at < data.length; at += 4) if ([208, 58, 84].every((value, index) => Math.abs(value - data[at + index]) < 60)) count++;
      return count * surface.clientWidth * surface.clientHeight / surface.width / surface.height;
    });
    // Un trait, pas un carré plein de 22 points de côté.
    await expect.poll(inked).toBeGreaterThan(50);
    expect(await inked()).toBeLessThan(300);
  }
});

test('au clavier, la recherche a le focus, chaque grille compte un arrêt de tabulation et les flèches la parcourent', async ({ page }) => {
  await open(page);
  await show(page);
  await expect(search(page)).toBeFocused();
  await button(page, 'Fermer les pictogrammes').click();
  await button(page, 'Icônes').press('Enter');
  await expect(search(page)).toBeFocused();
  const common = grid(page, 'Courantes');
  await expect(button(common, 'Ampoule')).toBeEnabled();
  await page.keyboard.press('ArrowDown');
  await expect(button(common, 'Ampoule')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(button(common, 'Étoile')).toBeFocused();
  await expect(common.locator('[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(grid(page, 'Personnes et gestes').getByRole('button').first()).toBeFocused();
  // La catégorie suivante se remplit pendant que l’on avance : aucune n’est sautée.
  await expect(grid(page, 'Communication')).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(grid(page, 'Communication').getByRole('button').first()).toBeFocused();
  // En remontant, l’icône active reste entièrement sous le titre collant de sa catégorie.
  for (let step = 0; step < 14; step++) await page.keyboard.press('ArrowDown');
  for (let step = 0; step < 10; step++) await page.keyboard.press('ArrowUp');
  const covered = await category(page, 'Communication').evaluate(section => section.querySelector('h3').getBoundingClientRect().bottom - document.activeElement.getBoundingClientRect().top);
  expect(covered).toBeLessThanOrEqual(1);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(button(common, 'Étoile')).toBeFocused();
});

test('redemander le panneau déjà ouvert ne détourne pas le focus de l’outil suivant', async ({ page }) => {
  await open(page);
  const actions = page.getByRole('button', { name: /^Actions/u });
  const run = async name => {
    await actions.click();
    const field = page.getByRole('searchbox', { name: 'Rechercher une action' });
    await field.fill(name);
    await field.press('Enter');
    await expect(field).toHaveCount(0);
  };
  await run('Icônes');
  await expect(search(page)).toBeFocused();
  await run('Icônes');
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: /^Fermer/u }).click();
  await expect(panel(page)).toHaveCount(0);
  await run('Post-it');
  await expect(button(page, 'Post-it (N)')).toHaveAttribute('aria-expanded', 'true');
  await expect(actions).toBeFocused();
});

test('un tableau de quatre-vingt-dix icônes différentes charge chaque image une seule fois', async ({ page }) => {
  await page.addInitScript(() => {
    const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    window.loadedIcons = [];
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...source, set(url) {
      if (url.startsWith('data:image/png')) window.loadedIcons.push(url);
      source.set.call(this, url);
    } });
  });
  const objects = [...iconPaths.keys()].slice(0, 90).map((id, index) => ({ ...image('icone-' + index, libraryIcon(id, '#d03a54'), 0),
    x: index % 15 * 50 - 375, y: Math.floor(index / 15) * 50 - 150, w: 40, h: 40 }));
  await open(page, objects);
  const loaded = () => page.evaluate(() => [window.loadedIcons.length, new Set(window.loadedIcons).size]);
  await expect.poll(async () => (await loaded())[1]).toBe(90);
  // Chaque déplacement de la vue redessine tout le tableau.
  await canvas(page).hover();
  for (let turn = 0; turn < 5; turn++) await page.mouse.wheel(0, 30);
  await page.evaluate(() => new Promise(resolve => {
    let frames = 0;
    const next = () => { if (++frames === 20) resolve(); else requestAnimationFrame(next); };
    next();
  }));
  expect(await loaded()).toEqual([90, 90]);
});

test('le panneau Images repropose une image du tableau, jamais une icône agrandie', async ({ page }) => {
  await open(page, [
    { ...image('photo', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', -200), imageAlt: 'Photo' },
    image('nouvelle', libraryIcon('rocket', '#d03a54'), -60), image('ancienne', firstIcon('star', '#7742c8'), 80),
  ]);
  await button(page, 'Images').click();
  const reused = page.getByRole('region', { name: 'Déjà sur ce tableau' }).locator('.images-panel__grid').getByRole('button');
  await expect(reused).toHaveCount(1);
  await expect(reused).toHaveAccessibleName('Photo');
});

test('un chargement raté le dit et se redemande, sans rien poser de trop', async ({ browser, baseURL }) => {
  // Sans service worker : sous WebKit, il chargerait les scripts à la place de la page.
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const scene = await open(page);
    const script = name => new RegExp('/assets/' + name + '-[^/]+[.]js$', 'u');
    const lose = name => page.route(script(name), route => route.abort());
    const restore = name => page.unroute(script(name));
    const lost = name => page.waitForEvent('requestfailed', request => script(name).test(request.url()));
    const incomplete = panel(page).getByText('Des icônes n’ont pas pu être chargées.');
    const common = button(grid(page, 'Courantes'), 'Ampoule');
    await lose('IconBrowser');
    await button(page, 'Icônes').click();
    await search(page).fill('voiture');
    await search(page).press('Enter');
    await expect(panel(page)).toContainText('Catalogue indisponible.');

    // Rouvrir le panneau redemande la bibliothèque, puis les icônes courantes.
    await restore('IconBrowser');
    await lose('courantes');
    await button(page, 'Fermer les pictogrammes').click();
    await button(page, 'Icônes').click();
    await expect(incomplete).toBeVisible();
    await expect(common).toBeDisabled();
    await restore('courantes');
    await button(page, 'Fermer les pictogrammes').click();
    await show(page);
    await expect(incomplete).toHaveCount(0);

    await lose('documents');
    await reach(page, 'Documents');
    await expect(incomplete).toBeVisible();
    await expect(common).toBeEnabled();
    // Entrée redemande le dessin. S’il manque encore, la demande s’arrête là : il faut une nouvelle Entrée pour le poser.
    const first = lost('documents');
    await search(page).fill('fichier');
    await first;
    await expect(button(grid(page, 'Résultats'), 'Fichier')).toBeDisabled();
    const second = lost('documents');
    await search(page).press('Enter');
    await second;
    expect(await scene()).toEqual([]);
    await restore('documents');
    await expect(async () => {
      if (await panel(page).count()) await search(page).press('Enter', { timeout: 1000 });
      await expect(panel(page)).toHaveCount(0, { timeout: 1000 });
    }).toPass();

    await lose('transports');
    await show(page);
    await search(page).fill('voiture');
    await expect(incomplete).toBeVisible();
    await restore('transports');
    await search(page).press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).map(object => object.imageAlt)).toEqual(['Fichier', 'Voiture']);
  } finally { await context.close(); }
});

test('une icône s’exporte en PNG, en PDF et en archive, comme une des 81 premières', async ({ page }) => {
  const objects = [image('nouvelle', libraryIcon('rocket', '#d03a54'), -200), image('ancienne', firstIcon('star', '#7742c8'), 80)];
  await open(page, objects);
  const download = async name => {
    await button(page, 'Options du tableau').click();
    const action = button(await openExport(page, name), name);
    const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
    return readFile(await file.path());
  };
  /** Points de la couleur de chaque icône. */
  const inks = (bytes, type) => page.evaluate(async source => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const surface = document.createElement('canvas');
    surface.width = picture.naturalWidth;
    surface.height = picture.naturalHeight;
    const context = surface.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, surface.width, surface.height);
    return [[208, 58, 84], [119, 66, 200]].map(ink => {
      let count = 0;
      for (let at = 0; at < data.length; at += 4) if (ink.every((value, index) => Math.abs(value - data[at + index]) < 12)) count++;
      return count;
    });
  }, `data:${type};base64,${bytes.toString('base64')}`);
  expect(Math.min(...await inks(await download('Exporter en PNG'), 'image/png'))).toBeGreaterThan(500);
  const pdf = await download('Exporter en PDF');
  const jpeg = pdf.subarray(pdf.indexOf(Buffer.from('ffd8ff', 'hex')), pdf.lastIndexOf(Buffer.from('ffd9', 'hex')) + 2);
  // Le PDF trace les icônes par-dessus l’image de la page : chacune de sa couleur, avec ses courbes, une seule fois.
  expect(await inks(jpeg, 'image/jpeg')).toEqual([0, 0]);
  const strokes = [...pdf.toString('latin1').matchAll(/^([\d.]+) ([\d.]+) ([\d.]+) RG\n((?:[-\d. ]+ [mlc]\n|h\n)+)S$/gmu)];
  expect(strokes.map(([, ...color]) => color.slice(0, 3).map(part => Math.round(part * 25.5)))).toEqual([[208, 58, 84], [119, 66, 200]].map(ink => ink.map(part => Math.round(part / 10))));
  for (const [, , , , path] of strokes) expect(path.match(/ c$/gmu).length).toBeGreaterThan(4);
  const archive = JSON.parse(await download('Exporter le tableau (JSON)'));
  expect(archive.objects.map(object => object.url).sort()).toEqual(objects.map(object => object.url).sort());
});

// Playwright ne donne de vrais contacts que par le protocole DevTools de Chromium.
async function verifyRealTouch(page, scene) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await showOnPhone(page);
  const flag = button(grid(page, 'Courantes'), 'Drapeau');
  await expect(flag).toBeEnabled();
  const box = await flag.boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const slide = async step => { for (let turn = 1; turn <= 10; turn++) await send('touchMove', { x: start.x, y: start.y - turn * step }); };
  const scrolled = () => panel(page).locator('.tool-panel__body').evaluate(element => element.scrollTop);
  const { length } = await scene();
  // Icône en main : la liste ne défile plus.
  await send('touchStart', start);
  await expect(flag).toHaveAttribute('data-held', 'true');
  await slide(30);
  await expect(page.locator('.placement-preview')).toBeVisible();
  expect(await scrolled()).toBe(0);
  await send('touchEnd');
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => (await scene()).slice(length).map(object => object.imageAlt)).toEqual(['Drapeau']);
  // Balayage : la liste défile, et rien n’est posé.
  await showOnPhone(page);
  await expect(flag).toBeEnabled();
  await send('touchStart', start);
  await slide(12);
  await send('touchEnd');
  await expect.poll(scrolled).toBeGreaterThan(40);
  await expect(panel(page)).toBeVisible();
  expect(await scene()).toHaveLength(length + 1);
  await cdp.detach();
}

/** Vrai si la liste défilerait sous ce doigt ou ce stylet. */
const scrolls = icon => icon.evaluate(element => element.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true })));

test('un geste interrompu repose l’icône, ne pose rien et laisse défiler la liste', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const scene = await open(page);
    await showOnPhone(page);
    const star = button(grid(page, 'Courantes'), 'Étoile');
    await expect(star).toBeEnabled();
    await star.evaluate(element => { element.setPointerCapture = () => {}; });
    const { x, y, width, height } = await star.boundingBox();
    const preview = page.locator('.placement-preview');
    const send = (type, pointerType, place = { clientX: x + width / 2, clientY: y + height / 2 }) =>
      star.dispatchEvent(type, { pointerType, pointerId: 41, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...place });
    const board = { clientX: 120, clientY: 200 };
    const interruptions = {
      'un second doigt': () => canvas(page).dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 42, isPrimary: false, button: 0, buttons: 1 }),
      'le navigateur': pointerType => send('pointercancel', pointerType),
      'la capture perdue': pointerType => send('lostpointercapture', pointerType),
      'le focus parti': () => star.evaluate(element => element.blur()),
    };
    await page.clock.install();
    for (const [pointerType, stage] of [['touch', 'appui'], ['touch', 'en main'], ['touch', 'glisser'], ['pen', 'glisser'], ['mouse', 'glisser']]) {
      for (const [name, interrupt] of Object.entries(interruptions)) {
        await test.step([pointerType, stage, name].join(', '), async () => {
          await send('pointerdown', pointerType);
          if (stage !== 'appui' && pointerType === 'touch') {
            await page.clock.fastForward(400);
            await expect(star).toHaveAttribute('data-held', 'true');
          }
          if (stage === 'glisser') {
            await send('pointermove', pointerType, board);
            await expect(preview).toBeVisible();
          }
          await interrupt(pointerType);
          await page.clock.fastForward(1000);
          expect(await scrolls(star)).toBe(true);
          await send('pointermove', pointerType, board);
          await send('pointerup', pointerType, board);
          await expect(star).not.toHaveAttribute('data-held');
          await expect(preview).toHaveCount(0);
          await expect(panel(page)).toBeVisible();
        });
      }
    }
    // Un appui long n’ouvre pas le menu du navigateur sur l’icône tenue, ni au doigt levé, comme sous Windows. Un clic droit ou le bouton du stylet l’ouvrent.
    const menu = () => star.evaluate(element => element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    await send('pointerdown', 'touch');
    expect(await menu()).toBe(false);
    await page.clock.fastForward(400);
    await send('pointerup', 'touch');
    expect(await menu()).toBe(false);
    for (const pointerType of ['mouse', 'pen']) {
      await star.dispatchEvent('pointerdown', { pointerType, pointerId: 1, isPrimary: true, button: 2, buttons: 2 });
      expect(await menu()).toBe(true);
    }
    expect(await scene()).toEqual([]);
  } finally { await context.close(); }
});

test('sur téléphone, balayer fait défiler, toucher pose et maintenir permet de glisser', async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const scene = await open(page);
    await showOnPhone(page);
    // Le curseur dans la recherche ouvrirait le clavier du téléphone par-dessus les icônes.
    await expect(button(panel(page), 'Fermer les pictogrammes')).toBeFocused();
    await reach(page, 'Transports');
    const list = panel(page).locator('.tool-panel__body');
    expect(await list.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    const star = button(grid(page, 'Courantes'), 'Étoile');
    await expect(star).toBeEnabled();
    const from = await star.boundingBox();
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    // Un pointeur simulé ne peut pas être capturé par le navigateur.
    const ignoreCapture = () => star.evaluate(element => { element.setPointerCapture = () => {}; });
    await ignoreCapture();
    const touch = (type, { x, y }, pointerType = 'touch') => star.dispatchEvent(type, { pointerType, pointerId: 41, isPrimary: true,
      button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });
    /** Un geste sans temps mort : une machine chargée n’en fait pas un appui maintenu. */
    const swift = steps => star.evaluate((element, moves) => {
      for (const [type, clientX, clientY] of moves) element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true,
        pointerType: 'touch', pointerId: 41, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX, clientY }));
    }, steps.map(([type, right, down]) => [type, start.x + right, start.y + down]));
    const preview = page.locator('.placement-preview');

    // Balayage : rien n’est pris en main, même en s’attardant ensuite.
    await page.clock.install();
    await swift([['pointerdown', 0, 0], ['pointermove', 0, -40]]);
    await page.clock.fastForward(1000);
    await touch('pointermove', { x: start.x, y: start.y - 45 });
    expect(await scrolls(star)).toBe(true);
    await expect(star).not.toHaveAttribute('data-held');
    await expect(preview).toHaveCount(0);
    await touch('pointerup', { x: start.x, y: start.y - 250 });
    await expect(panel(page)).toBeVisible();
    expect(await scene()).toEqual([]);

    // Au stylet comme à la souris, le glisser part sans attendre.
    await touch('pointerdown', start, 'pen');
    expect(await scrolls(star)).toBe(false);
    await touch('pointermove', { x: 120, y: 200 }, 'pen');
    await expect(preview).toBeVisible();
    await touch('pointercancel', { x: 120, y: 200 }, 'pen');
    await expect(preview).toHaveCount(0);
    expect(await scene()).toEqual([]);

    // Un toucher qui glisse un peu reste un toucher : le clic qui suit pose l’icône au centre.
    await swift([['pointerdown', 0, 0], ['pointermove', 4, 5], ['pointerup', 4, 5]]);
    expect(await scene()).toEqual([]);
    await star.dispatchEvent('click', { detail: 1 });
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).map(object => [object.imageAlt, object.x, object.y])).toEqual([['Étoile', -36, -36]]);

    // Appui maintenu, puis glisser jusqu’au tableau.
    await showOnPhone(page);
    await expect(star).toBeEnabled();
    await ignoreCapture();
    await touch('pointerdown', start);
    await expect(star).toHaveAttribute('data-held', 'true');
    const bounds = await canvas(page).boundingBox();
    const drop = { x: 120, y: 200 };
    await touch('pointermove', drop);
    await expect(preview).toBeVisible();
    await touch('pointerup', drop);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).length).toBe(2);
    const [, dropped] = await scene();
    expect(dropped.imageAlt).toBe('Étoile');
    expect(dropped.x + 36).toBeCloseTo(drop.x - bounds.x - bounds.width / 2, 0);
    expect(dropped.y + 36).toBeCloseTo(drop.y - bounds.y - bounds.height / 2, 0);

    // Un simple toucher pose l’icône au centre de la vue.
    await showOnPhone(page);
    await button(grid(page, 'Courantes'), 'Cœur').tap();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).map(object => object.imageAlt)).toEqual(['Étoile', 'Étoile', 'Cœur']);
    if (browserName === 'chromium') await verifyRealTouch(page, scene);
  } finally { await context.close(); }
});

test('le visiteur en lecture voit les mêmes icônes que le membre, sur ordinateur et sur téléphone', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const view = async viewport => {
      const context = await browser.newContext({ baseURL: origin, viewport, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
      contexts.push(context);
      return context.newPage();
    };
    /** Points de chaque encre et boîte qui les contient, tels qu’affichés. */
    const inks = page => canvas(page).evaluate(surface => {
      const { data, width } = surface.getContext('2d').getImageData(0, 0, surface.width, surface.height);
      return ['208,58,84', '119,66,200', '8,123,116'].map(ink => {
        const box = { count: 0, left: Infinity, right: 0, top: Infinity, bottom: 0 };
        for (let at = 0; at < data.length; at += 4) {
          if (data[at] + ',' + data[at + 1] + ',' + data[at + 2] !== ink) continue;
          const x = at / 4 % width, y = Math.floor(at / 4 / width);
          box.count += 1;
          box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
          box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
        }
        return { points: box.count, width: box.right - box.left, height: box.bottom - box.top };
      });
    });
    const owner = await view({ width: 1100, height: 820 });
    await registerByApi(owner, 'Atelier des icônes');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, Origin: origin };
    const objects = [image(randomUUID(), libraryIcon('rocket', '#d03a54'), -150), image(randomUUID(), firstIcon('star', '#7742c8'), 30),
      { ...image(randomUUID(), encodeCroppedIcon('house', iconPaths.get('house'), '#087b74', { left: 0, top: 30, width: 110, height: 150 }), 0), y: 130, w: 110, h: 150 }];
    const imported = await owner.request.post('/api/boards/import', { headers, data: { name: 'Repères', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    expect((await owner.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    // L’image enregistrée paraît d’abord, puis le tracé du serveur, un peu plus fin : c’est lui qui sert de repère.
    const ownTracings = owner.waitForResponse('**/api/icons?*');
    await owner.goto('/?board=' + board.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    expect((await ownTracings).status()).toBe(200);
    await expect.poll(async () => (await inks(owner)).every(ink => ink.points > 500)).toBe(true);
    let expected;
    const issued = await owner.request.post(path + '/visitor-link', { headers, data: { role: 'read', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { token } = await issued.json();
    const visit = async viewport => {
      const visitor = await view(viewport);
      const tracings = visitor.waitForResponse('**/api/icons?*');
      await visitor.goto('/visiteur#visiteur=' + token);
      await button(visitor, 'Entrer en visiteur').click();
      expect((await tracings).status()).toBe(200);
      return visitor;
    };
    for (const viewport of [{ width: 1100, height: 820 }, { width: 390, height: 844 }]) {
      const visitor = await visit(viewport);
      // Le centre du canevas peut tomber entre deux points : le lissage change à peine.
      await expect.poll(async () => {
        expected = await inks(owner);
        return (await inks(visitor)).every((ink, index) => Object.entries(expected[index])
          .every(([measure, value]) => Math.abs(ink[measure] - value) < value * 0.03));
      }).toBe(true);
      await expect(button(visitor, 'Icônes')).toHaveCount(0);
    }
    // De loin aussi, comme un téléphone montre souvent un tableau entier.
    expect((await owner.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 0.3 } })).status()).toBe(200);
    const far = await visit({ width: 390, height: 844 });
    await expect.poll(async () => (await inks(far)).every((ink, index) => ink.points > 40 && ink.width < expected[index].width / 2)).toBe(true);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('une seule liste, chaque catégorie sous son titre, et les chiffres en carré se posent', async ({ page }) => {
  const scene = await open(page);
  await show(page);
  const headings = panel(page).getByRole('heading', { level: 3 });
  await expect(headings).toHaveCount(iconCategories.length + 1);
  await expect(headings.nth(1)).toContainText('Personnes et gestes');
  // La hauteur est tenue d’avance : la liste ne s’allonge pas quand la dernière catégorie se remplit.
  const list = panel(page).locator('.tool-panel__body');
  const height = () => list.evaluate(element => element.scrollHeight);
  const before = await height();
  const last = iconCategories.at(-1);
  await reach(page, last.label);
  await expect(grid(page, last.label).getByRole('button')).toHaveCount(last.icons.length);
  await expect(grid(page, last.label).getByRole('button').first()).toBeEnabled();
  expect(Math.abs(await height() - before)).toBeLessThan(4);
  if (process.env.SHOTS) {
    await reach(page, 'Signes et symboles');
    await expect(button(grid(page, 'Signes et symboles'), 'Chiffre 7 dans un carré')).toBeEnabled();
    await page.screenshot({ path: `${process.env.SHOTS}/icones-1440.png` });
  }
  await search(page).fill('chiffre carré');
  await expect(grid(page, 'Résultats').getByRole('button', { name: /^Chiffre \d dans un carré$/u })).toHaveCount(10);
  await button(grid(page, 'Résultats'), 'Chiffre 7 dans un carré').click();
  await expect.poll(async () => (await scene())[0]).toMatchObject({ type: 'image', imageAlt: 'Chiffre 7 dans un carré', url: libraryIcon('tb-square-number-7', '#243e52') });
});

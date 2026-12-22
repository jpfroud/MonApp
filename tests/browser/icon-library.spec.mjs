import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { iconPaths } from '../../server/icons/library.mjs';
import { iconCategories } from '../../src/icon-library/catalog.ts';
import { temporaryDatabase } from '../product/support.mjs';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { createBoardByApi, openAtStartView, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (where, name) => where.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('group', { name: 'Pictogrammes', exact: true });
const grid = (page, name) => panel(page).getByRole('group', { name, exact: true });
const category = (page, name) => panel(page).locator('summary').filter({ hasText: name });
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
/** Noms des scripts chargés, sans leur empreinte. */
const scripts = page => page.evaluate(() => performance.getEntriesByType('resource')
  .map(entry => /\/assets\/(.+)-[\w-]{8}\.js$/u.exec(new URL(entry.name).pathname)?.[1]).filter(Boolean));

test('ouvrir un tableau et recolorer une icône ne charge pas la bibliothèque, puis chaque catégorie arrive à son tour', async ({ page }) => {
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
  await category(page, 'Transports').click();
  await expect(button(grid(page, 'Transports'), 'Voiture')).toBeEnabled();
  expect((await icons()).sort()).toEqual(['IconBrowser', 'courantes', 'transports']);
  const { length } = iconCategories.find(({ id }) => id === 'transports').icons;
  await expect(category(page, 'Transports')).toContainText(length + ' icônes');
  await expect(grid(page, 'Transports').getByRole('button')).toHaveCount(length);
});

test('une icône posée depuis une catégorie ou la recherche a exactement les octets que le serveur attend', async ({ page }) => {
  const scene = await open(page);
  const placed = [
    ['car', 'Voiture', 'Sarcelle', '#087b74', async () => category(page, 'Transports').click()],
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

test('une couleur très claire se voit dans le panneau, sur des boutons foncés', async ({ page }) => {
  await open(page);
  await show(page);
  const tile = button(grid(page, 'Courantes'), 'Ampoule');
  await expect(tile).toHaveCSS('background-color', 'rgb(244, 247, 250)');
  await panel(page).getByLabel('Couleur personnalisée du pictogramme').fill('#fdf6b2');
  await expect(tile).toHaveCSS('background-color', 'rgb(82, 106, 122)');
  await expect(tile).toHaveCSS('color', 'rgb(253, 246, 178)');
});

test('la recherche classe, prolonge à la demande, propose les plus proches et pose la première icône avec Entrée', async ({ page }) => {
  const scene = await open(page);
  await show(page);
  await search(page).press('Enter');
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
    await category(page, 'Transports').click();
    await expect(button(grid(page, 'Transports'), 'Voiture')).toBeEnabled();
    expect(await labels()).toEqual(['Moulin à vent']);
    await search(page).fill('voiture');
    await search(page).press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(labels).toEqual(['Moulin à vent', 'Voiture']);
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

test('au clavier, la recherche a le focus, chaque grille compte un arrêt de tabulation et les flèches la parcourent', async ({ page }) => {
  await open(page);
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
  await expect(category(page, 'Personnes et gestes')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(grid(page, 'Personnes et gestes')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(grid(page, 'Personnes et gestes').getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(button(common, 'Étoile')).toBeFocused();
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

test('une bibliothèque ou une catégorie qui ne se charge pas le dit', async ({ browser, baseURL }) => {
  // Sans service worker : sous WebKit, il chargerait les scripts à la place de la page.
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await open(page);
    const missing = /\/assets\/IconBrowser-[^/]+\.js$/u;
    await page.route(missing, route => route.abort());
    await button(page, 'Icônes').click();
    await expect(panel(page)).toContainText('Catalogue indisponible.');
    await page.unroute(missing);
    await page.route(/\/assets\/transports-[^/]+\.js$/u, route => route.abort());
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await show(page);
    await category(page, 'Transports').click();
    await expect(panel(page)).toContainText('Des icônes n’ont pas pu être chargées.');
    await expect(button(grid(page, 'Courantes'), 'Ampoule')).toBeEnabled();
  } finally { await context.close(); }
});

test('une icône s’exporte en PNG, en PDF et en archive, comme une des 81 premières', async ({ page }) => {
  const objects = [image('nouvelle', libraryIcon('rocket', '#d03a54'), -200), image('ancienne', firstIcon('star', '#7742c8'), 80)];
  await open(page, objects);
  const download = async name => {
    await button(page, 'Options du tableau').click();
    const action = button(await showBoardOptionsGroup(page, 'Exporter'), name);
    const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
    return readFile(await file.path());
  };
  /** Points de la couleur de chaque icône. Le JPEG d’un PDF s’en écarte un peu. */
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
  expect(Math.min(...await inks(jpeg, 'image/jpeg'))).toBeGreaterThan(500);
  const archive = JSON.parse(await download('Exporter le tableau (JSON)'));
  expect(archive.objects.map(object => object.url).sort()).toEqual(objects.map(object => object.url).sort());
});

// Playwright ne donne de vrais contacts que par le protocole DevTools de Chromium.
async function verifyRealTouch(page, scene) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await button(page, 'Icônes').tap();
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
  await button(page, 'Icônes').tap();
  await expect(flag).toBeEnabled();
  await send('touchStart', start);
  await slide(12);
  await send('touchEnd');
  await expect.poll(scrolled).toBeGreaterThan(40);
  await expect(panel(page)).toBeVisible();
  expect(await scene()).toHaveLength(length + 1);
  await cdp.detach();
}

test('sur téléphone, balayer fait défiler, toucher pose et maintenir permet de glisser', async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const scene = await open(page);
    await button(page, 'Icônes').tap();
    await category(page, 'Transports').tap();
    const list = panel(page).locator('.tool-panel__body');
    expect(await list.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    const star = button(grid(page, 'Courantes'), 'Étoile');
    await expect(star).toBeEnabled();
    const from = await star.boundingBox();
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    // Un pointeur simulé ne peut pas être capturé par le navigateur.
    await star.evaluate(element => { element.setPointerCapture = () => {}; });
    const touch = (type, { x, y }, pointerType = 'touch') => star.dispatchEvent(type, { pointerType, pointerId: 41, isPrimary: true,
      button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });
    const preview = page.locator('.placement-preview');

    // Balayage : rien n’est pris en main, même en s’attardant ensuite.
    await touch('pointerdown', start);
    await touch('pointermove', { x: start.x, y: start.y - 40 });
    await expect(preview).toHaveCount(0);
    await touch('pointerup', { x: start.x, y: start.y - 250 });
    await expect(panel(page)).toBeVisible();
    expect(await scene()).toEqual([]);

    // Au stylet comme à la souris, le glisser part sans attendre.
    await touch('pointerdown', start, 'pen');
    await touch('pointermove', { x: 120, y: 200 }, 'pen');
    await expect(preview).toBeVisible();
    await touch('pointercancel', { x: 120, y: 200 }, 'pen');
    await expect(preview).toHaveCount(0);
    expect(await scene()).toEqual([]);

    // Appui maintenu, puis glisser jusqu’au tableau.
    await touch('pointerdown', start);
    await expect(star).toHaveAttribute('data-held', 'true');
    const bounds = await canvas(page).boundingBox();
    const drop = { x: 120, y: 200 };
    await touch('pointermove', drop);
    await expect(preview).toBeVisible();
    await touch('pointerup', drop);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).length).toBe(1);
    const [dropped] = await scene();
    expect(dropped.imageAlt).toBe('Étoile');
    expect(dropped.x + 36).toBeCloseTo(drop.x - bounds.x - bounds.width / 2, 0);
    expect(dropped.y + 36).toBeCloseTo(drop.y - bounds.y - bounds.height / 2, 0);

    // Un simple toucher pose l’icône au centre de la vue.
    await button(page, 'Icônes').tap();
    await button(grid(page, 'Courantes'), 'Cœur').tap();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).map(object => object.imageAlt)).toEqual(['Étoile', 'Cœur']);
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
      return ['208,58,84', '119,66,200'].map(ink => {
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
    const headers = { 'X-MonApp-Account': user.id, Origin: origin };
    const objects = [image(randomUUID(), libraryIcon('rocket', '#d03a54'), -150), image(randomUUID(), firstIcon('star', '#7742c8'), 30)];
    const imported = await owner.request.post('/api/boards/import', { headers, data: { name: 'Repères', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    expect((await owner.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await owner.goto('/?board=' + board.id);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await expect.poll(async () => (await inks(owner)).every(ink => ink.points > 500)).toBe(true);
    const expected = await inks(owner);
    const issued = await owner.request.post(path + '/visitor-link', { headers, data: { role: 'read', durationHours: 1 } });
    expect(issued.status()).toBe(201);
    const { token } = await issued.json();
    for (const viewport of [{ width: 1100, height: 820 }, { width: 390, height: 844 }]) {
      const visitor = await view(viewport);
      await visitor.goto('/visiteur#visiteur=' + token);
      await button(visitor, 'Ouvrir en lecture seule').click();
      // Le centre du canevas peut tomber entre deux points : le lissage change à peine.
      await expect.poll(async () => (await inks(visitor)).every((ink, index) => Object.entries(expected[index])
        .every(([measure, value]) => Math.abs(ink[measure] - value) < value * 0.03))).toBe(true);
      await expect(button(visitor, 'Icônes')).toHaveCount(0);
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

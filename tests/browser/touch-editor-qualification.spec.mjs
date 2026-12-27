import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { freeAreaCenter, openBoardSearch, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const select = 'Sélection (V)';
const hand = 'Déplacer la vue (H)';
const note = 'Post-it (N)';
const notePalette = page => page.getByRole('group', { name: 'Créer un post-it', exact: true });
const original = 'Note de recette tactile';
const revised = 'Note tactile reprise';
const placed = 'Note du Plan';
const keyboardText = 'Texte validé au clavier';

function phoneOptions(browserName) {
  if (browserName === 'chromium') return devices['Pixel 7'];
  if (browserName === 'webkit') return devices['iPhone 13'];
  return { viewport: { width: 390, height: 844 }, hasTouch: true };
}

function observeBoard(page) {
  const views = [];
  const operations = [];
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.endsWith('/live')) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
      if (message.type === 'op' || message.type === 'op-batch') operations.push(message);
    });
  });
  return { views, operations };
}

async function makeBoard(page, objects = []) {
  await registerByApi(page, 'Nour Recette');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Tableau de recette', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  async function snapshot() {
    const response = await page.request.get('/api/boards/' + board.id);
    expect(response.ok()).toBe(true);
    return response.json();
  }
  return { url: '/?board=' + board.id, snapshot };
}

async function ready(page) {
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const surface = page.getByTestId('board-canvas');
  await expect(surface).toBeVisible();
  return surface;
}

async function touchDriver(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const inject = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    start: (...points) => inject('touchStart', points),
    move: (...points) => inject('touchMove', points),
    end: () => inject('touchEnd', []),
    close: () => session.detach(),
  };
}

function screen(box, view, object) {
  return {
    x: Math.round(box.x + box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom),
    y: Math.round(box.y + box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom),
  };
}

async function noMutation(fixture, operations, before, sent) {
  // A camera publication has already crossed the same WebSocket; inspect the durable scene as well.
  expect(operations).toHaveLength(sent);
  const after = await fixture.snapshot();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
}

test('phone touch places, writes and revisits a note while navigation publishes no mutations', async ({ browser, browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Chromium DevTools Protocol supplies the native multi-touch fixture.');
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const boardWire = observeBoard(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    const fixture = await makeBoard(page, [{ id: randomUUID(), type: 'rect', x: -40, y: -30, w: 80, h: 60, text: 'Repère' }]);
    await page.goto(fixture.url);
    const surface = await ready(page);
    const box = await surface.boundingBox();
    expect(box).toBeTruthy();
    const environment = await page.evaluate(() => ({
      width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
      scale: visualViewport.scale, touch: navigator.maxTouchPoints, coarse: matchMedia('(pointer: coarse)').matches,
    }));
    expect(environment.width).toBe(devices['Pixel 7'].viewport.width);
    expect(environment.scrollWidth).toBe(environment.width);
    expect(environment.touch).toBeGreaterThan(0);
    expect(environment.coarse).toBe(true);
    const initial = await fixture.snapshot();
    // La vue d’ouverture se cale une fois le contenu et les barres affichés : le repère est au centre de la zone libre.
    const free = await freeAreaCenter(page);
    await expect.poll(() => boardWire.views.at(-1)?.y).toBeCloseTo(box.y + box.height / 2 - free.y, 0);
    expect(boardWire.views.at(-1).zoom).toBe(1);
    const beforePan = boardWire.views.at(-1);
    let touch = await touchDriver(page);

    const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const empty = { x: center.x + 112, y: center.y + 160 };
    await button(page, hand).tap();
    await expect(button(page, hand)).toHaveAttribute('aria-pressed', 'true');
    await touch.start({ ...center, id: 1 });
    await touch.move({ ...center, id: 1, x: center.x + 52, y: center.y - 20 });
    await touch.end();
    await expect.poll(() => boardWire.views.at(-1)?.x).toBeCloseTo(beforePan.x - 52, 0);
    expect(boardWire.views.at(-1).y).toBeCloseTo(beforePan.y + 20, 0);

    const beforePinch = boardWire.views.at(-1);
    const pair = (dx, dy, span) => [
      { id: 1, x: center.x + dx - span / 2, y: center.y + dy },
      { id: 2, x: center.x + dx + span / 2, y: center.y + dy },
    ];
    await touch.start(...pair(0, 0, 100));
    await touch.move(...pair(24, 14, 150));
    await touch.end();
    await expect(page.locator('.zoom-percent')).toHaveText('150%');
    await expect.poll(() => boardWire.views.at(-1)?.zoom).toBeCloseTo(1.5, 3);
    const afterPinch = boardWire.views.at(-1);
    expect(afterPinch.x + 24 / afterPinch.zoom).toBeCloseTo(beforePinch.x, 0);
    expect(afterPinch.y + 14 / afterPinch.zoom).toBeCloseTo(beforePinch.y, 0);
    expect(await page.evaluate(() => visualViewport.scale)).toBe(environment.scale);
    await noMutation(fixture, boardWire.operations, initial, 0);

    // « Plus d’outils » ouvre le panneau sans armer d’outil : la note tirée du panneau se pose sous le doigt.
    await button(page, 'Plus d’outils').tap();
    await button(page, 'Post-it : couleurs et formats').tap();
    await expect(button(page, note)).toHaveAttribute('aria-expanded', 'true');
    const panel = await notePalette(page).boundingBox();
    const yellow = await button(notePalette(page), 'Post-it Jaune').boundingBox();
    const insertion = { x: center.x - 82, y: Math.round(panel.y - 60) };
    await touch.start({ x: yellow.x + yellow.width / 2, y: yellow.y + yellow.height / 2, id: 1 });
    await touch.move({ ...insertion, id: 1 });
    await touch.end();
    await expect(notePalette(page)).toHaveCount(0);
    const text = page.getByRole('textbox', { name: 'Texte de l’objet' });
    await expect(text).toBeFocused();
    await page.keyboard.insertText(original);
    await page.touchscreen.tap(empty.x, empty.y);
    await expect(text).toHaveCount(0);
    await expect.poll(async () => (await fixture.snapshot()).objects.find(object => object.type === 'sticky')?.text).toBe(original);
    const first = await fixture.snapshot();
    expect(first.revision).toBe(2);

    const sticky = first.objects.find(object => object.type === 'sticky');
    const point = screen(box, boardWire.views.at(-1), sticky);
    expect(Math.abs(point.x - insertion.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(point.y - insertion.y)).toBeLessThanOrEqual(1);
    await page.touchscreen.tap(point.x, point.y);
    await button(page, 'Plus d’actions pour le post-it').tap();
    const actions = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await actions.getByRole('menuitem', { name: 'Informations', exact: true }).tap();
    await actions.getByRole('menuitem', { name: 'Propriétés', exact: true }).tap();
    const properties = page.getByRole('complementary', { name: 'Propriétés' });
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(original);
    await button(properties, 'Fermer le volet').tap();

    await page.touchscreen.tap(point.x, point.y);
    await page.touchscreen.tap(point.x, point.y);
    await expect(text).toBeFocused();
    await text.fill(revised);
    await page.touchscreen.tap(empty.x, empty.y);
    await expect.poll(async () => (await fixture.snapshot()).objects.find(object => object.id === sticky.id)?.text).toBe(revised);
    const retained = await fixture.snapshot();
    expect(retained.revision).toBe(3);

    await touch.close();
    const publishedViews = boardWire.views.length;
    await page.reload();
    await ready(page);
    await expect.poll(() => boardWire.views.length).toBeGreaterThan(publishedViews);
    await expect(button(page, select)).toHaveAttribute('aria-pressed', 'true');
    await openBoardSearch(page, 'touch');
    const plan = page.getByRole('complementary', { name: 'Rechercher' });
    await expect(button(plan, `Afficher ${revised} sur le canevas`)).toBeVisible();
    await button(plan, 'Fermer le volet').tap();

    touch = await touchDriver(page);
    const count = boardWire.operations.length;
    const beforeSecondPinch = boardWire.views.at(-1);
    await touch.start(...pair(0, 0, 100));
    await touch.move(...pair(40, 16, 120));
    await touch.end();
    await expect.poll(() => boardWire.views.at(-1)?.zoom).toBeCloseTo(beforeSecondPinch.zoom * 1.2, 3);
    await noMutation(fixture, boardWire.operations, retained, count);
    await touch.close();
    expect(errors).toEqual([]);
    await testInfo.attach('mesures-tactiles', { body: Buffer.from(JSON.stringify({
      engine: browserName, viewport: environment, zoomBefore: beforePinch.zoom, zoomPinch: afterPinch.zoom,
      revisions: [initial.revision, first.revision, retained.revision], gesturesChangedScene: false,
    })), contentType: 'application/json' });
  } finally { await context.close(); }
});

async function tabTo(page, control, key = 'Tab') {
  for (let count = 0; count < 60; count++) {
    await page.keyboard.press(key);
    if (await control.evaluate(node => node === document.activeElement)) return;
  }
  await expect(control).toBeFocused();
}

test('keyboard reaches the canvas and tools, edits a note and restores focus without a pointer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fixture = await makeBoard(page, [{ id: randomUUID(), type: 'sticky', x: -70, y: -40, w: 140, h: 80, text: placed }]);
  await page.goto(fixture.url);
  const surface = await ready(page);
  await tabTo(page, surface);
  await tabTo(page, button(page, select));
  await page.keyboard.press('ArrowRight');
  await expect(button(page, hand)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(button(page, note)).toBeFocused();
  const more = button(page, 'Plus d’outils');
  await tabTo(page, more, 'ArrowRight');
  await page.keyboard.press('Enter');
  await tabTo(page, button(page, 'Post-it : couleurs et formats'));
  await page.keyboard.press('Enter');
  await expect(button(page, note)).toHaveAttribute('aria-expanded', 'true');
  await expect(button(notePalette(page), 'Post-it Jaune')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(notePalette(page)).toHaveCount(0);
  await expect(more).toBeFocused();

  // Sur cette largeur, la recherche se trouve dans le menu du titre.
  await tabTo(page, button(page, 'Options du tableau'));
  await page.keyboard.press('Enter');
  await expect(page.locator('#board-options-panel').getByRole('button', { name: 'Rechercher dans le tableau', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet' });
  await tabTo(page, search);
  await page.keyboard.insertText(placed);
  const plan = page.getByRole('complementary', { name: 'Rechercher' });
  await tabTo(page, button(plan, `${placed} Post-it`));
  await page.keyboard.press('Enter');
  // Sur cette largeur, le volet se ferme sur l’objet choisi et le clavier passe au canevas.
  await expect(plan).toHaveCount(0);
  await expect(surface).toBeFocused();
  await page.keyboard.press('Shift+F10');
  const actions = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await tabTo(page, actions.getByRole('menuitem', { name: 'Informations', exact: true }), 'ArrowDown');
  await page.keyboard.press('ArrowRight');
  await tabTo(page, actions.getByRole('menuitem', { name: 'Propriétés', exact: true }), 'ArrowDown');
  await page.keyboard.press('Enter');
  const properties = page.getByRole('complementary', { name: 'Propriétés' });
  const field = properties.getByRole('textbox', { name: 'Texte', exact: true });
  await expect(field).toHaveValue(placed);
  await tabTo(page, field);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(keyboardText);
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await fixture.snapshot()).objects[0].text).toBe(keyboardText);

  await tabTo(page, button(properties, 'Fermer le volet'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(properties).toHaveCount(0);
  await expect(surface).toBeFocused();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox', { name: 'Texte de l’objet' });
  await expect(editor).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(surface).toBeFocused();
  expect((await fixture.snapshot()).revision).toBe(1);
});


test('a phone tap keeps the inline text editor ready until the user leaves it', async ({ browser, browserName, baseURL }) => {
  const context = await browser.newContext({ ...phoneOptions(browserName), baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const fixture = await makeBoard(page);
    await page.goto(fixture.url);
    const surface = await ready(page);
    await button(page, 'Texte (T)').tap();
    const box = await surface.boundingBox();
    expect(box).toBeTruthy();
    await button(page.getByRole('group', { name: 'Ajouter du texte', exact: true }), 'Paragraphe').tap();
    const text = page.getByRole('textbox', { name: 'Texte de l’objet' });
    await expect(text).toBeFocused();
    // Une seule ligne quelle que soit la police : deux lignes ajusteraient la hauteur dans une troisième écriture.
    await text.fill('Bloc');
    await surface.tap({ position: { x: Math.round(box.width * 0.25), y: Math.round(box.height * 0.65) } });
    await expect(text).toHaveCount(0);
    await expect.poll(async () => (await fixture.snapshot()).objects.map(object => [object.type, object.text]))
      .toEqual([['text', 'Bloc']]);
    expect((await fixture.snapshot()).revision).toBe(2);
  } finally { await context.close(); }
});


test('phone controls fit and remain touchable at 360, 390 and 412 pixels', async ({ browser, browserName, baseURL }) => {
  const context = await browser.newContext({ ...phoneOptions(browserName), baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const fixture = await makeBoard(page);
    await page.goto(fixture.url);
    const surface = await ready(page);
    for (const width of [360, 390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(async () => Math.round((await surface.boundingBox()).width)).toBe(width);
      const unreachable = () => page.evaluate(() => {
        const selectors = ['.board-header', '.board-toolbar', '.board-bottom'];
        const width = visualViewport.width;
        // Une barre absente rendrait le contrôle vide.
        const missing = selectors.filter(selector => ![...document.querySelectorAll(selector + ' button:enabled')].some(control => control.offsetWidth));
        return [...missing, ...[...document.querySelectorAll(selectors.map(selector => selector + ' button:enabled').join(','))].flatMap(control => {
          const { left, right, top, bottom, width: controlWidth, height } = control.getBoundingClientRect();
          if (!controlWidth || !height) return [];
          const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return left < -0.5 || right > width + 0.5 || !control.contains(target) ? [control.getAttribute('aria-label') || control.title] : [];
        })];
      });
      // La barre recompte ses boutons après le redimensionnement.
      await expect.poll(unreachable, String(width)).toEqual([]);
      await button(page, 'Options du tableau').tap({ timeout: 7_500 });
      await showBoardOptionsGroup(page, 'Affichage', 'touch');
      await expect(button(page, 'Vérifier l’accessibilité')).toBeVisible();
      await button(page.getByRole('dialog', { name: 'Réglages du tableau', exact: true }), 'Fermer').tap({ timeout: 7_500 });
      await expect(button(page, 'Vérifier l’accessibilité')).toHaveCount(0);
      // Un toucher sous le menu le referme.
      const options = await showBoardOptionsGroup(page, 'Options', 'touch');
      await button(page, 'Fermer les options').tap({ position: { x: 12, y: 600 }, timeout: 7_500 });
      await expect(options).toHaveCount(0);
    }
    // Sur cette largeur, les paliers remplacent les boutons − et +.
    const zoom = page.locator('.zoom-percent');
    await expect(zoom).toHaveText('100%');
    await zoom.tap();
    await page.getByRole('menu', { name: 'Niveaux de zoom', exact: true }).getByRole('menuitemradio', { name: '150 %', exact: true }).tap();
    await expect(zoom).toHaveText('150%');
    expect((await fixture.snapshot()).revision).toBe(0);
  } finally { await context.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, createBoardByApi, expectBoardFocused, grantByApi, openBoardMenu, openBoardSearch, presentationOutlinePanel, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const plan = page => page.getByRole('complementary', { name: 'Rechercher', exact: true });
const boardSearch = page => plan(page).getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
const actions = page => page.getByRole('group', { name: 'Commandes du tableau', exact: true });
const tools = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
const sticky = page => button(tools(page), 'Post-it (N)');
const zoom = page => page.getByRole('group', { name: 'Navigation dans le tableau', exact: true });

// Le centrage vise la surface que les barres et le volet laissent libre, pas le milieu du canevas.
async function freeCentreOffset(page) {
  return page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const compact = window.innerWidth < 840;
    const canvas = box('[data-testid="board-canvas"]');
    const panel = box('.side-panel-column');
    const left = compact ? canvas.left : Math.ceil(box('.board-toolbar').right);
    const right = compact || !panel.width ? canvas.right : Math.floor(panel.left);
    const top = box('.board-header').bottom;
    const bottom = box('.board-bottom').top;
    return { x: (left + right) / 2 - (canvas.left + canvas.right) / 2, y: (top + bottom) / 2 - (canvas.top + canvas.bottom) / 2 };
  });
}

async function openBoard(page) {
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, 'Plan et navigation');
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

for (const viewport of [{ width: 350, height: 640 }, { width: 390, height: 844 }]) {
  test(`the compact Plan takes keyboard focus and holds the creation tools at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openBoard(page);
    await expect(actions(page)).toBeVisible();
    await expect(tools(page)).toBeVisible();
    await expect(zoom(page)).toBeVisible();
    await expect(sticky(page)).toBeEnabled();
    await button(page, 'Sélection (V)').focus();
    await page.keyboard.press('Control+k');

    const palette = page.getByRole('dialog', { name: 'Actions', exact: true });
    const search = palette.getByRole('searchbox', { name: 'Rechercher une action', exact: true });
    await search.focus();
    await search.fill('Rechercher un objet');
    await page.keyboard.press('Enter');

    await expect(palette).toHaveCount(0);
    await expect(boardSearch(page)).toBeFocused();
    await expect(sticky(page)).toBeDisabled();

    const overflow = button(actions(page), 'Plus de commandes');
    const menu = page.getByRole('menu', { name: 'Plus de commandes', exact: true });
    await overflow.press('Enter');
    await expect(await contextCommand(menu, 'Raccourcis clavier', 'Aide')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(overflow).toBeFocused();

    await overflow.press('Enter');
    await menu.getByRole('menuitem', { name: 'Commentaires', exact: true }).press('Enter');
    await expect(page.getByRole('complementary', { name: 'Commentaires', exact: true })).toBeVisible();
    await expect(plan(page)).toHaveCount(0);
    await expect(overflow).toBeFocused();
    await expect(sticky(page)).toBeDisabled();

    await page.keyboard.press('Control+f');
    await expect(boardSearch(page)).toBeFocused();
    await expect(page.getByRole('complementary')).toHaveCount(1);
    await button(plan(page), 'Fermer le volet').press('Enter');
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeFocused();
    await expect(sticky(page)).toBeEnabled();
    await expect(actions(page)).toBeVisible();
    await expect(tools(page)).toBeVisible();
    await expect(zoom(page)).toBeVisible();
  });
}

test('opening the Plan on desktop focuses its search and leaves the board controls available', async ({ page }) => {
  await page.setViewportSize({ width: 840, height: 800 });
  await openBoard(page);
  await expect(plan(page)).toHaveCount(0);
  await openBoardSearch(page, 'keyboard');
  await expect(boardSearch(page)).toBeFocused();
  await expect(actions(page)).toBeVisible();
  await expect(tools(page)).toBeVisible();
  await expect(zoom(page)).toBeVisible();
  await expect(sticky(page)).toBeEnabled();
  await page.setViewportSize({ width: 839, height: 800 });
  await expect(tools(page)).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(boardSearch(page)).toBeFocused();
  await expect(sticky(page)).toBeDisabled();
});

for (const viewport of [{ width: 1280, height: 800 }, { width: 350, height: 640 }]) {
  test(`the named panel entries and overflow have keyboard focus at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openBoard(page);
    const compact = viewport.width < 840;
    const commands = actions(page);
    const overflow = button(commands, compact ? 'Plus de commandes' : 'Aide');
    const menu = page.getByRole('menu', { name: compact ? 'Plus de commandes' : 'Aide', exact: true });
    const closeToEdge = await commands.boundingBox();
    expect(closeToEdge.x + closeToEdge.width).toBeLessThanOrEqual(viewport.width);
    const entries = compact ? [button(commands, 'Partager'), overflow]
      : ['Animer', 'Plan de présentation', 'Présenter', 'Commentaires', 'Personnes', 'Partager', 'Aide', 'Mon compte'].map(name => button(commands, name));
    await expect(commands.getByRole('button')).toHaveCount(entries.length);
    const rectangles = await Promise.all(entries.map(entry => entry.boundingBox()));
    expect(new Set(rectangles.map(box => Math.round(box.y + box.height / 2))).size).toBe(1);
    expect(rectangles.every(box => box.x >= closeToEdge.x && box.x + box.width <= viewport.width)).toBe(true);

    await overflow.press('Enter');
    await expect(menu.getByRole('menuitem', { name: compact ? 'Animer' : 'Raccourcis clavier', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(overflow).toBeFocused();

    const presentation = compact ? overflow : button(commands, 'Plan de présentation');
    await presentation.press('Enter');
    if (compact) await menu.getByRole('menuitem', { name: 'Plan de présentation', exact: true }).press('Enter');
    const steps = presentationOutlinePanel(page);
    await expect(steps.getByText('Aucun repère dans le plan de présentation.')).toBeVisible();
    if (!compact) await expect(steps.getByRole('heading', { name: 'Plan de présentation' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(steps).toHaveCount(0);
    await expect(presentation).toBeFocused();

    if (compact) {
      await overflow.press('Enter');
      await menu.getByRole('menuitem', { name: 'Commentaires', exact: true }).press('Enter');
    } else await button(commands, 'Commentaires').press('Enter');
    await expect(page.getByRole('complementary', { name: 'Commentaires', exact: true })).toBeVisible();
    if (!compact) await expect(button(commands, 'Commentaires')).toHaveAttribute('aria-pressed', 'true');

    await button(await openBoardMenu(page, 'keyboard'), 'Journal d’activité').press('Enter');
    const history = page.getByRole('complementary', { name: 'Journal d’activité', exact: true });
    await expect(history).toBeVisible();
    await expect(history.getByRole('heading', { name: 'Journal d’activité', exact: true })).toBeFocused();
  });
}

test('selecting a sticky opens no panel and keeps an explicitly opened search', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerByApi(page, 'Camille Sélection');
  const first = { id: randomUUID(), type: 'sticky', text: 'Idée principale', x: -90, y: -80, w: 180, h: 160 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Une note dans le canevas', objects: [first] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  const before = await canvas.boundingBox();
  await canvas.click();
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await canvas.click({ position: { x: 30, y: 120 } });

  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toHaveCount(0);

  await openBoardSearch(page);
  expect(await canvas.boundingBox()).toEqual(before);
  await boardSearch(page).fill('Idée');
  await canvas.click();
  await expect(boardSearch(page)).toHaveValue('Idée');
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  const properties = await showObjectProperties(page);
  await expect(plan(page)).toHaveCount(0);
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(first.text);
  const format = properties.getByText('Apparence et format du texte', { exact: true });
  const opacity = properties.getByRole('spinbutton', { name: 'Opacité (%)', exact: true });
  await expect(opacity).toBeHidden();
  await format.press('Enter');
  await expect(opacity).toBeVisible();

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await openBoardSearch(page);
  await button(plan(page), 'Filtres').click();
  await canvas.click();
  await expect(plan(page).getByRole('combobox', { name: 'Type d’objet' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
});

test('Find emphasizes results on the canvas and clears the local preview without writing', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1300, height: 850 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const { fillText } = prototype;
    prototype.fillText = function (text, ...coordinates) {
      if (this.canvas.dataset.testid === 'board-canvas') {
        if (text === 'Lot amont') this.canvas.dataset.matchAlpha = String(this.globalAlpha);
        if (text === 'Écart') this.canvas.dataset.otherAlpha = String(this.globalAlpha);
      }
      return Reflect.apply(fillText, this, [text, ...coordinates]);
    };
  });
  await registerByApi(page, 'Malo Recherche');
  const notes = [
    { text: 'Lot amont', x: -420, y: -70, fill: '#adede2' },
    { text: 'Lot aval', x: -250, y: -70, fill: '#adede2' },
    { text: 'Écart', x: -80, y: -70, fill: '#fff1a5' },
  ].map(note => ({ ...note, id: randomUUID(), type: 'sticky', w: 150, h: 120, fontSize: 16 }));
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Recherche de lot', objects: notes },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBeTruthy();
  const before = await (await page.request.get(path)).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toHaveAttribute('data-other-alpha', '1');
  await page.keyboard.press('Control+f');
  const search = boardSearch(page);
  await search.fill('lot');
  await expect(plan(page).locator('.outline-row')).toHaveCount(2);
  await expect(canvas).toHaveAttribute('data-match-alpha', '1');
  await expect.poll(async () => Number(await canvas.getAttribute('data-other-alpha'))).toBeLessThan(0.55);
  await page.screenshot({ path: testInfo.outputPath('recherche-canevas.png') });

  await search.press('Enter');
  const results = plan(page).getByRole('navigation', { name: 'Résultats de recherche' });
  await expect(results).toContainText('Résultat 1 sur 2');
  await search.press('Shift+Enter');
  await expect(results).toContainText('Résultat 2 sur 2');
  await expect(search).toBeFocused();
  await search.fill('terme introuvable');
  await expect(plan(page).getByText('Aucun objet correspondant.')).toBeVisible();
  await expect(canvas).toHaveAttribute('data-other-alpha', '1');

  await search.fill('lot');
  await expect.poll(async () => Number(await canvas.getAttribute('data-other-alpha'))).toBeLessThan(0.55);
  await button(plan(page), 'Fermer le volet').click();
  await expect(canvas).toHaveAttribute('data-other-alpha', '1');
  const after = await (await page.request.get(path)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

async function openSearchBoard(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Camille Recherche');
  const marker = { id: randomUUID(), type: 'sticky', text: 'Étape distante', x: 12000, y: 8300, w: 200, h: 130 };
  const other = { ...marker, id: randomUUID(), type: 'rect', text: 'Étape proche', x: 40, y: 60 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Recherche sur le canevas', objects: [marker, other] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { marker, view: () => views.at(-1), id: board.id };
}

test('compact search returns to the targeted canvas and remembers filters when the Plan reopens', async ({ page }) => {
  const { marker, view, id } = await openSearchBoard(page, 390);
  const canvas = page.getByTestId('board-canvas');
  await openBoardSearch(page);
  await expect(boardSearch(page)).toBeFocused();
  await boardSearch(page).fill('etape');
  await button(plan(page), 'Filtres').click();
  const type = plan(page).getByRole('combobox', { name: 'Type d’objet' });
  await type.selectOption('sticky');
  await expect(plan(page).locator('.outline-list > li')).toHaveCount(1);

  await boardSearch(page).press('Enter');
  await expectBoardFocused(page);
  await expect(plan(page)).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
  await expect(tools(page)).toBeVisible();
  await expect(zoom(page)).toBeVisible();
  const offset = await freeCentreOffset(page);
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2 - offset.x, 1);
  await expect.poll(() => view()?.y).toBeCloseTo(marker.y + marker.h / 2 - offset.y, 1);

  await openBoardSearch(page);
  await expect(boardSearch(page)).toHaveValue('etape');
  await expect(type).toHaveValue('sticky');
  await expect(plan(page).locator('.outline-list > li')).toHaveCount(1);
  await button(plan(page), `Afficher ${marker.text} sur le canevas`).click();
  await expectBoardFocused(page);
  await expect(plan(page)).toHaveCount(0);
  await canvas.press('Control+f');
  await expect(boardSearch(page)).toBeFocused();
  await expect(boardSearch(page)).toHaveValue('etape');
  await expect(type).toHaveValue('sticky');
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2 - offset.x, 1);
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBe(true);
  expect((await response.json()).revision).toBe(0);
});

test('desktop search keeps Properties and its focus when a unique result is activated', async ({ page }) => {
  const { marker, view } = await openSearchBoard(page, 840);
  await page.getByTestId('board-canvas').press('Control+f');
  await expect(boardSearch(page)).toBeFocused();
  await boardSearch(page).fill('etape distante');
  await expect(button(plan(page), `Afficher ${marker.text} sur le canevas`)).toHaveCount(0);
  await boardSearch(page).press('Enter');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties.getByRole('heading', { name: 'Propriétés' })).toBeFocused();
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(marker.text);
  const offset = await freeCentreOffset(page);
  await expect.poll(() => view()?.x).toBeCloseTo(marker.x + marker.w / 2 - offset.x, 1);
});

test('a reader can explain and clear hidden filters with the keyboard', async ({ browser, page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const owner = await browser.newPage({ baseURL });
  const readerEmail = await registerByApi(page, 'Camille Lecture');
  let boardId;
  try {
    await registerByApi(owner, 'Jules Propriétaire');
    const objects = [
      { id: randomUUID(), type: 'rect', text: 'Livraison', x: 360, y: 120, w: 200, h: 130 },
      { id: randomUUID(), type: 'sticky', text: 'Préparation', x: 80, y: 60, w: 140, h: 110 },
    ];
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Recherche en lecture', objects } });
    expect(imported.status()).toBe(201);
    boardId = (await imported.json()).board.id;
    await grantByApi(owner, boardId, readerEmail, 'viewer');
  } finally { await owner.close(); }

  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const path = `/api/boards/${boardId}`;
  const before = await (await page.request.get(path)).json();
  const search = boardSearch(page);
  await page.getByTestId('board-canvas').press('Control+f');
  await search.fill('Livraison');
  await search.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toBeVisible();
  const offset = await freeCentreOffset(page);
  await expect.poll(() => views.at(-1)?.x).toBeCloseTo(460 - offset.x, 1);
  const selectedView = views.at(-1);
  await page.getByTestId('board-canvas').press('Control+f');

  const filters = button(plan(page), 'Filtres');
  await filters.press('Enter');
  const type = plan(page).getByRole('combobox', { name: 'Type d’objet' });
  await type.selectOption('sticky');
  await plan(page).getByRole('checkbox', { name: 'Respecter la casse' }).check();
  await filters.press('Enter');
  await expect(type).toBeHidden();
  await expect(plan(page).getByText('Aucun objet correspondant.')).toBeVisible();
  await expect(plan(page).getByRole('list', { name: 'Filtres actifs' }).getByRole('listitem')).toHaveText(['Note', 'Respecter la casse']);
  await search.focus();
  await page.keyboard.press('Tab');
  await expect(button(plan(page), 'Effacer les filtres')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(search).toHaveValue('Livraison');
  await expect(search).toBeFocused();
  await expect(filters).toHaveAttribute('aria-pressed', 'false');
  await expect(plan(page).locator('.outline-list .is-selected')).toContainText('Livraison');
  await expect(button(plan(page), 'Remplacer du texte')).toHaveCount(0);
  expect(views.at(-1)).toEqual(selectedView);
  const after = await (await page.request.get(path)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('opening the Plan by touch focuses its search and closing restores the tools', async ({ page }) => {
    await openBoard(page);
    const commands = await actions(page).getByRole('button').all();
    const rectangles = await Promise.all(commands.map(command => command.boundingBox()));
    expect(rectangles.every(box => box.height >= 40)).toBe(true);
    await openBoardSearch(page, 'touch');
    await expect(boardSearch(page)).toBeFocused();
    await expect(sticky(page)).toBeDisabled();
    await button(plan(page), 'Fermer le volet').tap();
    await expect(sticky(page)).toBeEnabled();
    await expect(zoom(page)).toBeVisible();
    const hand = button(tools(page), 'Déplacer la vue (H)');
    await hand.tap();
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
  });

  test('clearing filters by touch keeps the replacement draft and returns to page one', async ({ page }, testInfo) => {
    await registerByApi(page, 'Malo Recherche');
    const tag = 'atelier-de-livraison-sans-espace';
    const notes = Array.from({ length: 49 }, (_, index) => ({
      id: randomUUID(), type: 'sticky', text: `Livraison ${index + 1}`, tags: [tag], fill: '#fff1a5',
      x: (index % 7) * 160, y: Math.floor(index / 7) * 120, w: 140, h: 110,
    }));
    const shape = { id: randomUUID(), type: 'rect', text: 'Livraison complémentaire', x: -180, y: 0, w: 140, h: 110 };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Recherche paginée', objects: [shape, ...notes] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const before = await (await page.request.get(path)).json();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(page, 'touch');
    const panel = plan(page);
    const search = boardSearch(page);
    await search.fill('Livraison');
    const replace = button(panel, 'Remplacer du texte');
    await replace.tap();
    const replacement = panel.getByRole('textbox', { name: 'Remplacer par' });
    await replacement.fill('Livraison finale');
    const filters = button(panel, 'Filtres');
    await filters.tap();
    const type = panel.getByRole('combobox', { name: 'Type d’objet' });
    const color = panel.getByRole('combobox', { name: 'Couleur du post-it' });
    const editor = panel.getByRole('combobox', { name: 'Dernier éditeur' });
    const wholeWord = panel.getByRole('checkbox', { name: 'Mot entier' });
    const tagFilter = panel.getByRole('textbox', { name: 'Étiquette exacte' });
    await type.selectOption('sticky');
    await panel.getByRole('combobox', { name: 'Étiquette', exact: true }).selectOption('manual');
    await tagFilter.fill(tag);
    await color.selectOption('#fff1a5');
    await editor.selectOption({ label: 'Attribution indisponible · 49' });
    await wholeWord.check();
    await filters.tap();
    const paging = panel.getByRole('navigation', { name: 'Pages des objets' });
    await button(paging, 'Page suivante').tap();
    await expect(paging).toContainText('Page 2 / 2');

    const activeFilters = panel.getByRole('list', { name: 'Filtres actifs' });
    await expect(activeFilters.getByRole('listitem')).toHaveText([
      'Note', `Étiquette «${tag}»`, 'Couleur Jaune', 'Dernier éditeur · Attribution indisponible', 'Mot entier',
    ]);
    const clear = button(panel, 'Effacer les filtres');
    const bounds = await clear.boundingBox();
    expect(bounds.height).toBeGreaterThanOrEqual(40);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    if (testInfo.project.name === 'chromium') await panel.screenshot({ path: testInfo.outputPath('filtres-actifs-etroit.png') });
    await clear.tap();
    await expect(activeFilters).toHaveCount(0);
    await expect(search).toHaveValue('Livraison');
    await expect(search).toBeFocused();
    await expect(replace).toHaveAttribute('aria-pressed', 'true');
    await expect(replacement).toHaveValue('Livraison finale');
    await expect(paging).toContainText('Page 1 / 2');
    await expect(panel.locator('.outline-list')).toContainText(shape.text);
    await filters.tap();
    await expect(type).toHaveValue('all');
    await expect(tagFilter).toHaveCount(0);
    await expect(panel.getByRole('combobox', { name: 'Étiquette', exact: true })).toHaveValue('');
    await expect(panel.getByRole('combobox', { name: 'Couleur de remplissage', exact: true })).toHaveValue('');
    await expect(editor).toHaveValue('');
    await expect(wholeWord).not.toBeChecked();
    const after = await (await page.request.get(path)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  });
});

test('Plan search actions stay distinct on one row and announce their state on desktop and phone', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openBoard(page);
  for (const width of [1280, 350]) {
    await page.setViewportSize({ width, height: 720 });
    await page.getByTestId('board-canvas').press('Control+f');
    await expect(boardSearch(page)).toBeFocused();
    const filters = button(plan(page), 'Filtres');
    const replace = button(plan(page), 'Remplacer du texte');
    const audit = button(plan(page), 'Vérifier l’accessibilité');
    await expect(audit).toBeVisible();
    if (testInfo.project.name === 'chromium') await plan(page).screenshot({ path: testInfo.outputPath('plan-' + width + '.png') });
    const boxes = await Promise.all([filters, replace, audit].map(item => item.boundingBox()));
    for (const [index, box] of boxes.entries()) {
      expect(box.height).toBeGreaterThanOrEqual(width === 350 ? 40 : 32);
      expect(Math.abs(box.y - boxes[0].y)).toBeLessThan(2);
      if (index) expect(box.x - boxes[index - 1].x - boxes[index - 1].width).toBeGreaterThanOrEqual(4);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await filters.press('Enter');
    await expect(filters).toHaveAttribute('aria-pressed', 'true');
    await expect(plan(page).getByRole('group', { name: 'Filtres de recherche' })).toBeVisible();
    await filters.press('Enter');
    await replace.press('Enter');
    await expect(replace).toHaveAttribute('aria-pressed', 'true');
    await replace.press('Enter');
    await audit.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Accessibilité du tableau' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(audit).toBeFocused();
    await button(plan(page), 'Fermer le volet').click();
  }
});

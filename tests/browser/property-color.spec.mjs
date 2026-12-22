import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const swatches = page => properties(page).getByRole('group', { name: 'Couleur', exact: true });
const color = page => button(properties(page), 'Couleur');

async function importBoard(page, objects) {
  await registerByApi(page, 'Camille Couleur');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Remplissage courant', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function selectFromSearch(page, object) {
  await page.getByTestId('board-canvas').press('Control+f');
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await search.fill(object.text);
  const result = page.getByRole('complementary', { name: 'Rechercher', exact: true })
    .getByRole('button', { name: new RegExp(`^${object.text}`) });
  await result.click();
  await showObjectProperties(page);
  await expect(properties(page).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
}

test('Properties shows the default yellow, returns keyboard focus and undoes one color change', async ({ browser, page, baseURL }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'Préparer la livraison', x: -90, y: -70, w: 180, h: 140 };
  const locked = { ...note, id: randomUUID(), x: 180, text: 'Note verrouillée', locked: true, fill: '#f5c8d3' };
  const boardId = await importBoard(page, [note, locked]);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const readerEmail = await registerByApi(reader, 'Camille Lecture');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    await openBoard(reader, boardId);
    await selectFromSearch(reader, note);
    await expect(color(reader)).toHaveAccessibleDescription('Couleur actuelle jaune.');
    await expect(color(reader)).toBeDisabled();
    await expect(swatches(reader)).toHaveCount(0);

    await openBoard(page, boardId);
    await selectFromSearch(page, note);
    const trigger = color(page);
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle jaune.');
    await expect(button(page, 'Couleur du post-it')).toHaveAccessibleDescription('Couleur actuelle jaune.');
    await expect(trigger.locator('.sticky-color-chip')).toHaveCSS('background-color', 'rgb(255, 241, 165)');
    await expect(swatches(page)).toHaveCount(0);
    const snapshot = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json());
    const before = await snapshot();

    await trigger.press('Enter');
    const yellow = button(swatches(page), 'Appliquer la couleur Jaune');
    const mint = button(swatches(page), 'Appliquer la couleur Menthe');
    await expect(yellow).toBeFocused();
    await expect(yellow).toHaveAttribute('aria-pressed', 'true');
    await expect(mint).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(swatches(page)).toHaveCount(0);
    expect((await snapshot()).revision).toBe(before.revision);

    await trigger.press('Enter');
    await mint.press('Enter');
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle menthe.');
    await expect(swatches(page)).toHaveCount(0);
    await expect.poll(async () => (await snapshot()).objects.find(object => object.id === note.id)?.fill).toBe('#bde9e1');
    expect((await snapshot()).revision).toBe(before.revision + 1);
    await expect(color(reader)).toHaveAccessibleDescription('Couleur actuelle menthe.');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle jaune.');
    await expect.poll(async () => (await snapshot()).objects).toEqual(before.objects.map(object => object.id === note.id
      ? { ...object, color: '#fff1a5', fill: '#fff1a5' } : object));

    await selectFromSearch(page, locked);
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle rose.');
    await expect(trigger).toBeDisabled();
    await expect(swatches(page)).toHaveCount(0);
    expect((await snapshot()).revision).toBe(before.revision + 2);
  } finally { await readerContext.close(); }
});

test('changing and undoing a shape fill preserves its implicit or inherited outline', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const { fill, stroke } = CanvasRenderingContext2D.prototype;
    const fills = new WeakMap();
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.dataset.testid === 'board-canvas') fills.set(this, this.fillStyle);
      return Reflect.apply(fill, this, args);
    };
    CanvasRenderingContext2D.prototype.stroke = function (...args) {
      if (this.canvas.dataset.testid === 'board-canvas' && (this.lineWidth === 6 || this.lineWidth === 7)) {
        this.canvas.setAttribute(`data-fixture-shape-${this.lineWidth}`, `${fills.get(this)} ${this.strokeStyle}`);
      }
      return Reflect.apply(stroke, this, args);
    };
  });
  const rectangle = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Zone horaire', x: -120, y: -70, w: 160, h: 110, strokeWidth: 6 };
  const ellipse = { ...rectangle, id: randomUUID(), type: 'ellipse', shape: 'ellipse', text: 'Décision', x: 180, strokeWidth: 7, color: '#157a6e' };
  const boardId = await importBoard(page, [rectangle, ellipse]);
  await openBoard(page, boardId);
  const canvas = page.getByTestId('board-canvas');
  const readShape = async id => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects.find(object => object.id === id);
  for (const [object, outline] of [[rectangle, '#8065e9'], [ellipse, '#157a6e']]) {
    await selectFromSearch(page, object);
    const paint = `data-fixture-shape-${object.strokeWidth}`;
    await expect(canvas).toHaveAttribute(paint, `#ffffff ${outline}`);
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle blanc.');
    const before = await readShape(object.id);
    await color(page).press('Enter');
    await button(swatches(page), 'Appliquer la couleur Rose').press('Enter');
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle rose.');
    await expect(canvas).toHaveAttribute(paint, /^#f5c8d3 /);
    const painted = await canvas.getAttribute(paint);
    await expect.poll(async () => (await readShape(object.id)).fill).toBe('#f5c8d3');
    const changed = await readShape(object.id);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle blanc.');
    await expect(canvas).toHaveAttribute(paint, `#ffffff ${outline}`);
    await expect.poll(() => readShape(object.id)).toEqual({ ...before, fill: '#fff' });
    expect(changed).toEqual({ ...before, fill: '#f5c8d3' });
    expect(painted).toBe(`#f5c8d3 ${outline}`);
  }
});

test('the shape toolbar shows the true fill and keeps the outline through custom color and undo', async ({ page }) => {
  const shape = { id: randomUUID(), type: 'ellipse', shape: 'ellipse', text: 'Décision couleur',
    x: -90, y: -70, w: 180, h: 140, color: '#157a6e', strokeWidth: 7 };
  const boardId = await importBoard(page, [shape]);
  await openBoard(page, boardId);
  await selectFromSearch(page, shape);
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const trigger = button(toolbar, 'Couleur de remplissage');
  const palette = toolbar.getByRole('group', { name: 'Couleur de remplissage', exact: true });
  const readShape = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects.find(object => object.id === shape.id);
  const before = await readShape();
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle blanc.');
  await expect(trigger.locator('.color-chip')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await trigger.press('Enter');
  await expect(button(palette, 'Appliquer la couleur Blanc')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(palette).toHaveCount(0);
  await trigger.click();
  await button(palette, 'Couleur personnalisée').click();
  const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  await expect(hex).toHaveValue('#ffffff');
  await hex.fill('#345');
  await hex.press('Enter');
  await expect(trigger).toBeFocused();
  await expect.poll(readShape).toEqual({ ...before, fill: '#334455' });
  await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle #334455.');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(readShape).toEqual({ ...before, fill: '#fff' });
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle blanc.');
  await trigger.click();
  await button(palette, 'Appliquer la couleur Rose').click();
  await expect.poll(readShape).toEqual({ ...before, fill: '#f5c8d3' });
  await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle rose.');
});

test('shapes put color and text first, retain the appearance control on conversion and reveal advanced properties on demand', async ({ page }) => {
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Étape à préparer',
    x: -90, y: -70, w: 180, h: 140, fill: '#bde9e1' };
  const boardId = await importBoard(page, [shape]);
  await openBoard(page, boardId);
  await selectFromSearch(page, shape);
  const panel = properties(page);
  const text = panel.getByRole('textbox', { name: 'Texte', exact: true });
  const colorBox = await color(page).boundingBox();
  const textBox = await text.boundingBox();
  expect(colorBox.y).toBeLessThan(textBox.y);
  const appearance = panel.locator('summary').filter({ hasText: 'Apparence et format du texte' });
  const connection = panel.locator('summary').filter({ hasText: /^Formes connectées$/u });
  const arrangement = panel.locator('summary').filter({ hasText: /^Disposition$/u });
  const actions = panel.locator('summary').filter({ hasText: /^Liens et actions$/u });
  for (const summary of [appearance, connection, arrangement, actions]) {
    await expect(summary).toBeVisible();
    await expect(summary.locator('..')).not.toHaveAttribute('open', '');
  }
  await expect(panel.getByLabel('Contour', { exact: true })).not.toBeVisible();
  await expect(button(panel, 'À droite')).toHaveCount(0);
  await expect(button(panel, 'Premier plan')).toHaveCount(0);
  await expect(button(panel, 'Dupliquer')).toHaveCount(0);
  await expect(panel.getByRole('spinbutton', { name: 'Largeur', exact: true })).toBeVisible();
  await appearance.press('Enter');
  await expect(panel.getByLabel('Contour', { exact: true })).toBeVisible();
  const kind = panel.getByRole('combobox', { name: 'Forme', exact: true });
  await kind.focus();
  for (const shapeKind of ['diamond', 'rectangle']) {
    await kind.selectOption(shapeKind);
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0].shape).toBe(shapeKind);
    await expect(kind).toBeFocused();
    await expect(appearance.locator('..')).toHaveAttribute('open', '');
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle menthe.');
  }
  await panel.getByLabel('Contour', { exact: true }).fill('#335577');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0])
    .toMatchObject({ fill: '#bde9e1', stroke: '#335577' });
  await appearance.press('Enter');
  await expect(panel.getByLabel('Contour', { exact: true })).not.toBeVisible();
  await connection.click();
  await expect(button(panel, 'À droite')).toBeVisible();
  await connection.click();
  await arrangement.click();
  await expect(button(panel, 'Premier plan')).toBeVisible();
  await arrangement.click();
  await actions.click();
  await expect(button(panel, 'Dupliquer')).toBeVisible();
});

test('compact shape properties keep the lock reachable for an editor and the link readable for a viewer', async ({ browser, page, baseURL }) => {
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Consigne partagée',
    x: -90, y: -70, w: 180, h: 140, fill: '#bde9e1', linkUrl: 'https://example.test/consigne' };
  const boardId = await importBoard(page, [shape]);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Camille Lecture forme');
    await grantByApi(page, boardId, email, 'viewer');
    await openBoard(page, boardId);
    await selectFromSearch(page, shape);
    const panel = properties(page);
    const lock = panel.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    const snapshot = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
    await expect(lock).toBeVisible();
    await lock.click();
    await expect.poll(snapshot).toMatchObject([{ id: shape.id, locked: true }]);
    await expect(lock).toBeChecked();
    await expect(color(page)).toBeDisabled();
    await expect(panel.getByRole('textbox', { name: 'Texte', exact: true })).not.toBeEditable();
    await lock.click();
    await expect.poll(snapshot).toMatchObject([{ id: shape.id, locked: false }]);
    await expect(lock).not.toBeChecked();
    await expect(color(page)).toBeEnabled();
    await expect(panel.getByRole('textbox', { name: 'Texte', exact: true })).toBeEditable();
    await openBoard(reader, boardId);
    await selectFromSearch(reader, shape);
    const readPanel = properties(reader);
    await expect(color(reader)).toBeDisabled();
    await expect(readPanel.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toHaveCount(0);
    await readPanel.locator('summary').filter({ hasText: /^Liens et actions$/u }).press('Enter');
    await expect(readPanel.getByRole('link', { name: /^Ouvrir le lien associé/u })).toHaveAttribute('href', shape.linkUrl);
    await expect(button(readPanel, 'Dupliquer')).toHaveCount(0);
    expect(await snapshot()).toHaveLength(1);
  } finally { await readerContext.close(); }
});

test('expanded member colors are named consistently, keep the desktop row compact and undo independently', async ({ page }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'Nuancier témoin', x: -90, y: -70, w: 180, h: 140 };
  const boardId = await importBoard(page, [note]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const personal = await page.request.put('/api/account/color-palette', {
    headers: { 'X-MonApp-Account': user.id }, data: { colors: ['#112233'], revision: 0 },
  });
  expect(personal.ok()).toBe(true);
  await openBoard(page, boardId);
  await selectFromSearch(page, note);
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const trigger = button(toolbar, 'Couleur du post-it');
  const custom = button(toolbar, 'Couleur personnalisée');
  const yellow = button(toolbar, 'Appliquer la couleur Jaune');
  const readNote = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0];
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle jaune.');
  const closedWidth = (await toolbar.boundingBox()).width;
  await trigger.press('Enter');
  await expect(toolbar.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(48);
  // Les 48 teintes sont visibles d’emblée : aucun second volet à ouvrir.
  await expect(button(toolbar, 'Plus de couleurs')).toHaveCount(0);
  const personalGroup = toolbar.getByRole('group', { name: 'Mes couleurs', exact: true });
  await expect(personalGroup).toBeVisible();
  expect((await personalGroup.boundingBox()).width).toBeLessThanOrEqual(331);
  await expect(custom).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('palette-compacte.png') });
  await expect(yellow).toHaveAttribute('aria-pressed', 'true');
  await expect(yellow).toBeFocused();
  await yellow.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(yellow).toHaveCount(0);
  await trigger.press('Enter');
  await button(toolbar, 'Appliquer la couleur Glacier').press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle glacier.');
  await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle glacier.');
  await expect.poll(async () => (await readNote()).fill).toBe('#b7e5f4');
  expect(Math.abs((await toolbar.boundingBox()).width - closedWidth)).toBeLessThan(8);
  await page.getByTestId('board-canvas').press('Control+f');
  const plan = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  await button(plan, 'Filtres').click();
  await expect(plan.getByRole('combobox', { name: 'Couleur de remplissage', exact: true }).locator('option[value="#b7e5f4"]')).toHaveText('Glacier · 1');
  await selectFromSearch(page, note);
  await color(page).press('Enter');
  const propertyPalette = swatches(page);
  await expect(button(propertyPalette, 'Appliquer la couleur Glacier')).toBeFocused();
  await button(propertyPalette, 'Appliquer la couleur Jaune').click();
  await expect.poll(async () => (await readNote()).fill).toBe('#fff1a5');
  await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle jaune.');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await readNote()).fill).toBe('#b7e5f4');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle jaune.');
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the additional member swatches stay bounded and can be chosen by touch', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Rectangle tactile étendu',
      x: -90, y: -70, w: 180, h: 140, fill: '#fff', stroke: '#186957' };
    const boardId = await importBoard(page, [shape]);
    expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await openBoard(page, boardId);
    const closePanel = button(page, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const trigger = button(toolbar, 'Couleur de remplissage');
    await trigger.tap();
    const palette = toolbar.getByRole('group', { name: 'Palette', exact: true });
    const boundsExtra = await palette.boundingBox();
    expect(boundsExtra.x).toBeGreaterThanOrEqual(0);
    expect(boundsExtra.x + boundsExtra.width).toBeLessThanOrEqual(390);
    expect(boundsExtra.y).toBeGreaterThanOrEqual(0);
    expect(boundsExtra.y + boundsExtra.height).toBeLessThanOrEqual(844);
    for (const swatch of await palette.getByRole('button').all()) expect((await swatch.boundingBox()).height).toBeGreaterThanOrEqual(40);
    const mist = button(palette, 'Appliquer la couleur Brume');
    await mist.tap();
    // Ouvert au doigt, le panneau laisse le clavier au tableau.
    await expect(canvas).toBeFocused();
    await expect(palette).toHaveCount(0);
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0])
      .toMatchObject({ fill: '#eef1f4', stroke: '#186957' });
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1024, height: 768 }]) {
    test(`les pastilles de Propriétés restent rondes au doigt en ${viewport.width} × ${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const note = { id: randomUUID(), type: 'sticky', text: 'Note au doigt', x: -60, y: -60, w: 120, h: 120 };
      const boardId = await importBoard(page, [note]);
      await page.goto(`/?board=${boardId}#object=${note.id}`);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      await showObjectProperties(page);
      await color(page).tap();
      const palette = properties(page).getByRole('group', { name: 'Palette', exact: true });
      const shapes = await palette.locator('.color-swatch').evaluateAll(items => items.map(item => {
        const { width, height } = item.getBoundingClientRect();
        return { width, height };
      }));
      console.log(viewport.width, JSON.stringify(shapes[0]), shapes.length);
      expect(shapes.length).toBeGreaterThan(8);
      for (const { width, height } of shapes) {
        expect(height).toBeGreaterThanOrEqual(40);
        expect(width / height).toBeGreaterThan(0.9);
      }
    });
  }

  test('the shape toolbar palette stays within the touch canvas', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Rectangle tactile',
      x: -90, y: -70, w: 180, h: 140, fill: '#9cf', stroke: '#186957' };
    const boardId = await importBoard(page, [shape]);
    const view = await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
    expect(view.ok()).toBe(true);
    await openBoard(page, boardId);
    const closePanel = button(page, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const trigger = button(toolbar, 'Couleur de remplissage');
    await expect(trigger).toBeVisible();
    await trigger.tap();
    const palette = toolbar.getByRole('group', { name: 'Couleur de remplissage', exact: true });
    const swatch = button(palette, 'Appliquer la couleur Menthe');
    const swatchBounds = await swatch.boundingBox();
    expect(swatchBounds.height).toBeGreaterThanOrEqual(40);
    expect(swatchBounds.x).toBeGreaterThanOrEqual(0);
    expect(swatchBounds.x + swatchBounds.width).toBeLessThanOrEqual(390);
    await button(palette, 'Couleur personnalisée').tap();
    const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toHaveValue('#99ccff');
    await hex.fill('#112233');
    const apply = button(palette, 'Ajouter');
    const applyBounds = await apply.boundingBox();
    expect(applyBounds.x).toBeGreaterThanOrEqual(0);
    expect(applyBounds.x + applyBounds.width).toBeLessThanOrEqual(390);
    await apply.tap();
    await expect(trigger).toBeFocused();
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects[0])
      .toMatchObject({ id: shape.id, fill: '#112233', stroke: '#186957' });
  });

  test('a narrow Properties palette changes the rectangle and ellipse and leaves custom fill available', async ({ page }) => {
    const rectangle = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Zone horaire', x: -120, y: -70, w: 160, h: 110, fill: '#cbdcfa' };
    const ellipse = { ...rectangle, id: randomUUID(), type: 'ellipse', shape: 'ellipse', text: 'Décision', x: 180, fill: '#e1ecb3' };
    const boardId = await importBoard(page, [rectangle, ellipse]);
    await openBoard(page, boardId);
    for (const [object, label] of [[rectangle, 'Bleu'], [ellipse, 'Citron']]) {
      await selectFromSearch(page, object);
      const trigger = color(page);
      await expect(trigger).toContainText(label);
      await expect(swatches(page)).toHaveCount(0);
      await trigger.tap();
      const current = button(swatches(page), `Appliquer la couleur ${label}`);
      await expect(current).toBeFocused();
      await expect(current).toHaveAttribute('aria-pressed', 'true');
      const rose = button(swatches(page), 'Appliquer la couleur Rose');
      const bounds = await rose.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(40);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      const grid = await swatches(page).getByRole('group', { name: 'Palette', exact: true }).evaluate(element => {
        const body = element.closest('.panel-body');
        return { right: element.getBoundingClientRect().right, limit: body.getBoundingClientRect().right, scroll: body.scrollWidth - body.clientWidth };
      });
      expect(grid.right).toBeLessThanOrEqual(grid.limit);
      expect(grid.scroll).toBeLessThanOrEqual(0);
      await rose.tap();
      await expect(trigger).toBeFocused();
      await expect(swatches(page)).toHaveCount(0);
      await expect(trigger).toHaveAccessibleDescription('Couleur actuelle rose.');
      await expect(properties(page).getByLabel('Remplissage', { exact: true })).toHaveValue('#f5c8d3');
    }
    await properties(page).getByText('Apparence et format du texte', { exact: true }).click();
    await properties(page).getByLabel('Remplissage', { exact: true }).fill('#335577');
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle #335577.');
    await color(page).tap();
    await button(swatches(page), 'Couleur personnalisée').tap();
    const hex = swatches(page).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toHaveValue('#335577');
    // Le curseur de teinte garde la saturation et la luminosité.
    await swatches(page).getByRole('slider', { name: 'Teinte', exact: true }).fill('120');
    await expect(hex).toHaveValue('#337733');
    await button(swatches(page), 'Ajouter').tap();
    await expect(color(page)).toBeFocused();
    await expect(properties(page).getByLabel('Remplissage', { exact: true })).toHaveValue('#337733');
  });
});

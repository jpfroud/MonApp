import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const noteHeight = 160;

async function openBoard(page, notePosition) {
  await registerByApi(page, 'Camille Cadrage');
  const note = { id: randomUUID(), type: 'sticky', text: 'Atelier mobile', w: 188, h: noteHeight, ...notePosition };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Barre du post-it', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const boardPath = `/api/boards/${board.id}`;
  const view = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(`${boardPath}/start-view`, { data: view })).status()).toBe(200);
  let startViewPublished = false;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${boardPath}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view: camera } = JSON.parse(String(payload));
      if (type === 'view' && camera.x === view.x && camera.y === view.y && camera.zoom === view.zoom) startViewPublished = true;
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => startViewPublished).toBe(true);
  await expect(button(page, 'Fermer le volet')).toHaveCount(0);
  const canvas = page.getByTestId('board-canvas');
  const surface = await canvas.boundingBox();
  const position = { x: surface.width / 2 + note.x + note.w / 2, y: surface.height / 2 + note.y + note.h / 2 };
  return { canvas, position };
}

const floatingBars = ['.board-header', '.board-bottom', '.board-toolbar'];

/** L’élément tient entièrement à l’écran, sans toucher aucune des barres flottantes du tableau. */
async function expectUnobstructed(page, element) {
  await expect(element).toBeInViewport({ ratio: 1 });
  for (const selector of floatingBars) {
    const floating = page.locator(selector);
    await expect(floating).toBeVisible();
    await expect.poll(async () => {
      const [box, bounds] = await Promise.all([element.boundingBox(), floating.boundingBox()]);
      if (!box || !bounds) return false;
      return box.y >= bounds.y + bounds.height || box.y + box.height <= bounds.y
        || box.x >= bounds.x + bounds.width || box.x + box.width <= bounds.x;
    }, { message: selector }).toBe(true);
  }
}

/** Le panneau s’ouvre contre la barre, du côté attendu ; elle garde exactement sa place. */
async function expectAnchored(toolbar, panel, before, side = 'dessous') {
  await expect.poll(async () => {
    const [bar, box] = await Promise.all([toolbar.boundingBox(), panel.boundingBox()]);
    if (!bar || !box) return false;
    const space = side === 'dessous' ? box.y - bar.y - bar.height : bar.y - box.y - box.height;
    return space >= 0 && space <= 12;
  }).toBe(true);
  expect(await toolbar.boundingBox()).toEqual(before);
}

test.describe('portrait tactile à 390 × 844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('les barres flottantes laissent les commandes d’apparence accessibles au toucher', async ({ page }) => {
    const { canvas, position } = await openBoard(page, { x: -94, y: -166 });
    await canvas.tap({ position });
    const toolbar = page.locator('.canevif-canvas__selection-toolbar');
    await button(toolbar, 'Changer de type').tap();
    const types = toolbar.getByRole('menu', { name: 'Changer de type', exact: true });
    await expect(types).toBeVisible();
    await expectUnobstructed(page, toolbar);
    await expectUnobstructed(page, types);
    const border = button(toolbar, 'Bordure du post-it');
    await border.tap();
    await expect(border).toHaveAttribute('aria-pressed', 'true');
    await openBoardSearch(page, 'touch');
    await expect(button(page, 'Fermer le volet')).toBeVisible();
  });

  test('le menu de taille laisse la barre hors de la note et rend sa place en se fermant', async ({ page }) => {
    const { canvas, position } = await openBoard(page, { x: -94, y: -132 });
    const surface = await canvas.boundingBox();
    const noteTop = surface.y + position.y - noteHeight / 2;
    const noteBottom = noteTop + noteHeight;
    await canvas.tap({ position });
    const toolbar = page.locator('.canevif-canvas__selection-toolbar');
    const resize = button(toolbar, 'Redimensionner');
    await expect(toolbar).toBeVisible();
    await resize.scrollIntoViewIfNeeded();
    const collapsed = await toolbar.boundingBox();
    expect(collapsed.y + collapsed.height < noteTop || collapsed.y > noteBottom).toBe(true);

    await resize.press('Enter');
    const sizes = toolbar.getByRole('menu', { name: 'Redimensionner', exact: true });
    const originalSize = sizes.getByRole('menuitemradio', { name: 'Taille par défaut', exact: true });
    await expect(originalSize).toBeInViewport({ ratio: 1 });
    await expectUnobstructed(page, toolbar);
    await expectUnobstructed(page, sizes);
    await expectAnchored(toolbar, sizes, collapsed);

    await originalSize.press('Escape');
    await expect(sizes).toHaveCount(0);
    await expect(resize).toBeFocused();
    expect(await toolbar.boundingBox()).toEqual(collapsed);
  });
});

test.describe('format du texte en portrait tactile', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

  for (const [width, height] of [[360, 800], [390, 844]]) {
    test(`le format du texte garde la barre hors du texte du post-it à ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const note = { x: -108, y: -52, w: 216, h: 128, text: 'Atelier de mardi\nValider les décisions', fontSize: 17 };
      const { canvas, position } = await openBoard(page, note);
      const surface = await canvas.boundingBox();
      const textTop = surface.y + position.y - 24;
      const textBottom = textTop + 48;
      await canvas.tap({ position });
      const toolbar = page.locator('.canevif-canvas__selection-toolbar');
      const fontSize = toolbar.getByRole('group', { name: 'Taille du texte', exact: true });
      const move = button(toolbar, 'Déplacer le post-it');
      await expect.poll(async () => {
        const [size, handle] = await Promise.all([fontSize.boundingBox(), move.boundingBox()]);
        return size && handle && size.y < handle.y + handle.height && handle.y < size.y + size.height;
      }).toBe(true);

      const format = button(toolbar, 'Format du texte');
      await format.scrollIntoViewIfNeeded();
      const collapsed = await toolbar.boundingBox();
      await format.press('Enter');
      const panel = toolbar.getByRole('group', { name: 'Format du texte', exact: true });
      const font = button(panel, 'Sans sérif');
      await expect(font).toBeFocused();
      await expect(font).toHaveAttribute('aria-pressed', 'true');
      for (const name of ['Italique', 'Barrer', 'Liste à puces', 'Appliquer la couleur Bleu', 'Plus de couleurs']) await expect(button(panel, name)).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath('format.png') });
      await expectUnobstructed(page, toolbar);
      await expectUnobstructed(page, panel);
      await expectAnchored(toolbar, panel, collapsed, 'dessus');
      // Ni la barre ni le panneau ne cachent le texte de la note.
      for (const part of [toolbar, panel]) {
        const box = await part.boundingBox();
        expect(box.y + box.height <= textTop || box.y >= textBottom).toBe(true);
      }
      // Toutes les couleurs, et la couleur libre, restent dans le panneau : il ne défile pas de côté.
      await button(panel, 'Plus de couleurs').tap();
      const inks = panel.getByRole('group', { name: 'Toutes les couleurs du texte', exact: true });
      const free = button(inks, 'Couleur personnalisée');
      await expect(free).toBeVisible();
      expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
      const room = await panel.boundingBox();
      const corner = await free.boundingBox();
      expect(corner.x + corner.width).toBeLessThanOrEqual(room.x + room.width);
      const swatch = await button(inks, 'Appliquer la couleur Blanc').boundingBox();
      expect(Math.min(swatch.width, swatch.height)).toBeGreaterThanOrEqual(38);
      await free.tap();
      expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
      await expect(inks.getByText('Couleur personnalisée', { exact: true })).toBeVisible();
      await button(inks, 'Annuler').tap();
      await expect(free).toBeFocused();
      await font.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(format).toBeFocused();
    });
  }
});

test('en paysage compact, les commandes de taille restent accessibles et rendent le focus à leur bouton', async ({ page }) => {
  await page.setViewportSize({ width: 810, height: 390 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { canvas, position } = await openBoard(page, { x: 162, y: -42 });
  await canvas.click({ position });
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  const resize = button(toolbar, 'Redimensionner');
  await resize.press('Enter');
  const sizes = toolbar.getByRole('menu', { name: 'Redimensionner', exact: true });
  await expectUnobstructed(page, toolbar);
  await expectUnobstructed(page, sizes);
  const originalSize = sizes.getByRole('menuitemradio', { name: 'Taille par défaut', exact: true });
  await originalSize.focus();
  await expect(originalSize).toBeInViewport({ ratio: 1 });
  await originalSize.press('Escape');
  await expect(resize).toBeFocused();
  await expect(sizes).toHaveCount(0);
});

test('sur grand écran, la barre située à gauche conserve sa place près du post-it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { canvas, position } = await openBoard(page, { x: -460, y: -235 });
  const surface = await canvas.boundingBox();
  const noteTop = surface.y + position.y - noteHeight / 2;
  await canvas.click({ position });
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  await expect(toolbar).toBeVisible();
  const collapsed = await toolbar.boundingBox();
  await button(toolbar, 'Changer de type').press('Enter');
  const types = toolbar.getByRole('menu', { name: 'Changer de type', exact: true });
  await expect(types).toBeVisible();
  await expectUnobstructed(page, toolbar);
  await expectUnobstructed(page, types);
  await expectAnchored(toolbar, types, collapsed);
  const noteLeft = surface.x + position.x - 94;
  expect(collapsed.x).toBeLessThan(noteLeft);
  expect(collapsed.x + collapsed.width).toBeGreaterThan(noteLeft + 188);
  expect(noteTop - collapsed.y - collapsed.height).toBeGreaterThan(0);
  expect(noteTop - collapsed.y - collapsed.height).toBeLessThan(40);
});

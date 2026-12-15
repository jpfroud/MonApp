import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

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
  const result = page.getByRole('complementary', { name: 'Plan du tableau', exact: true })
    .getByRole('button', { name: new RegExp(`^${object.text}`) });
  await result.click();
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
    await expect(trigger.locator('.sticky-color-chip')).toHaveCSS('background-color', 'rgb(255, 241, 165)');
    await expect(swatches(page)).toHaveCount(0);
    const snapshot = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json());
    const before = await snapshot();

    await trigger.press('Enter');
    const mint = button(swatches(page), 'Appliquer la couleur Menthe');
    await expect(mint).toBeFocused();
    await expect(mint).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(swatches(page)).toHaveCount(0);
    expect((await snapshot()).revision).toBe(before.revision);

    await trigger.press('Enter');
    await page.keyboard.press('Enter');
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
  const rectangle = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Cadre horaire', x: -120, y: -70, w: 160, h: 110, strokeWidth: 6 };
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

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a narrow Properties palette changes the rectangle and ellipse and leaves custom fill available', async ({ page }) => {
    const rectangle = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Cadre horaire', x: -120, y: -70, w: 160, h: 110, fill: '#cbdcfa' };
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
      await rose.tap();
      await expect(trigger).toBeFocused();
      await expect(swatches(page)).toHaveCount(0);
      await expect(trigger).toHaveAccessibleDescription('Couleur actuelle rose.');
      await expect(properties(page).getByLabel('Remplissage', { exact: true })).toHaveValue('#f5c8d3');
    }
    await properties(page).getByLabel('Remplissage', { exact: true }).fill('#335577');
    await expect(color(page)).toHaveAccessibleDescription('Couleur actuelle #335577.');
    await color(page).tap();
    await button(swatches(page), 'Couleur personnalisée').tap();
    const hex = swatches(page).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toHaveValue('#335577');
    await swatches(page).getByLabel('Sélecteur de couleur', { exact: true }).fill('#224466');
    await expect(hex).toHaveValue('#224466');
    await button(swatches(page), 'Appliquer').tap();
    await expect(color(page)).toBeFocused();
    await expect(properties(page).getByLabel('Remplissage', { exact: true })).toHaveValue('#224466');
  });
});

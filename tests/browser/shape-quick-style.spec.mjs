import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const styleName = 'Contour et opacité de la forme';
const styleButton = page => button(toolbar(page), styleName);
const stylePanel = page => toolbar(page).getByRole('group', { name: styleName, exact: true });

async function fixture(page, objects) {
  await registerByApi(page, 'Formes et contours');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Formes à personnaliser', objects } });
  expect(response.status()).toBe(201);
  const id = (await response.json()).board.id;
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  return id;
}

async function openBoard(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function select(page, object) {
  await page.getByTestId('board-canvas').press('Control+f');
  await page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(object.text);
  await page.getByRole('complementary', { name: 'Rechercher', exact: true })
    .getByRole('button', { name: new RegExp(`^${object.text}`) }).click();
  await showObjectProperties(page);
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByRole('textbox', { name: 'Texte' })).toHaveValue(object.text);
}

async function scene(page, id) {
  return (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
}

test('a shape exposes contour and opacity beside fill; each edit is independently undoable', async ({ page, browser, baseURL }) => {
  await page.addInitScript(() => {
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function (...args) {
      if (this.canvas.dataset.testid === 'board-canvas' && this.fillStyle === '#bde9e1'
        && ['#157a6e', '#334455'].includes(this.strokeStyle)) {
        this.canvas.setAttribute('data-quick-shape-style', `${this.strokeStyle}:${Math.round(this.lineWidth * 10) / 10}:${Math.round(this.globalAlpha * 100) / 100}`);
      }
      return Reflect.apply(stroke, this, args);
    };
  });
  const shape = { id: randomUUID(), type: 'rect', text: 'Étape de départ', x: -90, y: -70, w: 180, h: 140,
    color: '#157a6e', fill: '#bde9e1', strokeWidth: 1.8, opacity: 1 };
  const locked = { ...shape, id: randomUUID(), x: 170, text: 'Étape verrouillée', fill: '#cbdcfa', locked: true };
  const id = await fixture(page, [shape, locked]);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Lectrice des formes');
    await grantByApi(page, id, email, 'viewer');
    await openBoard(page, id);
    await select(page, shape);
    const before = await scene(page, id);
    const trigger = styleButton(page);
    const fill = button(toolbar(page), 'Couleur de remplissage');
    await expect(trigger).toBeVisible();
    const fillBox = await fill.boundingBox(), styleBox = await trigger.boundingBox();
    expect(styleBox.x).toBeGreaterThan(fillBox.x);
    await fill.press('Enter');
    await expect(fill).toHaveAttribute('aria-expanded', 'true');
    await trigger.press('Enter');
    await expect(fill).toHaveAttribute('aria-expanded', 'false');
    const panel = stylePanel(page);
    const outline = panel.getByLabel('Couleur du contour', { exact: true });
    const width = panel.getByRole('spinbutton', { name: 'Épaisseur du contour', exact: true });
    const opacity = panel.getByRole('spinbutton', { name: 'Opacité (%)', exact: true });
    await expect(outline).toBeFocused();
    await expect(outline).toHaveValue('#157a6e');
    await expect(width).toHaveValue('1.8');
    await expect(opacity).toHaveValue('100');
    const canvas = page.getByTestId('board-canvas');
    const drawnStyle = 'data-quick-shape-style';
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:1');

    const read = () => scene(page, id);
    const undo = async (expected = before) => {
      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(read).toEqual(expected);
      await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:1');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await trigger.press('Enter');
    };
    await width.fill('5.5');
    await width.press('Enter');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, strokeWidth: 5.5 } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:5.5:1');
    await expect(width).toBeFocused();
    await undo();
    await opacity.fill('65');
    await opacity.press('Tab');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, opacity: .65 } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:0.65');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await undo();
    await outline.fill('#334455');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, stroke: '#334455' } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#334455:1.8:1');
    // The existing history contract restores the effective color of an inherited contour.
    const restored = before.map(object => object.id === shape.id ? { ...object, stroke: '#157a6e' } : object);
    await undo(restored);
    await expect(outline).toHaveValue('#157a6e');
    await width.fill('18');
    await width.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(panel).toHaveCount(0);
    expect(await read()).toEqual(restored);
    await trigger.press('Enter');
    await expect(panel).toBeVisible();
    await select(page, locked);
    await expect(panel).toHaveCount(0);
    await expect(styleButton(page)).toHaveCount(0);
    await openBoard(reader, id);
    await select(reader, shape);
    await expect(styleButton(reader)).toHaveCount(0);
    await grantByApi(page, id, email, 'editor');
    await openBoard(reader, id);
    await select(reader, shape);
    await styleButton(reader).press('Enter');
    const readerWidth = stylePanel(reader).getByRole('spinbutton', { name: 'Épaisseur du contour', exact: true });
    await readerWidth.fill('12');
    await expect(readerWidth).toBeFocused();
    await grantByApi(page, id, email, 'viewer');
    await expect(stylePanel(reader)).toHaveCount(0);
    await expect(styleButton(reader)).toHaveCount(0);
    await expect.poll(read).toEqual(restored);
  } finally { await readerContext.close(); }
});

test.describe('tactile', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the quick shape contour panel remains reachable at 390 pixels', async ({ page }) => {
    const shape = { id: randomUUID(), type: 'ellipse', text: 'Forme tactile', x: -90, y: -70, w: 180, h: 140,
      fill: '#ffffff', stroke: '#abc' };
    const id = await fixture(page, [shape]);
    await openBoard(page, id);
    const closePanel = button(page, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await expect(styleButton(page)).toBeVisible();
    const initial = await toolbar(page).boundingBox();
    await styleButton(page).tap();
    const panel = stylePanel(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel('Couleur du contour', { exact: true })).toHaveValue('#aabbcc');
    const box = await toolbar(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    expect(box.width).toBeLessThanOrEqual(initial.width + 2);
    const width = panel.getByRole('spinbutton', { name: 'Épaisseur du contour', exact: true });
    await width.tap();
    await width.fill('4');
    await width.press('Enter');
    await expect.poll(async () => (await scene(page, id))[0]).toMatchObject({ fill: '#ffffff', stroke: '#abc', strokeWidth: 4 });
    await styleButton(page).tap();
    await expect(panel).toHaveCount(0);
  });
});

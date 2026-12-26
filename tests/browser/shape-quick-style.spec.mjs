import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
// Couleur et épaisseur sont deux commandes voisines de la barre ; l’opacité et les valeurs libres restent dans les propriétés.
const outlineName = 'Couleur du contour', widthName = 'Épaisseur du contour';
const outlineButton = page => button(toolbar(page), outlineName);
const outlinePanel = page => toolbar(page).getByRole('group', { name: outlineName, exact: true });
const widthButton = page => button(toolbar(page), widthName);
/** Aucune commande de contour dans la barre affichée, quel que soit son nom : elle en change quand l’objet est verrouillé. */
async function expectNoOutline(page) {
  const shown = page.locator('.canevif-canvas__selection-toolbar');
  for (const name of [outlineName, widthName]) await expect(button(shown, name)).toHaveCount(0);
}
const widthMenu = page => toolbar(page).getByRole('menu', { name: widthName, exact: true });
const widthChoice = (page, name) => widthMenu(page).getByRole('menuitemradio', { name, exact: true });
const opacityField = async page => (await showObjectProperties(page, 'Apparence et format du texte')).getByRole('spinbutton', { name: 'Opacité (%)', exact: true });
async function typeColor(panel, value) {
  const custom = button(panel, 'Couleur personnalisée');
  await custom.press('Enter');
  const hex = panel.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  await hex.fill(value);
  await hex.press('Enter');
}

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

test('a shape exposes contour color and width beside fill, opacity in its properties; each edit is independently undoable', async ({ page, browser, baseURL }) => {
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
    const trigger = outlineButton(page), widths = widthButton(page);
    const fill = button(toolbar(page), 'Couleur de remplissage');
    await expect(trigger).toBeVisible();
    const [fillBox, outlineBox, widthBox] = await Promise.all([fill, trigger, widths].map(control => control.boundingBox()));
    expect(outlineBox.x).toBeGreaterThan(fillBox.x);
    expect(widthBox.x).toBeGreaterThan(outlineBox.x);
    await fill.press('Enter');
    await expect(fill).toHaveAttribute('aria-expanded', 'true');
    await trigger.press('Enter');
    await expect(fill).toHaveAttribute('aria-expanded', 'false');
    const panel = outlinePanel(page);
    await expect(panel).toBeVisible();
    await expect(panel.locator(':focus')).toHaveCount(1);
    await widths.press('Enter');
    await expect(panel).toHaveCount(0);
    // 1,8 px n’est pas un palier : le plus proche est coché.
    await expect(widthChoice(page, '2 px')).toHaveAttribute('aria-checked', 'true');
    await expect(widthChoice(page, '2 px')).toBeFocused();
    const canvas = page.getByTestId('board-canvas');
    const drawnStyle = 'data-quick-shape-style';
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:1');
    // Sans contour propre, la commande annonce la couleur que la forme montre.
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #157a6e.');

    const read = () => scene(page, id);
    const undo = async (expected = before) => {
      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(read).toEqual(expected);
      await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:1');
    };
    await widthChoice(page, '4 px').press('Enter');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, strokeWidth: 4 } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:4:1');
    await expect(widthMenu(page)).toHaveCount(0);
    await expect(widths).toBeFocused();
    await undo();
    // Une épaisseur libre se saisit dans les propriétés.
    const opacity = await opacityField(page);
    const width = page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByRole('spinbutton', { name: widthName, exact: true });
    await expect(width).toHaveValue('1.8');
    await width.fill('5.5');
    await width.press('Tab');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, strokeWidth: 5.5 } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:5.5:1');
    await undo();
    await expect(opacity).toHaveValue('100');
    await opacity.fill('65');
    await opacity.press('Tab');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, opacity: .65 } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#157a6e:1.8:0.65');
    await undo();
    await trigger.press('Enter');
    await typeColor(panel, '#334455');
    await expect.poll(read).toEqual(before.map(object => object.id === shape.id ? { ...object, stroke: '#334455' } : object));
    await expect(canvas).toHaveAttribute(drawnStyle, '#334455:1.8:1');
    // The existing history contract restores the effective color of an inherited contour.
    const restored = before.map(object => object.id === shape.id ? { ...object, stroke: '#157a6e' } : object);
    await undo(restored);
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #157a6e.');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // Une couleur tapée mais non validée ne s’applique pas.
    await trigger.press('Enter');
    await button(panel, 'Couleur personnalisée').press('Enter');
    await panel.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#ff0000');
    // Le premier Échap quitte la saisie, le second referme le panneau.
    await page.keyboard.press('Escape');
    await expect(button(panel, 'Couleur personnalisée')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await read()).toEqual(restored);
    await trigger.press('Enter');
    await expect(panel).toBeVisible();
    await select(page, locked);
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Commandes de la sélection', exact: true })).toBeVisible();
    await expectNoOutline(page);
    await openBoard(reader, id);
    await select(reader, shape);
    await expectNoOutline(reader);
    await expect(await opacityField(reader)).toBeDisabled();
    await grantByApi(page, id, email, 'editor');
    await openBoard(reader, id);
    await select(reader, shape);
    await outlineButton(reader).press('Enter');
    await button(outlinePanel(reader), 'Couleur personnalisée').press('Enter');
    const draft = outlinePanel(reader).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await draft.fill('#0000ff');
    await expect(draft).toBeFocused();
    await grantByApi(page, id, email, 'viewer');
    await expect(outlinePanel(reader)).toHaveCount(0);
    await expectNoOutline(reader);
    await expect.poll(read).toEqual(restored);
  } finally { await readerContext.close(); }
});

test.describe('tactile', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the quick shape contour panels remain reachable at 390 pixels', async ({ page }) => {
    const shape = { id: randomUUID(), type: 'ellipse', text: 'Forme tactile', x: -90, y: -70, w: 180, h: 140,
      fill: '#ffffff', stroke: '#abc' };
    const id = await fixture(page, [shape]);
    await openBoard(page, id);
    const closePanel = button(page, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await expect(outlineButton(page)).toBeVisible();
    const initial = await toolbar(page).boundingBox();
    const inside = async panel => {
      await expect(panel).toBeVisible();
      for (const box of [await toolbar(page).boundingBox(), await panel.boundingBox()]) {
        expect(box.x).toBeGreaterThanOrEqual(-1);
        expect(box.x + box.width).toBeLessThanOrEqual(391);
      }
      expect((await toolbar(page).boundingBox()).width).toBeLessThanOrEqual(initial.width + 2);
    };
    await outlineButton(page).tap();
    await inside(outlinePanel(page));
    await button(outlinePanel(page), 'Couleur personnalisée').tap();
    await expect(outlinePanel(page).getByRole('textbox', { name: 'Hexadécimal', exact: true })).toHaveValue(/^#?aabbcc$/iu);
    await inside(outlinePanel(page));
    await widthButton(page).tap();
    await inside(widthMenu(page));
    await expect(outlinePanel(page)).toHaveCount(0);
    await widthChoice(page, '4 px').tap();
    await expect.poll(async () => (await scene(page, id))[0]).toMatchObject({ fill: '#ffffff', stroke: '#abc', strokeWidth: 4 });
    await expect(widthMenu(page)).toHaveCount(0);
  });
});

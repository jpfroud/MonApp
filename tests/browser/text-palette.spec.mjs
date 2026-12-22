import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const palette = page => page.getByRole('group', { name: 'Ajouter du texte', exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const view = { x: 120, y: -70, zoom: 1.5 };

async function open(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Atelier typographie');
  const id = await createBoardByApi(page, 'Titre et paragraphe');
  const path = '/api/boards/' + id;
  expect((await page.request.put(path + '/start-view', { data: view })).ok()).toBe(true);
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('150%');
  const scene = async () => (await page.request.get(path)).json();
  return { id, scene, canvas: page.getByTestId('board-canvas') };
}

async function startDrag(page, label, point) {
  const box = await button(palette(page), label).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 6 });
}

test('the text tool creates a centered heading then a paragraph from its keyboard choices', async ({ page }) => {
  const { scene } = await open(page);
  await button(page, 'Texte (T)').click();
  const heading = button(palette(page), 'Titre');
  await expect(heading).toBeVisible();
  await heading.press('Enter');
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Notre programme');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects).toMatchObject([
    { type: 'text', text: 'Notre programme', fontSize: 30, fontWeight: 'bold', x: -10, y: -92.5 },
  ]);
  await button(page, 'Texte (T)').press('Enter');
  await expect(heading).toBeFocused();
  await heading.press('ArrowRight');
  await expect(button(palette(page), 'Paragraphe')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Choisir la prochaine étape.');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects.map(item => item.text)).toEqual(['Notre programme', 'Choisir la prochaine étape.']);
  const second = (await scene()).objects[1];
  expect(second).toMatchObject({ type: 'text', text: 'Choisir la prochaine étape.' });
  expect(second.fontSize).toBeUndefined();
  expect(second.fontWeight).toBeUndefined();
  await expect(palette(page)).toHaveCount(0);
});

test('dragging a text choice previews the zoomed box, commits once and supports direct canvas typing', async ({ page }) => {
  const { canvas, scene } = await open(page);
  await button(page, 'Texte (T)').click();
  await expect(palette(page)).toBeVisible();
  const bounds = await canvas.boundingBox();
  const drop = { x: Math.round(bounds.x + bounds.width / 2 - 60), y: Math.round(bounds.y + bounds.height / 2 - 90) };
  await startDrag(page, 'Titre', drop);
  const preview = page.locator('.text-palette-preview');
  await expect(preview).toBeVisible();
  await expect(async () => {
    const rect = await preview.boundingBox();
    expect(rect.width).toBeCloseTo(390, 0);
    expect(rect.height).toBeCloseTo(67.5, 0);
    expect(Math.abs(rect.x + rect.width / 2 - drop.x)).toBeLessThan(1);
    expect(Math.abs(rect.y + rect.height / 2 - drop.y)).toBeLessThan(1);
  }).toPass({ timeout: 5000 });
  await expect(preview).toHaveCSS('font-size', '45px');
  await page.screenshot({ path: test.info().outputPath('texte-depot.png') });
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Décisions');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects).toMatchObject([
    { type: 'text', text: 'Décisions', fontSize: 30 },
  ]);
  const [created] = (await scene()).objects;
  expect(created.x).toBeCloseTo(view.x + (drop.x - bounds.x - bounds.width / 2) / view.zoom - 130, 0);
  expect(created.y).toBeCloseTo(view.y + (drop.y - bounds.y - bounds.height / 2) / view.zoom - 22.5, 0);
  await armTool(page, 't');
  await canvas.click({ position: { x: 980, y: 480 } });
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Saisie libre');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects.map(item => item.text)).toEqual(['Décisions', 'Saisie libre']);
});

test('escaping, dropping outside or becoming a reader cancels a text palette gesture', async ({ page, browser, baseURL }) => {
  const { canvas, scene, id } = await open(page);
  const before = await scene();
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Rédaction');
    await grantByApi(page, id, email, 'editor');
    await other.goto('/?board=' + id);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    const remoteCanvas = other.getByTestId('board-canvas');
    const bounds = await remoteCanvas.boundingBox();
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    await button(other, 'Texte (T)').click();
    await expect(palette(other)).toBeVisible();
    // Hors de la fenêtre, puis sur la barre du haut.
    for (const outside of [{ x: -20, y: 5 }, { x: 100, y: 36 }]) {
      await startDrag(other, 'Paragraphe', outside);
      await other.mouse.up();
      await expect(other.locator('.text-palette-preview')).toHaveCount(0);
    }
    await expect(palette(other)).toBeVisible();
    await startDrag(other, 'Titre', point);
    await expect(other.locator('.text-palette-preview')).toBeVisible();
    await other.keyboard.press('ArrowRight');
    await expect(button(palette(other), 'Paragraphe')).toBeFocused();
    await other.mouse.up();
    await expect(other.locator('.text-palette-preview')).toHaveCount(0);
    await expect(editor(other)).toHaveCount(0);
    await startDrag(other, 'Titre', point);
    await expect(other.locator('.text-palette-preview')).toBeVisible();
    await other.keyboard.press('Escape');
    await other.mouse.up();
    await expect(button(other, 'Texte (T)')).toBeFocused();
    await expect(palette(other)).toHaveCount(0);
    await button(other, 'Texte (T)').click();
    await startDrag(other, 'Paragraphe', point);
    await expect(other.locator('.text-palette-preview')).toBeVisible();
    await grantByApi(page, id, email, 'viewer');
    await expect(button(other, 'Texte (T)')).toHaveCount(0);
    await expect(palette(other)).toHaveCount(0);
    await other.mouse.up();
    await expect(editor(other)).toHaveCount(0);
    await expect(canvas).toBeVisible();
    expect((await scene()).revision).toBe(before.revision);
  } finally { await context.close(); }
});

test('Ctrl+Alt+H and Ctrl+Alt+T act from the focused text palette', async ({ page }) => {
  const { scene, canvas } = await open(page);
  for (const [key, value] of [['h', 'Priorités'], ['t', 'À faire ensemble']]) {
    await armTool(page, 't');
    await expect(button(palette(page), 'Titre')).toBeFocused();
    await page.keyboard.press('Control+Alt+' + key);
    await expect(editor(page)).toBeFocused();
    await editor(page).fill(value);
    await editor(page).press('Control+Enter');
    await expect.poll(async () => (await scene()).objects.at(-1)?.text).toBe(value);
  }
  const { objects } = await scene();
  expect(objects).toHaveLength(2);
  expect(objects[0].fontSize).toBe(30);
  expect(objects[1].fontSize).toBeUndefined();
});

test('phone tap places a paragraph and a second contact cancels a heading drag', async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const { scene } = await open(page);
    await button(page, 'Texte (T)').tap();
    const box = await palette(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath('texte-mobile.png') });
    if (browserName === 'chromium') {
      const cdp = await context.newCDPSession(page);
      const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const heading = await button(palette(page), 'Titre').boundingBox();
      const target = { x: 175, y: 390, id: 1 };
      await send('touchStart', { x: heading.x + heading.width / 2, y: heading.y + heading.height / 2, id: 1 });
      await send('touchMove', target);
      await expect(page.locator('.text-palette-preview')).toBeVisible();
      await send('touchStart', target, { x: 201, y: 342, id: 2 });
      await send('touchEnd');
      await expect(page.locator('.text-palette-preview')).toHaveCount(0);
      await expect(editor(page)).toHaveCount(0);
      await cdp.detach();
    }
    await button(palette(page), 'Paragraphe').tap();
    await expect(editor(page)).toBeFocused();
    await editor(page).fill('Essai au doigt');
    await editor(page).press('Control+Enter');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { type: 'text', text: 'Essai au doigt', x: -10, y: -88 },
    ]);
  } finally { await context.close(); }
});

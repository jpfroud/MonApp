import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, freeAreaCenter, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function observePainting(page) {
  await page.addInitScript(() => {
    const surface = context => context.canvas.dataset.testid === 'board-canvas';
    const paint = { labels: {}, strokes: [] };
    window.__frameAppearancePaint = paint;
    const prototype = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText, stroke } = prototype;
    prototype.clearRect = function (...args) {
      if (surface(this)) { paint.labels = {}; paint.strokes = []; }
      return clearRect.apply(this, args);
    };
    prototype.fillText = function (text, x, y, ...rest) {
      if (surface(this)) {
        const transform = this.getTransform();
        const point = transform.transformPoint({ x, y });
        const bounds = this.canvas.getBoundingClientRect();
        const scaleX = bounds.width / this.canvas.width;
        const scaleY = bounds.height / this.canvas.height;
        const zoomX = transform.a * scaleX;
        const zoomY = transform.d * scaleY;
        const fontSize = Number(/([\d.]+)px/u.exec(this.font)?.[1]);
        paint.labels[text] = { x: point.x * scaleX, y: point.y * scaleY, font: this.font,
          textWidth: this.measureText(text).width * zoomX, textHeight: fontSize * zoomY,
          canvasWidth: bounds.width, canvasHeight: bounds.height, pixelWidth: this.canvas.width, pixelHeight: this.canvas.height,
          originX: transform.e * scaleX, originY: transform.f * scaleY, zoomX, zoomY };
      }
      return fillText.call(this, text, x, y, ...rest);
    };
    prototype.stroke = function (...args) {
      if (surface(this)) paint.strokes.push({ width: this.lineWidth, dash: this.getLineDash() });
      return stroke.apply(this, args);
    };
  });
}

test('a zone keeps its content while members see the border, background and title change', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Zones'), registerByApi(reader, 'Ari Lecture')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Atelier', x: 120, y: 120, w: 360, h: 220 };
    const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: 160, y: 160, w: 118, h: 100, frameParentId: frame.id };
    const opened = await page.request.post('/api/boards/import', { data: { name: 'Zones en recette', objects: [frame, note] } });
    expect(opened.status()).toBe(201);
    const { board } = await opened.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const url = `/?board=${board.id}#object=${frame.id}`;
    await Promise.all([observePainting(page), observePainting(reader)]);
    await Promise.all([page.goto(url), reader.goto(url)]);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const readBoard = async () => (await (await reader.request.get(`/api/boards/${board.id}`)).json()).objects;
    const readFrame = async () => (await readBoard()).find(object => object.id === frame.id);
    const paint = tab => tab.evaluate(() => window.__frameAppearancePaint);

    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const pattern = button(toolbar, 'Style du contour');
    await expect(pattern).toBeVisible();
    const canvas = page.getByTestId('board-canvas');
    let title;
    await expect.poll(async () => {
      const candidate = (await paint(page)).labels.Atelier;
      const bounds = await canvas.evaluate(surface => {
        const box = surface.getBoundingClientRect();
        return { width: box.width, height: box.height, pixelWidth: surface.width, pixelHeight: surface.height };
      });
      if (!candidate || Math.abs(candidate.canvasWidth - bounds.width) > 0.5
        || Math.abs(candidate.canvasHeight - bounds.height) > 0.5
        || candidate.pixelWidth !== bounds.pixelWidth || candidate.pixelHeight !== bounds.pixelHeight
        || Math.abs(candidate.zoomX - candidate.zoomY) > 0.002 * Math.max(candidate.zoomX, candidate.zoomY)) return false;
      // The deep link centers the zone. Do not click coordinates from any
      // intermediate camera frame or from before the properties panel resized it.
      const centerX = candidate.originX + (frame.x + frame.w / 2) * candidate.zoomX;
      const centerY = candidate.originY + (frame.y + frame.h / 2) * candidate.zoomY;
      const center = await freeAreaCenter(page);
      if (Math.abs(centerX - center.x) > 0.5 || Math.abs(centerY - center.y) > 0.5
        || !(candidate.textWidth > 0) || !(candidate.textHeight > 0)) return false;
      title = candidate;
      return true;
    }).toBe(true);
    await canvas.dblclick({ position: { x: title.x + title.textWidth / 2, y: title.y + title.textHeight / 2 } });
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toHaveValue('Atelier');
    await editor.fill('Suivi');
    await editor.press('Control+Enter');
    await expect.poll(readFrame).toMatchObject({ text: 'Suivi' });
    await expect.poll(async () => (await paint(reader)).labels.Suivi).toBeDefined();

    const fill = button(toolbar, 'Couleur du fond de la zone');
    const contour = button(toolbar, 'Couleur du contour de la zone');
    await fill.press('Enter');
    const fillPalette = page.getByRole('group', { name: 'Couleur du fond de la zone', exact: true });
    await button(fillPalette, 'Appliquer la couleur Glacier').press('Enter');
    await expect.poll(readFrame).toMatchObject({ fill: '#b7e5f4' });
    await expect(fill).toBeFocused();
    await contour.press('Enter');
    const contourPalette = page.getByRole('group', { name: 'Couleur du contour de la zone', exact: true });
    await button(contourPalette, 'Couleur personnalisée').press('Enter');
    const hex = contourPalette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill('#345');
    await hex.press('Enter');
    await expect.poll(readFrame).toMatchObject({ stroke: '#334455' });
    await expect(contour).toBeFocused();

    const choose = async (control, menu, name) => {
      await control.press('Enter');
      await page.getByRole('menu', { name: menu, exact: true }).getByRole('menuitemradio', { name, exact: true }).press('Enter');
      await expect(control).toBeFocused();
    };
    await choose(pattern, 'Style du contour', 'Tirets');
    await expect.poll(readFrame).toMatchObject({ linePattern: 'dashed' });
    await choose(button(toolbar, 'Épaisseur du contour'), 'Épaisseur du contour', '4 px');
    await expect.poll(async () => (await paint(reader)).strokes.some(stroke => stroke.width === 4 && stroke.dash.join(',') === '12,8')).toBe(true);
    await fill.press('Enter');
    await button(fillPalette, 'Transparent').press('Enter');
    await expect.poll(readFrame).toMatchObject({ fill: '#00000000' });
    await expect(fill).toBeFocused();
    await button(toolbar, 'Augmenter la taille du titre').click();
    await expect.poll(async () => (await paint(reader)).labels.Suivi?.font).toContain('16px');
    await button(toolbar, 'Masquer le titre').click();
    await expect.poll(async () => ({ present: Boolean((await paint(reader)).labels.Suivi), hidden: (await readFrame()).frameTitleHidden }))
      .toEqual({ present: false, hidden: true });
    await expect(button(reader, 'Style du contour')).toHaveCount(0);
    await expect(button(reader, 'Couleur du fond de la zone')).toHaveCount(0);
    await expect(button(reader, 'Augmenter la taille du titre')).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await paint(reader)).labels.Suivi).toBeDefined();
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readFrame).toMatchObject({ frameTitleHidden: true, text: 'Suivi' });
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await readFrame()).toMatchObject({ ...frame, text: 'Suivi', fill: '#00000000', stroke: '#334455', linePattern: 'dashed', strokeWidth: 4, fontSize: 16,
      frameTitleHidden: true });
    expect((await readBoard()).find(object => object.id === note.id)).toEqual(note);
    await page.getByTestId('board-canvas').press('Escape');
    await expect(button(page, 'Style du contour')).toHaveCount(0);
    await page.getByTestId('board-canvas').dblclick({ position: { x: title.x + 270, y: title.y - 6 }, timeout: 5000 });
    await expect(editor).toHaveValue('');
    await editor.press('Escape');
  } finally { await context.close(); }
});

test('a zone palette follows another member’s color, and undo gives that color back', async ({ page, baseURL }) => {
  await registerByApi(page, 'Zone collaborative');
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone partagée', x: -180, y: -100, w: 360, h: 220, fill: '#ffffff' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Apparence concurrente', objects: [frame] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}#object=${frame.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const fill = button(toolbar, 'Couleur du fond de la zone');
  const palette = page.getByRole('group', { name: 'Couleur du fond de la zone', exact: true });
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`, [['account', user.id]]);
  try {
    await live.open;
    const { draftScope, revision } = await live.next(frame => frame.type === 'snapshot');
    await fill.press('Enter');
    await button(palette, 'Couleur personnalisée').press('Enter');
    const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill('#345');
    const op = { id: randomUUID(), kind: 'update', objectId: frame.id, patch: { fill: '#123456' }, expectedFrameLayout: {
      x: frame.x, y: frame.y, parentId: null, frameAppearance: { observedRevision: revision, style: { fill: '#ffffff' } },
    } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(frame => frame.op?.id === op.id || frame.opId === op.id)).revision).toBe(revision + 1);
    await expect(fill.locator('.color-chip')).toHaveCSS('background-color', 'rgb(18, 52, 86)');
    await hex.fill('#345');
    await hex.press('Enter');
    const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json());
    const color = async () => { const { revision, objects } = await read(); return [revision, objects.find(object => object.id === frame.id).fill]; };
    await expect.poll(color).toEqual([revision + 2, '#334455']);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(color).toEqual([revision + 3, '#123456']);
    await fill.press('Enter');
    await button(palette, 'Appliquer la couleur Menthe').press('Enter');
    await expect.poll(async () => (await read()).objects.find(object => object.id === frame.id).fill).toBe('#bde9e1');
  } finally { await live.close(); }
});

test('une couleur choisie avant que la page ne montre l’annulation n’est pas perdue', async ({ page }) => {
  await registerByApi(page, 'Zone rapide');
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone rapide', x: -180, y: -100, w: 360, h: 220, fill: '#ffffff' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Réglage rapide', objects: [frame] } })).json();
  const color = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].fill;
  await page.goto(`/?board=${board.id}#object=${frame.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const fill = page.getByRole('button', { name: 'Couleur du fond de la zone', exact: true });
  const palette = page.getByRole('group', { name: 'Couleur du fond de la zone', exact: true });
  const pick = name => button(palette, `Appliquer la couleur ${name}`);
  await fill.press('Enter');
  await pick('Rose').press('Enter');
  await expect.poll(color).not.toBe('#ffffff');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await fill.press('Enter');
  // Les deux commandes dans la même tâche : la page n’a encore rien affiché de la première.
  const undo = await button(page, 'Annuler (Ctrl+Z)').elementHandle();
  await pick('Menthe').evaluate((swatch, undo) => { undo.click(); swatch.click(); }, undo);
  await expect.poll(color).toBe('#bde9e1');
  await expect(fill).toHaveAccessibleDescription('Couleur actuelle menthe.');
});

test.describe('tactile', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the quick zone color and title commands fit a narrow canvas', async ({ page }) => {
    await registerByApi(page, 'Zone tactile');
    const boardId = await createBoardByApi(page, 'Zone compacte');
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Plus d’outils').tap();
    await page.locator('#more-tools-panel').getByRole('button', { name: /^Tableaux et zones/ }).tap();
    await button(page.locator('#tables-panel'), 'Zone en grille').tap();
    const readBoard = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
    // Le titre d’une zone neuve est en taille 36 : l’agrandir passe à la taille suivante.
    await expect.poll(readBoard).toMatchObject([{ type: 'frame', gridArea: { noteIds: [] }, fontSize: 36 }]);
    const [frame] = await readBoard();
    await expect(page.getByRole('complementary', { name: 'Propriétés' })).toHaveCount(0);
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const fill = button(toolbar, 'Couleur du fond de la zone');
    const title = button(toolbar, 'Augmenter la taille du titre');
    for (const control of [fill, title, button(toolbar, 'Masquer le titre')]) {
      // Sur un écran étroit, la barre défile jusqu’à ses dernières commandes.
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeVisible();
      const bounds = await control.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(40);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    }
    await fill.tap();
    const read = async () => (await readBoard()).find(object => object.id === frame.id);
    const palette = page.getByRole('group', { name: 'Couleur du fond de la zone', exact: true });
    await button(palette, 'Transparent').tap();
    await expect.poll(read).toMatchObject({ fill: '#00000000' });
    await expect(fill).toHaveAttribute('aria-description', 'Couleur transparente.');
    await fill.tap();
    await button(palette, 'Appliquer la couleur Sable').tap();
    await expect.poll(read).toMatchObject({ fill: '#f9e1a9' });
    await title.tap();
    await expect.poll(read).toMatchObject({ fontSize: 48 });
  });
});

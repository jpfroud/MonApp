import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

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
        paint.labels[text] = { x: point.x * bounds.width / this.canvas.width, y: point.y * bounds.height / this.canvas.height, font: this.font };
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
    const readBoard = async () => (await (await reader.request.get(`/api/boards/${board.id}`)).json()).objects;
    const readFrame = async () => (await readBoard()).find(object => object.id === frame.id);
    const paint = tab => tab.evaluate(() => window.__frameAppearancePaint);

    const appearance = button(page, 'Apparence de la zone');
    await expect(appearance).toBeVisible();
    await expect.poll(async () => (await paint(page)).labels.Atelier).toBeDefined();
    const title = (await paint(page)).labels.Atelier;
    await page.getByTestId('board-canvas').dblclick({ position: { x: title.x + 7, y: title.y + 7 } });
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toHaveValue('Atelier');
    await editor.fill('Suivi');
    await editor.press('Control+Enter');
    await expect.poll(readFrame).toMatchObject({ text: 'Suivi' });
    await expect.poll(async () => (await paint(reader)).labels.Suivi).toBeDefined();

    await appearance.press('Enter');
    const settings = page.getByRole('group', { name: 'Apparence de la zone', exact: true });
    await settings.getByRole('combobox', { name: 'Trait du contour', exact: true }).selectOption('dashed');
    await expect.poll(readFrame).toMatchObject({ linePattern: 'dashed' });
    await settings.getByRole('combobox', { name: 'Épaisseur du contour', exact: true }).selectOption('4');
    await expect.poll(async () => (await paint(reader)).strokes.some(stroke => stroke.width === 4 && stroke.dash.join(',') === '12,8')).toBe(true);
    await button(settings, 'Fond transparent').click();
    await expect.poll(readFrame).toMatchObject({ fill: '#00000000' });
    await button(settings, 'Augmenter la taille du titre').click();
    await expect.poll(async () => (await paint(reader)).labels.Suivi?.font).toContain('16px');
    await button(settings, 'Afficher le titre').click();
    await expect.poll(async () => ({ present: Boolean((await paint(reader)).labels.Suivi), hidden: (await readFrame()).frameTitleHidden }))
      .toEqual({ present: false, hidden: true });
    await expect(button(reader, 'Apparence de la zone')).toHaveCount(0);
    await button(settings, 'Afficher le titre').press('Escape');
    await expect(appearance).toBeFocused();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await paint(reader)).labels.Suivi).toBeDefined();
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readFrame).toMatchObject({ frameTitleHidden: true, text: 'Suivi' });
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await readFrame()).toMatchObject({ ...frame, text: 'Suivi', fill: '#00000000', linePattern: 'dashed', strokeWidth: 4, fontSize: 16,
      frameTitleHidden: true });
    expect((await readBoard()).find(object => object.id === note.id)).toEqual(note);
    await page.getByTestId('board-canvas').dblclick({ position: { x: title.x + 270, y: title.y + 7 }, timeout: 5000 });
    await expect(editor).toHaveValue('');
    await editor.press('Escape');
  } finally { await context.close(); }
});

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, registerByApi, openExport } from './support.mjs';
import { rotateShapePoint } from '../../server/shape-rotation.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const watchCanvas = page => page.addInitScript(() => {
  const { clearRect, fill } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.dataset.testid === 'board-canvas') delete window.__rotationPaint;
    return clearRect.apply(this, args);
  };
  CanvasRenderingContext2D.prototype.fill = function (...args) {
    if (this.canvas.dataset.testid === 'board-canvas' && this.fillStyle === '#f65a4f') {
      const { a, b, c, d, e, f } = this.getTransform();
      const size = this.canvas.getBoundingClientRect();
      window.__rotationPaint = { a, b, c, d, e, f, ratio: size.width / this.canvas.width };
    }
    return fill.apply(this, args);
  };
});

test('a rotated sticky keeps its sketch, editable text and handle geometry', async ({ page }) => {
  await registerByApi(page, 'Anne Post-it');
  await watchCanvas(page);
  const note = { id: randomUUID(), type: 'sticky', text: 'Noter les décisions', x: -130, y: -80, w: 260, h: 140,
    color: '#f65a4f', stickySketch: [[[200, 320], [800, 620]]] };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Rotation avec croquis', objects: [note] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const readNote = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(item => item.id === note.id);
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  const surface = page.getByTestId('board-canvas');
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  await surface.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, 'Rotation du post-it')).press('Enter');
  const angle = page.getByRole('dialog', { name: 'Rotation du post-it' }).getByLabel('Angle en degrés');
  await angle.fill('60');
  await angle.press('Enter');
  const rotated = { ...note, rotation: 60, rotationActive: true };
  await expect.poll(readNote).toEqual(rotated);
  const painting = () => page.evaluate(() => window.__rotationPaint);
  await expect.poll(async () => (await painting())?.b ?? 0).toBeGreaterThan(0.35);

  await surface.press('Enter');
  const input = page.getByTestId('canvas-text-editor');
  await expect(input).toHaveCSS('transform', /^matrix\(0\.5, 0\.866/);
  await input.fill('Décisions confirmées par toutes les équipes du projet');
  await input.press('Control+Enter');
  const edited = { ...rotated, text: 'Décisions confirmées par toutes les équipes du projet' };
  await expect.poll(readNote).toEqual(edited);

  const frame = await surface.boundingBox();
  const transform = await painting();
  const bodyPoint = (x, y) => ({
    x: frame.x + (transform.a * x + transform.c * y + transform.e) * transform.ratio,
    y: frame.y + (transform.b * x + transform.d * y + transform.f) * transform.ratio,
  });
  // Un post-it ne se redimensionne que par ses coins, proportions gardées : aucun côté n’a de prise.
  const side = bodyPoint(note.x + note.w, note.y + note.h / 2);
  await page.mouse.move(side.x, side.y);
  await expect(surface).not.toHaveCSS('cursor', /-resize/u);
  const grown = { w: note.w + 52, h: note.h + 28 };
  const handle = bodyPoint(note.x + note.w, note.y + note.h);
  const destination = bodyPoint(note.x + grown.w, note.y + grown.h);
  await page.mouse.move(handle.x, handle.y);
  await expect(surface).toHaveCSS('cursor', 'ns-resize');
  await page.mouse.down();
  await page.mouse.move(destination.x, destination.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await readNote()).w).toBeCloseTo(grown.w, 0);
  const resized = await readNote();
  expect(resized).toMatchObject({ rotation: 60, rotationActive: true, stickySketch: note.stickySketch, text: edited.text });
  expect(resized.h).toBeCloseTo(grown.h, 0);
  expect(resized.w / resized.h).toBeCloseTo(note.w / note.h, 2);
  const oppositeCorner = object => rotateShapePoint(object, { x: object.x, y: object.y });
  expect(oppositeCorner(resized).x).toBeCloseTo(oppositeCorner(rotated).x, 3);
  expect(oppositeCorner(resized).y).toBeCloseTo(oppositeCorner(rotated).y, 3);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(readNote).toEqual(edited);

  await button(page, 'Options du tableau').click();
  const exports = await openExport(page, 'Exporter en SVG');
  const [file] = await Promise.all([page.waitForEvent('download'), button(exports, 'Exporter en SVG').click()]);
  const svg = await readFile(await file.path(), 'utf8');
  expect(svg).toContain('transform="rotate(60 0 -10)"');
  // Le texte passe à la ligne ; l’endroit de la coupure dépend de la police.
  const lines = Array.from(svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/gu), ([, line]) => line);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join(' ')).toBe('Décisions confirmées par toutes les équipes du projet');
  expect(svg).toContain('<path d="M -78 -35.2 L 78 6.8"');
});

test('a keyboard command rotates a shape for both roles and preserves it in SVG and PNG', async ({ browser, baseURL, page }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Formes'), registerByApi(reader, 'Ari Lecture')]);
    const shape = { id: randomUUID(), type: 'rect', text: 'Rectangle', x: 140, y: 120, w: 240, h: 60, fill: '#f65a4f', rotation: 20 };
    const opened = await page.request.post('/api/boards/import', { data: { name: 'Rotation en recette', objects: [shape] } });
    expect(opened.status()).toBe(201);
    const { board } = await opened.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await Promise.all([watchCanvas(page), watchCanvas(reader)]);
    const url = `/?board=${board.id}#object=${shape.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    const selection = tab => tab.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    const command = async tab => {
      await expect(async () => {
        await tab.getByTestId('board-canvas').press('Shift+F10');
        await expect(selection(tab)).toBeVisible({ timeout: 1000 });
      }).toPass();
      return contextCommand(selection(tab), 'Rotation de la forme');
    };
    const painting = tab => tab.evaluate(() => window.__rotationPaint);
    const readShape = async () => (await (await reader.request.get(`/api/boards/${board.id}`)).json()).objects
      .find(object => object.id === shape.id);
    const rotate = await command(page);
    await expect(rotate).toBeVisible();
    await expect(await command(reader)).toHaveCount(0);
    await expect.poll(async () => (await painting(reader))?.b).toBe(0);
    await rotate.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Rotation de la forme' });
    const input = dialog.getByLabel('Angle en degrés');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('0');
    await input.fill('52');
    await input.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(readShape).toMatchObject({ rotation: 52, rotationActive: true, text: shape.text });
    await expect.poll(async () => (await painting(reader))?.b).toBeGreaterThan(0.5);
    await expect.poll(async () => (await painting(page))?.b).toBeGreaterThan(0.5);

    // Click a painted point outside the rectangle's former unrotated bounds.
    const surface = page.getByTestId('board-canvas');
    const frame = await surface.boundingBox();
    const transform = await painting(page);
    const bodyPoint = (x, y) => ({
      x: (transform.a * x + transform.c * y + transform.e) * transform.ratio,
      y: (transform.b * x + transform.d * y + transform.f) * transform.ratio,
    });
    const corner = bodyPoint(shape.x + 23, shape.y + shape.h / 2);
    // À droite de la barre d’outils, qui descend presque jusque-là.
    await page.mouse.click(frame.x + 120, frame.y + frame.height - 70);
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(toolbar).toHaveCount(0);
    await page.mouse.click(frame.x + corner.x, frame.y + corner.y);
    await expect(toolbar).toBeVisible();
    await expect(await command(page)).toBeVisible();
    for (let level = 0; level < 2; level++) await page.keyboard.press('Escape');
    await expect(selection(page)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('rotation-rectangle.png') });

    const download = async name => {
      await button(page, 'Options du tableau').click();
      const menu = await openExport(page, name);
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), button(menu, name).click()]);
      return readFile(await file.path());
    };
    const svg = await download('Exporter en SVG');
    expect(svg.toString()).toContain('transform="rotate(52 260 150)"');
    const rotatedRaster = await download('Exporter en PNG');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readShape).toEqual(shape);
    await expect.poll(async () => (await painting(reader))?.b).toBe(0);
    const flatRaster = await download('Exporter en PNG');
    expect(rotatedRaster.subarray(16, 24)).not.toEqual(flatRaster.subarray(16, 24));
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readShape).toMatchObject({ rotationActive: true, rotation: 52 });
    await reader.reload();
    await expect.poll(async () => (await painting(reader))?.b).toBeGreaterThan(0.5);

    const handle = bodyPoint(shape.x + shape.w, shape.y + shape.h);
    await page.mouse.move(frame.x + handle.x, frame.y + handle.y);
    await expect(surface).toHaveCSS('cursor', 'ns-resize');
    await page.mouse.down();
    const moved = bodyPoint(shape.x + shape.w + 36, shape.y + shape.h + 14);
    await page.mouse.move(frame.x + moved.x, frame.y + moved.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await readShape()).w).toBeGreaterThan(shape.w + 30);
    const resized = await readShape();
    expect(resized.rotation).toBe(52);
    const topLeft = ({ x, y, w, h }) => {
      const angle = 52 * Math.PI / 180;
      return { x: x + w / 2 - w / 2 * Math.cos(angle) + h / 2 * Math.sin(angle),
        y: y + h / 2 - w / 2 * Math.sin(angle) - h / 2 * Math.cos(angle) };
    };
    expect(topLeft(resized).x).toBeCloseTo(topLeft(shape).x, 3);
    expect(topLeft(resized).y).toBeCloseTo(topLeft(shape).y, 3);
  } finally { await readerContext.close(); }
});

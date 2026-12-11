import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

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
    const command = tab => button(tab, 'Rotation de la forme');
    const painting = tab => tab.evaluate(() => window.__rotationPaint);
    const readShape = async () => (await (await reader.request.get(`/api/boards/${board.id}`)).json()).objects
      .find(object => object.id === shape.id);
    await expect(command(page)).toBeVisible();
    await expect(command(reader)).toHaveCount(0);
    await expect.poll(async () => (await painting(reader))?.b).toBe(0);
    await command(page).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Rotation de la forme' });
    const input = dialog.getByLabel('Angle en degrés');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('0');
    await input.fill('52');
    await input.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(readShape).toMatchObject({ rotation: 52, rotationActive: true, text: shape.text });
    await expect.poll(async () => (await painting(reader))?.b).toBeGreaterThan(0.5);

    // Click a painted point outside the rectangle's former unrotated bounds.
    const surface = page.getByTestId('board-canvas');
    const frame = await surface.boundingBox();
    const transform = await painting(page);
    const bodyPoint = (x, y) => ({
      x: (transform.a * x + transform.c * y + transform.e) * transform.ratio,
      y: (transform.b * x + transform.d * y + transform.f) * transform.ratio,
    });
    const corner = bodyPoint(shape.x + 23, shape.y + shape.h / 2);
    await page.mouse.click(frame.x + 20, frame.y + frame.height - 70);
    await expect(command(page)).toHaveCount(0);
    await page.mouse.click(frame.x + corner.x, frame.y + corner.y);
    await expect(command(page)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('rotation-rectangle.png') });

    const download = async name => {
      await button(page, 'Options du tableau').click();
      const menu = await showBoardOptionsGroup(page, 'Exporter');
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

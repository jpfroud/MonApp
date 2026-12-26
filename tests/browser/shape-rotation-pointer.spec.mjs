import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

function installPaintProbe(page, color) {
  return page.addInitScript(color => {
    const probe = { transform: null, samples: null };
    window.__shapeRotationPointer = probe;
    const { fill } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.dataset.testid === 'board-canvas' && this.fillStyle === color) {
        const { a, b, c, d, e, f } = this.getTransform();
        const ratio = this.canvas.getBoundingClientRect().width / this.canvas.width;
        const angle = Math.atan2(b, a) * 180 / Math.PI;
        probe.transform = { a, b, c, d, e, f, ratio, angle };
        probe.samples?.push(angle);
      }
      return fill.apply(this, args);
    };
  }, color);
}

function project(transform, point) {
  const { a, b, c, d, e, f, ratio } = transform;
  return { x: (a * point.x + c * point.y + e) * ratio, y: (b * point.x + d * point.y + f) * ratio };
}

function around(center, point, angle) {
  const radians = angle * Math.PI / 180;
  const x = point.x - center.x;
  const y = point.y - center.y;
  return {
    x: center.x + x * Math.cos(radians) - y * Math.sin(radians),
    y: center.y + x * Math.sin(radians) + y * Math.cos(radians),
  };
}

test('the rotation handle previews locally, survives a delayed receipt and cancels on Escape or loss of edit access',
  async ({ browser, baseURL, page }, testInfo) => {
    const ownerContext = await browser.newContext({ baseURL });
    try {
      const owner = await ownerContext.newPage();
      const [editorEmail] = await Promise.all([registerByApi(page, 'Anne Édition'), registerByApi(owner, 'Sacha Propriétaire')]);
      const shape = { id: randomUUID(), type: 'rect', text: 'Rectangle', x: 140, y: 120, w: 240, h: 60,
        fill: '#f65a4f', rotation: 20 };
      const imported = await owner.request.post('/api/boards/import', { data: { name: 'Rotation à la poignée', objects: [shape] } });
      expect(imported.status()).toBe(201);
      const { board } = await imported.json();
      await grantByApi(owner, board.id, editorEmail, 'editor');
      const path = `/api/boards/${board.id}`;
      const endpoint = `/?board=${board.id}#object=${shape.id}`;
      const writes = [];
      let releaseReceipt;
      await page.routeWebSocket(url => url.pathname === path + '/live', editor => {
        const server = editor.connectToServer();
        editor.onMessage(wire => {
          const message = JSON.parse(String(wire));
          if (message.type === 'op' && message.op.patch?.rotationActive !== undefined) writes.push(message.op);
          server.send(wire);
        });
        server.onMessage(wire => {
          const message = JSON.parse(String(wire));
          if (!releaseReceipt && writes[0] && (message.op?.id === writes[0].id || message.opId === writes[0].id)) {
            releaseReceipt = () => editor.send(wire);
          } else editor.send(wire);
        });
      });
      await Promise.all([installPaintProbe(page, shape.fill), installPaintProbe(owner, shape.fill)]);
      await owner.goto(endpoint);
      await page.goto(endpoint);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      const readScene = async () => (await owner.request.get(path)).json();
      const paint = tab => tab.evaluate(() => window.__shapeRotationPointer.transform);
      await expect.poll(async () => (await paint(owner))?.angle).toBe(0);
      await expect.poll(async () => (await paint(page))?.angle).toBe(0);
      const baseRevision = (await readScene()).revision;
      const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
      await expect(toolbar).toBeVisible();
      const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      const expectCommand = async available => {
        await page.getByTestId('board-canvas').press('Shift+F10');
        await expect(await contextCommand(menu, 'Rotation de la forme')).toHaveCount(available ? 1 : 0);
        for (let level = 0; level < 2; level++) await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
      };
      await expectCommand(true);
      const surface = page.getByTestId('board-canvas');
      const { x, y } = await surface.boundingBox();
      const transform = await paint(page);
      const zoom = Math.hypot(transform.a, transform.b) * transform.ratio;
      const worldCenter = { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
      const center = project(transform, worldCenter);
      const handle = project(transform, { x: shape.x - 18 / zoom, y: shape.y + shape.h + 18 / zoom });
      const drag = async degrees => {
        await page.mouse.move(x + handle.x, y + handle.y);
        await expect(surface).toHaveCSS('cursor', /^url\("data:image\/svg\+xml/);
        await page.mouse.down();
        await expect(surface).toHaveCSS('cursor', 'grabbing');
        const target = around(center, handle, degrees);
        await page.mouse.move(x + target.x, y + target.y, { steps: 6 });
        await expect.poll(async () => Math.abs((await paint(page))?.angle - degrees)).toBeLessThan(1);
      };

      await drag(56);
      const previewAngle = (await paint(page)).angle;
      const previewCenter = project(await paint(page), worldCenter);
      expect(previewCenter.x).toBeCloseTo(center.x, 3);
      expect(previewCenter.y).toBeCloseTo(center.y, 3);
      expect(writes).toHaveLength(0);
      expect((await readScene()).revision).toBe(baseRevision);
      // L’autre personne voit la forme tourner pendant le geste, sans qu’il s’enregistre.
      await expect.poll(async () => Math.abs((await paint(owner)).angle - previewAngle)).toBeLessThan(0.5);
      expect((await readScene()).revision).toBe(baseRevision);
      await page.screenshot({ path: testInfo.outputPath('apercu-rotation-poignee.png') });

      await page.evaluate(() => { window.__shapeRotationPointer.samples = []; });
      await page.mouse.up();
      await expect.poll(() => typeof releaseReceipt).toBe('function');
      await expect.poll(async () => (await readScene()).revision).toBe(baseRevision + 1);
      await expect.poll(async () => Math.abs((await paint(owner))?.angle - previewAngle)).toBeLessThan(0.5);
      expect(Math.abs((await paint(page)).angle - previewAngle)).toBeLessThan(0.5);
      releaseReceipt();
      await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
      const samples = await page.evaluate(() => {
        const probe = window.__shapeRotationPointer;
        const captured = probe.samples;
        probe.samples = null;
        return captured;
      });
      expect(samples.filter(angle => Math.abs(angle - previewAngle) >= 0.5), 'Paint angles between release and receipt')
        .toEqual([]);
      expect(writes).toHaveLength(1);
      expect((await readScene()).objects[0]).toMatchObject({ x: shape.x, y: shape.y, rotationActive: true });

      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(async () => (await readScene()).objects[0]).toEqual(shape);
      await expect.poll(async () => (await paint(page))?.angle).toBe(0);
      await drag(-36);
      await expect.poll(async () => Math.abs((await paint(owner)).angle + 36)).toBeLessThan(1);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect.poll(async () => (await paint(page))?.angle).toBe(0);
      await expect.poll(async () => (await paint(owner)).angle).toBe(0);
      await expect(toolbar).toBeVisible();
      await expectCommand(true);
      expect((await readScene()).revision).toBe(baseRevision + 2);
      expect(writes).toHaveLength(2);

      await drag(40);
      await grantByApi(owner, board.id, editorEmail, 'viewer');
      await expect.poll(async () => (await paint(page))?.angle).toBe(0);
      await page.mouse.up();
      await expect.poll(async () => (await paint(owner)).angle).toBe(0);
      await expect(toolbar).toHaveCount(0);
      await expectCommand(false);
      expect((await readScene()).revision).toBe(baseRevision + 2);
      expect(writes).toHaveLength(2);
    } finally { await ownerContext.close(); }
  });

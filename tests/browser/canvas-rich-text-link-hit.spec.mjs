import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const origin = 'https://canevif-text-links.example.test';
const labels = ['guide', 'bilan'];

test('a reader opens only the destination painted at the clicked or tapped word', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: true,
  });
  try {
    const requests = [];
    await context.route(`${origin}/**`, async route => {
      requests.push(route.request().url());
      await route.fulfill({ contentType: 'text/html', body: '<title>Destination de recette</title>' });
    });
    const reader = await context.newPage();
    await reader.addInitScript(words => {
      window.paintedLinks = {};
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
        const canvas = this.canvas;
        if (words.includes(text) && canvas instanceof HTMLCanvasElement && canvas.dataset.testid === 'board-canvas') {
          const metrics = this.measureText(text);
          const midpoint = this.getTransform().transformPoint(new DOMPoint(
            x + metrics.width / 2, y + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2,
          ));
          const bounds = canvas.getBoundingClientRect();
          window.paintedLinks[text] = {
            x: bounds.left + midpoint.x * bounds.width / canvas.width,
            y: bounds.top + midpoint.y * bounds.height / canvas.height,
          };
        }
        return Reflect.apply(fillText, this, [text, x, y, ...rest]);
      };
    }, labels);
    await registerByApi(page, 'Anne Liens de canevas');
    const email = await registerByApi(reader, 'Camille Lecture du canevas');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const text = 'Consulter le guide puis le bilan';
    const note = { id: randomUUID(), type: 'sticky', text, x: -145, y: -70, w: 290, h: 140 };
    const cover = { id: randomUUID(), type: 'rect', x: note.x, y: note.y, w: note.w, h: note.h, layer: 9, opacity: 0 };
    const runs = labels.map(label => {
      const start = text.indexOf(label);
      return { start, end: start + label.length, link: `${origin}/${label}` };
    });
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Liens actifs dans le texte',
      scene: { objects: [note, cover], textFormats: [{ objectId: note.id, format: { version: 1, label: { basis: text, runs } } }] },
    } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const startView = { x: 0, y: 0, zoom: 1 };
    expect((await page.request.put(`/api/boards/${id}/start-view`, { headers, data: startView })).status()).toBe(200);
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => reader.evaluate(words => words.every(word => {
      const point = window.paintedLinks[word];
      return point && document.elementFromPoint(point.x, point.y)?.getAttribute('data-testid') === 'board-canvas';
    }), labels)).toBe(true);

    const trigger = reader.getByRole('button', { name: 'Liens du texte', exact: true });
    const destinations = reader.getByRole('list', { name: 'Destinations du texte', exact: true });
    const guidePoint = () => reader.evaluate(() => window.paintedLinks.guide);
    const beforeDrag = await guidePoint();
    await reader.mouse.move(beforeDrag.x, beforeDrag.y);
    await reader.mouse.down();
    await reader.mouse.move(beforeDrag.x + 32, beforeDrag.y + 16, { steps: 4 });
    await reader.mouse.up();
    await expect(destinations).toHaveCount(0);
    expect(requests).toEqual([]);

    const { x, y } = await guidePoint();
    await reader.mouse.click(x, y);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(destinations.getByRole('link', { name: 'guide', exact: true })).toHaveAttribute('href', runs[0].link);
    await expect(destinations.getByRole('link')).toHaveCount(1);
    await expect(destinations.getByRole('link', { name: 'bilan', exact: true })).toHaveCount(0);
    expect(requests).toEqual([]);
    expect(context.pages()).toEqual([reader]);

    const [external] = await Promise.all([
      context.waitForEvent('page', { timeout: 7_500 }), destinations.getByRole('link', { name: 'guide', exact: true }).click(),
    ]);
    await expect(external).toHaveURL(runs[0].link);
    expect(requests).toEqual([runs[0].link]);
    await external.close();
    await reader.bringToFront();
    const second = await reader.evaluate(() => window.paintedLinks.bilan);
    await reader.touchscreen.tap(second.x, second.y);
    await expect(destinations.getByRole('link', { name: 'bilan', exact: true })).toHaveAttribute('href', runs[1].link);
    await expect(destinations.getByRole('link')).toHaveCount(1);
    expect(requests).toEqual([runs[0].link]);
    await trigger.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  } finally { await context.close(); }
});

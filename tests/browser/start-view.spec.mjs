import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { freeAreaCenter, openBoardSearch, register, registerByApi, share, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test('a saved starting view opens for readers while a direct object link still targets its object', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await context.newPage();
    const email = await register(reader, 'Julie Dubreuil');
    await register(page, 'Alex Morin');
    const first = { id: randomUUID(), type: 'sticky', x: 30, y: 30, w: 220, h: 150, text: 'Repère initial' };
    const later = { ...first, id: randomUUID(), x: 28700, y: 14000, text: 'Zone de travail distante' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Navigation de la revue', objects: [first, later] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const link = `/?board=${board.id}`;
    await page.goto(link);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^Zone de travail distante/ }).click();
    await expect(page.locator('.zoom-percent')).toHaveText('100%');
    await page.getByRole('button', { name: 'Augmenter le zoom', exact: true }).click();
    await expect(page.locator('.zoom-percent')).toHaveText('120%');
    const menu = page.getByRole('button', { name: 'Options du tableau', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Vue de départ' });
    await menu.click();
    await showBoardOptionsGroup(page, 'Affichage');
    await page.getByRole('button', { name: 'Vue de départ', exact: true }).click();
    await dialog.getByRole('button', { name: 'Enregistrer la vue actuelle' }).click();
    await expect(dialog).toHaveCount(0);
    const { startView } = await (await page.request.get(`/api/boards/${board.id}?metadata=1`)).json();
    expect(startView.zoom).toBe(1.2);
    expect(startView.x).toBeGreaterThan(28000);

    await reader.goto(link);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('120%');
    await reader.goto('/');
    await reader.goto(`${link}#object=${first.id}`);
    await showObjectProperties(reader);
    await expect(reader.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(first.text);
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');

    await menu.click();
    await showBoardOptionsGroup(page, 'Affichage');
    await page.getByRole('button', { name: 'Vue de départ', exact: true }).click();
    await dialog.getByRole('button', { name: 'Rétablir la vue d’ensemble' }).click();
    await expect(dialog).toHaveCount(0);
    // Elle a quitté le tableau à l’objet du lien : c’est là qu’il se rouvre. Sans cet endroit, la vue d’ensemble revient.
    await reader.goto('/');
    await reader.goto(link);
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await reader.goto('/');
    await reader.evaluate(() => localStorage.clear());
    await reader.goto(link);
    // Un contenu très étendu se montre en entier, plus bas que le zoom à la main.
    await expect(reader.locator('.zoom-percent')).toHaveText('4%');
  } finally { await context.close(); }
});

test('a direct object link centers the first drawing of board objects', async ({ page }) => {
  await registerByApi(page, 'Ouverture sur une note');
  const first = { id: randomUUID(), type: 'sticky', x: 40, y: 40, w: 200, h: 140, color: '#16c482', text: 'Repère distant' };
  const target = { ...first, id: randomUUID(), x: 6040, y: 2040, color: '#305f8c', text: 'Note à ouvrir' };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Premier dessin du lien', objects: [first, target] } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(({ colors, point }) => {
    const open = IDBFactory.prototype.open;
    const success = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess').set;
    IDBFactory.prototype.open = function (name, ...args) {
      const request = open.call(this, name, ...args);
      if (name === 'canevif-drafts') Object.defineProperty(request, 'onsuccess', {
        set(handler) {
          success.call(request, event => { window.releaseDraftRecovery = () => handler.call(request, event); });
        },
      });
      return request;
    };
    const prototype = CanvasRenderingContext2D.prototype;
    for (const method of ['fill', 'fillRect']) {
      const original = prototype[method];
      prototype[method] = function (...args) {
        const canvas = this.canvas;
        if (!window.firstBoardObjectPaint && canvas.dataset?.testid === 'board-canvas'
          && colors.includes(this.fillStyle) && canvas.clientWidth > 0) {
          const transform = this.getTransform();
          window.firstBoardObjectPaint = {
            color: this.fillStyle,
            zoom: transform.a * canvas.clientWidth / canvas.width,
            targetCenterX: (point.x * transform.a + transform.e) / canvas.width,
            targetCenterY: (point.y * transform.d + transform.f) / canvas.height,
          };
        }
        return original.apply(this, args);
      };
    }
  }, { colors: [first.color, target.color], point: { x: target.x + target.w / 2, y: target.y + target.h / 2 } });

  await page.goto(`/?board=${board.id}#object=${target.id}`);
  await expect.poll(() => page.evaluate(() => typeof window.releaseDraftRecovery)).toBe('function');
  await expect.poll(() => page.evaluate(() => Boolean(window.firstBoardObjectPaint))).toBe(true);
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  const paint = await page.evaluate(() => window.firstBoardObjectPaint);
  expect(paint.color).toBe(target.color);
  expect(paint.zoom).toBeCloseTo(1);
  const center = await freeAreaCenter(page);
  expect(paint.targetCenterX).toBeCloseTo(center.x / center.width);
  expect(paint.targetCenterY).toBeCloseTo(center.y / center.height);
  await page.evaluate(() => window.releaseDraftRecovery());
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect((await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(target.text);

  await page.goto('/');
  await page.goto(`/?board=${board.id}#object=${randomUUID()}`);
  await expect.poll(() => page.evaluate(() => typeof window.releaseDraftRecovery)).toBe('function');
  await expect.poll(() => page.evaluate(() => window.firstBoardObjectPaint?.zoom)).toBeLessThan(0.55);
  await page.evaluate(() => window.releaseDraftRecovery());
  await expect(page.getByText('Cet objet n’est plus disponible sur le tableau.')).toBeVisible();
});

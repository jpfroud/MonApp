import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, openBoardMenu, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });

async function open(page, scene) {
  await registerByApi(page, 'Anne Sans mouvement');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Fonts': '1' };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Moins d’animations', scene: { textFormats: [], ...scene } } });
  expect(imported.status()).toBe(201);
  await openAtStartView(page, (await imported.json()).board.id);
}

test('avec moins d’animations, la barre de dessin remplace les autres d’un coup', async ({ page }) => {
  await open(page, { objects: [] });
  // Dès l’image qui suit, rien de la barre du haut ne reste visible : ni bouton, ni icône.
  const leftovers = await page.evaluate(() => new Promise(resolve => {
    const app = document.getElementById('board-app');
    new MutationObserver((_, observer) => {
      if (!app.classList.contains('is-drawing')) return;
      observer.disconnect();
      requestAnimationFrame(() => resolve(Array.from(document.querySelectorAll('.board-header *'))
        .filter(node => getComputedStyle(node).visibility !== 'hidden').map(node => node.getAttribute('aria-label') ?? node.localName)));
    }).observe(app, { attributes: true, attributeFilter: ['class'] });
    document.querySelector('[aria-label="Dessiner (D)"]').click();
  }));
  expect(leftovers).toEqual([]);
});

test('avec moins d’animations, un sous-menu remplace la liste d’un coup sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { objects: [] });
  await expect((await openBoardMenu(page)).getByRole('button', { name: 'Navigation', exact: true })).toBeVisible();
  const leftovers = await page.evaluate(() => new Promise(resolve => {
    const menu = document.getElementById('board-options-panel');
    new MutationObserver((_, observer) => {
      if (!menu.hasAttribute('data-flyout')) return;
      observer.disconnect();
      requestAnimationFrame(() => resolve(Array.from(menu.firstElementChild.querySelectorAll('*'))
        .filter(node => getComputedStyle(node).visibility !== 'hidden').map(node => node.getAttribute('aria-label') ?? node.localName)));
    }).observe(menu, { attributes: true, attributeFilter: ['data-flyout'] });
    Array.from(menu.querySelectorAll('button')).find(node => node.textContent.trim() === 'Navigation').click();
  }));
  expect(leftovers).toEqual([]);
  await expect(page.getByRole('button', { name: 'Navigation', exact: true })).toBeHidden();
});

test('avec moins d’animations, le curseur d’un texte mis en forme reste fixe', async ({ page }) => {
  const text = { id: randomUUID(), type: 'text', x: -150, y: -40, w: 300, h: 60, text: 'Feuille de route', fontSize: 24 };
  const format = { version: 1, label: { basis: text.text, runs: [{ start: 0, end: 7, bold: true, family: 'serif' }] } };
  await open(page, { objects: [text], textFormats: [{ objectId: text.id, format }] });
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 - 10 } });
  await canvas.press('Enter');
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  const caret = page.locator('.canevif-canvas__caret-layer > i');
  await expect(caret).toHaveCount(1);
  const shades = await caret.evaluate(node => new Promise(resolve => {
    const seen = [];
    requestAnimationFrame(function sample() {
      seen.push(getComputedStyle(node).opacity);
      if (seen.length < 60) requestAnimationFrame(sample);
      else resolve(Array.from(new Set(seen)));
    });
  }));
  expect(shades).toEqual(['1']);
});

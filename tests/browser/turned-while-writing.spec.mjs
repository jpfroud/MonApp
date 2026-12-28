import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

const upright = { width: 390, height: 844 }, lying = { width: 844, height: 390 };
test.use({ viewport: upright, hasTouch: true, serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', locale: 'fr-FR' });
const editor = page => page.locator('.canevif-canvas__editor:not([data-typing-field])');

async function board(page, objects) {
  await registerByApi(page, 'Anne Rotation');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Rotation', objects } })).json();
  await openAtStartView(page, id);
  return { id, view: () => page.evaluate(id => { const key = Object.keys(localStorage).find(name => name.startsWith('canevif:last-views:')); return key && JSON.parse(localStorage.getItem(key))[id]?.slice(0, 3); }, id) };
}
/** L’éditeur se voit en entier, entre les barres du haut et du bas. */
async function shown(page, middle = false) {
  await expect.poll(() => editor(page).evaluate((field, middle) => {
    const box = field.getBoundingClientRect();
    const points = [[box.x + box.width / 2, box.y + box.height / 2], ...middle ? [] : [[box.x + 6, box.y + 6], [box.right - 6, box.y + 6], [box.x + box.width / 2, box.bottom - 6]]];
    return points.every(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight
      && document.elementFromPoint(x, y) === field);
  }, middle)).toBe(true);
}

test('tourner le téléphone en écrivant dans un post-it du bas garde l’éditeur visible (H20)', async ({ page }) => {
  await board(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: 170, w: 160, h: 160, text: 'En bas', color: '#fff1a5' }]);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 240);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' encore');
  await page.setViewportSize(lying);
  await shown(page);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue(/encore/u);
  await page.setViewportSize(upright);
  await shown(page);
});

test('tourner pendant la saisie d’un post-it neuf : toucher le vide rend la vue d’avant (H120)', async ({ page }) => {
  const { view } = await board(page, [{ id: randomUUID(), type: 'sticky', x: -160, y: -300, w: 80, h: 80, text: 'Repère', color: '#fff1a5' }]);
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).tap();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Neuf');
  await page.waitForTimeout(400);
  await page.setViewportSize(lying);
  // Couché, la place au-dessus du clavier est plus basse que la note : son milieu, où l’on écrit, se voit.
  await shown(page, true);
  await page.waitForTimeout(300);
  await page.touchscreen.tap(lying.width - 120, 150);
  await expect(editor(page)).toHaveCount(0);

  await expect.poll(async () => { const [x, y, zoom] = await view() ?? []; return Math.abs(x) < 12 && Math.abs(y) < 40 && Math.abs(zoom - 1) < .01; }).toBe(true);
});

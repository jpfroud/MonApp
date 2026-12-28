import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const canvas = page => page.getByTestId('board-canvas');

async function board(page, objects, hold) {
  const messages = { hold };
  // Chaque écriture met un moment à partir, comme sur un réseau lent.
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(message => { if (messages.hold) setTimeout(() => server.send(message), messages.hold); else server.send(message); });
  });
  await registerByApi(page, 'Anne Départ');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Départ', objects } })).json();
  await openAtStartView(page, id);
  return { id, messages };
}
const texts = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ text }) => text);
const point = async (page, x, y) => { const box = await canvas(page).boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };

test('« Mes tableaux » cliqué juste après une phrase part au premier clic, texte enregistré (H72)', async ({ page }) => {
  const { id } = await board(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text: '' }], 400);
  await page.mouse.dblclick(...await point(page, 0, 0));
  await expect(page.locator('.canevif-canvas__editor:not([data-typing-field])')).toBeFocused();
  await page.keyboard.type('Une phrase');
  await page.locator('.home-mark').click();
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBeNull();
  expect(await texts(page, id)).toEqual(['Une phrase']);
});

for (const [name, object] of Object.entries({
  carte: { type: 'card', x: -120, y: -80, w: 240, h: 160, text: 'Titre' },
  zone: { type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Titre' },
  connecteur: { type: 'connector', x: -200, y: 0, w: 400, h: 1, text: 'Titre' },
})) test(`Précédent pendant une saisie dans un objet « ${name} » prévient, et le texte reste (H71)`, async ({ page }) => {
  await registerByApi(page, 'Anne Retour');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Retour', objects: [{ id: randomUUID(), ...object }] } })).json();
  await page.goto('/');
  await page.evaluate(id => { location.hash = ''; history.pushState(null, '', `/?board=${id}`); dispatchEvent(new PopStateEvent('popstate')); }, id);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await canvas(page).focus();
  await page.keyboard.press('Alt+Home');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement.matches('textarea, input, [contenteditable="true"]'))).toBe(true);
  await page.keyboard.type(' et la suite');
  await page.evaluate(() => history.back());
  await expect(page.getByRole('status').filter({ hasText: 'avant de quitter le tableau' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('board')).toBe(id);
  expect(await page.evaluate(() => document.activeElement.value ?? document.activeElement.textContent)).toContain('et la suite');
});

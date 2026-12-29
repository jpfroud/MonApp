import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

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
  // L’accueil doit écouter l’adresse avant qu’elle change.
  await expect(page.getByText('Retour', { exact: true }).first()).toBeVisible();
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

for (const [name, act] of [
  ['supprime la note', async owner => { await owner.mouse.click(...await point(owner, 0, 0)); await owner.keyboard.press('Delete'); await expect.poll(() => texts(owner, new URL(owner.url()).searchParams.get('board'))).toEqual([]); }],
  ['retire l’accès', async (owner, id, email) => expect((await owner.request.delete(`/api/boards/${id}/share?email=${encodeURIComponent(email)}`)).ok()).toBe(true)],
]) test(`« Mes tableaux » cliqué pendant que quelqu’un ${name} : la page reste, le texte est rendu`, async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  try {
    const owner = await context.newPage();
    const [, email] = [await registerByApi(owner, 'Camille Propriétaire'), await registerByApi(page, 'Anne Refus')];
    const note = { id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text: 'Avant' };
    const { board: { id } } = await (await owner.request.post('/api/boards/import', { data: { name: 'Refus', objects: [note] } })).json();
    await grantByApi(owner, id, email, 'editor');
    await openAtStartView(owner, id);
    let hold = 0;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const server = route.connectToServer();
      // Le direct du serveur prend du retard : la page ne sait pas encore ce que l’autre vient de faire.
      server.onMessage(message => { if (hold) setTimeout(() => route.send(message), hold); else route.send(message); });
      route.onMessage(message => { if (hold) setTimeout(() => server.send(message), hold); else server.send(message); });
    });
    await openAtStartView(page, id, undefined, owner);
    await page.mouse.dblclick(...await point(page, 0, 0));
    await expect(page.locator('.canevif-canvas__editor:not([data-typing-field])')).toBeFocused();
    await page.keyboard.type(' et ma phrase');
    // Retiré avant le clic, l’accès aurait déjà fermé le tableau : il l’est pendant l’attente.
    const after = name === 'retire l’accès';
    hold = after ? 700 : 900;
    if (!after) await act(owner, id, email);
    await page.locator('.home-mark').click();
    if (after) await act(owner, id, email);
    await page.waitForTimeout(2500);
    expect(new URL(page.url()).searchParams.get('board')).toBe(id);
    const kept = await page.evaluate(() => [...document.querySelectorAll('textarea, input')].map(({ value }) => value).join(' ') + document.body.innerText);
    expect(kept).toContain('et ma phrase');
  } finally { await context.close(); }
});

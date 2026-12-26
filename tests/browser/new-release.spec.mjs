import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

// Le service worker répondrait avant l’essai, qui joue ici le serveur mis à jour.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const card = page => page.locator('.new-release-card');
const told = 'Une nouvelle version de Canevif est disponible.';
/** Le serveur est mis à jour : l’accueil nomme un autre fichier. Les navigations, elles, gardent la vraie page. */
async function updated(page) {
  let reads = 0;
  await page.route(url => url.pathname === '/', async route => {
    if (route.request().isNavigationRequest()) return route.fallback();
    reads++;
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="module" src="/assets/index-NEUFneu1.js"></script>' });
  });
  return () => reads;
}
/**
 * Horloge jouée, et suivi du minuteur du prochain relevé : la page ne le pose qu’après avoir lu la réponse du précédent. Avancer l’horloge
 * avant, c’est sauter par-dessus un minuteur qui n’existe pas encore ; le relevé attendu ne viendrait que douze minutes plus tard.
 */
async function playClock(page) {
  await page.clock.install();
  await page.addInitScript(() => {
    const set = window.setTimeout, clear = window.clearTimeout;
    const checks = new Set();
    window.checkPlanned = () => checks.size === 1;
    window.setTimeout = (act, delay, ...rest) => {
      if (!(delay >= 10 * 60_000 && delay <= 12 * 60_000)) return set(act, delay, ...rest);
      const id = set(() => { checks.delete(id); act(...rest); }, delay);
      checks.add(id);
      return id;
    };
    window.clearTimeout = id => { checks.delete(id); clear(id); };
  });
}
/** Un relevé toutes les dix à douze minutes. */
async function nextCheck(page, reads, wanted) {
  await expect.poll(() => page.evaluate(() => window.checkPlanned())).toBe(true);
  await page.clock.fastForward(12 * 60_000 + 1000);
  await expect.poll(reads).toBe(wanted);
}

test('une page à jour ne dit rien, et une page dépassée l’apprend au second relevé, sans perdre une saisie', async ({ page }) => {
  await playClock(page);
  await registerByApi(page, 'Anne Version');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -100, y: -100, w: 200, h: 200 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Mise à jour', objects: [note] } })).json();
  await openAtStartView(page, board.id);
  const saved = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === note.id).text;
  let real = 0;
  page.on('response', response => { if (new URL(response.url()).pathname === '/' && !response.request().isNavigationRequest()) real++; });
  await nextCheck(page, () => real, 1);
  await nextCheck(page, () => real, 2);
  await expect(card(page)).toHaveCount(0);

  const reads = await updated(page);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  const field = page.locator('.canevif-canvas__editor');
  await expect(field).toBeFocused();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' en cours');
  await nextCheck(page, reads, 1);
  await expect(card(page)).toHaveCount(0);
  await nextCheck(page, reads, 2);
  await expect(card(page)).toContainText(told);
  await expect(field).toBeFocused();
  await page.keyboard.type(' de frappe');
  await expect(field).toHaveValue('Idée en cours de frappe');

  await Promise.all([page.waitForEvent('load'), card(page).getByRole('button', { name: 'Recharger', exact: true }).click()]);
  await expect.poll(saved).toBe('Idée en cours de frappe');
  await expect(card(page)).toHaveCount(0);
});

test('un travail pas encore enregistré retient le rechargement, et « Plus tard » suffit pour cette page', async ({ page }) => {
  await playClock(page);
  await registerByApi(page, 'Bruno Version');
  await page.goto('/');
  await expect(page.locator('#create-board')).toBeVisible();
  const reads = await updated(page);
  await nextCheck(page, reads, 1);
  await nextCheck(page, reads, 2);
  await page.evaluate(() => {
    window.still = true;
    window.hold = event => event.preventDefault();
    window.addEventListener('beforeunload', window.hold);
  });
  const reload = card(page).getByRole('button', { name: 'Recharger', exact: true });
  await reload.click();
  await expect(card(page)).toContainText('Un texte ou un travail n’est pas encore enregistré. Recharger peut le perdre.');
  expect(await page.evaluate(() => window.still)).toBe(true);
  await page.evaluate(() => window.removeEventListener('beforeunload', window.hold));
  await card(page).getByRole('button', { name: 'Plus tard', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await page.clock.fastForward(40 * 60_000);
  await page.waitForTimeout(300);
  expect(reads()).toBe(2);
  await expect(card(page)).toHaveCount(0);
});

test('un fichier qui n’est plus servi se dit aussitôt', async ({ page }) => {
  await page.route(/\/assets\/HelpPage-[\w-]{8}\.js$/u, route => route.fulfill({ status: 404, body: '' }));
  await page.goto('/aide');
  await expect(page.getByRole('alert')).toContainText('L’aide n’a pas pu être chargée.');
  await expect(card(page)).toContainText(told);
});

test('un fichier manquant dès l’ouverture, avant le premier affichage, se dit aussi', async ({ page }) => {
  // Après la lecture des scripts et avant que l’interface se monte : l’ordre qu’un navigateur rapide donne parfois à l’essai précédent.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    window.early = !document.querySelector('.new-release');
    window.dispatchEvent(new Event('vite:preloadError'));
  }));
  await page.goto('/aide');
  await expect(page.locator('.new-release')).toBeAttached();
  expect(await page.evaluate(() => window.early)).toBe(true);
  await expect(card(page)).toContainText(told);
});

test('un texte commencé retient le rechargement, et sans service la page reste ouverte', async ({ page }) => {
  await registerByApi(page, 'Chloé Version');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -100, y: -100, w: 200, h: 200 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Commentaire', objects: [note] } })).json();
  await openAtStartView(page, board.id);
  const lost = () => page.evaluate(() => { window.still = true; window.dispatchEvent(new Event('vite:preloadError')); });
  let down = true;
  await page.route(url => url.pathname === '/', route => down && !route.request().isNavigationRequest() ? route.abort() : route.fallback());
  await lost();
  await page.waitForTimeout(300);
  await expect(card(page)).toHaveCount(0);
  down = false;
  await lost();
  await expect(card(page)).toContainText(told);

  await page.evaluate(() => { const area = document.createElement('textarea'); area.id = 'essai'; document.querySelector('#root').append(area); });
  await page.locator('#essai').fill('Trois paragraphes');
  await card(page).getByRole('button', { name: 'Recharger', exact: true }).click();
  await expect(card(page)).toContainText('Recharger peut le perdre.');
  await expect(page.locator('#essai')).toHaveValue('Trois paragraphes');
  down = true;
  const anyway = card(page).getByRole('button', { name: 'Recharger quand même', exact: true });
  await anyway.click();
  await expect(card(page)).toContainText('Canevif ne répond pas. Réessayez dans un instant.');
  expect(await page.evaluate(() => window.still)).toBe(true);
  down = false;
  await page.locator('#essai').fill('');
  await Promise.all([page.waitForEvent('load'), card(page).getByRole('button', { name: 'Recharger', exact: true }).click()]);
});

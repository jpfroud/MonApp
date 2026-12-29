import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { openBoardSearch, showObjectProperties } from './support.mjs';

const live = view => expect(view.locator('#connection-status')).toContainText('En direct');
const drafts = page => page.evaluate(async () => {
  const database = await new Promise((resolve, reject) => {
    const opening = indexedDB.open('canevif-drafts');
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const reading = database.transaction('operations').objectStore('operations').getAll();
      reading.onsuccess = () => resolve(reading.result.map(row => row.ciphertext instanceof ArrayBuffer));
      reading.onerror = () => reject(reading.error);
    });
  } finally { database.close(); }
});
const keys = page => page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].sort());

test('leaving the account erases what the browser remembers of it, and keeps unsent work for its author', async ({ page }) => {
  const credentials = { name: 'Départ', email: `${randomUUID()}@example.test`, password: randomUUID() };
  const registered = await page.request.post('/api/auth/register', { data: credentials });
  const { id } = (await registered.json()).user;
  const created = await page.request.post('/api/boards/import', { data: { name: 'Traces',
    objects: [{ id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 150, h: 100, text: 'Initiale' }] } });
  const { board } = await created.json();
  // Une écriture partie de la page n’arrive pas : elle attend dans ce navigateur.
  let reaches = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(message => { if (reaches || JSON.parse(String(message)).type !== 'op') server.send(message); });
  });
  await page.goto(`/?board=${board.id}`);
  await live(page);
  const mine = async () => (await keys(page)).filter(key => key.includes(id));
  await expect.poll(mine).toContain(`canevif:recent-boards:${id}`);
  // Ce que d’autres écrans gardent, et ce qui doit rester.
  await page.evaluate(({ id, boardId }) => {
    localStorage.setItem(`canevif:comment-reads:${id}:${boardId}`, '{}');
    localStorage.setItem(`canevif:mind-map-folds:${id}:${boardId}`, '["noeud"]');
    localStorage.setItem(`canevif:first-steps:${id}`, 'seen');
    localStorage.setItem('canevif:recent-boards:autre-compte', '{}');
    localStorage.setItem(`canevif.actions:${id}`, '[]');
    localStorage.setItem(`canevif.emoji.v1:${id}`, '{}');
    localStorage.setItem(`monapp:recent-boards:${id}`, '{}');
    localStorage.setItem(`canevif.eraser.v1:${id}`, '{}');
    sessionStorage.setItem(`canevif-sites-ouverts:${id}`, '["https://example.test"]');
  }, { id, boardId: board.id });

  const other = await page.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('button', { name: 'Mon compte', exact: true })).toBeVisible();

  await (await openBoardSearch(page)).locator('.outline-list').getByRole('button', { name: 'Initiale Post-it', exact: true }).click();
  await showObjectProperties(page);
  const text = page.getByRole('textbox', { name: 'Texte', exact: true });
  await text.fill('Pas encore envoyé');
  await text.press('Tab');
  await expect.poll(() => drafts(page)).toEqual([true]);

  await page.goto('/');
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(page.getByRole('button', { name: 'Se connecter' }).first()).toBeVisible();
  await expect(other.getByRole('button', { name: 'Se connecter' }).first()).toBeVisible();
  const remaining = async view => (await keys(view)).filter(key => key.includes(id)).sort();
  const kept = [`canevif.eraser.v1:${id}`, `canevif:first-steps:${id}`];
  await expect.poll(() => remaining(page)).toEqual(kept);
  await expect.poll(() => remaining(other)).toEqual(kept);
  const left = await keys(page);
  expect(left).toContain('canevif:recent-boards:autre-compte');
  expect(left).toContain(`canevif.eraser.v1:${id}`);
  expect(await drafts(page)).toEqual([true]);

  reaches = true;
  await page.getByLabel('Adresse e-mail').fill(credentials.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(credentials.password);
  await page.locator('form').getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mon compte', exact: true })).toBeVisible();
  await page.goto(`/?board=${board.id}`);
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].text).toBe('Pas encore envoyé');
  await expect.poll(() => drafts(page)).toEqual([]);
});

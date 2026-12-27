// Le niveau d’un verrou se change en deux écritures : quitter l’objet entre les deux ne le laisse jamais libre.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const levels = { member: 'Tout membre peut déverrouiller', facilitator: 'Seuls les animateurs peuvent déverrouiller' };

for (const [from, to, presents] of [['member', 'facilitator'], ['facilitator', 'member'], ['member', 'facilitator', true]]) test(`verrou changé puis ${presents ? 'présentation lancée' : 'objet quitté'} aussitôt : ${levels[from]} → ${levels[to]}`, async ({ page }) => {
  await registerByApi(page, 'Anne Verrou');
  const id = randomUUID();
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Verrous', objects: [
    { id, type: 'sticky', x: -80.4, y: -80.2, w: 160, h: 160, text: 'Ici', locked: true },
    { id: randomUUID(), type: 'sticky', x: 250.3, y: 120.1, w: 160, h: 160, text: 'Ailleurs' },
    { id: randomUUID(), type: 'frame', x: -420.7, y: 150.3, w: 300, h: 180, text: 'Étape' }] } })).json();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const mode = async () => {
    const { locked = false } = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id);
    return locked ? (await (await page.request.get(`/api/boards/${board.id}/object-lock/${id}`, { headers: { 'X-Canevif-Account': user.id } })).json()).mode : 'open';
  };
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const choose = async level => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
    await page.getByRole('menuitemradio', { name: levels[level], exact: true }).or(page.getByRole('menuitem', { name: levels[level], exact: true })).or(page.getByRole('button', { name: levels[level], exact: true })).click();
  };
  if (from === 'facilitator') { await choose(from); await expect.poll(mode).toBe('facilitator'); await undoReady(page); await page.keyboard.press('Escape'); }
  const start = await mode();
  // Un serveur lointain : chaque réponse met un quart de seconde.
  await page.route('**/object-lock/**', async route => { await new Promise(resolve => { setTimeout(resolve, 250); }); await route.continue(); });
  await choose(to);
  await page.waitForTimeout(350);
  if (presents) await page.getByRole('button', { name: 'Présenter', exact: true }).click();
  else await page.mouse.click(box.x + box.width / 2 + 330, box.y + box.height / 2 + 200);
  await page.waitForTimeout(2500);
  expect((await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.text === 'Ailleurs').locked ?? false).toBe(false);
  const last = await mode();
  expect(last).toBe(to === 'member' ? 'ordinary' : 'facilitator');
  if (presents) return;
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(mode).toBe(start);
});

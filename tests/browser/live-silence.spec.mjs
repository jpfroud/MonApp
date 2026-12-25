/** Un pod figé garde ses liaisons ouvertes et ne dit plus rien (lot 44, étape D8) : la page s’en va d’elle-même, et ne perd ni ne double rien. */
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.setTimeout(90_000);

const live = page => page.locator('#connection-status');
const objectsOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
async function newBoard(page) {
  await registerByApi(page, 'Camille');
  return (await (await page.request.post('/api/boards', { data: { name: 'Pod figé' } })).json()).board.id;
}

test('une liaison qui se tait pendant qu’une écriture attend est remplacée, et l’écriture passe une seule fois', async ({ page }) => {
  const id = await newBoard(page);
  let arrivals = 0;
  let frozen = false;
  const sent = [];
  await page.routeWebSocket(url => url.pathname === `/api/boards/${id}/live`, downstream => {
    const first = ++arrivals === 1;
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => { if (String(wire).includes('"type":"op')) sent.push(arrivals); if (!first || !frozen) upstream.send(wire); });
    upstream.onMessage(wire => { if (!first || !frozen) downstream.send(wire); });
  });
  await page.goto(`/?board=${id}`);
  await expect(live(page)).toContainText('En direct');
  frozen = true;
  // Rien n’attend : le silence est normal, la liaison reste.
  await page.waitForTimeout(3000);
  expect(arrivals).toBe(1);
  await page.keyboard.press('Control+/');
  await page.keyboard.type('ajouter 1 post-it');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(await objectsOf(page, id)).toHaveLength(0);
  await expect.poll(() => arrivals, { timeout: 30_000 }).toBe(2);
  await expect(live(page)).toContainText('En direct');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  await page.reload();
  await expect(live(page)).toContainText('En direct');
  expect(await objectsOf(page, id)).toHaveLength(1);
});

test('une liaison qui ne s’ouvre pas est abandonnée, et la suivante sert', async ({ page }) => {
  const id = await newBoard(page);
  let arrivals = 0;
  // Un pod figé accepte la connexion et ne répond jamais à la demande d’ouverture.
  await page.addInitScript(() => {
    const Real = window.WebSocket;
    let first = true;
    window.WebSocket = class extends Real {
      constructor(url, protocols) {
        const mute = first && String(url).includes('/live');
        if (mute) first = false;
        super(url, protocols);
        if (mute) {
          Object.defineProperty(this, 'readyState', { get: () => 0 });
          for (const name of ['open', 'message']) this.addEventListener(name, event => event.stopImmediatePropagation());
        }
      }
    };
  });
  page.on('websocket', socket => { if (socket.url().includes('/live')) arrivals++; });
  await page.goto(`/?board=${id}`);
  await expect.poll(() => arrivals).toBe(1);
  await expect(live(page)).not.toContainText('En direct');
  await expect(live(page)).toContainText('En direct', { timeout: 30_000 });
  expect(arrivals).toBe(2);
});

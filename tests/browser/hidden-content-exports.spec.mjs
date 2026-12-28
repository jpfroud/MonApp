import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openExport, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 200, h: 140 });
async function json(response, status = 200) {
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

test('« Tout le tableau » s’arrête aux limites du canevas, sauf si la personne les a levées', async ({ page }) => {
  await registerByApi(page, 'Lou Limites');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Canevas borné',
    objects: [note('Dedans', -100, -70), note('Dehors', 4000, 0)] } }), 201);
  const path = `/api/boards/${board.id}`;
  const { draftScope } = await json(await page.request.get(path));
  await json(await page.request.patch(`${path}/appearance/canvas-bounds`, { headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 640, height: 480 }, draftScope } }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const svg = async () => {
    await openExport(page, 'Exporter en SVG');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page.getByRole('dialog', { name: 'Exporter', exact: true }), 'Exporter en SVG').click()]);
    return readFile(await file.path(), 'utf8');
  };
  const bounded = await svg();
  expect(bounded).toContain('Dedans');
  expect(bounded).not.toContain('Dehors');
  const [width] = /viewBox="[^"]* ([\d.]+) [\d.]+"/u.exec(bounded).slice(1).map(Number);
  expect(width).toBeLessThanOrEqual(640);
});

test('un tableau réservé ne laisse pas un lecteur exporter les votes, qu’il lit toujours', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(page, 'Nora Vote'), registerByApi(reader, 'Camille Lecture')]);
    const [{ user }, { user: member }] = [await json(await page.request.get('/api/auth/me')), await json(await reader.request.get('/api/auth/me'))];
    const headers = { 'X-Canevif-Account': user.id };
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Espace réservé' } }), 201);
    const root = `/api/organizations/${organization.id}`;
    const { space } = await json(await page.request.post(`${root}/spaces`, { data: { name: 'Salon' } }), 201);
    const { token } = await json(await page.request.post(`${root}/invites`), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${member.id}`, { data: { role: 'viewer' } }));
    const label = { id: 'reserve', name: 'Réservé', description: '', color: 'red', guidelineUrl: null, restrictReplication: true };
    const { state } = await json(await page.request.put(`${root}/classification`, { headers, data: { expectedVersion: 0, catalog: { labels: [label], defaultId: label.id } } }));
    await json(await page.request.post(`${root}/classification/publish`, { headers, data: { expectedVersion: state.version } }));
    const { board } = await json(await page.request.post('/api/boards', { data: { name: 'Vote réservé', spaceId: space.id } }), 201);
    const path = `/api/boards/${board.id}`;
    await page.goto(`/?board=${board.id}`);
    const connection = new URL(`${path}/live`, baseURL).href.replace('http', 'ws');
    await page.evaluate(({ connection, object }) => new Promise((resolve, reject) => {
      const socket = new WebSocket(connection);
      socket.onerror = reject;
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op: { id: crypto.randomUUID(), kind: 'create', object } }));
        if (message.type === 'op') { socket.close(); resolve(); }
        if (message.type === 'error') reject(new Error(message.code));
      };
    }), { connection, object: note('Idée réservée', 0, 0) });
    await expect.poll(async () => (await json(await page.request.get(path))).objects.map(({ text }) => text)).toContain('Idée réservée');
    const { objects: [idea] } = await json(await page.request.get(path));
    const vote = data => page.request.post(`${path}/voting`, { headers, data });
    const id = randomUUID();
    await json(await vote({ action: 'start', id, name: 'Choix', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null }));
    await json(await vote({ action: 'vote', id, expectedVersion: 0, votes: [idea.id] }));
    await json(await vote({ action: 'close', id }));
    for (const [view, exports] of [[page, 1], [reader, 0]]) {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
      await button(await showBoardOptionsGroup(view, 'Atelier'), 'Résultats des votes').click();
      const results = view.getByRole('dialog', { name: 'Résultats des votes', exact: true });
      await expect(results).toContainText('Idée réservée');
      await expect(button(results, 'Exporter en CSV')).toHaveCount(exports);
    }
  } finally {
    await context.close();
  }
});

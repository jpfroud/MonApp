import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { continueAsEditor, plannedBoard } from './planned-board.mjs';
import { openAtStartView, openExport, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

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

test('un export par zone et une partie choisie s’arrêtent aussi aux limites du canevas', async ({ page }) => {
  await registerByApi(page, 'Lou Zones');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const zone = (id, x, text) => ({ id, type: 'frame', x, y: -200, w: 500, h: 300, text });
  const [near, far] = [randomUUID(), randomUUID()];
  // Le canevas va de -320 à 320 : la première zone le dépasse à droite, la seconde est dehors.
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Zones bornées', objects: [zone(near, 0, 'À cheval'), zone(far, 4000, 'Zone dehors'),
    { ...note('Dedans', 60, -100), frameParentId: near }, { ...note('Dépasse', 380, -100), frameParentId: near }, { ...note('Dehors', 4100, -100), frameParentId: far }] } }), 201);
  const path = `/api/boards/${board.id}`;
  const { draftScope } = await json(await page.request.get(path));
  await json(await page.request.patch(`${path}/appearance/canvas-bounds`, { headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 640, height: 480 }, draftScope } }));
  let view;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => { const message = JSON.parse(String(payload)); if (message.type === 'view') ({ view } = message); }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view?.zoom).toBeGreaterThan(0);
  // Par son titre, sur le canevas : la recherche mène à la zone et lève les limites qu’elle dépasse.
  const surface = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(surface.x + surface.width / 2 + (30 - view.x) * view.zoom, surface.y + surface.height / 2 + (-212 - view.y) * view.zoom);
  const properties = await showObjectProperties(page, 'Exporter la zone');
  const [picture] = await Promise.all([page.waitForEvent('download'), button(properties, 'Exporter la zone en SVG').click()]);
  const svg = await readFile(await picture.path(), 'utf8');
  expect(svg).toContain('Dedans');
  expect(svg).not.toContain('Dépasse');
  expect(Number(/viewBox="[^"]* ([\d.]+) [\d.]+"/u.exec(svg)[1])).toBe(320);

  await openExport(page, 'Exporter en PDF');
  const dialog = page.getByRole('dialog', { name: 'Exporter', exact: true });
  await dialog.locator('input[name="export-content"][value="zones"]').check();
  const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Exporter les zones en PDF').click()]);
  const pdf = await readFile(await file.path(), 'latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/gu)).toHaveLength(1);
});

test('le double d’une carte sous une étape masquée sort aussi vide qu’à l’écran', async ({ page }) => {
  await registerByApi(page, 'Lou Carte');
  const card = (x, fields) => ({ id: randomUUID(), type: 'card', x, y: -100, w: 260, h: 160, ...fields });
  const area = { id: randomUUID(), type: 'frame', text: 'Étape', x: -450, y: -160, w: 320, h: 260 };
  const source = card(-420, { text: 'Réponse gardée', frameParentId: area.id }), mirror = card(80, { cardMirrorOf: source.id });
  const beside = note('Voisin', 80, 120);
  const board = await plannedBoard(page, [area, source, mirror, beside], [area]);
  await openAtStartView(page, board.id);
  const save = async (dialog, name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, name).click()]);
    return (await readFile(await file.path(), 'utf8')).replace(/<[^>]+>/gu, ' ');
  };
  const surface = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [surface.x + surface.width / 2 + x, surface.y + surface.height / 2 + y];
  const selection = async () => {
    await page.keyboard.press('Escape');
    await page.mouse.click(...at(180, 190));
    await page.keyboard.down('Shift'); await page.mouse.click(...at(210, -20)); await page.keyboard.up('Shift');
    return save(await openExport(page, 'Exporter la sélection en SVG'), 'Exporter la sélection en SVG');
  };
  const part = async () => {
    const dialog = await openExport(page, 'Exporter en SVG');
    await dialog.getByRole('radio', { name: 'Une partie à cadrer' }).check();
    await button(dialog, 'Cadrer la partie').click();
    await page.mouse.move(...at(40, -130));
    await page.mouse.down();
    await page.mouse.move(...at(400, 290), { steps: 4 });
    await page.mouse.up();
    await button(page, 'Garder ce cadre').click();
    return save(dialog, 'Exporter cette partie en SVG');
  };
  for (const file of [selection, part]) expect(await file()).toContain('gardée');
  await board.cover('hide', area);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
  // Qui anime peut révéler l’étape : ses exports la gardent.
  for (const file of [selection, part]) expect(await file()).toContain('gardée');
  // Une personne qui modifie sans animer ne l’obtient pas.
  await continueAsEditor(page, board.id);
  for (const file of [selection, part]) {
    const text = await file();
    expect(text).toContain('Voisin');
    expect(text).not.toContain('gardée');
  }
});

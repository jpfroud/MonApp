import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { readTableExtras, writeTableExtras } from '../../server/table-extras.mjs';
import { textHash, writeStyledWords } from '../../src/table-cells/table-words.ts';
import { createBoardByApi, grantByApi, registerByApi, withoutGuides } from './support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const sentence = 'Voir le guide ce soir';
const table = () => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 640, h: 224, stroke: '#c9ccd8', strokeWidth: 1, fontSize: 20,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'Note'], [sentence, ''], ['Affiche', '']])}`,
  points: [{ x: 9500 * 256 + 1, y: 1 }, ...writeTableExtras({ w: writeStyledWords(new Map([['1:0', { hash: textHash(sentence), runs: [{ start: 8, end: 13, link: 'https://exemple.fr/guide' }] }]])) })] });
async function imported(page, object, more = {}) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Mots', objects: [object], ...more } });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 320, y: 112, zoom: 1.5 } });
  return id;
}
async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('dans une copie liée, un mot en lien s’ouvre comme dans l’original', async ({ page }) => {
  await registerByApi(page, 'Mira Copie');
  const { user } = await (await page.request.get('/api/auth/me')).json(), object = table();
  const source = await imported(page, object), target = await createBoardByApi(page, 'Copie');
  const { draftScope } = await (await page.request.get(`/api/boards/${target}`)).json(), marker = randomUUID();
  expect((await page.request.post(`/api/boards/${target}/synced-copies`, { headers: { 'X-Canevif-Account': user.id },
    data: { id: marker, sourceBoardId: source, sourceObjectId: object.id, draftScope, x: 0, y: 0 } })).status()).toBe(201);
  await page.request.put(`/api/boards/${target}/start-view`, { data: { x: 320, y: 112, zoom: 1.5 } });
  await open(page, target);
  const link = page.getByRole('link', { name: 'guide', exact: true });
  // Le tableau, 960 × 336 à l’écran, est au milieu de la page.
  await expect(async () => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    const [left, top] = [box.x + box.width / 2 - 480, box.y + box.height / 2 - 168];
    for (const x of [120, 130, 140, 150]) { await page.mouse.click(left + x, top + 112 + 26); if (await link.count()) break; }
    await expect(link).toHaveAttribute('href', /view=cell-link/u, { timeout: 500 });
  }).toPass({ timeout: 25_000 });
  // Le serveur revérifie le lien avant d’y conduire.
  const answer = await page.request.get(await link.getAttribute('href'), { maxRedirects: 0 });
  expect(answer.status()).toBeGreaterThanOrEqual(300);
  expect(answer.status()).toBeLessThan(400);
  expect(answer.headers().location).toBe('https://exemple.fr/guide');
});

test('aux colonnes typées, mettre un mot en gras n’efface pas la vue que quelqu’un ajoute au même instant', async ({ page, browser }) => {
  await registerByApi(page, 'Anne Typée');
  const object = table();
  const id = await imported(page, object, { tableFields: [{ objectId: object.id, fields: ['text', 'date'].map(kind => ({ id: randomUUID(), kind })) }],
    tableRowLayouts: [{ objectId: object.id, rowLayout: { ids: [randomUUID(), randomUUID()], edges: [] } }] });
  let held;
  // Ce que le serveur annonce à cette page attend : elle met en forme sans connaître la vue de l’autre.
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    route.connectToServer().onMessage(message => { if (held) held.push(() => route.send(message)); else route.send(message); });
  });
  await open(page, id);
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await open(other, id);
  const box = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.dblclick(box.x + box.width * 0.25, box.y + box.height * 0.58);
  await page.getByTestId('table-cell-editor').press('Home');
  for (let at = 0; at < 4; at++) await page.keyboard.press('Shift+ArrowRight');
  held = [];
  await button(other, 'Ajouter une vue').click();
  await other.getByRole('menuitem', { name: 'Tableau', exact: true }).click();
  const extras = async () => readTableExtras((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].points).extras ?? { v: [], w: [] };
  await expect.poll(async () => (await extras()).v.length).toBe(2);
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(800);
  const late = held;
  held = undefined;
  for (const send of late) send();
  await expect(page.getByRole('tab')).toHaveCount(2);
  // Le mot en gras rejoint ceux que le serveur garde pour ce tableau ; la vue reste.
  await expect.poll(async () => (await extras()).w.length).toBe(0);
  expect((await extras()).v).toHaveLength(2);
  await context.close();
});

/** Un clic sur le mot montre l’adresse entière ; rien ne s’ouvre avant un second geste, sur cette adresse. */
async function showsAddress(page, address) {
  const opened = [];
  page.context().on('page', other => opened.push(other));
  const link = page.locator('.canevif-text-links').getByRole('link');
  await expect(async () => {
    const box = await page.getByTestId('dynamic-table').boundingBox();
    for (const across of [0.13, 0.15, 0.17, 0.19, 0.21, 0.23]) { await page.mouse.click(box.x + box.width * across, box.y + box.height * 0.43); await page.waitForTimeout(200); if (await link.count()) break; }
    await expect(link).toHaveCount(1, { timeout: 500 });
  }).toPass({ timeout: 25_000 });
  await expect(page.locator('.canevif-text-links')).toContainText(address);
  expect(opened).toHaveLength(0);
}

test('un mot en lien d’une cellule montre son adresse entière avant de s’ouvrir', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Adresse');
  const id = await imported(page, table());
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }), reader = await context.newPage();
  try {
    await withoutGuides(reader);
    await grantByApi(page, id, await registerByApi(reader, 'Bruno Lecture'), 'viewer');
    await open(reader, id);
    await showsAddress(reader, 'https://exemple.fr/guide');
    // Dans une vue ajoutée, le mot est un vrai lien de la page : même règle, au clic comme au bouton du milieu.
    await open(page, id);
    await button(page, 'Ajouter une vue').click();
    await page.getByRole('menuitem', { name: 'Tableau', exact: true }).click();
    for (const view of [page, reader]) {
      const before = view.context().pages().length;
      if (view === reader) await view.getByRole('tab').nth(1).click();
      const word = view.getByTestId('table-rows').getByRole('link', { name: 'guide', exact: true }), warning = view.getByRole('dialog', { name: 'Ouvrir ce site ?' });
      for (const press of ['left', 'middle']) {
        await word.click({ button: press });
        await expect(warning).toContainText('https://exemple.fr/guide');
        await warning.getByRole('button', { name: 'Annuler', exact: true }).click();
        await expect(warning).toHaveCount(0);
      }
      expect(view.context().pages()).toHaveLength(before);
    }
  } finally { await context.close(); }
});

test.describe('visiteur', () => {
  test.skip(!visitorCertificates, 'Certificats de test absents');
  test('un visiteur aussi voit l’adresse entière d’un mot en lien avant de l’ouvrir', async ({ browser }) => {
    const board = await visitorBoard(browser, { objects: [table()] });
    try {
      const { address } = await board.link(), guest = await board.open();
      await enterVisit(guest, address, { name: 'Ana' });
      await canvasStage(guest);
      await showsAddress(guest, 'https://exemple.fr/guide');
    } finally { await board.close(); }
  });
});

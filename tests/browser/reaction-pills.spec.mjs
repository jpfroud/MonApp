import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';
import { grantByApi, registerByApi } from './support.mjs';

// Comme dans Mural : la pastille suit l’échelle du tableau, à cheval sur le bas du post-it, et reste jusqu’à 30 %.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', actionTimeout: 10_000 });

/** Note les pastilles peintes : texte, place à l’écran, hauteur, bord. */
const watchPills = page => page.addInitScript(() => {
  const prototype = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText, stroke } = prototype;
  let border;
  window.__pills = [];
  prototype.clearRect = function (...args) { clearRect.apply(this, args); if (this.canvas.dataset.testid === 'board-canvas') window.__pills = []; };
  prototype.stroke = function (...args) { stroke.apply(this, args); border = this.strokeStyle; };
  prototype.fillText = function (text, x, y, ...args) {
    fillText.call(this, text, x, y, ...args);
    if (this.canvas.dataset.testid !== 'board-canvas' || !/^\p{Extended_Pictographic}\uFE0F? \d+$/u.test(text)) return;
    const { a, d, e, f } = this.getTransform();
    const ratio = this.canvas.width / this.canvas.getBoundingClientRect().width;
    window.__pills.push({ text, x: (a * x + e) / ratio, y: (d * y + f) / ratio, scale: a / ratio, mine: border === '#2f66e8' });
  };
});
const pills = page => page.evaluate(() => window.__pills);
const texts = async page => (await pills(page)).map(({ text }) => text);

async function react(page, boardId, headers, objectId, kind) {
  const path = `/api/boards/${boardId}/sticky-reactions/${objectId}`;
  const { createdRevision } = await (await page.request.get(`${path}?revision=0`, { headers })).json();
  const answer = await page.request.put(path, { headers, data: { kind, createdRevision, present: true } });
  expect(answer.status(), await answer.text()).toBe(200);
}

const note = item('sticky', 'Idée', -84, -84, 168, 168);
const add = page => page.getByRole('button', { name: 'Ajouter une réaction', exact: true });

for (const zoom of [2, 1, 0.66, 0.45, 0.37, 0.31]) test(`à ${Math.round(zoom * 100)} %, la pastille est là, à l’échelle, et nomme qui a réagi`, async ({ page }) => {
  await watchPills(page);
  const board = await areaBoard(page, { objects: [note] }, { x: 0, y: 0, zoom });
  await react(page, board.id, board.headers, note.id, 'approve');
  await expect.poll(() => texts(page)).toEqual(['👍 1']);
  const [pill] = await pills(page);
  expect(pill.mine).toBe(true);
  expect(pill.scale).toBeCloseTo(zoom, 2);
  const [, bottom] = await board.point({ x: 0, y: 84 });
  const { y: top } = await canvas(page).boundingBox();
  // Le milieu de la pastille reste à 4 unités sous le bord, à toute échelle.
  expect(Math.abs(pill.y + top - bottom - 4.5 * zoom)).toBeLessThan(1.5);
  const { x: left } = await canvas(page).boundingBox();
  await page.mouse.move(left + pill.x + 6 * zoom, top + pill.y);
  await expect(page.getByRole('tooltip')).toContainText('Vous');
  if (zoom >= 0.31) {
    await expect(add(page)).toBeVisible();
    const box = await add(page).boundingBox();
    expect(box.x).toBeGreaterThan(left + pill.x + 10 * zoom);
    expect(Math.abs(box.y + box.height / 2 - top - pill.y)).toBeLessThan(2);
  }
  await page.screenshot({ path: test.info().outputPath(`pastille-${Math.round(zoom * 100)}.png`) });
});

test('sous 30 %, la pastille s’efface et rien n’est demandé au serveur', async ({ page }) => {
  await watchPills(page);
  const asked = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'sticky-reaction-counts-watch') asked.push(message.objectIds.length);
  }));
  const board = await areaBoard(page, { objects: [note] }, { x: 0, y: 0, zoom: 0.26 });
  await react(page, board.id, board.headers, note.id, 'approve');
  await page.waitForTimeout(600);
  expect(await pills(page)).toEqual([]);
  expect(asked.filter(Boolean)).toEqual([]);
});

test('sur un grand tableau vu à 31 %, les pastilles restent, en une demande par vue', async ({ page }) => {
  await watchPills(page);
  const asked = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'sticky-reaction-counts-watch' && message.objectIds.length) asked.push(message.objectIds.length);
  }));
  const objects = Array.from({ length: 2000 }, (_, rank) => item('sticky', `N${rank}`, -5000 + (rank % 50) * 200, -4000 + Math.floor(rank / 50) * 200, 168, 168));
  const board = await areaBoard(page, { objects }, { x: 0, y: 0, zoom: 0.31 });
  const middle = objects.find(({ x, y }) => x === 0 && y === 0);
  await react(page, board.id, board.headers, middle.id, 'love');
  await expect.poll(() => texts(page)).toEqual(['❤️ 1']);
  expect(Math.max(...asked)).toBeGreaterThan(300);
  expect(Math.max(...asked)).toBeLessThanOrEqual(480);
  expect(asked.length).toBeLessThanOrEqual(3);
  await page.screenshot({ path: test.info().outputPath('grand-tableau.png') });
});

test('la pastille ne gêne ni les étiquettes, ni les points de connexion, et celles d’une autre personne n’ont pas de bord bleu', async ({ page, browser, baseURL }) => {
  await watchPills(page);
  const tagged = { ...note, tags: ['Urgent', 'À revoir'] };
  const board = await areaBoard(page, { objects: [tagged] }, { x: 0, y: 0, zoom: 1 });
  const other = await browser.newPage({ baseURL });
  try {
    await grantByApi(page, board.id, await registerByApi(other, 'Lou'), 'editor');
    const { user } = await (await other.request.get('/api/auth/me')).json();
    for (const kind of ['approve', 'love', 'laugh', 'surprise', 'think', 'celebrate']) await react(other, board.id, { 'X-Canevif-Account': user.id }, note.id, kind);
  } finally { await other.close(); }
  await expect.poll(async () => (await pills(page)).length).toBe(6);
  expect((await pills(page)).every(({ mine }) => !mine)).toBe(true);
  // Le haut de la pastille reste sous les étiquettes, qui finissent à 8 unités du bord.
  const { y: top } = await canvas(page).boundingBox();
  const [, bottom] = await board.point({ x: 0, y: 84 });
  expect(Math.min(...(await pills(page)).map(({ y }) => y)) + top - 11.5).toBeGreaterThanOrEqual(bottom - 8);
  await board.select({ x: 0, y: 0 });
  await page.screenshot({ path: test.info().outputPath('six-reactions.png') });
  // Le point du bas crée la suite, il n’ajoute pas de réaction.
  await page.mouse.click(...await board.point({ x: 0, y: 100 }));
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.length).toBe(3);
  await expect.poll(async () => (await pills(page)).every(({ mine }) => !mine)).toBe(true);
});

test('la palette ouverte ne déplace pas le bouton, et la souris va de la pastille au bouton sans le perdre', async ({ page }) => {
  await watchPills(page);
  const board = await areaBoard(page, { objects: [note] }, { x: 0, y: 0, zoom: 2 });
  await react(page, board.id, board.headers, note.id, 'approve');
  await expect.poll(() => texts(page)).toEqual(['👍 1']);
  const box = await canvas(page).boundingBox();
  const [{ x, y }] = await pills(page);
  // Par le bas de la pastille, hors du post-it.
  await page.mouse.move(box.x + x + 8, box.y + y + 12);
  await expect(add(page)).toBeVisible();
  const before = await add(page).boundingBox();
  await page.mouse.move(before.x + 4, box.y + y + 12, { steps: 30 });
  await expect(add(page)).toBeVisible();
  await add(page).click();
  await expect(page.getByRole('button', { name: /^Approuver/u })).toBeVisible();
  expect(await add(page).boundingBox()).toEqual(before);
});

for (const count of [0, 320]) test(`une pastille cachée ne se peint pas par-dessus ; à moitié visible, elle répond (${count ? 'grand' : 'petit'} tableau)`, async ({ page }) => {
  await watchPills(page);
  const hidden = item('sticky', 'Dessous', -600, -84, 168, 168), cover = item('sticky', 'Dessus', -640, -40, 260, 260);
  const beside = item('sticky', 'Voisin', -84, 108, 168, 168);
  const far = Array.from({ length: count }, (_, rank) => item('sticky', '', 9000 + rank * 10, 9000, 50, 50));
  const board = await areaBoard(page, { objects: [hidden, cover, note, beside, ...far] }, { x: 0, y: 0, zoom: 0.32 });
  await react(page, board.id, board.headers, hidden.id, 'love');
  await react(page, board.id, board.headers, note.id, 'approve');
  await expect.poll(() => texts(page)).toContain('👍 1');
  if (count) expect(await texts(page)).toEqual(['👍 1']);
  const box = await canvas(page).boundingBox();
  const pill = (await pills(page)).find(({ text }) => text === '👍 1');
  await page.mouse.move(box.x + pill.x + 3, box.y + pill.y);
  await expect(page.getByRole('tooltip')).toContainText('Vous');
});

test('cliquer la pastille ajoute ou retire la sienne, et le bord suit', async ({ page }) => {
  await watchPills(page);
  const board = await areaBoard(page, { objects: [note] }, { x: 0, y: 0, zoom: 0.45 });
  await page.mouse.move(...await board.point({ x: 0, y: 0 }));
  await add(page).click();
  const choice = page.getByRole('button', { name: /^Approuver/u });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect.poll(() => pills(page)).toMatchObject([{ text: '👍 1', mine: true }]);
  const [{ x, y }] = await pills(page);
  const box = await canvas(page).boundingBox();
  await page.mouse.click(box.x + x + 4, box.y + y);
  await expect.poll(() => pills(page)).toEqual([]);
});

test.describe('à 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('la pastille se voit et se touche, vue de loin', async ({ page }) => {
    await watchPills(page);
    const board = await areaBoard(page, { objects: [note] }, { x: 0, y: 0, zoom: 0.5 });
    await react(page, board.id, board.headers, note.id, 'approve');
    await expect.poll(() => texts(page)).toEqual(['👍 1']);
    await page.screenshot({ path: test.info().outputPath('telephone.png') });
    const [{ x, y }] = await pills(page);
    const box = await canvas(page).boundingBox();
    await page.touchscreen.tap(box.x + x + 6, box.y + y);
    await expect.poll(() => pills(page)).toEqual([]);
  });
});

test('un visiteur ne voit toujours pas les réactions des membres', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser, { objects: [{ ...note, id: randomUUID() }] });
  try {
    const { address } = await board.link();
    const guest = await board.open();
    await watchPills(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    await guest.mouse.move(stage.at(0, 0).x, stage.at(0, 0).y);
    await expect(add(guest)).toHaveCount(0);
    expect(await pills(guest)).toEqual([]);
  } finally { await board.close(); }
});

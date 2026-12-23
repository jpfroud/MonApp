import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const sizeField = page => toolbar(page).getByRole('spinbutton', { name: 'Taille du texte', exact: true });

async function seed(page, objects) {
  await registerByApi(page, 'Anne Taille des libellés');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Libellés', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  const read = async object => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(item => item.id === object.id);
  return { board, read };
}

async function open(page, board, object) {
  await page.goto(`/?board=${board.id}${object ? '#object=' + object.id : ''}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

for (const [fontSize, command, expected] of [[23.7, 'Augmenter', 24], [24.4, 'Réduire', 24], [23.97, 'Augmenter', 36], [24.03, 'Réduire', 16]]) {
  test(`depuis ${String(fontSize).replace('.', ',')}, ${command.toLowerCase()} la taille s’arrête au palier voisin ${expected}`, async ({ page }) => {
    const text = { id: randomUUID(), type: 'text', x: -120, y: -40, w: 240, h: 80, text: 'Texte étiré', fontSize };
    const { board, read } = await seed(page, [text]);
    expect((await read(text)).fontSize).toBe(fontSize);
    await open(page, board, text);
    await button(toolbar(page), `${command} la taille du texte`).click();
    await expect.poll(async () => (await read(text)).fontSize).toBe(expected);
  });
}

test('la liste des tailles, ouverte ou fermée, respecte les rôles d’accessibilité', async ({ page }) => {
  const text = { id: randomUUID(), type: 'text', x: -120, y: -40, w: 240, h: 80, text: 'Texte lisible', fontSize: 24 };
  const { board } = await seed(page, [text]);
  await open(page, board, text);
  const check = async () => (await new AxeBuilder({ page }).include('.object-bar__size').analyze()).violations.map(({ id }) => id);
  await expect(sizeField(page)).toBeVisible();
  expect(await check()).toEqual([]);
  await sizeField(page).click();
  await expect(page.getByRole('menuitemradio', { name: '36', exact: true })).toBeVisible();
  expect(await check()).toEqual([]);
});

for (const [kind, box] of [['une note', { type: 'sticky', x: -80, y: -80, w: 160, h: 160 }], ['une forme', { type: 'rect', x: -120, y: -60, w: 240, h: 120 }],
  ['un texte', { type: 'text', x: -120, y: -40, w: 240, h: 80 }]]) {
  test(`deux paliers de suite sur ${kind} s’appliquent sans attendre le serveur`, async ({ page }) => {
    const object = { id: randomUUID(), text: 'Palier', fontSize: 16, ...box };
    const { board, read } = await seed(page, [object]);
    const waiting = [];
    let held = false, live;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      live = socket;
      socket.connectToServer().onMessage(message => { if (held) waiting.push(message); else socket.send(message); });
    });
    await open(page, board, object);
    const size = toolbar(page).getByRole('spinbutton', { name: /^Taille du texte/ });
    const larger = button(toolbar(page), 'Augmenter la taille du texte');
    await expect(size).toHaveValue('16');
    held = true;
    await larger.click();
    await expect(size).toHaveValue('24');
    await larger.click();
    await expect(size).toHaveValue('36');
    held = false;
    for (const message of waiting.splice(0)) live.send(message);
    await expect.poll(async () => (await read(object)).fontSize).toBe(36);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await read(object)).fontSize).toBe(24);
  });
}

test('paragraph settings stay concise and size is available directly on paragraph and native shape selections', async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1360, height: 860 });
  const paragraph = { id: randomUUID(), type: 'text', x: -250, y: -70, w: 320, h: 160, text: 'Un\nparagraphe', fontSize: 30 };
  const shape = { id: randomUUID(), type: 'rect', x: 80, y: -70, w: 180, h: 140, text: 'Une forme', fontSize: 17 };
  const { board, read } = await seed(page, [paragraph, shape]);
  await open(page, board, paragraph);
  const properties = await showObjectProperties(page);
  await expect(properties.getByRole('textbox', { name: 'Texte' })).toHaveValue(paragraph.text);
  await expect(button(properties, 'Couleur du texte')).toBeVisible();
  await expect(properties.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toBeVisible();
  for (const title of ['Apparence et format du texte', 'Disposition et position', 'Liens et actions']) {
    const section = properties.locator('summary').getByText(title, { exact: true });
    await expect(section).toBeVisible();
    expect(await section.evaluate(item => item.closest('details').open)).toBe(false);
  }
  await expect(properties.getByRole('spinbutton', { name: 'Taille du texte', exact: true })).toBeHidden();
  await expect(sizeField(page)).toHaveValue('30');
  await button(toolbar(page), 'Augmenter la taille du texte').click();
  await expect.poll(() => read(paragraph)).toEqual({ ...paragraph, h: 102, fontSize: 36 });
  await sizeField(page).fill('41');
  await sizeField(page).press('Enter');
  await expect.poll(() => read(paragraph)).toEqual({ ...paragraph, h: 115, fontSize: 41 });
  await expect(sizeField(page)).toHaveValue('41');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => read(paragraph)).toEqual({ ...paragraph, h: 102, fontSize: 36 });
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(() => read(paragraph)).toEqual({ ...paragraph, h: 115, fontSize: 41 });
  await showObjectProperties(page, 'Apparence et format du texte');
  await expect(properties.getByRole('spinbutton', { name: 'Taille du texte', exact: true })).toHaveValue('41');
  await showObjectProperties(page, 'Disposition et position');
  await expect(properties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('320');
  await showObjectProperties(page, 'Liens et actions');
  await expect(properties.getByRole('region', { name: 'Lien associé' })).toBeVisible();

  await open(page, board, shape);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sizeField(page)).toHaveValue('17');
  await button(toolbar(page), 'Réduire la taille du texte').press('Enter');
  await expect.poll(() => read(shape)).toEqual({ ...shape, fontSize: 16 });
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice des libellés');
    await grantByApi(page, board.id, email, 'viewer');
    await open(reader, board, shape);
    await expect((await showObjectProperties(reader)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(shape.text);
    await expect(button(reader, 'Augmenter la taille du texte')).toHaveCount(0);
    await expect(button(reader, 'Réduire la taille du texte')).toHaveCount(0);
  } finally { await context.close(); }
});

test.describe('text size at a narrow viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('paragraph size controls remain accessible from the canvas', async ({ page }) => {
    const paragraph = { id: randomUUID(), type: 'text', x: -120, y: -45, w: 240, h: 90, text: 'Texte compact', fontSize: 26 };
    const { board, read } = await seed(page, [paragraph]);
    await open(page, board);
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    const plus = button(toolbar(page), 'Augmenter la taille du texte');
    await expect(plus).toBeVisible();
    await plus.scrollIntoViewIfNeeded();
    await expect(plus).toBeInViewport();
    await plus.tap();
    await expect.poll(() => read(paragraph)).toEqual({ ...paragraph, h: 102, fontSize: 36 });
    await expect(sizeField(page)).toHaveValue('36');
  });

  test('dans Propriétés, une case reste carrée et toute sa ligne se touche', async ({ page }) => {
    const shape = { id: randomUUID(), type: 'rect', x: -60, y: -60, w: 120, h: 120, text: 'Étape' };
    const { board, read } = await seed(page, [shape]);
    await open(page, board, shape);
    const properties = await showObjectProperties(page);
    const lock = properties.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await lock.scrollIntoViewIfNeeded();
    const { width, height } = await lock.boundingBox();
    expect(Math.abs(width - height)).toBeLessThan(1);
    const row = await properties.locator('label').filter({ hasText: 'Verrouiller l’objet' }).boundingBox();
    expect(row.height).toBeGreaterThanOrEqual(40);
    await page.touchscreen.tap(row.x + row.width / 2, row.y + 3);
    await expect.poll(async () => (await read(shape)).locked).toBe(true);
  });
});

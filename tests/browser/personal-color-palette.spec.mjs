import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

// Request interception must reach the simulated API on all three engines.
test.use({ serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const personal = view => view.getByRole('group', { name: 'Mes couleurs', exact: true });
const account = async page => (await (await page.request.get('/api/auth/me')).json()).user.id;

async function board(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: `Palette ${randomUUID()}`, objects } });
  expect(response.status()).toBe(201);
  const id = (await response.json()).board.id;
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  return id;
}

async function open(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function select(page, object) {
  await page.getByTestId('board-canvas').press('Control+f');
  await page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(object.text);
  await page.getByRole('complementary', { name: 'Rechercher', exact: true })
    .getByRole('button', { name: new RegExp(`^${object.text}`) }).click();
  await showObjectProperties(page);
  await expect(properties(page).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
}

async function snapshot(page, id) { return (await (await page.request.get(`/api/boards/${id}`)).json()); }

// Exercise the client contract while the API and rolling migration are qualified separately.
async function mockPalette(page, expectedAccount, palettes, seen, available = true, beforeWrite) {
  await page.route('**/api/account/color-palette', async route => {
    const request = route.request();
    expect(request.headers()['x-canevif-account']).toBe(expectedAccount);
    const previous = palettes.get(expectedAccount) ?? { colors: [], revision: 0 };
    seen.push({ account: expectedAccount, method: request.method() });
    if (!(typeof available === 'function' ? available() : available)) return route.fulfill({ status: 404, json: { code: 'not_found' } });
    if (request.method() === 'GET') return route.fulfill({ json: previous });
    await beforeWrite?.();
    const input = request.postDataJSON();
    if (input.revision !== previous.revision) return route.fulfill({ status: 409, json: { code: 'palette_changed' } });
    const next = { colors: input.colors, revision: previous.revision + 1 };
    palettes.set(expectedAccount, next);
    return route.fulfill({ json: next });
  });
}

const note = () => ({ id: randomUUID(), type: 'sticky', text: 'Note témoin', x: -90, y: -70, w: 180, h: 140, fill: '#fff1a5' });
const shape = () => ({ id: randomUUID(), type: 'ellipse', text: 'Forme témoin', x: -90, y: -70, w: 180, h: 140, fill: '#ffffff', stroke: '#186957' });

test('personal colors are account scoped, independent of board edits and conflict safely between sessions', async ({ browser, page, baseURL }) => {
  const secondContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const otherContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const readerContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const second = await secondContext.newPage();
    const other = await otherContext.newPage();
    const reader = await readerContext.newPage();
    const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
    expect((await page.request.post('/api/auth/register', { data: { ...credentials, name: 'Couleurs personnelles' } })).status()).toBe(201);
    expect((await second.request.post('/api/auth/login', { data: credentials })).ok()).toBe(true);
    const otherEmail = await registerByApi(other, 'Autre palette');
    const readerEmail = await registerByApi(reader, 'Lecture seule');
    const ownerId = await account(page);
    expect(await account(second)).toBe(ownerId);
    const otherId = await account(other), readerId = await account(reader);
    const palettes = new Map(), seen = [];
    await Promise.all([mockPalette(page, ownerId, palettes, seen), mockPalette(second, ownerId, palettes, seen),
      mockPalette(other, otherId, palettes, seen), mockPalette(reader, readerId, palettes, seen)]);
    const first = note(), ellipse = shape();
    const firstBoard = await board(page, [first]), secondBoard = await board(page, [ellipse]);
    await grantByApi(page, firstBoard, otherEmail, 'editor');
    await grantByApi(page, firstBoard, readerEmail, 'viewer');
    await open(page, firstBoard);
    await select(page, first);
    const trigger = button(toolbar(page), 'Couleur du post-it');
    const before = await snapshot(page, firstBoard);
    await trigger.press('Enter');
    await button(toolbar(page), 'Couleur personnalisée').press('Enter');
    const hex = toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toBeFocused();
    await hex.fill('#345');
    // « Ajouter » mémorise la couleur et l’applique ; l’annulation ne touche que l’objet.
    await button(toolbar(page), 'Ajouter').click();
    await expect.poll(async () => (await snapshot(page, firstBoard)).objects[0].fill).toBe('#334455');
    expect(palettes.get(ownerId)).toEqual({ colors: ['#334455'], revision: 1 });
    expect((await snapshot(page, firstBoard)).revision).toBe(before.revision + 1);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot(page, firstBoard)).objects).toEqual(before.objects);
    await trigger.press('Enter');
    await expect(button(personal(toolbar(page)), 'Appliquer ma couleur #334455')).toBeVisible();

    await open(second, secondBoard);
    await select(second, ellipse);
    const secondTrigger = button(properties(second), 'Couleur');
    await secondTrigger.press('Enter');
    await button(personal(properties(second)), 'Appliquer ma couleur #334455').click();
    await expect.poll(async () => (await snapshot(second, secondBoard)).objects[0].fill).toBe('#334455');
    await button(second, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot(second, secondBoard)).objects[0].fill).toBe('#ffffff');
    await secondTrigger.press('Enter');
    // Both open palettes observed revision 1. Only one can replace it.
    await button(personal(toolbar(page)), 'Gérer mes couleurs').click();
    await button(personal(toolbar(page)), 'Sélectionner la couleur #334455').click();
    await button(personal(toolbar(page)), 'Modifier la couleur #334455').click();
    await hex.fill('#112233');
    await button(toolbar(page), 'Enregistrer').click();
    await expect(button(personal(toolbar(page)), 'Sélectionner la couleur #112233')).toBeVisible();
    await button(personal(properties(second)), 'Gérer mes couleurs').click();
    await button(personal(properties(second)), 'Sélectionner la couleur #334455').click();
    await button(personal(properties(second)), 'Modifier la couleur #334455').click();
    await properties(second).getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#778899');
    await button(properties(second), 'Enregistrer').click();
    await expect(properties(second).getByRole('status')).toContainText('Vos couleurs ont changé');
    await properties(second).getByRole('textbox', { name: 'Hexadécimal', exact: true }).press('Escape');
    await expect(button(personal(properties(second)), 'Sélectionner la couleur #112233')).toBeVisible();
    expect(palettes.get(ownerId)).toEqual({ colors: ['#112233'], revision: 2 });

    await button(personal(toolbar(page)), 'Gérer mes couleurs').click();
    await button(personal(toolbar(page)), 'Appliquer ma couleur #112233').click();
    await expect.poll(async () => (await snapshot(page, firstBoard)).objects[0].fill).toBe('#112233');
    await armTool(page, 'n');
    const creation = personal(page.getByRole('group', { name: 'Créer un post-it', exact: true }));
    await button(creation, 'Post-it #112233').click();
    await page.getByTestId('canvas-text-editor').press('Escape');
    const fills = async () => (await snapshot(page, firstBoard)).objects.map(object => object.fill ?? object.color);
    await expect.poll(fills).toEqual(['#112233', '#112233']);
    await armTool(page, 'n');
    const swatchBox = await button(creation, 'Post-it #112233').boundingBox();
    const canvasBox = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.move(swatchBox.x + swatchBox.width / 2, swatchBox.y + swatchBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + 180, { steps: 6 });
    await expect(page.locator('.placement-preview')).toBeVisible();
    await page.mouse.up();
    await page.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(fills).toEqual(['#112233', '#112233', '#112233']);

    await open(other, firstBoard);
    await select(other, first);
    await button(toolbar(other), 'Couleur du post-it').press('Enter');
    await expect.poll(() => seen.filter(entry => entry.account === otherId && entry.method === 'GET').length).toBe(1);
    await expect(personal(toolbar(other)).getByRole('button', { name: /couleur #/u })).toHaveCount(0);
    await open(reader, firstBoard);
    await select(reader, first);
    await expect(button(properties(reader), 'Couleur')).toBeDisabled();
    expect(seen.filter(entry => entry.account === readerId)).toEqual([]);

    // Reopen another board in the first session; removing a saved color changes no objects.
    await open(page, secondBoard);
    await select(page, ellipse);
    await button(toolbar(page), 'Couleur de remplissage').press('Enter');
    await button(personal(toolbar(page)), 'Gérer mes couleurs').click();
    const firstAfterApply = await snapshot(second, firstBoard);
    const secondAfterUndo = await snapshot(page, secondBoard);
    await button(personal(toolbar(page)), 'Sélectionner la couleur #112233').click();
    await button(personal(toolbar(page)), 'Retirer la couleur #112233').click();
    await expect(personal(toolbar(page)).getByRole('button', { name: /couleur #/u })).toHaveCount(0);
    expect(palettes.get(ownerId)).toEqual({ colors: [], revision: 3 });
    expect((await snapshot(second, firstBoard)).objects).toEqual(firstAfterApply.objects);
    expect((await snapshot(page, secondBoard)).objects).toEqual(secondAfterUndo.objects);
  } finally { await Promise.all([secondContext.close(), otherContext.close(), readerContext.close()]); }
});

test('a server without personal palette support still accepts a custom object fill', async ({ page }) => {
  await registerByApi(page, 'Version précédente');
  const seen = [];
  await mockPalette(page, await account(page), new Map(), seen, false);
  const first = note(), id = await board(page, [first]);
  await open(page, id);
  await select(page, first);
  await button(toolbar(page), 'Couleur du post-it').press('Enter');
  await button(toolbar(page), 'Couleur personnalisée').press('Enter');
  await toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345');
  await expect.poll(() => seen.length).toBe(1);
  await expect(button(toolbar(page), 'Ajouter')).toHaveCount(0);
  await button(toolbar(page), 'Appliquer').click();
  await expect.poll(async () => (await snapshot(page, id)).objects[0].fill).toBe('#334455');
  expect(seen.map(entry => entry.method)).toEqual(['GET']);
});

test('switching to an older server during a palette write leaves the custom picker usable', async ({ page }) => {
  await registerByApi(page, 'Bascule des couleurs');
  const palettes = new Map(), seen = [];
  let available = true;
  await mockPalette(page, await account(page), palettes, seen, () => available);
  const first = note(), id = await board(page, [first]);
  await open(page, id);
  await select(page, first);
  await button(toolbar(page), 'Couleur du post-it').press('Enter');
  await button(toolbar(page), 'Couleur personnalisée').press('Enter');
  await toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345');
  const remember = button(toolbar(page), 'Ajouter');
  await expect(remember).toBeEnabled();
  available = false;
  await remember.click();
  await expect(toolbar(page).getByRole('status')).toContainText('n’a pas pu être confirmée');
  await expect(remember).toHaveCount(0);
  expect(palettes.size).toBe(0);
  expect((await snapshot(page, id)).objects[0].fill).toBe('#fff1a5');
  await button(toolbar(page), 'Appliquer').click();
  await expect.poll(async () => (await snapshot(page, id)).objects[0].fill).toBe('#334455');
  expect(seen.map(entry => entry.method)).toEqual(['GET', 'PUT', 'GET']);
});

test('a late read from the previous account cannot populate a new account palette', async ({ page }) => {
  await registerByApi(page, 'Ancienne session');
  const firstAccount = await account(page);
  const first = note(), firstBoard = await board(page, [first]);
  let releaseRead;
  const delayed = new Promise(resolve => { releaseRead = resolve; });
  let previousReadStarted = false;
  let secondAccount;
  await page.route('**/api/account/color-palette', async route => {
    const owner = route.request().headers()['x-canevif-account'];
    if (owner === firstAccount) {
      previousReadStarted = true;
      await delayed;
      try { await route.fulfill({ json: { colors: ['#112233'], revision: 1 } }); } catch { /* The old page was closed. */ }
    } else {
      expect(owner).toBe(secondAccount);
      await route.fulfill({ json: { colors: ['#aabbcc'], revision: 1 } });
    }
  });
  try {
    await open(page, firstBoard);
    await select(page, first);
    await button(toolbar(page), 'Couleur du post-it').press('Enter');
    await expect.poll(() => previousReadStarted).toBe(true);
    expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
    await registerByApi(page, 'Nouvelle session');
    secondAccount = await account(page);
    const second = note(), secondBoard = await board(page, [second]);
    await open(page, secondBoard);
    await select(page, second);
    await button(toolbar(page), 'Couleur du post-it').press('Enter');
    releaseRead();
    await expect(button(personal(toolbar(page)), 'Appliquer ma couleur #aabbcc')).toBeVisible();
    await expect(button(personal(toolbar(page)), 'Appliquer ma couleur #112233')).toHaveCount(0);
  } finally { releaseRead(); }
});

test('a late save keeps a later custom color draft intact', async ({ page }) => {
  await registerByApi(page, 'Nouvelle saisie');
  const ownerId = await account(page);
  const palettes = new Map(), seen = [];
  let releaseWrite;
  const delayed = new Promise(resolve => { releaseWrite = resolve; });
  await mockPalette(page, ownerId, palettes, seen, true, () => delayed);
  const first = note(), id = await board(page, [first]);
  try {
    await open(page, id);
    await select(page, first);
    await button(toolbar(page), 'Couleur du post-it').press('Enter');
    const custom = button(toolbar(page), 'Couleur personnalisée');
    await custom.press('Enter');
    const hex = toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill('#112233');
    await button(toolbar(page), 'Ajouter').click();
    await expect.poll(() => seen.some(entry => entry.method === 'PUT')).toBe(true);
    await hex.press('Escape');
    await expect(custom).toBeFocused();
    await custom.press('Enter');
    await hex.fill('#445566');
    releaseWrite();
    await expect(button(toolbar(page), 'Ajouter')).toBeEnabled();
    await expect(hex).toHaveValue('#445566');
    expect(palettes.get(ownerId)).toEqual({ colors: ['#112233'], revision: 1 });
    expect((await snapshot(page, id)).objects[0].fill).toBe('#fff1a5');
    await button(toolbar(page), 'Ajouter').click();
    await expect.poll(async () => (await snapshot(page, id)).objects[0].fill).toBe('#445566');
  } finally { releaseWrite(); }
});

for (const editing of [false, true]) {
  test(`a late ${editing ? 'replacement' : 'addition'} keeps a newer draft in the same form`, async ({ page }) => {
    await registerByApi(page, 'Brouillon de couleur');
    const ownerId = await account(page);
    const palettes = new Map(editing ? [[ownerId, { colors: ['#123456'], revision: 1 }]] : []), seen = [];
    let releaseWrite;
    const delayed = new Promise(resolve => { releaseWrite = resolve; });
    await mockPalette(page, ownerId, palettes, seen, true, () => delayed);
    const first = note(), id = await board(page, [first]);
    try {
      await open(page, id);
      await select(page, first);
      const palette = toolbar(page);
      await button(palette, 'Couleur du post-it').press('Enter');
      const custom = button(palette, 'Couleur personnalisée');
      if (editing) {
        await button(personal(palette), 'Gérer mes couleurs').click();
        const modify = button(personal(palette), 'Modifier la couleur #123456');
        await button(personal(palette), 'Sélectionner la couleur #123456').click();
        await modify.click();
        const initial = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
        await initial.press('Escape');
        await expect(modify).toBeFocused();
        await modify.press('Enter');
      } else await custom.press('Enter');
      const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
      await hex.fill('#112233');
      const commit = button(palette, editing ? 'Enregistrer' : 'Ajouter');
      await commit.click();
      await expect.poll(() => seen.filter(entry => entry.method === 'PUT').length).toBe(1);
      await hex.fill('#445566');
      releaseWrite();
      await expect(commit).toBeEnabled();
      await expect(hex).toHaveValue('#445566');
      await expect(hex).toBeFocused();
      expect(palettes.get(ownerId)).toEqual({ colors: ['#112233'], revision: editing ? 2 : 1 });
      await commit.click();
      const saved = editing ? ['#445566'] : ['#112233', '#445566'];
      await expect.poll(() => palettes.get(ownerId)).toEqual({ colors: saved, revision: editing ? 3 : 2 });
      if (editing) await expect(button(personal(palette), 'Modifier la couleur #445566')).toBeFocused();
      await expect(hex).toHaveCount(0);
      // Seule la dernière couleur ajoutée s’applique ; en modifier une ne touche pas l’objet.
      await expect.poll(async () => (await snapshot(page, id)).objects[0].fill).toBe(editing ? '#fff1a5' : '#445566');
    } finally { releaseWrite(); }
  });
}

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a full personal palette remains within the canvas and supports touch choice', async ({ page }) => {
    await registerByApi(page, 'Palette tactile');
    const ownerId = await account(page);
    const colors = Array.from({ length: 24 }, (_, index) => `#${(0x123400 + index).toString(16)}`);
    await mockPalette(page, ownerId, new Map([[ownerId, { colors, revision: 1 }]]), []);
    const first = shape(), id = await board(page, [first]);
    await open(page, id);
    const closePanel = button(page, 'Fermer le volet');
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas'), bounds = await canvas.boundingBox();
    await canvas.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await button(toolbar(page), 'Couleur de remplissage').tap();
    const group = personal(toolbar(page));
    const swatch = button(group, `Appliquer ma couleur ${colors[0]}`);
    await expect(swatch).toBeVisible();
    const box = await group.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.height).toBeLessThan(200);
    await button(toolbar(page), 'Couleur personnalisée').tap();
    await toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#112233');
    await expect(button(toolbar(page), 'Ajouter')).toHaveCount(0);
    await expect(button(toolbar(page), 'Appliquer')).toBeEnabled();
    await button(toolbar(page), 'Annuler').tap();
    await swatch.tap();
    await expect.poll(async () => (await snapshot(page, id)).objects[0].fill).toBe(colors[0]);
  });
});

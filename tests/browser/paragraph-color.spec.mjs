import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const textColor = view => button(view, 'Couleur du texte');

test.use({ viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });

async function seed(page, object, format) {
  await registerByApi(page, 'Texte et couleurs');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const objects = [object];
  const data = format ? { name: 'Encre enrichie', format: 'canevif-board', version: 2,
    scene: { objects, textFormats: [{ objectId: object.id, format }] } } : { name: 'Encre du paragraphe', objects };
  const response = await page.request.post('/api/boards/import', { headers, data });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  return { id: board.id, path, headers };
}

async function setBackground(page, board, background) {
  const { draftScope } = await (await page.request.get(board.path)).json();
  expect((await page.request.patch(board.path + '/appearance', { data: { background, draftScope } })).ok()).toBe(true);
}

async function open(page, id, object) {
  await page.goto(`/?board=${id}#object=${object.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  await expect(properties(page).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
}

async function readObject(page, board, object) {
  return (await (await page.request.get(board.path)).json()).objects.find(item => item.id === object.id);
}

async function observeInk(page) {
  await page.addInitScript(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = prototype;
    window.__paragraphInk = [];
    prototype.clearRect = function (...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.__paragraphInk = [];
      return Reflect.apply(clearRect, this, args);
    };
    prototype.fillText = function (text, ...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.__paragraphInk.push({ text, ink: this.fillStyle });
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  });
}

const inkFor = (page, color) => page.evaluate(ink => window.__paragraphInk.filter(item => item.ink === ink).map(item => item.text).join(''), color);

test('paragraph text color uses the visible implicit ink, opens a compact palette and keeps the undo appearance', async ({ browser, page, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lecture des couleurs');
    const object = { id: randomUUID(), type: 'text', text: 'Paragraphe témoin', x: -145, y: -70, w: 290, h: 140, fill: '#ffc89b', stroke: '#186957' };
    const board = await seed(page, object);
    await grantByApi(page, board.id, email, 'viewer');
    expect((await page.request.put('/api/account/color-palette', { headers: board.headers, data: { colors: ['#112233'], revision: 0 } })).ok()).toBe(true);
    await observeInk(reader);
    await open(page, board.id, object);
    await open(reader, board.id, object);
    const trigger = textColor(toolbar(page));
    const propertyTrigger = textColor(properties(page));
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #29263d.');
    await expect(propertyTrigger).toHaveAccessibleDescription('Couleur actuelle #29263d.');
    await expect(textColor(properties(reader))).toBeDisabled();
    await expect.poll(() => inkFor(reader, '#29263d')).toContain('Paragraphe');
    expect((await readObject(page, board, object)).textColor).toBeUndefined();

    await setBackground(page, board, 'night');
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #f2f6fc.');
    await expect(propertyTrigger).toHaveAccessibleDescription('Couleur actuelle #f2f6fc.');
    await expect(textColor(properties(reader))).toHaveAccessibleDescription('Couleur actuelle #f2f6fc.');
    await expect.poll(() => trigger.locator('.color-ink').evaluate(node => getComputedStyle(node, '::after').backgroundColor)).toBe('rgb(242, 246, 252)');
    await expect.poll(() => inkFor(reader, '#f2f6fc')).toContain('Paragraphe');
    const beforeSame = (await (await page.request.get(board.path)).json()).revision;
    await trigger.press('Enter');
    await button(toolbar(page), 'Couleur personnalisée').press('Enter');
    const sameHex = toolbar(page).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(sameHex).toHaveValue('#f2f6fc');
    await sameHex.press('Enter');
    await expect(trigger).toBeFocused();
    expect((await (await page.request.get(board.path)).json()).revision).toBe(beforeSame);
    expect((await readObject(page, board, object)).textColor).toBeUndefined();
    const closedWidth = (await toolbar(page).boundingBox()).width;
    await trigger.press('Enter');
    const palette = toolbar(page).getByRole('group', { name: 'Couleur du texte', exact: true });
    await expect(palette.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(48);
    // Personne n’a choisi de couleur : le panneau s’ouvre sur le réglage en cours.
    await expect(button(palette, 'Automatique')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(palette).toHaveCount(0);
    await trigger.press('Enter');
    const personal = palette.getByRole('group', { name: 'Mes couleurs', exact: true });
    await expect(button(personal, 'Appliquer ma couleur #112233')).toBeVisible();
    await button(personal, 'Appliquer ma couleur #112233').click();
    await expect(trigger).toBeFocused();
    await expect.poll(() => readObject(page, board, object)).toMatchObject({ ...object, textColor: '#112233' });
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #112233.');
    expect(Math.abs((await toolbar(page).boundingBox()).width - closedWidth)).toBeLessThan(8);
    await expect.poll(() => inkFor(reader, '#112233')).toContain('Paragraphe');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => readObject(page, board, object)).toMatchObject({ ...object, textColor: '#f2f6fc' });
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #f2f6fc.');
    await expect.poll(() => inkFor(reader, '#f2f6fc')).toContain('Paragraphe');

    await propertyTrigger.press('Enter');
    const propertyPalette = properties(page).getByRole('group', { name: 'Couleur du texte', exact: true });
    await button(propertyPalette, 'Couleur personnalisée').press('Enter');
    const hex = propertyPalette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toHaveValue('#f2f6fc');
    await hex.fill('#345');
    await hex.press('Enter');
    await expect(propertyTrigger).toBeFocused();
    await expect.poll(() => readObject(page, board, object)).toMatchObject({ ...object, textColor: '#334455' });
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #334455.');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => readObject(page, board, object)).toMatchObject({ ...object, textColor: '#f2f6fc' });
  } finally { await context.close(); }
});

test('changing global paragraph ink preserves the rich color range and uses the confirmed paragraph background', async ({ page }) => {
  const object = { id: randomUUID(), type: 'text', text: 'guide témoin', x: -150, y: -70, w: 300, h: 140 };
  const rich = { version: 1, label: { basis: object.text, runs: [{ start: 0, end: 5, color: '#b04a62', bold: true }] } };
  const board = await seed(page, object, rich);
  await setBackground(page, board, 'night');
  await observeInk(page);
  await open(page, board.id, object);
  const trigger = textColor(toolbar(page));
  // Un mot garde sa propre couleur : la barre annonce plusieurs couleurs, sur tout fond.
  await expect(trigger).toHaveAccessibleDescription('Plusieurs couleurs sont sélectionnées.');
  await expect(textColor(properties(page))).toHaveAccessibleDescription('Couleur actuelle #f2f6fc.');
  await expect.poll(() => inkFor(page, '#f2f6fc')).toContain('témoin');
  await button(toolbar(page), 'Arrière-plan du texte').click();
  await button(toolbar(page), 'Appliquer la couleur Menthe').click();
  await expect(trigger).toHaveAccessibleDescription('Plusieurs couleurs sont sélectionnées.');
  await expect(textColor(properties(page))).toHaveAccessibleDescription('Couleur actuelle #29263d.');
  await expect.poll(() => inkFor(page, '#29263d')).toContain('témoin');
  await expect.poll(() => inkFor(page, '#b04a62')).toContain('guide');
  const archive = async () => {
    const response = await page.request.get(board.path + '/native-archive', { headers: { ...board.headers,
      'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1' } });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const before = await archive();
  expect(before.textFormats).toContainEqual({ objectId: object.id, format: rich });
  // Propriétés change la couleur du texte sans toucher aux passages colorés.
  await textColor(properties(page)).press('Enter');
  await button(properties(page), 'Appliquer la couleur Rose').click();
  await expect.poll(() => inkFor(page, '#f5c8d3')).toContain('témoin');
  await expect.poll(() => inkFor(page, '#b04a62')).toContain('guide');
  await expect.poll(() => readObject(page, board, object)).toMatchObject({ ...object, textColor: '#f5c8d3' });
  const after = await archive();
  expect(after.textFormats).toEqual(before.textFormats);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => inkFor(page, '#29263d')).toContain('témoin');
  await expect.poll(() => inkFor(page, '#b04a62')).toContain('guide');
  expect((await archive()).textFormats).toEqual(before.textFormats);

  // La barre colore tout le texte, passages compris ; une seule annulation rend les passages.
  await trigger.press('Enter');
  await button(toolbar(page), 'Appliquer la couleur Rose').click();
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle rose.');
  await expect.poll(() => inkFor(page, '#f5c8d3')).toContain('guide');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(trigger).toHaveAccessibleDescription('Plusieurs couleurs sont sélectionnées.');
  await expect.poll(async () => (await archive()).textFormats).toEqual(before.textFormats);
});

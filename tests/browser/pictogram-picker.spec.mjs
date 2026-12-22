import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const palette = page => page.getByRole('group', { name: 'Pictogrammes', exact: true });
const colors = page => button(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'Couleur du pictogramme');
async function recolor(page, name, input = 'click') {
  if (await colors(page).getAttribute('aria-expanded') !== 'true') await colors(page)[input]();
  await button(page, 'Appliquer la couleur ' + name)[input]();
}
const expectColor = (page, name) => expect(colors(page)).toHaveAccessibleDescription(`Couleur actuelle ${name.toLowerCase()}.`);
const search = page => page.getByRole('searchbox', { name: 'Rechercher un pictogramme' });
const canvas = page => page.getByTestId('board-canvas');
const view = { x: 120, y: -70, zoom: 1.5 };
const color = (where, name) => button(where, 'Couleur ' + name);

async function join(page, id) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('150%');
}
async function open(page) {
  await registerByApi(page, 'Atelier illustré');
  const id = await createBoardByApi(page, 'Idées à explorer');
  const path = '/api/boards/' + id;
  expect((await page.request.put(path + '/start-view', { data: view })).ok()).toBe(true);
  await join(page, id);
  return { id, scene: async () => (await page.request.get(path)).json() };
}
async function show(page) {
  await button(page, 'Icônes').click();
  await expect(search(page)).toBeVisible();
  // Le panneau s’ouvre sans quitter la sélection : le focus va au champ quand on le demande.
  await search(page).focus();
  await expect(button(palette(page), 'Ampoule')).toBeEnabled();
}
async function drag(page, label, drop) {
  const box = await button(palette(page), label).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 6 });
  await expect(page.locator('.placement-preview')).toBeVisible();
}

test('recherche, clavier, clic et annulations successives de la couleur', async ({ page }) => {
  const { scene } = await open(page);
  await show(page);
  // Le panneau défile au lieu de tourner des pages.
  await palette(page).locator('summary').filter({ hasText: 'Personnes et gestes' }).click();
  const choices = palette(page).getByRole('group', { name: 'Personnes et gestes' }).getByRole('button');
  await choices.last().scrollIntoViewIfNeeded();
  await expect(button(palette(page), 'Ampoule')).not.toBeInViewport();
  await button(palette(page), 'Ampoule').scrollIntoViewIfNeeded();
  await expect(button(palette(page), 'Ampoule')).toBeVisible();
  await search(page).fill('zzzzzz');
  await expect(palette(page)).toContainText('Aucune icône trouvée.');
  await search(page).press('Enter');
  expect((await scene()).objects).toHaveLength(0);
  await button(palette(page), 'Effacer la recherche').click();
  await expect(search(page)).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('pictogrammes.png') });
  await search(page).fill('light bulb');
  await search(page).press('Enter');
  await expect(palette(page)).toHaveCount(0);
  await expect.poll(async () => (await scene()).objects).toMatchObject([
    { type: 'image', imageAlt: 'Ampoule', x: 84, y: -106, w: 72, h: 72, fill: '#00000000', strokeWidth: 0 },
  ]);
  const original = (await scene()).objects[0];
  const url = async () => (await scene()).objects[0].url;
  const choose = async name => {
    await recolor(page, name);
    await expectColor(page, name);
    return await url();
  };
  const blue = await choose('Bleu');
  const red = await choose('Corail');
  expect(new Set([blue, red, original.url]).size).toBe(3);
  await page.screenshot({ path: test.info().outputPath('pictogramme-couleur.png') });
  for (const [action, expected] of [['Annuler (Ctrl+Z)', blue], ['Annuler (Ctrl+Z)', original.url],
    ['Rétablir (Ctrl+Maj+Z)', blue], ['Rétablir (Ctrl+Maj+Z)', red]]) {
    await button(page, action).click();
    await expect.poll(url).toBe(expected);
    await expect(colors(page)).toBeVisible();
  }
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await canvas(page).click();
  await expectColor(page, 'Corail');
  await expect.poll(async () => (await scene()).objects).toEqual([{ ...original, url: red }]);
});

test('déposer un pictogramme en couleur sur un tableau à 150 % ou abandonner avec Échap', async ({ page }) => {
  const { scene } = await open(page);
  await show(page);
  const bounds = await canvas(page).boundingBox();
  const drop = { x: Math.round(bounds.x + bounds.width / 2 - 154), y: Math.round(bounds.y + 140) };
  await drag(page, 'Ampoule', drop);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  // Le panneau fermé rend le focus à l’outil qui l’a ouvert.
  await expect(button(page, 'Icônes')).toBeFocused();
  await expect(palette(page)).toHaveCount(0);
  expect((await scene()).objects).toHaveLength(0);
  await show(page);
  await search(page).fill('coeur');
  await color(palette(page), 'Violet').click();
  await drag(page, 'Cœur', drop);
  await expect(async () => {
    const rect = await page.locator('.placement-preview').boundingBox();
    expect(rect.width).toBeCloseTo(108, 0);
    expect(rect.height).toBeCloseTo(108, 0);
    expect(Math.abs(rect.x + 54 - drop.x)).toBeLessThan(1);
    expect(Math.abs(rect.y + 54 - drop.y)).toBeLessThan(1);
  }).toPass({ timeout: 5000 });
  await page.mouse.up();
  await expect(palette(page)).toHaveCount(0);
  await expectColor(page, '#7742c8');
  const { objects } = await scene();
  expect(objects).toMatchObject([{ type: 'image', imageAlt: 'Cœur' }]);
  expect(objects[0].x).toBeCloseTo(view.x + (drop.x - bounds.x - bounds.width / 2) / view.zoom - 36, 0);
  expect(objects[0].y).toBeCloseTo(view.y + (drop.y - bounds.y - bounds.height / 2) / view.zoom - 36, 0);
});

test('changer la couleur, déplacer et annuler les deux actions dans le bon ordre', async ({ page }) => {
  const { scene } = await open(page);
  await canvas(page).press('Control+k');
  const field = page.getByRole('searchbox', { name: 'Rechercher une action' });
  await field.fill('Icônes');
  await field.press('Enter');
  await expect(search(page)).toBeFocused();
  await button(palette(page), 'Ampoule').click();
  await expect(colors(page)).toBeVisible();
  const original = (await scene()).objects[0];
  const object = async () => (await scene()).objects[0];
  await recolor(page, 'Bleu');
  await expectColor(page, 'Bleu');
  const blue = await object();
  expect(blue.url).not.toBe(original.url);
  const box = await canvas(page).boundingBox();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 123, center.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await object()).x).toBeGreaterThan(original.x + 50);
  await expect(colors(page)).toBeVisible();
  for (const expected of [blue, original]) {
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(object).toEqual(expected);
  }
});

test('une nouvelle couleur distante est préservée et le retrait des droits annule un dépôt', async ({ browser, page, baseURL }) => {
  const { id, scene } = await open(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Illustration');
    await grantByApi(page, id, email, 'editor');
    await show(page);
    await button(palette(page), 'Ampoule').click();
    await expect(colors(page)).toBeVisible();
    await join(other, id);
    await canvas(other).click();
    await recolor(other, 'Bleu');
    await expectColor(page, 'Bleu');
    await recolor(page, 'Corail');
    await expectColor(other, 'Corail');
    const before = await scene();
    await button(other, 'Annuler (Ctrl+Z)').click();
    await expect(other.getByText('L’image ou son cadrage a changé.', { exact: false }).first()).toBeVisible();
    expect((await scene()).objects).toEqual(before.objects);
    await show(other);
    const bounds = await canvas(other).boundingBox();
    await drag(other, 'Ampoule', { x: bounds.x + 850, y: bounds.y + 170 });
    await grantByApi(page, id, email, 'viewer');
    await expect(palette(other)).toHaveCount(0);
    await other.mouse.up();
    await expect(colors(other)).toHaveCount(0);
    await expect(button(other, 'Icônes')).toHaveCount(0);
    expect((await scene()).objects).toEqual(before.objects);
  } finally { await context.close(); }
});

test('sur téléphone le choix reste visible et un toucher ajoute une seule icône', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const { scene } = await open(page);
    await button(page, 'Plus d’outils').tap();
    await page.getByRole('group', { name: 'Plus d’outils', exact: true }).getByRole('button', { name: /^Icônes/u }).tap();
    await expect(button(palette(page), 'Ampoule')).toBeVisible();
    const box = await palette(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('icones-mobile.png') });
    await color(palette(page), 'Sarcelle').tap();
    await button(palette(page), 'Ampoule').tap();
    await expect(palette(page)).toHaveCount(0);
    await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'image', imageAlt: 'Ampoule', x: 84, y: -106 }]);
    await expectColor(page, '#087b74');
    await recolor(page, 'Violet', 'tap');
    await expectColor(page, 'Violet');
    await page.screenshot({ path: test.info().outputPath('icones-mobile-couleur.png') });
  } finally { await context.close(); }
});

test('un bouton déjà enfoncé ne remplace pas la couleur choisie entre-temps par un autre membre', async ({ browser, page, baseURL }) => {
  const { id, scene } = await open(page);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Seconde personne');
    await grantByApi(page, id, email, 'editor');
    await show(page);
    await button(palette(page), 'Ampoule').click();
    await expect(colors(page)).toBeVisible();
    await join(other, id);
    await canvas(other).click();
    await colors(page).click();
    const coral = await button(page, 'Appliquer la couleur Corail').boundingBox();
    await page.mouse.move(coral.x + coral.width / 2, coral.y + coral.height / 2);
    await page.mouse.down();
    await recolor(other, 'Bleu');
    await expectColor(page, 'Bleu');
    const before = await scene();
    await page.mouse.up();
    // A second persisted operation fences any incorrectly sent color update.
    await armTool(page, 't');
    await button(page.getByRole('group', { name: 'Ajouter du texte' }), 'Titre').click();
    await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await scene()).objects).toHaveLength(2);
    expect((await scene()).objects[0].url).toBe(before.objects[0].url);
  } finally { await context.close(); }
});

test('Suppr et Retour arrière laissent intacte la sélection derrière la recherche', async ({ page }) => {
  const { scene } = await open(page);
  await show(page);
  await button(palette(page), 'Ampoule').click();
  await expect(colors(page)).toBeVisible();
  const before = await scene();
  await show(page);
  await search(page).fill('coeur');
  await search(page).press('ArrowDown');
  await expect(button(palette(page), 'Cœur')).toBeFocused();
  // Dispatch native clipboard events on the focused result, not synthetic key presses on the canvas.
  const intercepted = await button(palette(page), 'Cœur').evaluate(element => ['copy', 'cut', 'paste'].map(type => {
    const clipboardData = new DataTransfer();
    if (type === 'paste') clipboardData.setData('text/plain', 'Essai');
    return !element.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }));
  }));
  expect(intercepted).toEqual([false, false, false]);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(button(palette(page), 'Cœur')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Icônes')).toBeFocused();
  await expect(colors(page)).toBeVisible();
  expect((await scene()).revision).toBe(before.revision);
});

test('confirmer une couleur personnalisée écrit une seule fois et remplacer l’image retire la palette', async ({ page }) => {
  const { scene } = await open(page);
  await show(page);
  await button(palette(page), 'Ampoule').click();
  await expect(colors(page)).toBeVisible();
  const before = await scene();
  await colors(page).click();
  await button(page, 'Couleur personnalisée').click();
  const picker = page.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  for (const value of ['#eeaffe', '#ed7e16', '#219512']) await picker.fill(value);
  expect((await scene()).revision).toBe(before.revision);
  await button(page, 'Ajouter').click();
  await expect.poll(async () => (await scene()).objects[0].url).not.toBe(before.objects[0].url);
  await expectColor(page, '#219512');
  expect((await scene()).revision).toBe(before.revision + 1);
  const properties = await showObjectProperties(page);
  const chooser = page.waitForEvent('filechooser');
  await button(properties, 'Remplacer l’image').click();
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
  await (await chooser).setFiles({ name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(async () => (await scene()).revision).toBe(before.revision + 2);
  await expect(button(page, 'Remplacer l’image')).toBeVisible();
  await expect(colors(page)).toHaveCount(0);
});

test('une seule zone parente reste proposé après recoloration du pictogramme', async ({ page }) => {
  await registerByApi(page, 'Mise en page');
  const frame = { id: crypto.randomUUID(), type: 'frame', text: 'Atelier', x: -380, y: -120, w: 200, h: 140 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Disposition', objects: [frame] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put('/api/boards/' + id + '/start-view', { data: view })).ok()).toBe(true);
  await join(page, id);
  await show(page);
  await button(palette(page), 'Ampoule').click();
  const properties = await showObjectProperties(page);
  const parent = button(properties, 'Modifier la zone parente');
  for (const name of ['Violet', 'Sarcelle']) {
    await recolor(page, name);
    await expectColor(page, name);
    await expect(parent).toHaveCount(1, { timeout: 2500 });
  }
  await parent.click();
  const choices = page.getByRole('combobox', { name: 'Zone parente' });
  await expect(choices).toBeFocused();
  await choices.press('Escape');
  await canvas(page).click({ position: { x: 110, y: 180 } });
  await expect(parent).toHaveCount(0);
});

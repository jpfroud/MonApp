import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const toolbar = (page, locked = false) => page.getByRole('group', {
  name: locked ? 'Actions de la note verrouillée' : 'Mise en forme de la sélection', exact: true,
});
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const button = (container, name) => container.getByRole('button', { name, exact: true });
const item = (page, name) => selectionMenu(page).getByRole('menuitem', { name, exact: true });
const note = () => ({ id: randomUUID(), type: 'sticky', text: 'C’est quand même pas mal', x: -124, y: -76, w: 184, h: 148, fontSize: 26 });

async function install(page, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Actions directes des notes', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const view = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(view.ok()).toBe(true);
  return board.id;
}

async function open(page, id) {
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') views.push(frame.view);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  return page.getByTestId('board-canvas');
}

async function scene(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function at(canvas, { x, y }, mouseButton = 'left') {
  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  await canvas.click({ button: mouseButton, position: { x: surface.width / 2 + x, y: surface.height / 2 + y } });
}

const center = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
const placed = async (page, boardId, object) => (await scene(page, boardId)).objects.find(candidate => candidate.id === object.id);

for (const width of [390, 1280]) {
  test(`sticky quick actions move, format, link and lock at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await registerByApi(page, 'Autrice de note');
    const sticky = note();
    const boardId = await install(page, [sticky]);
    const canvas = await open(page, boardId);
    await at(canvas, center(sticky));
    const quick = toolbar(page);
    await expect(quick).toBeVisible();
    const bounds = await quick.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(8);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 8);

    const fontSize = quick.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
    await expect(fontSize).toHaveValue('26');
    const unchanged = (await scene(page, boardId)).revision;
    await fontSize.fill('129');
    await fontSize.press('Enter');
    expect((await scene(page, boardId)).revision).toBe(unchanged);
    await fontSize.fill('46');
    await fontSize.press('Enter');
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(46);
    await canvas.press('Control+z');
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(26);
    await expect(fontSize).toHaveValue('26');

    await button(quick, 'Augmenter la taille du texte').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(28);
    await button(quick, 'Réduire la taille du texte').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(26);
    const automatic = button(quick, 'Ajuster automatiquement la taille du texte');
    await automatic.click();
    await expect(automatic).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBeUndefined();
    await expect(fontSize).toHaveValue('');

    await button(quick, 'Déplacer la note').click();
    await expect(canvas).toBeFocused();
    await canvas.press('Escape');
    await expect(quick).toBeVisible();
    await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: sticky.x, y: sticky.y });
    await button(quick, 'Déplacer la note').click();
    await button(page, 'Annuler le déplacement').click();
    await expect(canvas).toBeFocused();
    await button(quick, 'Déplacer la note').click();
    const destination = { x: 48, y: 137 };
    await at(canvas, destination);
    const moved = { x: destination.x - sticky.w / 2, y: destination.y - sticky.h / 2 };
    await expect.poll(async () => {
      const current = await placed(page, boardId, sticky);
      return Math.hypot(current.x - moved.x, current.y - moved.y);
    }).toBeLessThan(1);
    const position = await placed(page, boardId, sticky);
    await button(quick, 'Déplacer la note').click();
    await canvas.press('Shift+ArrowLeft');
    await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: position.x - 10, y: position.y });

    await button(quick, 'Ajouter un lien associé').click();
    const dialog = page.getByRole('dialog', { name: 'Lien du post-it' });
    const url = dialog.getByRole('textbox', { name: 'Lien associé', exact: true });
    await expect(url).toBeFocused();
    await url.fill('https://example.test/note');
    await button(dialog, 'Enregistrer le lien').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await placed(page, boardId, sticky)).linkUrl).toBe('https://example.test/note');

    await button(quick, 'Verrouiller la note').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).locked).toBe(true);
    const locked = toolbar(page, true);
    await expect(locked).toBeVisible();
    await expect(locked.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true })).toHaveCount(0);
    await expect(button(locked, 'Déplacer la note')).toHaveCount(0);
    await button(locked, 'Déverrouiller la note').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).locked).toBe(false);
    await expect(quick).toBeVisible();

    const more = button(quick, 'Plus d’actions pour la note');
    await more.click();
    await expect(item(page, 'Propriétés')).toBeFocused();
    await expect(selectionMenu(page).getByRole('group', { name: 'Presse-papiers' })).toBeVisible();
    await expect(item(page, 'Modifier le lien associé')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  });
}

test('a sticky label can be aligned from its selection without opening Properties', async ({ page }) => {
  await registerByApi(page, 'Autrice de note');
  const sticky = note();
  const boardId = await install(page, [sticky]);
  const canvas = await open(page, boardId);
  await at(canvas, center(sticky));
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  if (await properties.isVisible()) await button(properties, 'Fermer le volet').click();
  const quick = toolbar(page);
  const align = button(quick, 'Alignement du texte');
  const menu = page.getByRole('menu', { name: 'Alignement du texte', exact: true });
  const option = name => menu.getByRole('menuitemradio', { name, exact: true });
  await align.press('Enter', { timeout: 5000 });
  await expect(option('Centrer le texte')).toHaveAttribute('aria-checked', 'true');
  await option('Aligner le texte à gauche').press('Enter');
  await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ textAlign: 'left', text: sticky.text, fontSize: sticky.fontSize });
  await expect(properties).toHaveCount(0);
  await expect(align).toBeFocused();
  await canvas.press('Control+z');
  await expect.poll(async () => (await placed(page, boardId, sticky)).textAlign ?? 'center').toBe('center');
  await canvas.press('Shift+F10');
  await item(page, 'Alignement du texte').press('Enter');
  await expect(option('Centrer le texte')).toHaveAttribute('aria-checked', 'true');
  await option('Aligner le texte à droite').press('Enter');
  await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ textAlign: 'right', text: sticky.text });
});

test('right-click gives each account the permitted sticky actions and comments the selected note', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Autrice de note');
  const sticky = note();
  const other = { ...note(), x: 160, layer: 4, text: 'Autre note' };
  const boardId = await install(page, [sticky, other]);
  const canvas = await open(page, boardId);
  await at(canvas, center(sticky), 'right');
  await item(page, 'Mettre au premier plan').click();
  await expect.poll(async () => (await placed(page, boardId, sticky)).layer).toBeGreaterThan(other.layer);

  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  try {
    const commenter = await context.newPage();
    const address = await registerByApi(commenter, 'Commentatrice de note');
    await grantByApi(page, boardId, address, 'commenter');
    const target = await open(commenter, boardId);
    await at(target, center(sticky), 'right');
    await expect(item(commenter, 'Commenter la note')).toBeVisible();
    for (const name of ['Déplacer la note', 'Verrouiller la note', 'Couper', 'Coller ici', 'Dupliquer', 'Supprimer']) {
      await expect(item(commenter, name)).toHaveCount(0);
    }
    await item(commenter, 'Commenter la note').click();
    const compose = commenter.getByRole('textbox', { name: 'Commentaire', exact: true });
    await expect(compose).toBeFocused();
    await compose.fill('Témoin de commentaire dirigé');
    await button(commenter, 'Publier').click();
    await expect.poll(async () => (await scene(page, boardId)).comments.map(({ objectId, text }) => ({ objectId, text })))
      .toContainEqual({ objectId: sticky.id, text: 'Témoin de commentaire dirigé' });
  } finally { await context.close(); }
});

test('cut waits for the clipboard and the shared object menu keeps controls scoped', async ({ page }) => {
  await registerByApi(page, 'Autrice de note et de forme');
  const sticky = note();
  const shape = { ...note(), type: 'rect', x: 174, text: 'Rectangle pour le menu commun' };
  const boardId = await install(page, [sticky, shape]);
  const canvas = await open(page, boardId);
  await at(canvas, center(shape), 'right');
  for (const name of ['Mettre au premier plan', 'Commenter l’objet', 'Ajouter un lien associé', 'Copier', 'Coller ici', 'Dupliquer', 'Copier le lien']) {
    await expect(item(page, name)).toBeVisible();
  }
  await expect(item(page, 'Déplacer la note')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.evaluate(() => {
    const clipboard = { written: null, finish: null };
    window.noteClipboard = clipboard;
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: text => new Promise(resolve => {
        clipboard.written = text;
        clipboard.finish = resolve;
      }),
    });
    Object.defineProperty(navigator.clipboard, 'read', {
      configurable: true,
      value: async () => [{ types: ['text/plain'], getType: () => new Blob([clipboard.written], { type: 'text/plain' }) }],
    });
  });
  await at(canvas, center(sticky), 'right');
  await item(page, 'Couper').click();
  await expect.poll(() => page.evaluate(() => window.noteClipboard.written)).toContain(sticky.text);
  expect((await scene(page, boardId)).objects.map(({ id }) => id)).toEqual([sticky.id, shape.id]);
  await page.evaluate(() => window.noteClipboard.finish());
  await expect.poll(async () => (await scene(page, boardId)).objects.map(({ id }) => id)).toEqual([shape.id]);
  await at(canvas, { x: -210, y: 112 }, 'right');
  await page.getByRole('menu', { name: 'Actions du tableau', exact: true })
    .getByRole('menuitem', { name: 'Coller ici', exact: true }).click();
  await expect.poll(async () => (await scene(page, boardId)).objects.some(object => object.type === 'sticky'
    && object.id !== sticky.id && object.text === sticky.text)).toBe(true);
});

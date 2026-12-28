import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { chooseContextCommand, contextCommand, expectBoardFocused, grantByApi, redoReady, registerByApi, undoReady } from './support.mjs';

const toolbar = (page, locked = false) => page.getByRole('group', {
  name: locked ? 'Actions du post-it verrouillé' : 'Mise en forme de la sélection', exact: true,
});
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const button = (container, name) => container.getByRole('button', { name, exact: true });
const item = (page, name) => selectionMenu(page).getByRole('menuitem', { name, exact: true });
const command = (page, name) => contextCommand(selectionMenu(page), name);
/** Niveaux du verrou, réservés au propriétaire : qui pourra le lever. */
const locks = 'Options de verrouillage', animators = 'Seuls les animateurs peuvent déverrouiller', members = 'Tout membre peut déverrouiller';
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

async function moveHandle(page, canvas, sticky) {
  const views = page.getByRole('group', { name: 'Vues du tableau', exact: true });
  if (await views.isVisible()) await button(views, 'Rechercher').click();
  await at(canvas, center(sticky));
  const handle = button(toolbar(page), 'Déplacer le post-it');
  await expect(handle).toBeEnabled();
  return handle;
}

async function startHandleDrag(page, handle, dx, dy) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
}

test('dragging the toolbar handle previews, cancels and drops a note into a frame', async ({ page }, testInfo) => {
  await registerByApi(page, 'Autrice de note');
  const sticky = { ...note(), color: '#71d2ae' };
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone de tri', x: 118, y: -20, w: 440, h: 300 };
  const boardId = await install(page, [sticky, frame]);
  const canvas = await open(page, boardId);
  const handle = await moveHandle(page, canvas, sticky);
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('poignee-post-it.png') });
  const before = await scene(page, boardId);
  const dx = 300, dy = 100;
  const pixel = () => canvas.evaluate((surface, point) => {
    const { width, height } = surface.getBoundingClientRect();
    return Array.from(surface.getContext('2d').getImageData(Math.round((width / 2 + point.x) * surface.width / width),
      Math.round((height / 2 + point.y) * surface.height / height), 1, 1).data);
  }, { x: sticky.x + 22 + dx, y: sticky.y + 22 + dy });
  const empty = await pixel();
  try {
    await startHandleDrag(page, handle, 0, 0);
    await page.keyboard.press('Escape');
  } finally { await page.mouse.up(); }
  await expect(button(page, 'Annuler le déplacement')).toHaveCount(0);
  await expect(handle).toBeVisible();
  await handle.focus();
  await expect(handle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Annuler le déplacement')).toBeVisible();
  await canvas.press('Escape');
  await expect(handle).toBeVisible();

  try {
    await startHandleDrag(page, handle, dx, dy);
    // La note suit la poignée, teintée comme tout objet que la zone survolée va prendre : #71d2ae garde sa clarté,
    // prend la teinte de #2f66e8 (mode « color »), puis reçoit ce bleu à 25 %.
    await expect.poll(pixel).toEqual([121, 159, 249, 255]);
    expect(await scene(page, boardId)).toEqual(before);
    await page.keyboard.press('Escape');
  } finally { await page.mouse.up(); }
  await expect.poll(pixel).toEqual(empty);
  await expectBoardFocused(page);
  await expect(handle).toBeVisible();
  expect(await scene(page, boardId)).toEqual(before);

  try { await startHandleDrag(page, handle, dx, dy); }
  finally { await page.mouse.up(); }
  await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: sticky.x + dx, y: sticky.y + dy, frameParentId: frame.id });
  await expect(button(page, 'Annuler le déplacement')).toHaveCount(0);
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(async () => {
    const restored = await placed(page, boardId, sticky);
    return { ...restored, frameParentId: restored.frameParentId ?? null };
  }).toEqual({ ...before.objects.find(object => object.id === sticky.id), frameParentId: null });
});


test('the ordinary sticky lock keeps the note observed when pressed', async ({ page, browser, baseURL }) => {
  const colleague = await browser.newContext({ baseURL });
  try {
    const editor = await colleague.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Verrou'), registerByApi(editor, 'Élie Édition')]);
    const sticky = note();
    const boardId = await install(page, [sticky]);
    await grantByApi(page, boardId, email, 'editor');
    const [canvas, editorCanvas] = await Promise.all([open(page, boardId), open(editor, boardId)]);
    await Promise.all([moveHandle(page, canvas, sticky), moveHandle(editor, editorCanvas, sticky)]);
    const before = await scene(page, boardId);
    const lock = button(toolbar(page), 'Verrouiller le post-it');

    await page.bringToFront();
    await lock.hover();
    await page.mouse.down();
    try {
      await button(toolbar(editor), 'Gras').evaluate(element => element.click());
      await expect(button(toolbar(page), 'Gras')).toHaveAttribute('aria-pressed', 'true');
    } finally { await page.mouse.up(); }

    await expect(lock).toBeVisible();
    expect((await scene(page, boardId)).revision).toBe(before.revision + 1);
    expect(await placed(page, boardId, sticky)).toMatchObject({ fontWeight: 'bold' });
    expect((await placed(page, boardId, sticky)).locked).not.toBe(true);
    await lock.click();
    await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ fontWeight: 'bold', locked: true });
  } finally { await colleague.close(); }
});

test('a permission change cancels a held toolbar move', async ({ page, browser, baseURL }) => {
  const editing = await browser.newContext({ baseURL });
  try {
    const editor = await editing.newPage();
    const [email] = await Promise.all([registerByApi(editor, 'Éditeur de note'), registerByApi(page, 'Autrice de note')]);
    const sticky = note();
    const boardId = await install(page, [sticky]);
    await grantByApi(page, boardId, email, 'editor');
    const canvas = await open(editor, boardId);
    const handle = await moveHandle(editor, canvas, sticky);
    const before = await scene(page, boardId);
    try {
      await startHandleDrag(editor, handle, 96, 50);
      // La barre s’efface sans disparaître et ne prend plus le pointeur.
      await expect(toolbar(editor).locator('..')).toHaveCSS('pointer-events', 'none');
      await grantByApi(page, boardId, email, 'viewer');
      await expect(editor.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    } finally { await editor.mouse.up(); }
    expect(await scene(page, boardId)).toMatchObject({ revision: before.revision, objects: before.objects });
    await expect(handle).toHaveCount(0);
  } finally { await editing.close(); }
});

test.describe('touch handle', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a finger drags the note from its selection toolbar', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Native touch drag is driven through the Chromium input protocol.');
    await registerByApi(page, 'Autrice de note tactile');
    const sticky = note();
    const boardId = await install(page, [sticky]);
    const canvas = await open(page, boardId);
    const surface = await canvas.boundingBox();
    await page.touchscreen.tap(surface.x + surface.width / 2 + center(sticky).x, surface.y + surface.height / 2 + center(sticky).y);
    const handle = button(toolbar(page), 'Déplacer le post-it');
    await expect(handle).toBeEnabled();
    const box = await handle.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(40);
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
    const dx = 62, dy = 38;
    const before = await scene(page, boardId);
    const input = await page.context().newCDPSession(page);
    try {
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] });
      await input.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await expect(handle).toBeVisible();
      expect(await scene(page, boardId)).toEqual(before);

      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] });
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: sticky.x + dx, y: sticky.y + dy });
      await expect(button(page, 'Annuler le déplacement')).toHaveCount(0);
    } finally { await input.detach(); }
  });
});

for (const width of [390, 1280]) {
  test(`sticky quick actions move, format, link and lock at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await registerByApi(page, 'Autrice de note');
    const sticky = note();
    const boardId = await install(page, [sticky]);
    const canvas = await open(page, boardId);
    // Keep the fixture camera centred while this test targets absolute canvas coordinates.
    const views = page.getByRole('group', { name: 'Vues du tableau', exact: true });
    if (await views.isVisible()) await button(views, 'Rechercher').click();
    await at(canvas, center(sticky));
    const quick = toolbar(page);
    await expect(quick).toBeVisible();
    const bounds = await quick.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(8);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 8);

    const fontSize = quick.getByRole('spinbutton', { name: 'Taille du texte du post-it', exact: true });
    await expect(fontSize).toHaveValue('26');
    const unchanged = (await scene(page, boardId)).revision;
    await fontSize.fill('257');
    await fontSize.press('Enter');
    expect((await scene(page, boardId)).revision).toBe(unchanged);
    await fontSize.fill('46');
    await fontSize.press('Enter');
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(46);
    await undoReady(page);
    await canvas.press('Control+z');
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(26);
    await expect(fontSize).toHaveValue('26');

    await button(quick, 'Augmenter la taille du texte').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(36);
    await button(quick, 'Réduire la taille du texte').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBe(24);
    const automatic = quick.getByRole('menuitemradio', { name: 'Ajuster automatiquement la taille du texte', exact: true });
    await fontSize.click();
    await automatic.click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).fontSize).toBeUndefined();
    await expect(fontSize).toHaveValue('');
    await fontSize.click();
    await expect(automatic).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    await button(quick, 'Déplacer le post-it').click();
    await expect(button(page, 'Annuler le déplacement')).toBeVisible();
    await expect(canvas).toBeFocused();
    await canvas.press('Escape');
    await expect(quick).toBeVisible();
    await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: sticky.x, y: sticky.y });
    await button(quick, 'Déplacer le post-it').click();
    await button(page, 'Annuler le déplacement').click();
    await expectBoardFocused(page);
    await button(quick, 'Déplacer le post-it').click();
    const destination = { x: 48, y: 137 };
    await at(canvas, destination);
    const moved = { x: destination.x - sticky.w / 2, y: destination.y - sticky.h / 2 };
    await expect.poll(async () => {
      const current = await placed(page, boardId, sticky);
      return Math.hypot(current.x - moved.x, current.y - moved.y);
    }).toBeLessThan(1);
    const position = await placed(page, boardId, sticky);
    await button(quick, 'Déplacer le post-it').click();
    await canvas.press('Shift+ArrowLeft');
    await expect.poll(() => placed(page, boardId, sticky)).toMatchObject({ x: position.x - 10, y: position.y });

    await canvas.press('Shift+F10');
    await (await command(page, 'Lien associé')).click();
    const dialog = page.getByRole('dialog', { name: 'Lien du post-it' });
    const url = dialog.getByRole('textbox', { name: 'Lien associé', exact: true });
    await expect(url).toBeFocused();
    await url.fill('https://example.test/note');
    await button(dialog, 'Enregistrer le lien').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await placed(page, boardId, sticky)).linkUrl).toBe('https://example.test/note');

    await button(quick, 'Verrouiller le post-it').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).locked).toBe(true);
    const locked = toolbar(page, true);
    await expect(locked).toBeVisible();
    await expect(locked.getByRole('spinbutton', { name: 'Taille du texte du post-it', exact: true })).toHaveCount(0);
    await expect(button(locked, 'Déplacer le post-it')).toHaveCount(0);
    await button(locked, 'Déverrouiller le post-it').click();
    await expect.poll(async () => (await placed(page, boardId, sticky)).locked).toBe(false);
    await expect(quick).toBeVisible();

    await canvas.press('Shift+F10');
    await expect(item(page, 'Informations')).toBeFocused();
    for (const name of ['Propriétés', 'Couper', 'Copier le texte', 'Modifier le lien associé']) await expect(await command(page, name)).toBeVisible();
    await expect(item(page, 'Copier le lien')).toBeVisible();
    for (let level = 0; level < 2; level++) await page.keyboard.press('Escape');
    await expect(selectionMenu(page)).toHaveCount(0);
    await expectBoardFocused(page);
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
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(async () => (await placed(page, boardId, sticky)).textAlign ?? 'center').toBe('center');
  await canvas.press('Shift+F10');
  await expect(selectionMenu(page)).toBeVisible();
  await expect(item(page, 'Alignement du texte')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await align.press('Enter');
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
  await (await command(page, 'Mettre au premier plan')).click();
  await expect.poll(async () => (await placed(page, boardId, sticky)).layer).toBeGreaterThan(other.layer);

  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  try {
    const commenter = await context.newPage();
    const address = await registerByApi(commenter, 'Commentatrice de note');
    await grantByApi(page, boardId, address, 'commenter');
    const target = await open(commenter, boardId);
    // La barre du commentateur garde les réactions, sans poignée de déplacement.
    await at(target, center(sticky));
    await expect(button(commenter, 'Réactions du post-it')).toBeVisible();
    await expect(button(commenter, 'Déplacer le post-it')).toHaveCount(0);
    await at(target, center(sticky), 'right');
    await expect(await command(commenter, 'Ajouter un commentaire')).toBeVisible();
    for (const name of ['Couper', 'Coller ici', 'Mettre au premier plan']) await expect(await command(commenter, name)).toHaveCount(0);
    for (const name of ['Verrouiller', 'Déverrouiller', 'Dupliquer', 'Vider le contenu', 'Supprimer']) await expect(item(commenter, name)).toHaveCount(0);
    await (await command(commenter, 'Ajouter un commentaire')).click();
    const bubble = commenter.getByRole('dialog', { name: /^Nouveau commentaire sur « / });
    const compose = bubble.getByRole('textbox', { name: 'Commentaire', exact: true });
    await expect(compose).toBeFocused();
    await compose.fill('Témoin de commentaire dirigé');
    await button(bubble, 'Envoyer').click();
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
  for (const name of ['Mettre au premier plan', 'Ajouter un commentaire', 'Lien associé', 'Coller ici']) await expect(await command(page, name)).toBeVisible();
  await expect(await contextCommand(selectionMenu(page), 'Copier', 'Copier')).toBeVisible();
  for (const name of ['Dupliquer', 'Copier le lien']) await expect(item(page, name)).toBeVisible();
  await expect(item(page, 'Vider le contenu')).toHaveCount(0);
  for (let level = 0; level < 2; level++) await page.keyboard.press('Escape');
  await expect(selectionMenu(page)).toHaveCount(0);

  await page.evaluate(() => {
    const clipboard = { written: null, finish: null };
    window.noteClipboard = clipboard;
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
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
  await (await command(page, 'Couper')).click();
  await expect.poll(() => page.evaluate(() => window.noteClipboard.written)).toContain(sticky.text);
  expect((await scene(page, boardId)).objects.map(({ id }) => id)).toEqual([sticky.id, shape.id]);
  await page.evaluate(() => window.noteClipboard.finish());
  await expect.poll(async () => (await scene(page, boardId)).objects.map(({ id }) => id)).toEqual([shape.id]);
  await at(canvas, { x: -210, y: 112 }, 'right');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Coller ici');
  await expect.poll(async () => (await scene(page, boardId)).objects.some(object => object.type === 'sticky'
    && object.id !== sticky.id && object.text === sticky.text)).toBe(true);
});

test.describe('verrou du post-it à 390 pixels', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('le cadenas ordinaire et le choix d’animation restent distincts selon les droits', async ({ page, browser, baseURL }, testInfo) => {
    const editor = await browser.newPage({ baseURL });
    const reader = await browser.newPage({ baseURL });
    try {
      const [, editorEmail, readerEmail] = await Promise.all([
        registerByApi(page, 'Anne Verrou de la barre'), registerByApi(editor, 'Éditeur du post-it'), registerByApi(reader, 'Lectrice du post-it'),
      ]);
      const sticky = note();
      const id = await install(page, [sticky]);
      await grantByApi(page, id, editorEmail, 'editor');
      await grantByApi(page, id, readerEmail, 'viewer');
      const [ownerCanvas, editorCanvas, readerCanvas] = await Promise.all([open(page, id), open(editor, id), open(reader, id)]);
      const ownerBox = await ownerCanvas.boundingBox();
      expect(ownerBox).toBeTruthy();
      const point = center(sticky);
      await ownerCanvas.tap({ position: { x: ownerBox.width / 2 + point.x, y: ownerBox.height / 2 + point.y } });
      await at(editorCanvas, point);
      await at(readerCanvas, point);

      const label = locks;
      const choice = button(toolbar(page), label);
      const ordinary = button(toolbar(page), 'Verrouiller le post-it');
      const menu = page.getByRole('menu', { name: label, exact: true });
      const menuOrdinary = menu.getByRole('menuitemradio', { name: members, exact: true });
      const animation = menu.getByRole('menuitemradio', { name: animators, exact: true });
      const state = () => scene(page, id);
      const { revision } = await state();
      await expect(button(editor, label)).toHaveCount(0);
      await expect(button(toolbar(editor), 'Verrouiller le post-it')).toBeEnabled();
      await expect(button(reader, label)).toHaveCount(0);
      await expect(button(reader, 'Verrouiller le post-it')).toHaveCount(0);
      const choiceBox = await choice.boundingBox();
      const lockBox = await ordinary.boundingBox();
      expect(choiceBox.width).toBeGreaterThanOrEqual(44);
      expect(choiceBox.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(choiceBox.x - lockBox.x - lockBox.width)).toBeLessThan(2);

      await choice.press('Enter');
      await expect(animation).toBeFocused();
      await animation.press('ArrowDown');
      await expect(menuOrdinary).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(choice).toBeFocused();
      expect((await state()).revision).toBe(revision);

      await ordinary.tap();
      await expect(toolbar(editor, true)).toBeVisible();
      expect((await state()).revision).toBe(revision + 1);
      await button(toolbar(page, true), label).tap();
      await expect(menuOrdinary).toHaveAttribute('aria-checked', 'true');
      await expect(animation).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press('Escape');
      await button(toolbar(page, true), 'Déverrouiller le post-it').tap();
      await expect(toolbar(editor)).toBeVisible();
      await expect(button(page, label)).toBeVisible();
      expect((await state()).revision).toBe(revision + 2);

      await choice.tap();
      await expect(menu).toBeVisible();
      const box = await menu.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('options-verrou-post-it-390.png') });
      await animation.tap();
      await expect(toolbar(editor, true)).toBeVisible();
      await expect.poll(async () => (await state()).revision).toBe(revision + 3);
      await expect(button(editor, label)).toHaveCount(0);
      await button(toolbar(page, true), label).tap();
      await expect(animation).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
      // Un membre ne le lève pas ; le propriétaire, si, en un geste.
      await button(toolbar(editor, true), 'Déverrouiller le post-it').click();
      await expect(editor.getByText('Seules les personnes qui animent le tableau peuvent lever ce verrou.', { exact: true })).toBeVisible();
      expect((await state()).revision).toBe(revision + 3);
      // Sur téléphone, ce volet couvre le tableau : le refermer rend la barre.
      await button(editor.getByRole('complementary', { name: 'Propriétés', exact: true }), 'Fermer le volet').click();
      await button(toolbar(page, true), 'Déverrouiller le post-it').tap();
      await expect(toolbar(editor)).toBeVisible();
      expect((await state()).revision).toBe(revision + 4);
    } finally { await Promise.all([editor.close(), reader.close()]); }
  });
});

test('la lecture d’animation retardée ne remplace pas le verrou ordinaire concurrent', async ({ page, browser, baseURL }) => {
  const editor = await browser.newPage({ baseURL });
  try {
    const [, email] = await Promise.all([registerByApi(page, 'Animation et concurrence'), registerByApi(editor, 'Verrou ordinaire concurrent')]);
    const sticky = note();
    const id = await install(page, [sticky]);
    await grantByApi(page, id, email, 'editor');
    const [canvas, editorCanvas] = await Promise.all([open(page, id), open(editor, id)]);
    await at(canvas, center(sticky));
    await at(editorCanvas, center(sticky));
    const { revision } = await scene(page, id);
    const lockPath = `/api/boards/${id}/object-lock/${sticky.id}`;
    const writes = [];
    page.on('request', request => {
      if (request.method() === 'PUT' && new URL(request.url()).pathname === lockPath) writes.push(request.postDataJSON());
    });
    await page.evaluate(path => {
      const previous = window.fetch;
      window.fetch = async (...args) => {
        const response = await previous(...args);
        if (new URL(response.url).pathname !== path || args[1]?.method !== 'GET') return response;
        window.fetch = previous;
        const read = response.json.bind(response);
        response.json = async () => {
          const payload = await read();
          await new Promise(resolve => {
            window.releaseAnimationLock = () => { resolve(); return args[1].signal.aborted; };
          });
          return payload;
        };
        return response;
      };
    }, lockPath);
    await button(toolbar(page), locks).press('Enter');
    await page.getByRole('menu', { name: locks, exact: true }).getByRole('menuitemradio', { name: animators, exact: true }).press('Enter');
    await page.waitForFunction(() => typeof window.releaseAnimationLock === 'function');
    await button(toolbar(editor), 'Verrouiller le post-it').click();
    await expect(toolbar(page, true)).toBeVisible();
    expect(await page.evaluate(() => window.releaseAnimationLock())).toBe(false);
    await expect(page.getByText('L’objet a changé. Relisez le verrou.', { exact: true })).toBeVisible();
    await button(toolbar(page, true), locks).press('Enter');
    await expect(page.getByRole('menuitemradio', { name: members, exact: true })).toHaveAttribute('aria-checked', 'true');
    expect(writes).toEqual([]);
    expect(await scene(page, id)).toMatchObject({ revision: revision + 1, objects: [{ ...sticky, locked: true }] });
  } finally { await editor.close(); }
});

test('facilitator lock from the note menu and keyboard verifies the target and restores canvas focus', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  try {
    const editor = await other.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Animation directe'), registerByApi(editor, 'Participation directe')]);
    const sticky = note();
    const id = await install(page, [sticky]);
    await grantByApi(page, id, email, 'editor');
    const [canvas, second] = await Promise.all([open(page, id), open(editor, id)]);
    const snapshot = () => scene(page, id);
    const { revision } = await snapshot();
    const commands = [];
    for (const view of [page, editor]) view.on('request', request => {
      if (request.method() === 'PUT' && new URL(request.url()).pathname === '/api/boards/' + id + '/object-lock/' + sticky.id) {
        commands.push(request.postDataJSON().mode);
      }
    });
    const expectState = async (delta, modes) => {
      await expect.poll(async () => (await snapshot()).revision).toBe(revision + delta);
      expect(commands).toEqual(modes);
    };
    await at(second, center(sticky), 'right');
    await expect(item(editor, 'Verrouiller')).toBeVisible();
    await expect(await command(editor, animators)).toHaveCount(0);
    await editor.keyboard.press('Escape');
    await second.press('Control+Shift+s');
    await expect(editor.getByRole('dialog')).toHaveCount(0);
    await at(canvas, center(sticky), 'right');
    await expect(await command(page, animators)).toBeVisible();
    for (let level = 0; level < 2; level++) await page.keyboard.press('Escape');
    await expect(selectionMenu(page)).toHaveCount(0);
    await expectBoardFocused(page);
    await expectState(0, []);

    await at(canvas, center(sticky), 'right');
    await (await command(page, animators)).click();
    await expect(toolbar(editor, true)).toBeVisible();
    await expect(canvas).toBeFocused();
    await expectState(1, ['facilitator']);
    await button(toolbar(page, true), 'Déverrouiller le post-it').click();
    await expect(toolbar(editor)).toBeVisible();
    await expectState(2, ['facilitator', 'open']);

    await canvas.press('Meta+Shift+s');
    await expect(toolbar(editor, true)).toBeVisible();
    await expect(canvas).toBeFocused();
    await expectState(3, ['facilitator', 'open', 'facilitator']);
    await canvas.press('Control+Shift+l');
    await expect(toolbar(editor)).toBeVisible();
    await expectState(4, ['facilitator', 'open', 'facilitator', 'open']);

    await canvas.press('Control+Shift+l');
    await expect(toolbar(editor, true)).toBeVisible();
    await expect(toolbar(page, true)).toBeVisible();
    await expectState(5, ['facilitator', 'open', 'facilitator', 'open']);
    await canvas.press('Meta+Shift+l');
    await expect(toolbar(editor)).toBeVisible();
    await expect(toolbar(page)).toBeVisible();
    await expectState(6, ['facilitator', 'open', 'facilitator', 'open']);
  } finally { await other.close(); }
});

test('a late lock inspection cannot replace a newer export dialog', async ({ page }) => {
  await registerByApi(page, 'Consigne protégée');
  const sticky = note();
  const id = await install(page, [sticky]);
  const canvas = await open(page, id);
  await at(canvas, center(sticky));
  await canvas.press('Control+Shift+s');
  await expect(toolbar(page, true)).toBeVisible();

  const path = '/api/boards/' + id + '/object-lock/' + sticky.id;
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === path) writes.push(request.postDataJSON());
  });
  // Hold a real response after decoding so all engines can release it even when fetch has been aborted.
  await page.evaluate(lockPath => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (new URL(response.url).pathname !== lockPath) return response;
      window.fetch = original;
      const read = response.json.bind(response);
      response.json = async () => {
        const value = await read();
        await new Promise(resolve => {
          window.releaseLockReading = () => {
            resolve();
            return args[1].signal.aborted;
          };
        });
        return value;
      };
      return response;
    };
  }, path);
  await button(toolbar(page, true), 'Déverrouiller le post-it').click();
  await page.waitForFunction(() => typeof window.releaseLockReading === 'function');
  const exporting = page.getByRole('dialog', { name: 'Exporter', exact: true });
  await canvas.press('Control+KeyE');
  await expect(exporting.getByRole('radio', { name: 'PNG', exact: true })).toBeFocused();
  expect(await page.evaluate(() => window.releaseLockReading())).toBe(true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(exporting.getByRole('radio', { name: 'PNG', exact: true })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  // La lecture arrivée trop tard ne lève pas le verrou : son niveau, relu sur le serveur, n’a pas changé.
  await page.keyboard.press('Escape');
  await expect(exporting).toHaveCount(0);
  await button(toolbar(page, true), locks).press('Enter');
  await expect(page.getByRole('menuitemradio', { name: animators, exact: true })).toHaveAttribute('aria-checked', 'true');
  expect(writes).toEqual([]);
  expect((await placed(page, id, sticky)).locked).toBe(true);
});

test('quick facilitator lock supports root text and ellipses and skips framed content', async ({ page }) => {
  await registerByApi(page, 'Animation et formes');
  const paragraph = { id: randomUUID(), x: -250, y: -120, w: 165, h: 110, type: 'text', text: 'Départ' };
  const oval = { id: randomUUID(), x: -250, y: 80, w: 170, h: 110, type: 'ellipse' };
  const frame = { id: randomUUID(), x: 40, y: -130, w: 260, h: 300, type: 'frame', text: 'Arrivée' };
  const nested = { ...note(), x: 75, y: -70, frameParentId: frame.id };
  const id = await install(page, [paragraph, oval, frame, nested]);
  const canvas = await open(page, id);
  for (const target of [paragraph, oval]) {
    await at(canvas, center(target), 'right');
    await (await command(page, animators)).click();
    await expect.poll(async () => (await placed(page, id, target)).locked).toBe(true);
    await at(canvas, center(target), 'right');
    await item(page, 'Déverrouiller').click();
    await expect.poll(async () => (await placed(page, id, target)).locked).toBe(false);
  }
  await at(canvas, center(nested), 'right');
  await expect(item(page, 'Verrouiller')).toBeVisible();
  await expect(await command(page, animators)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(button(toolbar(page), 'Verrouiller le post-it')).toBeVisible();
  await expect(button(toolbar(page), locks)).toHaveCount(0);
  const { revision } = await scene(page, id);
  await canvas.press('Control+Shift+s');
  // Le verrou ordinaire suivant est la seule écriture : le raccourci réservé n’en a produit aucune.
  await canvas.press('Control+Shift+l');
  await expect.poll(async () => (await placed(page, id, nested)).locked).toBe(true);
  expect((await scene(page, id)).revision).toBe(revision + 1);
});

test('ordinary single shape locks are available in the toolbar, context menu and keyboard without lifting facilitator protection', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  const readerContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const reader = await readerContext.newPage();
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Formes et animation'), registerByApi(editor, 'Formes et édition'), registerByApi(reader, 'Formes et lecture'),
    ]);
    const rectangle = { id: randomUUID(), x: -220, y: -70, w: 165, h: 110, type: 'rect', text: 'Départ' };
    const oval = { id: randomUUID(), x: 65, y: -70, w: 170, h: 110, type: 'ellipse', text: 'Arrivée' };
    const id = await install(page, [rectangle, oval]);
    await grantByApi(page, id, editorEmail, 'editor');
    await grantByApi(page, id, readerEmail, 'viewer');
    const [canvas, editorCanvas, readerCanvas] = await Promise.all([open(page, id), open(editor, id), open(reader, id)]);
    const lock = 'Verrouiller la forme', unlock = 'Déverrouiller la forme';
    const expectLocked = (object, locked) => expect.poll(async () => Boolean((await placed(page, id, object)).locked)).toBe(locked);

    for (const shape of [rectangle, oval]) {
      await at(readerCanvas, center(shape), 'right');
      await expect(selectionMenu(reader)).toBeVisible();
      await expect(item(reader, 'Verrouiller')).toHaveCount(0);
      await expect(item(reader, 'Déverrouiller')).toHaveCount(0);
      await reader.keyboard.press('Escape');
      await readerCanvas.press('Control+Shift+l');

      await at(editorCanvas, center(shape));
      await expect(button(toolbar(editor), lock)).toBeVisible();
      await button(toolbar(editor), lock).click();
      await expectLocked(shape, true);
      await expect(button(editor, unlock)).toBeVisible();
      await at(editorCanvas, center(shape), 'right');
      await item(editor, 'Déverrouiller').click();
      await expectLocked(shape, false);

      await at(canvas, center(shape));
      await canvas.press('Control+Shift+l');
      await expectLocked(shape, true);
      await expect(button(page, unlock)).toBeVisible();
      await canvas.press('Meta+Shift+l');
      await expectLocked(shape, false);
    }

    await at(canvas, center(oval), 'right');
    await (await command(page, animators)).click();
    await expectLocked(oval, true);
    await at(editorCanvas, center(oval), 'right');
    await item(editor, 'Déverrouiller').click();
    await expect(editor.getByText('Seules les personnes qui animent le tableau peuvent lever ce verrou.', { exact: true })).toBeVisible();
    await expectLocked(oval, true);
    await expect(editor.getByRole('dialog')).toHaveCount(0);

    await button(page, unlock).click();
    await expectLocked(oval, false);
  } finally {
    await Promise.all([editorContext.close(), readerContext.close()]);
  }
});

test('ordinary text lock is accessible directly and keeps facilitator protection intact', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  const readerContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const reader = await readerContext.newPage();
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Texte et animation'), registerByApi(editor, 'Texte et édition'), registerByApi(reader, 'Texte et lecture'),
    ]);
    const paragraph = { id: randomUUID(), x: -220, y: -70, w: 165, h: 110, type: 'text', text: 'Départ' };
    const id = await install(page, [paragraph]);
    await grantByApi(page, id, editorEmail, 'editor');
    await grantByApi(page, id, readerEmail, 'viewer');
    const [canvas, editorCanvas, readerCanvas] = await Promise.all([open(page, id), open(editor, id), open(reader, id)]);
    const lock = 'Verrouiller le texte', unlock = 'Déverrouiller le texte';
    const expectLocked = locked => expect.poll(async () => Boolean((await placed(page, id, paragraph)).locked)).toBe(locked);

    await at(readerCanvas, center(paragraph), 'right');
    await expect(selectionMenu(reader)).toBeVisible();
    await expect(item(reader, 'Verrouiller')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await readerCanvas.press('Control+Shift+l');
    await expectLocked(false);

    await at(editorCanvas, center(paragraph));
    await expect(button(toolbar(editor), lock)).toBeVisible();
    await button(toolbar(editor), lock).click();
    await expectLocked(true);
    await at(editorCanvas, center(paragraph), 'right');
    await item(editor, 'Déverrouiller').click();
    await expectLocked(false);

    await at(canvas, center(paragraph));
    await canvas.press('Control+Shift+l');
    await expectLocked(true);
    await expect(button(page.getByRole('group', { name: 'Commandes de la sélection', exact: true }), unlock)).toBeVisible();
    await canvas.press('Meta+Shift+l');
    await expectLocked(false);

    await at(canvas, center(paragraph), 'right');
    await (await command(page, animators)).click();
    await expectLocked(true);
    await at(editorCanvas, center(paragraph), 'right');
    await item(editor, 'Déverrouiller').click();
    await expect(editor.getByText('Seules les personnes qui animent le tableau peuvent lever ce verrou.', { exact: true })).toBeVisible();
    await expectLocked(true);
    await expect(editor.getByRole('dialog')).toHaveCount(0);

    await button(page.getByRole('group', { name: 'Commandes de la sélection', exact: true }), unlock).click();
    await expectLocked(false);
  } finally {
    await Promise.all([editorContext.close(), readerContext.close()]);
  }
});


const lock = 'Verrouiller l’objet', unlock = 'Déverrouiller l’objet';
const strokes = ['line', 'arrow', 'connector', 'pen'];
// Le milieu du tableau tombe sur le trait entre ses deux lignes : au survol, ce trait devient une poignée, qui prend le clic à la place du canevas.
const standalonePoint = object => object.points ? { x: object.x + 50, y: object.y }
  : object.type === 'table' ? { x: object.x + object.w / 2, y: object.y + object.h * 3 / 4 } : center(object);
const expectLocked = (page, id, object, locked) => expect.poll(async () => Boolean((await placed(page, id, object)).locked)).toBe(locked);

/** Un tableau de onze objets autonomes, un par type, partagé avec une seconde personne dans son propre navigateur. */
async function standalone(page, browser, baseURL, role) {
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';
  const fields = [
    { type: 'image', url: image, imageAlt: 'Image de recette' }, { type: 'video', text: 'Vidéo de recette' },
    { type: 'document', text: encodeBoardDocument({ title: 'Document', blocks: [{ id: 'texte', kind: 'paragraph', text: 'Note' }] }) },
    { type: 'code', text: 'const x = 1;' },
    { type: 'chart', text: encodeBoardChart({ kind: 'bar', title: 'Mesure', series: 'Série', unit: '', rows: [{ label: 'A', value: 1 }] }) },
    { type: 'card', text: 'Carte autonome' }, { type: 'table', text: serializeTableText([['Colonne'], ['Ligne']]) },
    ...strokes.map(type => ({ type, h: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] })),
  ];
  const objects = fields.map((item, index) => ({ id: randomUUID(), x: -330 + 175 * (index % 4), y: -235 + 155 * Math.floor(index / 4), w: 128, h: 90, ...item }));
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Objets autonomes'), registerByApi(peer, 'Autre personne')]);
    const id = await install(page, objects);
    await grantByApi(page, id, email, role);
    return { context, peer, id, objects };
  } catch (error) { await context.close(); throw error; }
}

/** `unlocked` : ceux qui sont passés par le verrou ; les autres n’en gardent aucune trace. */
async function expectUntouched(page, id, objects, unlocked) {
  for (const object of objects) {
    const final = await placed(page, id, object);
    expect({ ...final, locked: final.locked ?? 'jamais' }).toMatchObject({ x: object.x, y: object.y, w: object.w, h: object.h, type: object.type, locked: unlocked.includes(object) ? false : 'jamais' });
  }
}

test('a reader gets no ordinary lock on standalone native objects', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { context, peer: reader, id, objects } = await standalone(page, browser, baseURL, 'viewer');
  try {
    const readerCanvas = await open(reader, id);
    for (const object of objects) {
      await at(readerCanvas, standalonePoint(object), 'right');
      await expect(selectionMenu(reader)).toBeVisible();
      await expect(item(reader, 'Verrouiller')).toHaveCount(0);
      await reader.keyboard.press('Escape');
      await readerCanvas.press('Control+Shift+l');
      await expectLocked(page, id, object, false);
    }
    await expectUntouched(page, id, objects, []);
  } finally { await context.close(); }
});

for (const [kind, chosen] of [['contents', object => !strokes.includes(object.type)], ['strokes', object => strokes.includes(object.type)]]) {
  test(`standalone native ${kind} lock from the toolbar and the keyboard, and unlock from the context menu`, async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const { context, peer: editor, id, objects } = await standalone(page, browser, baseURL, 'editor');
    try {
      const editorCanvas = await open(editor, id);
      for (const [index, object] of objects.entries()) {
        if (!chosen(object)) continue;
        await test.step(`Verrou ordinaire ${object.type}`, async () => {
          await at(editorCanvas, standalonePoint(object));
          const trigger = button(editor, lock);
          await expect(trigger).toBeVisible();
          if (index % 2) await editorCanvas.press('Control+Shift+l');
          else await trigger.click();
          await expectLocked(page, id, object, true);
          await expect(button(editor, unlock)).toBeVisible();
          await at(editorCanvas, standalonePoint(object), 'right');
          await item(editor, 'Déverrouiller').click();
          await expectLocked(page, id, object, false);
        });
      }
      await expectUntouched(page, id, objects, objects.filter(chosen));
    } finally { await context.close(); }
  });
}

test('an ordinary object lock undoes, redoes, and a held click keeps its first target', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const { context, peer: editor, id, objects } = await standalone(page, browser, baseURL, 'editor');
  try {
    const canvas = await open(page, id), editorCanvas = await open(editor, id);
    const code = objects.find(object => object.type === 'code');
    await at(canvas, center(code));
    await canvas.press('Meta+Shift+l');
    await expectLocked(page, id, code, true);
    await undoReady(page);
    await canvas.press('Control+z');
    await expectLocked(page, id, code, false);
    await redoReady(page);
    await canvas.press('Control+Shift+z');
    await expectLocked(page, id, code, true);
    await canvas.press('Meta+Shift+l');
    await expectLocked(page, id, code, false);
    // A held click captures the original confirmed target. The peer locks that same object
    // before release; the old press must not unlock it by running the replacement action.
    await at(editorCanvas, center(code));
    await page.bringToFront();
    await button(page, lock).hover();
    await page.mouse.down();
    try {
      await button(editor, lock).evaluate(element => element.click());
      await expectLocked(page, id, code, true);
      await expect(button(page, unlock)).toBeVisible();
    } finally { await page.mouse.up(); }
    await expectLocked(page, id, code, true);
    await button(page, unlock).click();
    await expectLocked(page, id, code, false);
    await expectUntouched(page, id, objects, [code]);
  } finally { await context.close(); }
});


test('grouped, contained, mirrored and connected objects take the ordinary lock from the menu, and give it back untouched', async ({ page }) => {
  await registerByApi(page, 'Cibles exclues du cadenas');
  const native = (type, x, y, extra = {}) => ({ id: randomUUID(), type, x, y, w: 118, h: 84, ...extra });
  const frame = native('frame', -400, -160, { w: 180, h: 170, text: 'Zone' });
  const contained = native('code', -380, -110, { frameParentId: frame.id, text: 'code' });
  const group = randomUUID();
  const grouped = [native('code', -130, -110, { groupId: group, text: 'Groupe A' }), native('code', 20, -110, { groupId: group, text: 'Groupe B' })];
  const source = native('card', 190, -110, { text: 'Source' });
  const mirror = native('card', 190, 70, { cardMirrorOf: source.id });
  const from = native('card', -320, 100, { text: 'Départ' });
  const to = native('card', -130, 100, { text: 'Arrivée' });
  const dependency = native('connector', -261, 142, { cardDependency: true, fromId: from.id, toId: to.id, w: 190, h: 0,
    points: [{ x: 0, y: 0 }, { x: 190, y: 0 }] });
  const independent = native('code', 60, 110, { text: 'Autonome' });
  const id = await install(page, [frame, contained, ...grouped, source, mirror, from, to, dependency, independent]);
  const before = await scene(page, id);
  const canvas = page.getByTestId('board-canvas');
  for (const object of [frame, contained, ...grouped, source, mirror, from, to, dependency]) {
    await page.goto(`/?board=${id}#object=${object.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const locked = async () => (await scene(page, id)).objects.filter(candidate => candidate.locked).map(candidate => candidate.id);
    await canvas.press('Shift+F10');
    // Un objet groupé, posé dans une zone ou qui montre une dépendance garde le seul verrou ordinaire.
    const levels = [frame, source, mirror, from, to].includes(object) ? 1 : 0;
    await expect(await command(page, animators)).toHaveCount(levels);
    await (levels ? await command(page, members) : item(page, 'Verrouiller')).click();
    await expect.poll(locked).toEqual([object.id]);
    await expect(button(page, locks)).toHaveCount(levels);
    await canvas.press('Shift+F10');
    await item(page, 'Déverrouiller').click();
    await expect.poll(locked).toEqual([]);
  }
  const unlocked = list => list.map(({ locked, ...object }) => object);
  const after = await scene(page, id);
  expect(unlocked(after.objects)).toEqual(unlocked(before.objects));
  // Neuf objets, un verrou puis sa levée : aucune autre écriture.
  expect(after.revision).toBe(before.revision + 18);
  await page.goto(`/?board=${id}#object=${independent.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(button(page, 'Verrouiller l’objet')).toBeVisible();
});

test('a private workshop suspends the direct ordinary lock and restores it afterwards', async ({ page }) => {
  await registerByApi(page, 'Cadenas pendant l’atelier');
  const code = { id: randomUUID(), type: 'code', x: -110, y: -70, w: 220, h: 140, text: 'const x = 1;' };
  const id = await install(page, [code]);
  const canvas = await open(page, id);
  await at(canvas, center(code));
  const lock = button(page, 'Verrouiller l’objet');
  await expect(lock).toBeVisible();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const path = `/api/boards/${id}/private-workshop`;
  const command = data => page.request.post(path, { headers: { 'X-Canevif-Account': user.id }, data });
  const started = await command({ action: 'start', anonymous: true, allowOthersToClose: false });
  expect(started.status()).toBe(200);
  const { round } = await started.json();
  try {
    await expect(lock).toHaveCount(0);
    await page.keyboard.press('Control+Shift+l');
    expect((await placed(page, id, code)).locked).not.toBe(true);
  } finally {
    expect((await command({ action: 'close', roundId: round.id })).status()).toBe(200);
  }
  await at(canvas, center(code));
  await expect(lock).toBeVisible();
  await lock.click();
  await expect.poll(async () => (await placed(page, id, code)).locked).toBe(true);
});

test.describe('direct ordinary object lock on touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a narrow touch toolbar locks and unlocks a native code block', async ({ page }) => {
    await registerByApi(page, 'Verrou tactile');
    const code = { id: randomUUID(), type: 'code', x: -110, y: -70, w: 220, h: 140, text: 'const x = 1;' };
    const id = await install(page, [code]);
    const canvas = await open(page, id);
    await canvas.tap();
    const lock = button(page, 'Verrouiller l’objet');
    const unlock = button(page, 'Déverrouiller l’objet');
    await expect(lock).toBeVisible();
    await lock.tap();
    await expect.poll(async () => (await placed(page, id, code)).locked).toBe(true);
    await expect(unlock).toBeVisible();
    await unlock.tap();
    await expect.poll(async () => (await placed(page, id, code)).locked).toBe(false);
  });
});


test('native text and shape move directly from the selection toolbar', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Déplacement forme'), registerByApi(reader, 'Lecture déplacement')]);
    const paragraph = { id: randomUUID(), x: -250, y: -110, w: 165, h: 110, type: 'text', text: 'Départ' };
    const shape = { id: randomUUID(), x: 65, y: 70, w: 170, h: 110, type: 'ellipse', text: 'Arrivée' };
    const id = await install(page, [paragraph, shape]);
    await grantByApi(page, id, readerEmail, 'viewer');
    const [canvas, readerCanvas] = await Promise.all([open(page, id), open(reader, id)]);
    const move = 'Déplacer l’objet';
    const before = await scene(page, id);
    for (const target of [paragraph, shape]) {
      await at(readerCanvas, center(target), 'right');
      await expect(selectionMenu(reader)).toBeVisible();
      await reader.keyboard.press('Escape');
      await expect(button(reader, move)).toHaveCount(0);
      await at(canvas, center(target));
      const handle = button(toolbar(page), move);
      await expect(handle).toBeVisible();
      const position = await placed(page, id, target);
      try { await startHandleDrag(page, handle, 64, 32); } finally { await page.mouse.up(); }
      await expect.poll(() => placed(page, id, target)).toMatchObject({ x: position.x + 64, y: position.y + 32, w: position.w, h: position.h });
      await undoReady(page);
      await canvas.press('Control+z');
      await expect.poll(() => placed(page, id, target)).toMatchObject({ x: position.x, y: position.y });
      await expect(handle).toBeEnabled();
      await expect(button(toolbar(page), target.type === 'text' ? 'Verrouiller le texte' : 'Verrouiller la forme')).toBeVisible();
      await handle.click();
      await expect(button(page, 'Annuler le déplacement')).toBeVisible();
      await canvas.press('Escape');
      await expect(handle).toBeVisible();
      await handle.focus();
      await page.keyboard.press('Enter');
      await expect(button(page, 'Annuler le déplacement')).toBeVisible();
      const destination = { x: target.x + target.w / 2 + 20, y: target.y + target.h / 2 + 50 };
      await at(canvas, destination);
      await expect.poll(async () => {
        const moved = await placed(page, id, target);
        return Math.hypot(moved.x - target.x - 20, moved.y - target.y - 50);
      }).toBeLessThan(1.5);
      await undoReady(page);
      await canvas.press('Control+z');
      await expect.poll(() => placed(page, id, target)).toMatchObject({ x: target.x, y: target.y });
      await expect(handle).toBeEnabled();
      await handle.focus();
      await page.keyboard.press('Enter');
      await expect(button(page, 'Annuler le déplacement')).toBeVisible();
      await canvas.press('Shift+ArrowLeft');
      await expect.poll(() => placed(page, id, target)).toMatchObject({ x: target.x - 10, y: target.y });
      await undoReady(page);
      await canvas.press('Control+z');
      await expect.poll(() => placed(page, id, target)).toMatchObject({ x: target.x, y: target.y });
    }
    const normalized = objects => objects.map(object => ({ ...object, frameParentId: object.frameParentId ?? null }));
    expect(normalized((await scene(page, id)).objects)).toEqual(normalized(before.objects));
  } finally { await readerContext.close(); }
});


test('a held native move handle cannot carry a newer object position', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Placement observé'), registerByApi(editor, 'Déplacement distant')]);
    const shape = { id: randomUUID(), x: -120, y: -70, w: 165, h: 110, type: 'rect', text: 'Départ' };
    const id = await install(page, [shape]);
    await grantByApi(page, id, email, 'editor');
    let remoteObserved = false;
    page.on('websocket', socket => {
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        const operations = message.operations ?? (message.op ? [{ op: message.op }] : []);
        if (operations.some(entry => entry.op?.objectId === shape.id && entry.op.patch?.x === shape.x + 10)) remoteObserved = true;
      });
    });
    const [canvas, editorCanvas] = await Promise.all([open(page, id), open(editor, id)]);
    await at(editorCanvas, center(shape));
    await at(canvas, center(shape));
    const move = button(toolbar(page), 'Déplacer l’objet');
    await expect(move).toBeEnabled();
    await page.bringToFront();
    await move.hover();
    await page.mouse.down();
    try {
      await editorCanvas.press('Shift+ArrowRight');
      await expect.poll(() => placed(page, id, shape)).toMatchObject({ x: shape.x + 10, y: shape.y });
      await expect.poll(() => remoteObserved).toBe(true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    } finally { await page.mouse.up(); }
    await expect(button(page, 'Annuler le déplacement')).toHaveCount(0);
    await expect.poll(() => placed(page, id, shape)).toMatchObject({ x: shape.x + 10, y: shape.y });
    const current = await placed(page, id, shape);
    await page.keyboard.press('Escape');
    await at(canvas, center(current));
    await expect(button(toolbar(page), 'Déplacer l’objet')).toBeEnabled();
  } finally { await context.close(); }
});

test.describe('native move on a compact touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('the native move handle keeps a usable touch target and places the object', async ({ page }) => {
    await registerByApi(page, 'Placement tactile de forme');
    const shape = { id: randomUUID(), x: -70, y: -70, w: 140, h: 110, type: 'ellipse', text: 'Arrivée' };
    const id = await install(page, [shape]);
    const canvas = await open(page, id);
    const surface = await canvas.boundingBox();
    await page.touchscreen.tap(surface.x + surface.width / 2 + center(shape).x, surface.y + surface.height / 2 + center(shape).y);
    const handle = button(toolbar(page), 'Déplacer l’objet');
    await expect(handle).toBeEnabled();
    expect((await handle.boundingBox()).height).toBeGreaterThanOrEqual(40);
    await handle.tap();
    await expect(button(page, 'Annuler le déplacement')).toBeVisible();
    const box = await canvas.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2 + 25, box.y + box.height / 2 + 125);
    await expect.poll(async () => {
      const moved = await placed(page, id, shape);
      return Math.hypot(moved.x - (25 - shape.w / 2), moved.y - (125 - shape.h / 2));
    }).toBeLessThan(1.5);
    await expect(button(page, 'Annuler le déplacement')).toHaveCount(0);
  });
});


test.describe('toolbar touch release during navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('the original toolbar touch can finish a two-contact gesture and immediately place the shape', async ({ page }) => {
    await registerByApi(page, 'Navigation à deux doigts');
    const shape = { id: randomUUID(), x: -70, y: -70, w: 140, h: 110, type: 'ellipse', text: 'Arrivée' };
    const id = await install(page, [shape]);
    const canvas = await open(page, id);
    const surface = await canvas.boundingBox();
    await page.touchscreen.tap(surface.x + surface.width / 2 + center(shape).x, surface.y + surface.height / 2 + center(shape).y);
    const handle = button(toolbar(page), 'Déplacer l’objet');
    await expect(handle).toBeEnabled();
    const before = await scene(page, id);
    // Reproduce the event targeting observed in WebKit: the initial contact stays on the toolbar
    // button despite capture being requested on the canvas. Synthetic pointers cannot use native capture.
    await page.evaluate(() => {
      const surface = document.querySelector('canvas[data-testid="board-canvas"]');
      const grip = document.querySelector('[data-selection-toolbar-move]');
      const bounds = surface.getBoundingClientRect();
      const buttonBounds = grip.getBoundingClientRect();
      const first = { x: buttonBounds.x + buttonBounds.width / 2, y: buttonBounds.y + buttonBounds.height / 2 };
      const second = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 + 150 };
      Object.defineProperty(surface, 'setPointerCapture', { configurable: true, value: () => {} });
      function send(target, name, id, point, isPrimary) {
        target.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: id,
          isPrimary, button: 0, buttons: name === 'pointerup' ? 0 : 1, clientX: point.x, clientY: point.y }));
      }
      try {
        send(grip, 'pointerdown', 41, first, true);
        send(surface, 'pointerdown', 42, second, false);
        send(grip, 'pointermove', 41, first, true);
        send(grip, 'pointerup', 41, first, true);
        send(surface, 'pointerup', 42, second, false);
      } finally { delete surface.setPointerCapture; }
    });
    expect(await scene(page, id)).toEqual(before);
    await expect(handle).toBeEnabled();
    await handle.tap();
    await expect(button(page, 'Annuler le déplacement')).toBeVisible();
    const box = await canvas.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2 + 25, box.y + box.height / 2 + 125);
    await expect.poll(async () => {
      const moved = await placed(page, id, shape);
      return Math.hypot(moved.x - (25 - shape.w / 2), moved.y - (125 - shape.h / 2));
    }).toBeLessThan(1.5);
  });
});

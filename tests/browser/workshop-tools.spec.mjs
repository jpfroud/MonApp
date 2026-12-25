import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, chooseContextCommand, followBoard, grantByApi, openBoardSearch, openCommandPalette, openFacilitation, registerByApi } from './support.mjs';
import { shortcutsPanel } from './shortcuts-support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const drawBar = view => view.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
const limits = form => form.getByRole('switch', { name: 'Limiter les outils', exact: true });
const check = (where, name) => where.getByRole('checkbox', { name, exact: true });
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=';

const selectionCommand = async (view, name) => chooseContextCommand(view.getByRole('menu', { name: /^Actions (?:de la sélection|du tableau|du canevas)$/u }), name);

async function open(page, id) {
  page.setDefaultTimeout(7_500);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

test('D toggles the member pen with canvas focus and honors the active workshop', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Régie du stylo'), registerByApi(editor, 'Édition au clavier')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const created = await page.request.post('/api/boards', { data: { name: 'Raccourci de dessin' } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    await open(editor, board.id);
    const canvas = editor.getByTestId('board-canvas');
    const pen = button(editor, 'Dessiner (D)');
    // La barre de dessin remplace les outils du tableau tant que le crayon est armé.
    const ink = button(drawBar(editor), 'Crayon');
    const selection = button(editor, 'Sélection (V)');
    await canvas.press('d');
    await expect(ink).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('d');
    await expect(selection).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('p');
    await expect(ink).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('Alt+KeyD');
    await expect(ink).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('d');
    await canvas.press('Control+Alt+KeyT');
    const composer = editor.getByTestId('canvas-text-editor');
    await expect(composer).toBeFocused();
    await composer.press('d');
    await expect(composer).toHaveValue('d');
    await expect(ink).toHaveCount(0);
    await expect(pen).toBeVisible();
    await composer.press('Control+Enter');
    const scene = async () => (await page.request.get(path)).json();
    await expect.poll(async () => (await scene()).objects[0]?.text).toBe('d');

    const before = await scene();
    const policy = await page.request.patch(`${path}/workshop/tools`, { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 0, active: true, images: true, drawing: false } });
    expect(policy.status()).toBe(200);
    await expect(pen).toHaveCount(0);
    await canvas.press('d');
    await expect(selection).toHaveAttribute('aria-pressed', 'true');
    expect((await scene()).revision).toBe(before.revision);
  } finally { await context.close(); }
});

test('the command palette stays clickable with the board outline open', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Canevas et palette');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Commandes du canevas', objects: [
    { id: randomUUID(), type: 'sticky', text: 'Repère', x: -110, y: -70, w: 200, h: 140 },
  ] } });
  expect(imported.status()).toBe(201);
  await open(page, (await imported.json()).board.id);
  await openBoardSearch(page);
  await openCommandPalette(page);
  await expect(page.getByRole('dialog', { name: 'Actions', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/u });
  const originalZoom = Number.parseInt(await zoom.innerText(), 10);
  await button(page, 'Augmenter le zoom').click();
  await expect.poll(async () => Number.parseInt(await zoom.innerText(), 10)).toBeGreaterThan(originalZoom);
});

test('an active atelier withdraws the pen, palette entries and image paste without blocking post-its', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier'), registerByApi(editor, 'Camille Édition')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils de l’atelier', objects: [
      { id: randomUUID(), type: 'sticky', text: 'Post-it de départ', x: -110, y: -70, w: 200, h: 140 },
    ] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();

    await openFacilitation(page, 'Outils des participants');
    const form = page.getByRole('dialog', { name: 'Outils des participants', exact: true });
    for (const name of ['Images', 'Icônes', 'Dessiner']) await check(form, name).uncheck();
    const read = async query => (await (await page.request.get(`${path}/workshop/tools?${query}=1`, { headers: { 'X-Canevif-Account': user.id } })).json()).workshopTools;
    const tools = () => read('participantTools');
    // Chaque case s’enregistre aussitôt ; deux choix rapprochés peuvent partir ensemble.
    await expect.poll(tools).toMatchObject({ version: expect.any(Number), active: false, hidden: ['icons', 'images', 'drawing'] });
    expect(await read('shapeTools')).toEqual({ version: expect.any(Number), active: false, images: false, drawing: false, shapes: true });
    const { version } = await tools();
    await expect(button(editor, 'Dessiner (D)')).toBeVisible();

    const canvas = editor.getByTestId('board-canvas');
    await canvas.focus();
    await editor.keyboard.press('p');
    await expect(button(drawBar(editor), 'Crayon')).toHaveAttribute('aria-pressed', 'true');
    const bounds = await canvas.boundingBox();
    const start = { x: bounds.x + bounds.width * .72, y: bounds.y + bounds.height * .45 };
    await editor.mouse.move(start.x, start.y);
    await editor.mouse.down();
    await editor.mouse.move(start.x + 15, start.y + 23, { steps: 3 });
    const activate = await page.request.patch(`${path}/workshop/tools`, { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: version, active: true, images: false, drawing: false } });
    expect(activate.status()).toBe(200);
    await expect(button(editor, 'Dessiner (D)')).toHaveCount(0);
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await editor.mouse.up();
    await canvas.focus();
    await editor.keyboard.press('p');
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await editor.keyboard.press('e');
    await expect(button(drawBar(editor), 'Gomme')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(drawBar(editor), 'Crayon')).toHaveCount(0);
    await expect(button(drawBar(editor), 'Surligneur')).toHaveCount(0);
    await editor.keyboard.press('Escape');
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await openCommandPalette(editor);
    const palette = editor.getByRole('dialog', { name: 'Actions', exact: true });
    await expect(button(palette, 'Gomme')).toBeVisible();
    await expect(button(palette, 'Crayon')).toHaveCount(0);
    await expect(button(palette, 'Surligneur')).toHaveCount(0);
    await expect(button(palette, 'Importer une image')).toHaveCount(0);
    await editor.keyboard.press('Escape');
    await canvas.focus();
    await canvas.evaluate((surface, base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], 'recette.png', { type: 'image/png' }));
      // Firefox drops the files passed to the constructor of a synthetic clipboard event.
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      surface.dispatchEvent(event);
    }, pixel);
    await expect(editor.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect((await scene()).revision).toBe(before.revision);
    await armTool(editor, 'n');
    await canvas.click({ position: { x: bounds.width * .72, y: bounds.height * .56 } });
    await editor.getByTestId('canvas-text-editor').fill('Post-it du participant');
    await editor.getByTestId('canvas-text-editor').press('Control+Enter');
    await expect.poll(async () => (await scene()).objects.filter(item => item.type === 'sticky').length).toBe(2);

    await expect(limits(form)).toBeChecked();
    // Un second choix fait pendant l’enregistrement part aussi, même si la fenêtre se ferme aussitôt.
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    const patches = [];
    await page.route(url => url.pathname === `${path}/workshop/tools`, async route => {
      if (route.request().method() === 'PATCH') { patches.push(route.request().postDataJSON()); held.resolve(); await release.promise; }
      await route.continue();
    });
    await check(form, 'Images').check();
    await held.promise;
    await limits(form).click();
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    release.resolve();
    await expect.poll(tools).toMatchObject({ active: false, hidden: ['icons', 'drawing'] });
    expect(patches).toHaveLength(2);
    await openFacilitation(page, 'Outils des participants');
    await expect(button(editor, 'Dessiner (D)')).toBeVisible();
    await expect(check(form, 'Dessiner')).not.toBeChecked();
    await armTool(editor, 'p');
    await editor.mouse.move(start.x, start.y);
    await editor.mouse.down();
    await editor.mouse.move(start.x + 18, start.y + 29, { steps: 4 });
    await editor.mouse.move(start.x + 35, start.y + 5, { steps: 4 });
    await editor.mouse.up();
    await expect.poll(async () => (await scene()).objects.filter(item => item.type === 'pen').length).toBe(1);
  } finally { await context.close(); }
});

test('withdrawing shape tools cancels a held gesture and keeps existing content editable', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier formes'), registerByApi(editor, 'Jo Formes')]);
    const shape = { id: randomUUID(), type: 'rect', text: 'Repère', x: -110, y: -70, w: 200, h: 140 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils de formes', objects: [shape] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    await armTool(editor, 'r');
    await editor.mouse.move(bounds.x + bounds.width * .72, bounds.y + bounds.height * .25);
    await editor.mouse.down();
    await editor.mouse.move(bounds.x + bounds.width * .80, bounds.y + bounds.height * .41, { steps: 4 });

    await openFacilitation(page, 'Outils des participants');
    const form = page.getByRole('dialog', { name: 'Outils des participants', exact: true });
    const shapes = check(form, 'Formes et connecteurs');
    await expect(shapes).toBeChecked();
    for (const name of ['Formes et connecteurs', 'Carte mentale', 'Images', 'Icônes']) await check(form, name).uncheck();
    await limits(form).check();
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
    await expect(button(editor, 'Carte mentale')).toHaveCount(0);
    await expect(button(editor, 'Images')).toHaveCount(0);
    await expect(button(editor, 'Icônes')).toHaveCount(0);
    await expect(button(page, 'Formes et connecteurs')).toBeVisible();
    await editor.mouse.up();
    expect((await scene()).revision).toBe(before.revision);

    await canvas.focus();
    await editor.keyboard.press('r');
    await editor.keyboard.press('l');
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    // Sans connecteur à tenir, C ne sert plus qu’au mode commentaire.
    for (const armed of ['true', 'false']) {
      await editor.keyboard.down('c');
      await expect(button(editor, 'Commentaire (C)')).toHaveAttribute('aria-pressed', armed);
      await editor.keyboard.up('c');
      await expect(button(editor, 'Commentaire (C)')).toHaveAttribute('aria-pressed', armed);
    }
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas).toHaveCSS('cursor', 'default');
    await canvas.press('Control+Alt+KeyR');
    await canvas.press('Control+Alt+KeyO');
    await canvas.press('Control+Alt+KeyL');
    await canvas.press('Control+Alt+KeyC');
    const fileChoosers = [];
    editor.on('filechooser', chooser => fileChoosers.push(chooser));
    await canvas.press('Control+Alt+KeyU');
    await expect(editor.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect(fileChoosers).toHaveLength(0);
    expect((await scene()).revision).toBe(before.revision);
    await expect(button(editor, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
    await openCommandPalette(editor);
    const palette = editor.getByRole('dialog', { name: 'Actions', exact: true });
    for (const name of ['Rectangle', 'Ellipse', 'Connecteur', 'Ligne', 'Flèche', 'Composants de maquette', 'Créer une carte mentale']) {
      await expect(button(palette, name)).toHaveCount(0);
    }
    await expect(button(palette, 'Déplacer la vue')).toBeVisible();
    await editor.keyboard.press('Escape');
    await button(editor, 'Déplacer la vue (H)').click();
    await expect(button(editor, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
    await button(editor, 'Sélection (V)').click();
    await canvas.dblclick({ position: { x: bounds.width / 2 + shape.x + shape.w / 2, y: bounds.height / 2 + shape.y + shape.h / 2 } });
    const field = editor.getByTestId('canvas-text-editor');
    await field.fill('Repère modifié');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects.find(item => item.id === shape.id)?.text).toBe('Repère modifié');
    await canvas.focus();
    await editor.keyboard.press('Delete');
    await expect.poll(async () => (await scene()).objects.length).toBe(0);
    await shapes.check();
    await expect(button(editor, 'Formes et connecteurs')).toBeVisible();
    // Chaque case ne rend que son outil.
    for (const name of ['Carte mentale', 'Images', 'Icônes']) await expect(button(editor, name)).toHaveCount(0);
    await canvas.press('Control+Alt+KeyR');
    await canvas.press('Control+Alt+KeyO');
    await canvas.press('Control+Alt+KeyL');
    await expect.poll(async () => (await scene()).objects.map(({ type, shape }) => ({ type, shape })))
      .toEqual([{ type: 'rect', shape: 'rectangle' }, { type: 'ellipse', shape: 'ellipse' }, { type: 'line', shape: undefined }]);
  } finally { await context.close(); }
});

test('the menu and shortcut duplicate an existing shape while its creation tool is withdrawn', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier copie'), registerByApi(editor, 'Jo Atelier copie')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const shape = { id: randomUUID(), type: 'rect', text: 'Repère à conserver', x: -110, y: -70, w: 200, h: 140, fill: '#bde9e1' };
    const format = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 6, bold: true, link: 'https://example.test/repere' }] } };
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Links': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Duplication en atelier', scene: { objects: [shape], textFormats: [{ objectId: shape.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const readFormats = async () => {
      const archive = await page.request.get(path + '/native-archive', { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '2' } });
      expect(archive.status()).toBe(200);
      return (await archive.json()).textFormats;
    };
    const before = await scene();
    const activate = await page.request.patch(path + '/workshop/tools?shapeTools=1', { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 0, active: true, images: true, drawing: true, shapes: false } });
    expect(activate.status()).toBe(200);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);

    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const originalPoint = { x: bounds.width / 2 + shape.x + 12, y: bounds.height / 2 + shape.y + 12 };
    await canvas.click({ button: 'right', position: originalPoint });
    const menu = editor.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await selectionCommand(editor, 'Dupliquer');
    await expect.poll(async () => (await scene()).objects.length).toBe(2);
    const copies = await scene();
    const first = copies.objects.find(item => item.id !== shape.id);
    expect(first).toMatchObject({ type: shape.type, text: shape.text, fill: shape.fill, x: shape.x + shape.w + 24, y: shape.y, w: shape.w, h: shape.h });
    expect(await readFormats()).toContainEqual({ objectId: first.id, format });

    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects.length).toBe(1);
    expect(await readFormats()).toEqual([{ objectId: shape.id, format }]);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects.length).toBe(2);
    const operations = (await scene()).objects;
    expect(operations.some(item => item.id === first.id)).toBe(false);
    const redone = operations.find(item => item.id !== shape.id);
    expect(redone).toMatchObject({ x: first.x, y: first.y, text: first.text, fill: first.fill });
    expect(await readFormats()).toContainEqual({ objectId: redone.id, format });

    await canvas.click({ position: { x: bounds.width * .76, y: bounds.height * .76 } });
    await canvas.click({ position: originalPoint });
    await editor.keyboard.press('Control+d');
    await expect.poll(async () => (await scene()).objects.length).toBe(3);
    expect((await readFormats()).map(entry => entry.format)).toEqual([format, format, format]);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
  } finally { await context.close(); }
});

async function workshopPasteFixture({ browser, baseURL, page, browserName, serviceWorkers }, run) {
  const context = await browser.newContext({ baseURL, serviceWorkers });
  try {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier collage'), registerByApi(editor, 'Jo Atelier collage')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const shape = { id: randomUUID(), type: 'rect', text: 'Repère à coller', x: -320, y: -90, w: 140, h: 80 };
    const note = { id: randomUUID(), type: 'sticky', text: 'Idée à coller', x: -90, y: 70, w: 150, h: 100 };
    const format = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 6, bold: true }] } };
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Shape-Labels': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Collage en atelier',
      scene: { objects: [shape, note], textFormats: [{ objectId: shape.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const received = followBoard(editor, board.id);
    await open(editor, board.id);
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const activate = await page.request.patch(path + '/workshop/tools?shapeTools=1', { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 0, active: true, images: true, drawing: true, shapes: false } });
    expect(activate.status()).toBe(200);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
    const canvas = editor.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const right = (x, y) => canvas.click({ button: 'right', position: { x: bounds.width / 2 + x, y: bounds.height / 2 + y } });
    const prepareMenuClipboard = async () => {
      if (browserName !== 'chromium') await editor.evaluate(() => {
        let text;
        Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
        Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async value => { text = value; } });
        Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: async () => [{
          types: ['text/plain'], getType: () => new Blob([text], { type: 'text/plain' }),
        }] });
      });
    };
    await run({ before, scene, canvas, editor, path, headers, shape, note, format, right, prepareMenuClipboard, received });
  } finally { await context.close(); }
}

test('workshop paste keeps the keyboard copy through a dialog and places a single rich shape at the menu pointer', async ({ browser, baseURL, page, browserName }) => {
  await workshopPasteFixture({ browser, baseURL, page, browserName }, async ({
    before, scene, canvas, editor, path, headers, shape, note, format, right, prepareMenuClipboard,
  }) => {
    const undo = async () => {
      await button(editor, 'Annuler (Ctrl+Z)').click();
      await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    };
    const expectPaste = async (count, x, y) => {
      await expect.poll(async () => (await scene()).objects.length).toBe(count + 2);
      const copies = (await scene()).objects.filter(item => item.id !== shape.id && item.id !== note.id);
      const copy = copies.find(item => item.type === 'rect');
      expect(copy).toMatchObject({ text: shape.text, w: shape.w, h: shape.h });
      expect(Math.abs(copy.x - x)).toBeLessThanOrEqual(1);
      expect(Math.abs(copy.y - y)).toBeLessThanOrEqual(1);
      if (count === 2) expect(copies.find(item => item.type === 'sticky')).toMatchObject({
        text: note.text, x: copy.x + 230, y: copy.y + 160,
      });
      const archive = await page.request.get(path + '/native-archive', { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '2' } });
      expect((await archive.json()).textFormats).toContainEqual({ objectId: copy.id, format });
      return copy.id;
    };
    await canvas.press('Control+a');
    if (browserName === 'webkit') await editor.evaluate(() => {
      // Playwright WebKit on Windows dispatches paste with an empty text/plain payload.
      // Supply the bytes actually written by Ctrl+C when the native bridge drops them.
      const clipboard = new DataTransfer();
      window.addEventListener('copy', event => clipboard.setData('text/plain', event.clipboardData.getData('text/plain')), { once: true });
      window.addEventListener('paste', event => {
        if (!event.clipboardData.getData('text/plain')) Object.defineProperty(event, 'clipboardData', { value: clipboard });
      }, { once: true, capture: true });
    });
    const prepared = editor.waitForResponse(response => response.url().endsWith('/workshop/duplicate-shapes'));
    await canvas.press('Control+c');
    expect((await prepared).status()).toBe(200);
    await button(editor, 'Aide').click();
    await editor.getByRole('menuitem', { name: 'Raccourcis clavier', exact: true }).click();
    await expect(shortcutsPanel(editor)).toBeVisible();
    await editor.keyboard.press('Escape');
    await expect(shortcutsPanel(editor)).toHaveCount(0);
    await canvas.press('Control+v');
    // Sans viser, les copies se posent à côté des originaux, dans la vue ; « Rétablir » les remet à la même place.
    const isCopy = item => item.id !== shape.id && item.id !== note.id;
    await expect.poll(async () => (await scene()).objects.filter(isCopy).length).toBe(2);
    const { objects: laid } = await scene();
    const place = laid.find(item => isCopy(item) && item.type === 'rect');
    for (const copy of laid.filter(isCopy)) for (const original of before.objects) {
      expect(copy.x >= original.x + original.w || original.x >= copy.x + copy.w || copy.y >= original.y + original.h || original.y >= copy.y + copy.h).toBe(true);
    }
    const first = await expectPaste(2, place.x, place.y);
    await undo();
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    expect(await expectPaste(2, place.x, place.y)).not.toBe(first);
    await undo();

    await prepareMenuClipboard();
    await right(-250, -50);
    await selectionCommand(editor, 'Copier');
    await expect(editor.getByText('Sélection copiée.', { exact: true })).toBeVisible();
    await right(204, -61);
    await selectionCommand(editor, 'Coller ici');
    const second = await expectPaste(1, 134, -101);
    await undo();
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    expect(await expectPaste(1, 134, -101)).not.toBe(second);

    // Une forme d’un autre tableau ne double rien ici : elle reste refusée, comme une forme neuve.
    const revision = (await scene()).revision;
    await canvas.evaluate((element, source) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Canevif/1\n' + JSON.stringify([source]));
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    }, { ...shape, id: randomUUID(), text: 'Contenu étranger' });
    await expect(editor.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    expect((await scene()).revision).toBe(revision);
  });
});

test('workshop paste resumes the original request after two lost replies and a different copy', async ({ browser, baseURL, page, browserName }) => {
  // Let Playwright intercept the two replies directly, including on WebKit.
  await workshopPasteFixture({ browser, baseURL, page, browserName, serviceWorkers: 'block' }, async ({ before, scene, canvas, editor, right, prepareMenuClipboard, received }) => {
    await prepareMenuClipboard();
    const commands = [];
    const statuses = [];
    await editor.route('**/workshop/duplicate-shapes', async route => {
      const input = route.request().postDataJSON();
      if (!input.paste || input.paste === true) return route.continue();
      commands.push(input);
      const result = await route.fetch();
      statuses.push(result.status());
      if (commands.length <= 2) await route.abort();
      else await route.fulfill({ response: result });
    });
    const copy = async () => {
      const prepared = editor.waitForResponse(response => response.url().endsWith('/workshop/duplicate-shapes')
        && Boolean(response.request().postDataJSON().preparePaste));
      await right(-250, -50);
      await selectionCommand(editor, 'Copier');
      expect((await prepared).status()).toBe(200);
      await expect(editor.getByText('Sélection copiée.', { exact: true })).toBeVisible();
    };
    const paste = async (x, y) => {
      await right(x, y);
      await selectionCommand(editor, 'Coller ici');
    };
    await copy();
    await paste(204, -61);
    await expect.poll(() => statuses).toEqual([201, 200]);
    const once = await scene();
    expect(once.revision).toBe(before.revision + 1);
    await received();
    await canvas.press('Control+a');
    await copy();
    const resume = button(editor, 'Confirmer le collage');
    await expect(resume).toBeEnabled();
    await resume.press('Enter');
    await expect(resume).toHaveCount(0);
    await expect.poll(() => statuses).toEqual([201, 200, 200]);
    await expect(editor.getByText('Collage confirmé.', { exact: true })).toBeVisible();
    expect(commands[1]).toEqual(commands[0]);
    expect(commands[2]).toEqual(commands[0]);
    expect(await scene()).toEqual(once);
    await paste(220, 110);
    await expect.poll(async () => (await scene()).revision).toBe(once.revision + 3);
    expect(commands[3].items).toHaveLength(3);
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(once.objects);
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects.length).toBe(3);
    const { id, ...placed } = once.objects.at(-1);
    const restored = (await scene()).objects.at(-1);
    expect(restored).toMatchObject(placed);
    expect(restored.id).not.toBe(id);
  });
});

for (const paste of [true, false]) test(`a private round defers confirmation of a committed ${paste ? 'paste' : 'duplication'}`, async ({ browser, baseURL, page, browserName }) => {
  await workshopPasteFixture({ browser, baseURL, page, browserName, serviceWorkers: 'block' }, async ({
    before, scene, editor, path, headers, right, prepareMenuClipboard,
  }) => {
    const workshop = data => page.request.post(path + '/private-workshop', { headers, data });
    const requests = [];
    const statuses = [];
    let roundId;
    await editor.route(`**/workshop/duplicate-shape${paste ? 's' : ''}`, async route => {
      const input = route.request().postDataJSON();
      if (input.preparePaste || input.previousId) return route.continue();
      requests.push(input);
      if (requests.length === 2) {
        const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
        expect(started.status()).toBe(200);
        roundId = (await started.json()).round.id;
      }
      const response = await route.fetch();
      statuses.push(response.status());
      if (requests.length === 1) return route.abort();
      if (requests.length === 2) expect((await response.json()).code).toBe('rich_copy_private_workshop');
      await route.fulfill({ response });
    });
    if (paste) await prepareMenuClipboard();
    await right(-250, -50);
    if (paste) {
      await selectionCommand(editor, 'Copier');
      await expect(editor.getByText('Sélection copiée.', { exact: true })).toBeVisible();
      await right(204, -61);
    }
    await selectionCommand(editor, paste ? 'Coller ici' : 'Dupliquer');
    await expect(editor.getByText('Terminez le tour privé avant de modifier cette sélection.', { exact: true })).toBeVisible();
    expect(statuses).toEqual([201, 409]);
    const once = await scene();
    expect(once.privateRoundActive).toBe(true);
    expect(once.revision).toBe(before.revision + 1);
    const resume = button(editor, paste ? 'Confirmer le collage' : 'Confirmer la duplication');
    await expect(resume).toHaveCount(0);
    expect((await workshop({ action: 'close', roundId })).status()).toBe(200);
    await expect(resume).toBeEnabled();
    await resume.click();
    await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeEnabled();
    expect(statuses).toEqual([201, 409, 200]);
    expect(requests[2]).toEqual(requests[0]);
    expect(await scene()).toEqual({ ...once, privateRoundActive: false });
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeDisabled();
  });
});

for (const [scenario, shapesGrouped, textPlacement] of [
  ['a complete shape group', true, 'none'],
  ['a complete mixed group', true, 'grouped'],
  ['a loose mixed selection', false, 'loose'],
  ['a group and loose text objects', true, 'loose'],
]) test(`a participant duplicates and undoes ${scenario} while the shape tool is withdrawn`, async ({ browser, baseURL, page }) => {
  // Assez large pour que le volet des propriétés ne cache pas les copies, posées à droite : la vue ne glisse donc pas.
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block', viewport: { width: 1920, height: 900 } });
  try {
    const editor = await context.newPage();
    let holdRedoProjection = false;
    const heldRedo = [];
    await editor.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const upstream = socket.connectToServer();
      upstream.onMessage(message => {
        const data = JSON.parse(String(message));
        if (holdRedoProjection && data.type === 'ops' && data.operations.every(entry => entry.op.kind === 'create')) {
          heldRedo.push(() => socket.send(message));
        } else socket.send(message);
      });
    });
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier groupe'), registerByApi(editor, 'Jo Atelier groupe')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const shapeGroup = shapesGrouped ? { groupId: randomUUID() } : {};
    const textGroup = textPlacement === 'grouped' ? shapeGroup : {};
    const rectangle = { id: randomUUID(), ...shapeGroup, type: 'rect', text: 'Premier repère', x: -250, y: -70, w: 200, h: 140, fill: '#d83b40' };
    const ellipse = { id: randomUUID(), ...shapeGroup, type: 'ellipse', text: 'Autre repère', x: 70, y: -70, w: 160, h: 100 };
    const url = 'https://example.test/repere';
    const textObjects = textPlacement !== 'none' ? [
      { id: randomUUID(), ...textGroup, type: 'sticky', text: 'Post-it de groupe', x: -250, y: 120, w: 200, h: 140,
        fill: '#ddf4a0', textAlign: 'center', linkUrl: url },
      { id: randomUUID(), ...textGroup, type: 'text', text: 'Paragraphe de groupe', x: 70, y: 120, w: 200, h: 110, fontSize: 26 },
    ] : [];
    const sources = [rectangle, ellipse, ...textObjects];
    const textFormats = [rectangle, ...textObjects].map(({ id, text }) =>
      ({ objectId: id, format: { version: 1, label: { basis: text, runs: [{ start: 0, end: 6, underline: true, link: url }] } } }));
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Links': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Duplication de groupe en atelier',
      scene: { objects: sources, textFormats },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    expect((await page.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const copiesRequested = [];
    editor.on('request', request => {
      if (request.method() !== 'POST' || !request.url().endsWith(path + '/workshop/duplicate-shapes')) return;
      const { items } = request.postDataJSON();
      if (items) copiesRequested.push(items.map(item => item.sourceId));
    });
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    const scene = async () => (await page.request.get(path)).json();
    const readFormats = async () => {
      const archive = await page.request.get(path + '/native-archive', { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '2' } });
      expect(archive.status()).toBe(200);
      return (await archive.json()).textFormats;
    };
    const before = await scene();
    const activated = await page.request.patch(path + '/workshop/tools?shapeTools=1', { headers: { 'X-Canevif-Account': user.id },
      data: { draftScope: before.draftScope, expectedVersion: 0, active: true, images: true, drawing: true, shapes: false } });
    expect(activated.status()).toBe(200);
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);

    const canvas = editor.getByTestId('board-canvas');
    const positionAt = async (x, y) => {
      const bounds = await canvas.boundingBox();
      return { x: bounds.width / 2 + x, y: bounds.height / 2 + y };
    };
    // Toute la sélection se décale ensemble, à droite de son cadre.
    const across = Math.max(...sources.map(({ x, w }) => x + w)) - rectangle.x + 24;
    const cloneOnly = { x: rectangle.x + across + 14, y: rectangle.y + rectangle.h - 14 };
    const copyPainted = () => canvas.evaluate((surface, point) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const [r, g, b, a] = surface.getContext('2d').getImageData(
        Math.floor((surface.clientWidth / 2 + point.x) * ratio),
        Math.floor((surface.clientHeight / 2 + point.y) * ratio), 1, 1).data;
      return r === 216 && g === 59 && b === 64 && a === 255;
    }, cloneOnly);
    const ids = objects => objects.map(object => object.id).sort();
    const selectionCount = count => editor.getByText(`${count} objets`, { exact: true });
    const expectCopies = async () => {
      await expect.poll(async () => (await scene()).objects.length).toBe(sources.length * 2);
      const copies = (await scene()).objects.filter(item => !sources.some(source => source.id === item.id));
      const groupId = copies.find(item => item.type === 'rect').groupId;
      if (shapesGrouped) {
        expect(groupId).toBeTruthy();
        expect(groupId).not.toBe(shapeGroup.groupId);
      }
      for (const { groupId: originalGroup, ...source } of sources) {
        const copy = copies.find(item => item.type === source.type);
        expect(copy).toMatchObject({ ...source, id: expect.any(String), x: source.x + across, y: source.y });
        expect(copy.groupId).toBe(originalGroup ? groupId : undefined);
      }
      const archive = await readFormats();
      for (const { objectId, format } of textFormats) {
        const type = sources.find(item => item.id === objectId).type;
        expect(archive).toContainEqual({ objectId: copies.find(item => item.type === type).id, format });
      }
      return copies;
    };
    const selectAll = textPlacement === 'loose';
    await editor.bringToFront();
    if (selectAll) await canvas.press('Control+a');
    else await canvas.click({ position: await positionAt(rectangle.x + rectangle.w / 2, rectangle.y + rectangle.h / 2) });
    // Le nombre d’objets se lit dans les propriétés, demandées depuis le menu de la sélection.
    const expectSelected = async count => {
      await canvas.press('Shift+F10');
      await selectionCommand(editor, 'Propriétés');
      await expect(selectionCount(count)).toBeVisible();
    };
    await expectSelected(sources.length);
    await canvas.focus();
    await editor.keyboard.press(shapesGrouped ? 'Control+d' : 'Meta+d');
    const copied = await expectCopies();
    await expect.poll(copyPainted).toBe(true);
    expect(copiesRequested[0].sort()).toEqual(ids(sources));
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await expect.poll(copyPainted).toBe(false);
    await expect(selectionCount(sources.length)).toHaveCount(0);
    holdRedoProjection = selectAll;
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    const restored = await expectCopies();
    expect(restored.some(item => copied.some(copy => item.id === copy.id))).toBe(false);
    if (shapesGrouped) expect(restored.find(item => item.groupId).groupId).not.toBe(copied.find(item => item.groupId).groupId);

    expect(copiesRequested[1].sort()).toEqual(ids(sources));
    if (selectAll) {
      await expect.poll(() => heldRedo.length).toBeGreaterThan(0);
      expect(await copyPainted()).toBe(false);
      // Selecting while the redo is committed but still invisible must select only the displayed sources.
      await canvas.press('Control+a');
      await expectSelected(sources.length);
      holdRedoProjection = false;
      for (const deliver of heldRedo.splice(0)) deliver();
      await expect.poll(copyPainted).toBe(true);
      const prepared = editor.waitForResponse(response => response.url().endsWith(path + '/workshop/duplicate-shapes')
        && Array.isArray(response.request().postDataJSON().preparePaste));
      await canvas.press('Control+c');
      const preparation = await prepared;
      expect(preparation.status()).toBe(200);
      expect(preparation.request().postDataJSON().preparePaste.sort()).toEqual(ids(sources));
      await canvas.press('Control+a');
      await expectSelected(sources.length * 2);
    } else await expect.poll(copyPainted).toBe(true);
    await canvas.click({ button: 'right', position: await positionAt(cloneOnly.x, cloneOnly.y) });
    const expectedSources = selectAll ? [...sources, ...restored] : restored;
    await selectionCommand(editor, 'Propriétés');
    await expect(selectionCount(expectedSources.length)).toBeVisible();
    await canvas.press('Shift+F10');
    await selectionCommand(editor, 'Dupliquer');
    await expect.poll(async () => (await scene()).objects.length).toBe(sources.length * (selectAll ? 4 : 3));
    expect(copiesRequested).toHaveLength(3);
    expect(copiesRequested[2].sort()).toEqual(ids(expectedSources));
    await expect(button(editor, 'Formes et connecteurs')).toHaveCount(0);
  } finally { await context.close(); }
});

for (const privateRound of [false, true]) test(privateRound
  ? 'a private round defers confirmation of a conversion already committed by the server'
  : 'a pending conversion and a pending duplication can be confirmed independently', async ({ browser, baseURL, page, browserName }) => {
  await workshopPasteFixture({ browser, baseURL, page, browserName, serviceWorkers: 'block' }, async ({
    before, scene, editor, path, headers, right, note,
  }) => {
    const workshop = data => page.request.post(path + '/private-workshop', { headers, data });
    const inputs = [];
    const statuses = [];
    let roundId;
    await editor.route(path + '/object-conversion/*', async route => {
      inputs.push(route.request().postDataJSON());
      if (privateRound && inputs.length === 2) {
        const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
        expect(started.status()).toBe(200);
        roundId = (await started.json()).round.id;
      }
      const response = await route.fetch();
      statuses.push(response.status());
      if (inputs.length === 1 || (!privateRound && inputs.length === 2)) return route.abort();
      if (inputs.length === 2) expect((await response.json()).code).toBe('object_conversion_private_workshop');
      await route.fulfill({ response });
    });
    await right(-25, 115);
    await editor.keyboard.press('Escape');
    await button(editor, 'Changer de type').click();
    await editor.getByRole('menuitem', { name: 'Paragraphe', exact: true }).click();
    await expect.poll(() => statuses).toEqual([201, privateRound ? 409 : 200]);
    const converted = await scene();
    expect(converted.revision).toBe(before.revision + 1);
    expect(converted.objects.find(item => item.id === note.id)?.type).toBe('text');
    const conversion = button(editor, 'Confirmer la conversion');
    if (privateRound) {
      await expect(editor.getByText('Terminez l’atelier privé avant de convertir l’objet.', { exact: true })).toBeVisible();
      expect((await workshop({ action: 'close', roundId })).status()).toBe(200);
    } else {
      await expect(conversion).toBeEnabled();
      const copies = [];
      await editor.route('**/workshop/duplicate-shape', async route => {
        const response = await route.fetch();
        copies.push(response.status());
        if (copies.length < 3) return route.abort();
        await route.fulfill({ response });
      });
      await right(-250, -50);
      await selectionCommand(editor, 'Dupliquer');
      await expect.poll(() => copies).toEqual([201, 200]);
      const duplicate = button(editor, 'Confirmer la duplication');
      await expect(duplicate).toBeEnabled();
      await expect(conversion).toBeEnabled();
      await duplicate.click();
      await expect(duplicate).toHaveCount(0);
      // Le bouton s’efface dès l’envoi : la réponse du serveur peut arriver après.
      await expect.poll(() => copies).toEqual([201, 200, 200]);
    }
    await expect(conversion).toBeEnabled();
    await conversion.click();
    await expect(conversion).toHaveCount(0);
    // Le bouton s’efface dès l’envoi : la réponse du serveur peut arriver après.
    await expect.poll(() => statuses[2]).toBe(200);
    expect(inputs[2]).toEqual(inputs[0]);
    expect((await scene()).revision).toBe(before.revision + (privateRound ? 1 : 2));
    const undo = button(editor, 'Annuler (Ctrl+Z)');
    if (!privateRound) {
      await undo.click();
      await expect.poll(async () => (await scene()).objects).toEqual(converted.objects);
    }
    await undo.click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await expect(undo).toBeDisabled();
  });
});

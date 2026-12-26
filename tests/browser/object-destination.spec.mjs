import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, contextCommand, expectBoardFocused, grantByApi, openBoardSearch, register, registerByApi, share, showObjectProperties, undoReady } from './support.mjs';

test('a board object stores a deliberate external link and its reader follows it in a separate tab', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Joël Maillard');
    await register(page, 'Aïcha Bernard');
    const object = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 190, h: 140, text: 'Référence de chantier' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Revue des références', objects: [object] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const boardUrl = `/?board=${board.id}`;
    await page.goto(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^Référence de chantier/ }).click();
    const actionSection = 'Étiquettes, liens et actions';
    const ownerProperties = await showObjectProperties(page, actionSection);
    const box = ownerProperties.getByRole('region', { name: 'Lien associé', exact: true });
    const input = box.getByRole('textbox', { name: 'Lien associé' });
    const save = box.getByRole('button', { name: 'Enregistrer le lien' });
    await input.fill('file:///documents/fiche.pdf');
    await save.click();
    await expect(box.getByRole('alert')).toContainText('HTTP ou HTTPS');

    const destination = 'https://figure.example.test/ouvrage?ref=canevif';
    let opens = 0;
    await context.route('https://figure.example.test/**', async route => {
      opens++;
      expect((await route.request().allHeaders()).referer).toBeUndefined();
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>Fiche de recette</title>' });
    });
    await input.fill(destination);
    await save.click();
    const persisted = async () => {
      const response = await page.request.get(path, { maxRetries: 1 });
      expect(response.status()).toBe(200);
      return (await response.json()).objects[0].linkUrl;
    };
    await expect.poll(persisted).toBe(destination);
    await reader.goto(`${boardUrl}#object=${object.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const readerProperties = await showObjectProperties(reader, actionSection);
    const link = readerProperties.getByRole('link', { name: /^Ouvrir le lien associé/ });
    await expect(link).toHaveAttribute('href', destination);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(reader.getByRole('textbox', { name: 'Lien associé' })).toHaveCount(0);
    expect(opens).toBe(0);
    await link.click();
    const warning = reader.getByRole('dialog', { name: /^Ouvrir ce/u });
    await expect(warning.locator('.link-warning__site')).toHaveText(new URL(destination).host);
    expect(opens).toBe(0);
    const popup = reader.waitForEvent('popup');
    await warning.getByRole('link', { name: /^Ouvrir/u }).click();
    const opened = await popup;
    await expect(opened).toHaveTitle('Fiche de recette');
    expect(await opened.evaluate(() => Boolean(window.opener))).toBe(false);
    expect(opens).toBe(1);
    await opened.close();

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(persisted).toBeNull();
    await expect(link).toHaveCount(0);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(persisted).toBe(destination);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader, actionSection);
    await expect(link).toHaveAttribute('href', destination);
    await box.getByRole('button', { name: 'Retirer le lien' }).click();
    await expect.poll(persisted).toBeNull();
    await expect(link).toHaveCount(0);
  } finally { await context.close(); }
});

test('a focused modifiable object opens its link editor by Control or Command plus Alt', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Membre des références'), registerByApi(reader, 'Lecture des références')]);
    const object = { id: randomUUID(), type: 'sticky', text: 'Référence', x: -180, y: 0, w: 160, h: 120 };
    const second = { ...object, id: randomUUID(), text: 'Autre référence', x: 30 };
    const locked = { ...object, id: randomUUID(), text: 'Référence verrouillée', x: 230, locked: true };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Liens au clavier', objects: [object, second, locked] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const dialog = page.getByRole('dialog', { name: 'Lien du post-it', exact: true });
    const input = dialog.getByRole('textbox', { name: 'Lien associé', exact: true });
    const palette = page.getByRole('dialog', { name: 'Actions', exact: true });
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Alt+Home');
    const ignored = await canvas.evaluate(surface => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, altKey: true, code: 'KeyK', key: 'k' });
      Object.defineProperty(event, 'getModifierState', { value: key => key === 'AltGraph' });
      return surface.dispatchEvent(event);
    });
    expect(ignored).toBe(true);
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Control+Alt+KeyK');
    await expect(input).toBeFocused();
    const destination = 'https://links.example.test/parcours';
    await input.fill(destination);
    await input.press('Meta+Alt+KeyK');
    await expect(input).toHaveValue(destination);
    await expect(palette).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Enregistrer le lien' }).click();
    const readBoard = actor => actor.request.get(`/api/boards/${board.id}`).then(response => response.json());
    await expect.poll(async () => (await readBoard(page)).objects.find(item => item.id === object.id)?.linkUrl).toBe(destination);
    await expectBoardFocused(page);
    await canvas.press('Meta+Alt+KeyK');
    await expect(input).toHaveValue(destination);
    await input.press('Escape');
    await expect(dialog).toHaveCount(0);
    for (const modifier of ['Control', 'Meta']) {
      await canvas.press(`${modifier}+KeyK`);
      await expect(palette).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await canvas.press('Control+KeyA');
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    await canvas.press('Alt+End');
    await canvas.press('Control+Alt+KeyK');
    await expect(dialog).toHaveCount(0);
    await expect(palette).toHaveCount(0);

    await reader.goto(`/?board=${board.id}#object=${object.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.getByTestId('board-canvas').press('Meta+Alt+KeyK');
    await expect(reader.getByRole('dialog', { name: 'Lien du post-it', exact: true })).toHaveCount(0);
    await expect(reader.getByRole('dialog', { name: 'Actions', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});


test('native text and shape offer their associated link directly with concurrent draft protection', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL });
  const readerContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const reader = await readerContext.newPage();
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Références natives'), registerByApi(editor, 'Éditeur des références'), registerByApi(reader, 'Lecteur des références'),
    ]);
    const text = { id: randomUUID(), type: 'text', x: -180, y: -70, w: 165, h: 110, text: 'Référence' };
    const shape = { id: randomUUID(), type: 'ellipse', x: 65, y: -70, w: 165, h: 110, text: 'Autre référence' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Liens natifs', objects: [text, shape] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, editorEmail, 'editor');
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const base = `/?board=${board.id}#object=`;
    const path = `/api/boards/${board.id}`;
    const view = async (actor, object) => {
      await actor.goto(base + object.id);
      await expect(actor.locator('#connection-status')).toContainText('En direct');
    };
    await Promise.all([view(page, text), view(editor, text), view(reader, text)]);
    const add = 'Lien associé', modify = 'Modifier le lien associé';
    // La commande vit dans le menu de la sélection, sous « Ajouter du contenu ».
    const menu = actor => actor.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    const openMenu = async actor => {
      await actor.getByTestId('board-canvas').press('Shift+F10');
      await expect(menu(actor)).toBeVisible();
    };
    const offers = async (actor, label, count = 1) => {
      await openMenu(actor);
      await expect(await contextCommand(menu(actor), label)).toHaveCount(count);
      await actor.keyboard.press('Escape');
      if (await menu(actor).count()) await actor.keyboard.press('Escape');
      await expect(menu(actor)).toHaveCount(0);
    };
    const edit = async (actor, label) => { await openMenu(actor); await chooseContextCommand(menu(actor), label); };
    const dialog = actor => actor.getByRole('dialog', { name: 'Lien associé à l’objet', exact: true });
    const input = actor => dialog(actor).getByRole('textbox', { name: 'Lien associé', exact: true });
    const save = actor => dialog(actor).getByRole('button', { name: 'Enregistrer le lien', exact: true });
    const persisted = async object => (await (await page.request.get(path)).json()).objects.find(item => item.id === object.id)?.linkUrl;
    await offers(reader, add, 0);
    await edit(page, add);
    await expect(input(page)).toBeFocused();
    await input(page).fill('javascript:alert(1)');
    await save(page).click();
    await expect(dialog(page).getByRole('alert')).toContainText('HTTP ou HTTPS');
    const first = 'https://links.example.test/premier';
    await input(page).fill(first);
    await save(page).click();
    await expect.poll(() => persisted(text)).toBe(first);
    await offers(page, modify);
    await offers(editor, modify);
    await edit(page, modify);
    await input(page).fill('https://links.example.test/brouillon');
    await edit(editor, modify);
    const remote = 'https://links.example.test/concurrent';
    await input(editor).fill(remote);
    await save(editor).click();
    await expect.poll(() => persisted(text)).toBe(remote);
    await expect(dialog(page).getByRole('status')).toContainText('Le lien a changé.');
    await expect(save(page)).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Relire le lien' }).click();
    await expect(input(page)).toHaveValue(remote);
    await page.keyboard.press('Escape');
    await expectBoardFocused(page);

    await Promise.all([view(page, shape), view(editor, shape), view(reader, shape)]);
    await offers(reader, add, 0);
    await edit(page, add);
    await input(page).fill(first);
    await save(page).click();
    await expect.poll(() => persisted(shape)).toBe(first);
    await undoReady(page);
    await page.getByTestId('board-canvas').press('Control+z');
    await expect.poll(() => persisted(shape)).toBeNull();
    await offers(page, add);
    await edit(page, add);
    await input(page).fill(first);
    await editor.getByTestId('board-canvas').press('Delete');
    await expect(dialog(page)).toBeHidden();
    await undoReady(editor);
    await editor.getByTestId('board-canvas').press('Control+z');
    await expect.poll(() => persisted(shape)).toBeNull();
    await expect(dialog(page)).toHaveCount(0);
  } finally { await Promise.all([editorContext.close(), readerContext.close()]); }
});


test('a resynchronized board closes a link draft after a removal and restoration that happened off screen', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Référence reconnectée'), registerByApi(editor, 'Éditeur distant')]);
    const shape = { id: randomUUID(), type: 'rect', x: -80, y: -70, w: 165, h: 110, text: 'Référence' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Lien et bascule', objects: [shape] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'editor');
    const path = `/api/boards/${board.id}`;
    let firstSocket, connections = 0, suppress = false;
    const snapshots = [];
    await page.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const connection = ++connections;
      if (connection === 1) firstSocket = downstream;
      downstream.connectToServer().onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (connection === 1 && suppress && ['op', 'ops', 'snapshot'].includes(message.type)) return;
        if (message.type === 'snapshot') snapshots.push(message.revision);
        downstream.send(raw);
      });
    });
    const url = `/?board=${board.id}#object=${shape.id}`;
    await Promise.all([page.goto(url), editor.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await page.getByTestId('board-canvas').press('Shift+F10');
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Lien associé');
    const dialog = page.getByRole('dialog', { name: 'Lien associé à l’objet', exact: true });
    await dialog.getByRole('textbox', { name: 'Lien associé' }).fill('https://links.example.test/brouillon');
    const read = async () => (await (await page.request.get(path)).json());
    const before = await read();
    suppress = true;
    const canvas = editor.getByTestId('board-canvas');
    await canvas.press('Delete');
    await expect.poll(async () => (await read()).objects.length).toBe(0);
    await expect(editor.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
    await canvas.press('Control+z');
    await expect.poll(async () => (await read()).objects.map(object => object.id)).toEqual([shape.id]);
    await expect(dialog).toBeVisible();
    await firstSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
    await expect.poll(() => snapshots.length).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(dialog).toHaveCount(0);
    const after = await read();
    expect(after.revision).toBe(before.revision + 2);
    expect(after.objects[0].linkUrl ?? null).toBeNull();
  } finally { await context.close(); }
});

test('a menu opened right after saving a link stays open when the next frame comes late', async ({ page }) => {
  await registerByApi(page, 'Image tardive');
  const note = { id: randomUUID(), type: 'sticky', x: -95, y: -70, w: 190, h: 140, text: 'Référence' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Lien puis menu', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.addInitScript(() => {
    const nextFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => nextFrame(time => {
      if (window.lateFrames) setTimeout(() => callback(performance.now()), 600);
      else callback(time);
    });
  });
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await canvas.press('Shift+F10');
  await (await contextCommand(menu, 'Lien associé')).click();
  const dialog = page.getByRole('dialog', { name: 'Lien du post-it', exact: true });
  await dialog.getByRole('textbox', { name: 'Lien associé' }).fill('https://links.example.test/fiche');
  await page.evaluate(() => { window.lateFrames = true; });
  await dialog.getByRole('button', { name: 'Enregistrer le lien' }).click();
  await expect(dialog).toHaveCount(0);
  await canvas.press('Shift+F10');
  await expect(menu).toBeVisible();
  // Cette image est demandée après celles de l’enregistrement : à son arrivée, toutes sont passées.
  await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(resolve); }));
  await expect(menu).toBeVisible();
});

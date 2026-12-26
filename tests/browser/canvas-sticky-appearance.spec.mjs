import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { createBoardByApi, expectBoardFocused, grantByApi, registerByApi, undoReady } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const defaultSize = { w: 160, h: 160 };

async function findNote(page, board, text) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.status()).toBe(200);
  return (await response.json()).objects.find(item => item.type === 'sticky' && item.text === text);
}

async function addNote(page, board, canvas, position, text, size) {
  await canvas.dblclick({ position });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill(text);
  await editor.press('Control+Enter');
  await expect.poll(() => findNote(page, board, text)).toMatchObject(size);
}

/** Choisit dans un menu de la barre d’objet, refermé par le choix. */
async function choose(page, control, choice) {
  const menu = page.getByRole('menu', { name: control, exact: true });
  await button(page, control).click();
  await menu.getByRole('menuitemradio', { name: choice, exact: true }).click();
  await expect(menu).toHaveCount(0);
}

async function expectChosen(page, control, choice) {
  const menu = page.getByRole('menu', { name: control, exact: true });
  await button(page, control).press('Enter');
  await expect(menu.getByRole('menuitemradio', { name: choice, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.locator('[aria-checked="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button(page, control)).toBeFocused();
}

test('sticky size presets and the border change the existing note and preserve its text', async ({ page }) => {
  await registerByApi(page, 'Anne Apparence');
  const board = await createBoardByApi(page, 'Apparence du post-it');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const text = 'Préserver cette idée';
  await addNote(page, board, canvas, { x: 290, y: 210 }, text, defaultSize);
  const original = await findNote(page, board, text);

  await choose(page, 'Redimensionner', 'Grand');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, w: 240, h: 240 });
  await expectChosen(page, 'Redimensionner', 'Grand');
  await choose(page, 'Redimensionner', 'Taille par défaut');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, ...defaultSize });
  await expectChosen(page, 'Redimensionner', 'Taille par défaut');
  const border = button(page, 'Bordure du post-it');
  await border.click();
  await expect(border).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2 });
  await border.click();
  await expect(border).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 0 });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2 });

  await addNote(page, board, canvas, { x: 690, y: 430 }, 'Prochaine note', defaultSize);
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  expect(await findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2, ...defaultSize });
});

test('une dimension choisie avant que la page ne montre l’annulation n’est pas perdue', async ({ page }) => {
  await registerByApi(page, 'Anne Dimension rapide');
  const board = await createBoardByApi(page, 'Dimension rapide');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await addNote(page, board, page.getByTestId('board-canvas'), { x: 290, y: 210 }, 'Note rapide', defaultSize);
  await button(page, 'Bordure du post-it').click();
  await expect.poll(() => findNote(page, board, 'Note rapide')).toMatchObject({ strokeWidth: 2 });
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await button(page, 'Redimensionner').press('Enter');
  // Les deux commandes dans la même tâche : la page n’a encore rien affiché de la première.
  const undo = await button(page, 'Annuler (Ctrl+Z)').elementHandle();
  await page.getByRole('menuitemradio', { name: 'Grand', exact: true }).evaluate((choice, undo) => { undo.click(); choice.click(); }, undo);
  await expect.poll(() => findNote(page, board, 'Note rapide')).toMatchObject({ w: 240, h: 240 });
  await expect(button(page, 'Bordure du post-it')).toHaveAttribute('aria-pressed', 'false');
});

test('square and round keep the same note, update the silhouette, and round resizing keeps equal sides', async ({ page }) => {
  await registerByApi(page, 'Camille Formats');
  const board = await createBoardByApi(page, 'Formats de post-it');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const position = { x: 290, y: 210 };
  const text = 'Une note toujours éditable';
  await addNote(page, board, canvas, position, text, defaultSize);
  const { id } = await findNote(page, board, text);
  // Le double-clic centre le nouveau post-it sous le pointeur.
  const corner = { x: position.x - defaultSize.w / 2, y: position.y - defaultSize.h / 2 };
  await choose(page, 'Changer de type', 'Post-it rectangulaire');
  await expect.poll(async () => (await findNote(page, board, text)).w).toBeCloseTo(160 * 5 / 3, 8);
  expect(await findNote(page, board, text)).toMatchObject({ id, h: 160 });
  await expectChosen(page, 'Changer de type', 'Post-it rectangulaire');
  await choose(page, 'Changer de type', 'Post-it carré');
  await expectChosen(page, 'Changer de type', 'Post-it carré');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, w: 160, h: 160 });
  const probe = () => canvas.evaluate((surface, at) => {
    const ratio = surface.width / surface.getBoundingClientRect().width;
    const pixel = (dx, dy) => Array.from(surface.getContext('2d').getImageData(
      Math.round((at.x + dx) * ratio), Math.round((at.y + dy) * ratio), 1, 1,
    ).data);
    const same = (left, right) => left.every((value, index) => Math.abs(value - right[index]) < 4);
    return { cornerPainted: same(pixel(9, 9), pixel(80, 19)), bodyPainted: !same(pixel(80, 19), pixel(174, 28)) };
  }, corner);
  await expect.poll(probe).toEqual({ cornerPainted: true, bodyPainted: true });
  await choose(page, 'Changer de type', 'Post-it rond');
  await expectChosen(page, 'Changer de type', 'Post-it rond');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 160, h: 160 });
  await expect.poll(probe).toEqual({ cornerPainted: false, bodyPainted: true });

  const view = await canvas.boundingBox();
  expect(view).toBeTruthy();
  const southEast = { x: view.x + corner.x + 165, y: view.y + corner.y + 165 };
  await page.mouse.move(southEast.x, southEast.y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(southEast.x + 40, southEast.y + 8, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 184, h: 184 });
  await choose(page, 'Redimensionner', 'Taille par défaut');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 160, h: 160 });
  await canvas.dblclick({ position: { x: corner.x + 85, y: corner.y + 82 } });
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue(text);
});

test('a remote border change while the pointer is held does not reverse the requested toggle', async ({ page, browser, baseURL }) => {
  const peer = await browser.newContext({ baseURL });
  try {
    const collaborator = await peer.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Apparence'), registerByApi(collaborator, 'Élie Apparence')]);
    const board = await createBoardByApi(page, 'Bordure concurrente');
    await grantByApi(page, board, email, 'editor');
    await page.goto(`/?board=${board}`);
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const text = 'Bordure à confirmer';
    await addNote(page, board, page.getByTestId('board-canvas'), { x: 290, y: 210 }, text, defaultSize);
    const { id } = await findNote(page, board, text);
    const border = button(page, 'Bordure du post-it');
    await border.focus();
    await expect(border).toHaveAttribute('aria-pressed', 'false');
    const hit = await border.boundingBox();
    expect(hit).toBeTruthy();
    await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
    await page.mouse.down();
    const operationId = randomUUID();
    const url = new URL(`/api/boards/${board}/live`, baseURL);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const cookie = (await peer.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    const socket = new WebSocket(url, { origin: baseURL, headers: { Cookie: cookie }, handshakeTimeout: 7500 });
    const revision = await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.once('close', () => reject(new Error('Connexion de coédition fermée avant confirmation.')));
      socket.on('message', buffer => {
        const message = JSON.parse(buffer.toString());
        if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope,
          op: { id: operationId, kind: 'update', objectId: id, patch: { strokeWidth: 2 } } }));
        if (message.type === 'op' && message.op.id === operationId) {
          resolve(message.revision);
        }
        if (message.type === 'error' && message.opId === operationId) {
          reject(new Error(message.code));
        }
      });
    }).finally(() => socket.close());
    await expect(border).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.up();
    await expect(page.getByText('Le post-it a changé. Vérifiez son apparence et réessayez.', { exact: true })).toBeVisible();
    const saved = await page.request.get(`/api/boards/${board}`);
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject({ revision, objects: [expect.objectContaining({ id, strokeWidth: 2 })] });
  } finally { await peer.close(); }
});

test.describe('compact touch controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('appearance opens by touch and keeps every command inside the viewport', async ({ page }) => {
    await registerByApi(page, 'Anne Apparence tactile');
    const text = 'Note tactile';
    const response = await page.request.post('/api/boards/import', { data: { name: 'Apparence tactile', objects: [
      { id: randomUUID(), type: 'sticky', text, x: -94, y: -80, ...defaultSize },
    ] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const close = button(page, 'Fermer le volet');
    if (await close.isVisible()) await close.tap();
    const canvas = page.getByTestId('board-canvas');
    const surface = await canvas.boundingBox();
    expect(surface).toBeTruthy();
    await canvas.tap({ position: { x: surface.width / 2, y: surface.height / 2 } });
    const color = button(page, 'Couleur du post-it');
    await expect(color.locator('.color-chip')).toHaveCSS('background-color', 'rgb(255, 241, 165)');
    await color.tap();
    await button(page, 'Appliquer la couleur Menthe').tap();
    await expect(color).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => findNote(page, board.id, text)).toMatchObject({ fill: '#bde9e1' });
    for (const label of ['Changer de type', 'Redimensionner']) {
      await button(page, label).tap();
      const controls = page.getByRole('menu', { name: label, exact: true });
      await expect(controls).toBeVisible();
      // La grille des types défile : chaque commande doit pouvoir venir entière dans la vue.
      await expect.poll(() => controls.evaluate(panel => Array.from(panel.querySelectorAll('button')).every(control => {
        control.scrollIntoView({ block: 'nearest' });
        const { left, right, top, bottom } = control.getBoundingClientRect();
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
      }))).toBe(true);
    }
    await button(page, 'Bordure du post-it').tap();
    await expect.poll(() => findNote(page, board.id, text)).toMatchObject({ strokeWidth: 2 });
  });
});

test('sticky toolbar switches between size, colors and text without stacking panels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Barre compacte');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await addNote(page, board, canvas, { x: 85, y: 310 }, 'Atelier mobile', defaultSize);
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const resize = button(toolbar, 'Redimensionner');
  const color = button(toolbar, 'Couleur du post-it');
  const format = button(toolbar, 'Format du texte');

  await resize.click();
  const sizes = toolbar.getByRole('menu', { name: 'Redimensionner', exact: true });
  await expect(sizes).toBeVisible();
  await color.click();
  const colors = toolbar.getByRole('group', { name: 'Couleur du post-it', exact: true });
  await expect(colors).toBeVisible();
  await expect(sizes).toHaveCount(0);
  await expect(resize).toHaveAttribute('aria-expanded', 'false');

  await format.click();
  await expect(format).toHaveAttribute('aria-expanded', 'true');
  await expect(colors).toHaveCount(0);

  await resize.press('Enter');
  await expect(format).toHaveAttribute('aria-expanded', 'false');
  await expect(sizes.getByRole('menuitemradio', { name: 'Taille par défaut', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(resize).toBeFocused();
  await expect(sizes).toHaveCount(0);

  await resize.press('Enter');
  await expect(sizes).toBeVisible();
  await resize.press('Escape');
  await expect(resize).toBeFocused();
  await expect(sizes).toHaveCount(0);

  await resize.press('Enter');
  await sizes.getByRole('menuitemradio', { name: 'Petit', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(resize).toBeFocused();
  await expect(sizes).toHaveCount(0);
});

test('opening sticky details never moves or resizes the toolbar on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Largeur de la barre');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await addNote(page, board, canvas, { x: 410, y: 290 }, 'Atelier mobile', defaultSize);
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  const initial = await toolbar.boundingBox();
  expect(initial).toBeTruthy();

  for (const label of ['Format du texte', 'Changer de type', 'Redimensionner', 'Couleur du post-it']) {
    const trigger = button(toolbar, label);
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => toolbar.boundingBox()).toEqual(initial);
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // Un clic laisse le clavier au canevas ; ouvert au clavier, le réglage rend le focus à son bouton.
    await expectBoardFocused(page);
    await trigger.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => toolbar.boundingBox()).toEqual(initial);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.press('Escape');
    await expectBoardFocused(page);
  }
});

for (const { name, key, bold, position } of [
  { name: 'd’un post-it', key: 'n', position: { x: 410, y: 290 } },
  { name: 'd’un post-it en gras', key: 'n', bold: true, position: { x: 410, y: 290 } },
  { name: 'd’un texte', key: 't', position: { x: 410, y: 290 } },
]) test(`valider le premier texte ${name} ne fait pas bouger sa barre`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Barre stable');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await page.keyboard.press(key);
  await page.getByTestId('board-canvas').click({ position });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  if (bold) await page.keyboard.press('Control+b');
  await page.keyboard.type('Atelier mobile');
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  await expect(button(toolbar, 'Lien du texte')).toBeVisible();
  await expect(button(toolbar, 'Gras')).toHaveAttribute('aria-pressed', String(Boolean(bold)));
  // Chaque largeur peinte compte : un bouton qui part puis revient déplace les autres sous le pointeur.
  await toolbar.evaluate(bar => {
    window.barWidths = [];
    window.barHidden = 0;
    new ResizeObserver(() => window.barWidths.push(bar.offsetWidth)).observe(bar);
    new MutationObserver(() => { if (!bar.hasAttribute('data-positioned')) window.barHidden += 1; }).observe(bar, { attributeFilter: ['data-positioned'] });
  });
  await expect.poll(() => page.evaluate(() => window.barWidths.length)).toBe(1);
  await page.keyboard.press('Control+Enter');
  await expect(editor).toHaveCount(0);
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(object => object.text)).toEqual(['Atelier mobile']);
  await undoReady(page);
  await expect(button(toolbar, 'Gras')).toHaveAttribute('aria-pressed', String(Boolean(bold)));
  expect(await page.evaluate(() => ({ widths: window.barWidths.length, hidden: window.barHidden }))).toEqual({ widths: 1, hidden: 0 });
});

for (const command of ['reaction', 'lock']) test(`creation controls remain in place and a ${command} requested before the receipt waits for it`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Barre pendant la création');
  let publishSticky;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board}/live`, route => {
    const upstream = route.connectToServer();
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op' && message.op.kind === 'create' && message.op.object.type === 'sticky') {
        publishSticky = () => route.send(wire);
        return;
      }
      route.send(wire);
    });
  });
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.dblclick({ position: { x: 410, y: 290 } });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await expect.poll(() => typeof publishSticky).toBe('function');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  const reaction = toolbar.getByRole('button', { name: 'Réactions du post-it', exact: true });
  const lockOptions = toolbar.getByRole('button', { name: 'Options de verrouillage', exact: true });
  await expect(reaction).toBeVisible();
  await expect(lockOptions).toBeVisible();
  const initial = await toolbar.boundingBox();
  const picker = page.getByRole('dialog', { name: 'Réactions du post-it', exact: true });
  const note = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.find(object => object.type === 'sticky');
  if (command === 'reaction') await reaction.click();
  else await choose(page, 'Options de verrouillage', 'Tout membre peut déverrouiller');
  await expect(picker).toHaveCount(0);
  expect((await note()).locked).not.toBe(true);
  expect((await toolbar.boundingBox()).width).toBeCloseTo(initial.width, 0);
  publishSticky();
  if (command === 'reaction') {
    await expect(picker).toBeVisible();
    expect((await toolbar.boundingBox()).width).toBeCloseTo(initial.width, 0);
    expect((await note()).locked).not.toBe(true);
  } else {
    await expect.poll(async () => (await note()).locked).toBe(true);
    await expect(picker).toHaveCount(0);
  }
});

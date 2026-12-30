import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardHistory, openBoardSearch, registerByApi, showSelectionProperties } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const clear = page => menu(page).getByRole('menuitem', { name: 'Vider le contenu', exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

async function fixture(page, { grouped = false, mixed = false } = {}) {
  await registerByApi(page, 'Anne Atelier');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const frame = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -300, y: -140, w: 550, h: 270 };
  const group = grouped ? { groupId: randomUUID(), frameParentId: frame.id } : {};
  const first = { id: randomUUID(), type: 'sticky', text: 'Projet alpha\nPhase suivante', ...group,
    x: -246, y: -80, w: 184, h: 156, fill: '#bde9e1', strokeWidth: 2, fontSize: 16, fontWeight: 'bold', textAlign: 'left', textColor: '#aa3322',
    tags: ['Priorité', 'À lire'], linkUrl: 'https://example.test/guide', stickySketch: [[[200, 300], [750, 300]]] };
  const second = { id: randomUUID(), text: 'Bilan final', x: 10, y: -80, w: 156, h: 156, ...group,
    ...(mixed ? { type: 'rect' } : { type: 'sticky', shape: 'ellipse', fill: '#f5c8d3', tags: ['Synthèse'],
      linkUrl: 'https://example.test/bilan' }) };
  const format = { version: 1, label: { basis: first.text, runs: [
    { start: 0, end: 6, bold: true, family: 'serif' }, { start: 7, end: 12, link: 'https://example.test/alpha' },
  ], list: [{ start: 0, depth: 1, kind: 'ordered' }, { start: 13, depth: 2, kind: 'ordered' }] } };
  const objects = grouped ? [frame, first, second] : [first, second];
  const scene = { objects, textFormats: [{ objectId: first.id, format }] };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Réutiliser les post-it', scene,
  } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  async function archive() {
    const response = await page.request.get(path + '/native-archive', { headers: {
      ...headers, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
    } });
    expect(response.status()).toBe(200);
    const { revision, objects, textFormats } = await response.json();
    return { revision, objects, textFormats };
  }
  const before = await archive();
  expect(before).toMatchObject(scene);
  return { id, path, first, second, before, archive };
}

async function open(page, board) {
  await page.goto('/?board=' + board.id);
  await live(page);
  const canvas = page.getByTestId('board-canvas');
  const { width, height } = await canvas.boundingBox();
  const position = { x: width / 2 + board.first.x + 36, y: height / 2 + board.first.y + 32 };
  return { canvas, position };
}

/** Vidé, un post-it reprend sa taille et son style d’origine ; il garde son papier, son contour et son format. */
function emptied(before, delta, ids) {
  return { revision: before.revision + delta, textFormats: [], objects: before.objects.map(object => {
    if (!ids.includes(object.id)) return object;
    const { fontSize, fontWeight, textAlign, textColor, ...kept } = object;
    return { ...kept, text: '', tags: [], linkUrl: null, w: object.shape === 'ellipse' ? 160 : 267, h: 160 };
  }) };
}

test('le clic droit vide le groupe, puis une seule annulation restitue les deux post-it en direct', async ({ page, browser, baseURL }) => {
  const board = await fixture(page, { grouped: true });
  const { before, archive, first, second } = board;
  const reader = await browser.newPage({ baseURL });
  try {
    await grantByApi(page, board.id, await registerByApi(reader, 'Lou Lecture'), 'viewer');
    const viewer = await open(reader, board);
    await viewer.canvas.click({ button: 'right', position: viewer.position });
    await expect(menu(reader)).toBeVisible();
    await expect(clear(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await viewer.canvas.press('Control+Backspace');
    await openBoardSearch(reader);
    const outline = reader.locator('.outline-list');
    await expect(outline).toContainText('Projet alpha');
    await expect(outline).toContainText(second.text);
    expect(await archive()).toEqual(before);

    const { canvas, position } = await open(page, board);
    await canvas.click({ position });
    await showSelectionProperties(page);
    await canvas.click({ button: 'right', position });
    await expect(menu(page)).toBeVisible();
    await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
    await expect(clear(page)).toBeVisible();
    await clear(page).click();
    const empty = delta => emptied(before, delta, [first.id, second.id]);
    await expect.poll(archive).toEqual(empty(2));
    await expect(outline).not.toContainText(/Projet alpha|Bilan final/u);
    await expect(outline.locator('li')).toHaveCount(3);
    const undo = button(page, 'Annuler (Ctrl+Z)');
    await undo.click();
    await expect.poll(archive).toEqual({ ...before, revision: before.revision + 4 });
    await expect(undo).toBeDisabled();
    await expect(outline).toContainText('Projet alpha');
    await expect(outline).toContainText(second.text);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(archive).toEqual(empty(6));
    await expect(outline).not.toContainText(/Projet alpha|Bilan final/u);
    await reader.reload();
    await live(reader);
    await openBoardSearch(reader);
    await expect(outline.locator('li')).toHaveCount(3);
    await expect(outline).not.toContainText(/Projet alpha|Bilan final/u);
  } finally { await reader.close(); }
});

test('Ctrl et ⌘ + Retour arrière vident uniquement la note sélectionnée et ignorent le second appui', async ({ page }) => {
  const board = await fixture(page);
  const { before, archive, first } = board;
  const { canvas, position } = await open(page, board);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await canvas.click({ position });
  for (const [index, modifier] of ['Control', 'Meta'].entries()) {
    await canvas.press('Shift+F10');
    await expect(clear(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await canvas.press(modifier + '+Backspace');
    await expect.poll(archive).toEqual(emptied(before, index * 2 + 1, [first.id]));
    await expect(undo).toBeEnabled();
    await canvas.press(modifier + '+Backspace');
    await undo.click();
    await expect.poll(archive).toEqual({ ...before, revision: before.revision + index * 2 + 2 });
    await expect(undo).toBeDisabled();
  }
  await canvas.press('Delete');
  await expect.poll(async () => (await archive()).objects).toEqual([board.second]);
});

test('a confirmed undo publishes the restored contents before the next keyboard clear, even between animation frames', async ({ page }) => {
  const board = await fixture(page);
  const { before, archive, first } = board;
  const { canvas, position } = await open(page, board);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await canvas.click({ position });
  await canvas.press('Control+Backspace');
  await expect.poll(archive).toEqual(emptied(before, 1, [first.id]));
  await expect(undo).toBeEnabled();
  await canvas.press('Shift+F10');
  await expect(menu(page)).toBeVisible();
  await expect(clear(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const native = window.requestAnimationFrame;
    const held = [];
    window.requestAnimationFrame = callback => native.call(window, time => held.push(() => callback(time)));
    window.releaseRestoredNoteFrames = () => {
      window.requestAnimationFrame = native;
      held.splice(0).forEach(callback => callback());
      delete window.releaseRestoredNoteFrames;
    };
  });
  try {
    await undo.click();
    await expect.poll(archive).toEqual({ ...before, revision: before.revision + 2 });
    await expect(undo).toBeDisabled();
    await canvas.press('Meta+Backspace');
    await expect.poll(archive).toEqual(emptied(before, 3, [first.id]));
  } finally { await page.evaluate(() => window.releaseRestoredNoteFrames?.()); }
});

test('un changement puis son annulation pendant l’appui sur le menu invalident le lot', async ({ page, browser, baseURL }) => {
  const board = await fixture(page);
  const { before, archive } = board;
  const peer = await browser.newPage({ baseURL });
  try {
    await grantByApi(page, board.id, await registerByApi(peer, 'Lou Édition'), 'editor');
    const remote = await open(peer, board);
    await remote.canvas.click({ position: remote.position });
    const { canvas } = await open(page, board);
    await page.bringToFront();
    await canvas.press('Control+a');
    await showSelectionProperties(page);
    await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
    await openBoardHistory(page);
    const activity = delta => page.locator(`.revision-label[data-revision="${before.revision + delta}"]`);
    await expect(activity(0)).toBeVisible();
    await canvas.press('Shift+F10');
    await expect(clear(page)).toBeVisible();
    // La poignée d’écart n’existe que pour des objets libres : elle suit ce que l’autre personne change.
    const gap = page.getByRole('slider', { name: 'Écart entre les colonnes', exact: true });
    await expect(gap).toHaveCount(1);
    const pressedButton = await clear(page).elementHandle();
    await clear(page).hover();
    await page.mouse.down();
    try {
      await remote.canvas.press('Control+a');
      await remote.canvas.press('Control+g');
      await expect(activity(2)).toBeVisible();
      // La page a suivi le changement sans remplacer le bouton tenu.
      await expect(gap).toHaveCount(0);
      await expect(menu(page)).toBeVisible();
      expect(await pressedButton.evaluate(node => node.isConnected)).toBe(true);
      await button(peer, 'Annuler (Ctrl+Z)').click();
      await expect(activity(4)).toBeVisible();
      await expect(gap).toHaveCount(1);
      await expect(clear(page)).toBeVisible();
      expect(await pressedButton.evaluate(node => node.isConnected)).toBe(true);
    } finally { await page.mouse.up(); }
    await expect(menu(page)).toBeHidden();
    await expect(page.getByText(/changé|été modifié|conflit/iu)).toBeVisible();
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    // L’autre personne a annulé son groupement : les deux objets n’ont plus aucun groupe, leur contenu est intact.
    expect(await archive()).toEqual({ ...before, revision: before.revision + 4, objects: before.objects.map(object => ({ ...object, groupId: null })) });
  } finally { await peer.close(); }
});

for (const mode of ['sélection mixte', 'serveur antérieur']) {
  test(mode + ' · aucune commande de vidage et aucun envoi de suppression au clavier', async ({ page }) => {
    const legacy = mode === 'serveur antérieur';
    const board = await fixture(page, { mixed: !legacy });
    const writes = [];
    let capabilityRemoved = false;
    await page.routeWebSocket(url => url.pathname === board.path + '/live', client => {
      const server = client.connectToServer();
      client.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type.startsWith('op')) writes.push(message.type);
        server.send(raw);
      });
      server.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (!legacy || message.type !== 'snapshot') return client.send(raw);
        capabilityRemoved = message.stickyClearBatches === true;
        delete message.stickyClearBatches;
        client.send(JSON.stringify(message));
      });
    });
    const { canvas } = await open(page, board);
    if (legacy) expect(capabilityRemoved).toBe(true);
    await canvas.press('Control+a');
    await showSelectionProperties(page);
    const count = page.getByText('2 objets', { exact: true });
    await expect(count).toBeVisible();
    await canvas.press('Shift+F10');
    await expect(menu(page)).toBeVisible();
    await expect(clear(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await canvas.press('Control+Backspace');
    await canvas.press('Meta+Backspace');
    for (const modifier of ['Control', 'Meta']) {
      await page.keyboard.down(modifier);
      await page.keyboard.down('Backspace');
      await page.keyboard.up(modifier);
      await page.keyboard.down('Backspace');
      await page.keyboard.up('Backspace');
    }
    await expect(count).toBeVisible();
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
    expect(await board.archive()).toEqual(board.before);
    expect(writes).toEqual([]);
  });
}

test('un serveur sans remise à zéro du style vide et rétablit seulement le contenu', async ({ page }) => {
  const board = await fixture(page);
  const { before, archive, first } = board;
  await page.routeWebSocket(url => url.pathname === board.path + '/live', client => {
    const server = client.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type !== 'snapshot') return client.send(raw);
      expect(message.stickyClearLook).toBe(true);
      delete message.stickyClearLook;
      client.send(JSON.stringify(message));
    });
  });
  const { canvas, position } = await open(page, board);
  await canvas.click({ position });
  await canvas.press('Control+Backspace');
  await expect.poll(archive).toEqual({ revision: before.revision + 1, textFormats: [], objects: before.objects.map(object =>
    object.id === first.id ? { ...object, text: '', tags: [], linkUrl: null } : object) });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(archive).toEqual({ ...before, revision: before.revision + 2 });
});

test('sortir du bouton pendant l’appui annule le geste même avec capture du pointeur', async ({ page }) => {
  const board = await fixture(page);
  const { canvas, position } = await open(page, board);
  await canvas.click({ button: 'right', position });
  await clear(page).hover();
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  expect(await board.archive()).toEqual(board.before);
});

test('après la perte de la confirmation, le rejeu conserve l’annulation même après un refus temporaire', async ({ page }) => {
  const board = await fixture(page, { grouped: true });
  const { before, first, second, archive } = board;
  const sends = [];
  let interrupted = false;
  let refused = false;
  await page.routeWebSocket(url => url.pathname === board.path + '/live', route => {
    const server = route.connectToServer();
    route.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'op-batch-sticky-clear') {
        sends.push(message);
        if (!refused && message.stickyClear.direction === 'restore') {
          refused = true;
          route.send(JSON.stringify({ type: 'batch-error', id: message.id, code: 'sticky_clear_unavailable',
            message: 'Atelier en cours, réessayez après sa fermeture.' }));
          return;
        }
      }
      server.send(raw);
    });
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (!interrupted && message.type === 'ops') {
        interrupted = true;
        void route.close({ code: 4001, reason: 'Lien de test interrompu' });
        return;
      }
      route.send(raw);
    });
  });
  const { canvas, position } = await open(page, board);
  await canvas.click({ position });
  await canvas.press('Control+Backspace');
  await expect.poll(() => sends.length).toBe(2);
  expect(interrupted).toBe(true);
  // Le renvoi ajoute seulement ce que son auteur voyait.
  const { seen, ...replayed } = sends[1];
  expect(seen.writes.map(([id]) => id)).toEqual(sends[0].operations.map(({ id }) => id));
  expect(replayed).toEqual(sends[0]);
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.getByText('Atelier en cours, réessayez après sa fermeture.', { exact: true })).toBeVisible();
  expect(await archive()).toEqual(emptied(before, 2, [first.id, second.id]));
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(archive).toEqual({ ...before, revision: before.revision + 4 });
  await expect(undo).toBeDisabled();
});

for (const [style, change] of [
  ['gras', page => button(page, 'Gras').click()],
  ['alignement', async page => { await button(page, 'Alignement du texte').click(); await page.getByRole('menuitemradio', { name: 'Aligner le texte à gauche' }).or(button(page, 'Aligner le texte à gauche')).first().click(); }],
]) test(`vider, changer un style (${style}), puis annuler deux fois : le texte revient`, async ({ page }) => {
  await registerByApi(page, 'Zoé Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Vidé', objects: [{ id: randomUUID(), type: 'sticky', text: 'Mon texte', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => { const { revision, objects: [note] } = await (await page.request.get(`/api/boards/${board.id}`)).json(); return { revision, ...note }; };
  await page.goto('/?board=' + board.id);
  await live(page);
  const canvas = page.getByTestId('board-canvas'), { width, height } = await canvas.boundingBox();
  await canvas.click({ button: 'right', position: { x: width / 2, y: height / 2 } });
  await clear(page).or(page.getByRole('menuitem', { name: 'Vider le contenu', exact: true })).first().click();
  await expect.poll(async () => (await read()).text).toBe('');
  const { revision } = await read();
  await change(page);
  await expect.poll(async () => (await read()).revision).toBe(revision + 1);
  await canvas.press('Control+z');
  await expect.poll(async () => (await read()).revision).toBe(revision + 2);
  await canvas.press('Control+z');
  await expect.poll(async () => (await read()).text).toBe('Mon texte');
});

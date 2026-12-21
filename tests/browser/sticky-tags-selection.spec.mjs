import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });
const sticky = (x, text, tags = [], extra = {}) => ({ id: randomUUID(), type: 'sticky', x, y: -70, w: 138, h: 116, text, tags, ...extra });
const label = 'Étiquettes de la sélection';
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function fixture(page, extras = {}) {
  await registerByApi(page, 'Anne Étiquettes');
  const first = sticky(-230, 'Première idée', ['Terrain']);
  const second = sticky(20, 'Seconde idée', ['terrain', 'Restitution'], extras);
  const third = sticky(-70, 'Idée extérieure', ['Feedback'], { y: 120 });
  const response = await page.request.post('/api/boards/import', { data: { name: 'Étiquettes groupées', objects: [first, second, third] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const start = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  const saved = async () => {
    const snapshot = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return [first, second, third].map(note => snapshot.objects.find(object => object.id === note.id).tags ?? []);
  };
  return { board, first, second, third, saved };
}

async function open(page, board) {
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return page.getByTestId('board-canvas');
}

async function select(page, canvas, ...notes) {
  await canvas.press('Escape');
  const box = await canvas.boundingBox();
  for (const [index, note] of notes.entries()) {
    if (index) await page.keyboard.down('Shift');
    try { await page.mouse.click(box.x + box.width / 2 + note.x + note.w / 2, box.y + box.height / 2 + note.y + note.h / 2); }
    finally { if (index) await page.keyboard.up('Shift'); }
  }
}

test('one tag action affects a selection, with counts, reuse and grouped undo and redo', async ({ page, browser, baseURL }) => {
  const { board, first, second, saved } = await fixture(page);
  const canvas = await open(page, board);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await context.newPage();
    const address = await registerByApi(peer, 'Benoît Étiquettes');
    await grantByApi(page, board.id, address, 'editor');
    const peerCanvas = await open(peer, board);
    await select(page, canvas, first, second);
    await button(page, label).click();
    const dialog = page.getByRole('dialog', { name: label });
    const input = dialog.getByRole('textbox', { name: 'Nouvelle étiquette' });
    const add = button(dialog, 'Ajouter à la sélection');
    await expect(input).toBeFocused();
    await expect(dialog.getByText('Terrain · 2/2')).toBeVisible();
    await expect(dialog.getByText('Restitution · 1/2')).toBeVisible();
    await input.fill('TERRAIN');
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    await input.fill('Restitution');
    await add.click();
    await expect.poll(saved).toEqual([['Terrain', 'Restitution'], ['terrain', 'Restitution'], ['Feedback']]);
    await expect(dialog.getByText('Restitution · 2/2')).toBeVisible();
    await expect(input).toHaveValue('');
    await button(dialog, 'Étiquettes utilisées sur le tableau').click();
    await dialog.getByRole('combobox', { name: 'Réutiliser une étiquette' }).selectOption('Feedback');
    const after = [['Terrain', 'Restitution', 'Feedback'], ['terrain', 'Restitution', 'Feedback'], ['Feedback']];
    await expect.poll(saved).toEqual(after);
    await expect(dialog.getByText('Feedback · 2/2')).toBeVisible();
    await page.setViewportSize({ width: 414, height: 320 });
    await input.focus();
    await expect(input).toBeInViewport();
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(saved).toEqual([['Terrain', 'Restitution'], ['terrain', 'Restitution'], ['Feedback']]);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(saved).toEqual(after);
    await select(peer, peerCanvas, first, second);
    await peerCanvas.press('Shift+F10');
    await peer.getByRole('menuitem', { name: label, exact: true }).click();
    const peerDialog = peer.getByRole('dialog', { name: label });
    await expect(peerDialog.getByText('Feedback · 2/2')).toBeVisible();
    await button(peerDialog, 'Retirer l’étiquette Terrain de la sélection').click();
    await expect.poll(saved).toEqual([['Restitution', 'Feedback'], ['Restitution', 'Feedback'], ['Feedback']]);
    await expect(peerDialog.getByText('Terrain · 2/2')).toHaveCount(0);
    await peer.keyboard.press('Escape');
    await button(peer, 'Annuler (Ctrl+Z)').click();
    await expect.poll(saved).toEqual(after);
    await page.reload();
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const currentCanvas = page.getByTestId('board-canvas');
    await select(page, currentCanvas, first, second);
    await button(page, label).click();
    await expect(dialog.getByText('Terrain · 2/2')).toBeVisible();
    const refreshedPeerCanvas = await open(peer, board);
    await select(peer, refreshedPeerCanvas, first, second);
    await expect(button(peer, label)).toBeVisible();
    await button(peer, label).click();
    await expect(peerDialog).toBeVisible();
    await grantByApi(page, board.id, address, 'viewer');
    await expect(peerDialog).toHaveCount(0);
    await expect(button(peer, label)).toHaveCount(0);
  } finally { await context.close(); }
});

test('an eight-tag note prevents partial additions, and one locked note prevents bulk editing', async ({ page }) => {
  const tags = Array.from({ length: 8 }, (_, index) => `Étiquette ${index + 1}`);
  const { board, first, second, saved } = await fixture(page, { tags });
  const canvas = await open(page, board);
  await select(page, canvas, first, second);
  await button(page, label).click();
  const dialog = page.getByRole('dialog', { name: label });
  const input = dialog.getByRole('textbox', { name: 'Nouvelle étiquette' });
  const add = button(dialog, 'Ajouter à la sélection');
  await input.fill('Nouvelle');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByText(/Au moins un post-it a déjà huit étiquettes/)).toBeVisible();
  await input.press('Enter');
  await expect.poll(saved).toEqual([['Terrain'], tags, ['Feedback']]);
  await page.keyboard.press('Escape');
  const secondCanvas = await open(page, board);
  await select(page, secondCanvas, second);
  await button(page, 'Verrouiller la note').click();
  await expect(button(page, 'Déverrouiller la note')).toBeVisible();
  const lockedCanvas = await open(page, board);
  await select(page, lockedCanvas, first, second);
  await expect(button(page, label)).toHaveCount(0);
  await expect.poll(saved).toEqual([['Terrain'], tags, ['Feedback']]);
});

test('a concurrent tag edit rejects the whole selection and keeps the entry for a retry', async ({ page, browser, baseURL }) => {
  const { board, first, second, saved } = await fixture(page);
  let release;
  let hold = true;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const socket = route.connectToServer();
    route.onMessage(message => {
      const data = JSON.parse(String(message));
      if (hold && data.type === 'op-batch' && data.operations[0]?.expectedFrameLayout?.stickyTags) {
        release = () => { hold = false; socket.send(message); };
      } else socket.send(message);
    });
  });
  const canvas = await open(page, board);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await context.newPage();
    const address = await registerByApi(peer, 'Nina Étiquettes');
    await grantByApi(page, board.id, address, 'editor');
    const peerCanvas = await open(peer, board);
    await select(page, canvas, first, second);
    await button(page, label).click();
    const dialog = page.getByRole('dialog', { name: label });
    const input = dialog.getByRole('textbox', { name: 'Nouvelle étiquette' });
    await input.fill('À valider');
    await input.press('Enter');
    await expect.poll(() => !!release).toBe(true);
    await expect(dialog.getByRole('region')).toHaveAttribute('aria-busy', 'true');
    await select(peer, peerCanvas, second);
    await button(peer, 'Étiquettes du post-it').click();
    const peerInput = peer.getByRole('dialog', { name: 'Étiquettes du post-it' }).getByRole('textbox', { name: 'Nouvelle étiquette' });
    await peerInput.fill('Ajout parallèle');
    await peerInput.press('Enter');
    await expect.poll(saved).toEqual([['Terrain'], ['terrain', 'Restitution', 'Ajout parallèle'], ['Feedback']]);
    release();
    await expect(dialog.getByRole('alert')).toContainText(/étiquettes.*changé/i);
    await expect(input).toHaveValue('À valider');
    await expect(dialog.getByText('Ajout parallèle · 1/2')).toBeVisible();
    await expect.poll(saved).toEqual([['Terrain'], ['terrain', 'Restitution', 'Ajout parallèle'], ['Feedback']]);
    await input.press('Enter');
    await expect.poll(saved).toEqual([['Terrain', 'À valider'], ['terrain', 'Restitution', 'Ajout parallèle', 'À valider'], ['Feedback']]);
    await expect(input).toHaveValue('');
    const refreshedPeerCanvas = await open(peer, board);
    await select(peer, refreshedPeerCanvas, second);
    await refreshedPeerCanvas.press('Delete');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.some(note => note.id === second.id)).toBe(false);
    await expect(dialog).toHaveCount(0);
  } finally {
    if (hold) release?.();
    await context.close();
  }
});

test('a historical connection still edits individual tags without offering bulk writes', async ({ page }) => {
  const { board, first, second, saved } = await fixture(page);
  let batchWrites = 0;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const socket = route.connectToServer();
    socket.onMessage(message => {
      const data = JSON.parse(String(message));
      if (data.type === 'snapshot') { delete data.stickyTagBatches; route.send(JSON.stringify(data)); }
      else route.send(message);
    });
    route.onMessage(message => {
      if (JSON.parse(String(message)).type === 'op-batch') batchWrites++;
      socket.send(message);
    });
  });
  const canvas = await open(page, board);
  await select(page, canvas, first, second);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  await expect(button(page, label)).toHaveCount(0);
  const individualCanvas = await open(page, board);
  await select(page, individualCanvas, first);
  await button(page, 'Étiquettes du post-it').click();
  const input = page.getByRole('dialog', { name: 'Étiquettes du post-it' }).getByRole('textbox', { name: 'Nouvelle étiquette' });
  await input.fill('Historique');
  await input.press('Enter');
  await expect.poll(saved).toEqual([['Terrain', 'Historique'], ['terrain', 'Restitution'], ['Feedback']]);
  expect(batchWrites).toBe(0);
});

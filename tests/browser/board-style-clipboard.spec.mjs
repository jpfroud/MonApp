import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const copiedStyle = { textColor: '#492177', fontSize: 29, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'right', opacity: 0.46,
  fill: '#b565ce', stroke: '#613883', strokeWidth: 4 };
const originalStyle = { textColor: '#40342a', fontSize: 18, fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', opacity: 0.9,
  fill: '#eab068', stroke: '#6d4b24', strokeWidth: 1 };
const shape = (type, shape, x, y, text, formatting) => ({ id: randomUUID(), type, shape, x, y, w: 125, h: 89, text, ...formatting });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const canvas = page => page.getByTestId('board-canvas');

async function open(page, boardId) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function selectShape(page, shape, modifiers = []) {
  const { width, height } = await canvas(page).boundingBox();
  await canvas(page).click({ modifiers, position: { x: width / 2 + shape.x + shape.w / 2, y: height / 2 + shape.y + shape.h / 2 } });
}

function observe(page, path, flag, type) {
  const packets = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${path}/live`) return;
    socket.on(flag, ({ payload }) => {
      const packet = JSON.parse(payload.toString());
      if (type(packet.type)) packets.push(packet);
    });
  });
  return packets;
}

async function liveFormat(panel, formatting) {
  const appearance = panel.locator('details:not([open]) > summary').filter({ hasText: 'Apparence et format du texte' });
  if (await appearance.isVisible()) await appearance.click();
  await expect(panel.getByLabel('Remplissage', { exact: true })).toHaveValue(formatting.fill);
  await expect(panel.getByLabel('Contour', { exact: true })).toHaveValue(formatting.stroke);
  await expect(panel.getByLabel('Couleur du texte', { exact: true })).toHaveValue(formatting.textColor);
  await expect(panel.getByRole('combobox', { name: 'Alignement', exact: true })).toHaveValue(formatting.textAlign);
  await expect(button(panel, 'Gras')).toHaveAttribute('aria-pressed', String(formatting.fontWeight === 'bold'));
}

test('style copied from Properties and applied by shortcut uses one live batch through undo and redo', async ({ page: editor, browser, baseURL }) => {
  test.setTimeout(85_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(editor, 'Ari Édition style'), registerByApi(reader, 'Mina Lecture style')]);
    const source = shape('ellipse', 'ellipse', -250, -145, 'Échantillon source', copiedStyle);
    const rectangle = { ...shape('rect', 'diamond', -80, 28, 'Cible losange', originalStyle),
      linkUrl: 'https://example.test/document', rotation: 17, layer: 2 };
    const ellipse = shape('ellipse', 'ellipse', 114, 35, 'Cible ellipse', originalStyle);
    const seeded = [source, rectangle, ellipse];
    const imported = await editor.request.post('/api/boards/import', { data: { name: 'Transfert visuel', objects: seeded } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await editor.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(editor, board.id, readerEmail, 'viewer');
    const read = async () => {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await read();
    const edits = observe(editor, path, 'framesent', type => type === 'op' || type === 'op-batch');
    const commits = observe(reader, path, 'framereceived', type => type === 'op' || type === 'ops');
    await Promise.all([open(editor, board.id), open(reader, board.id)]);
    await selectShape(reader, rectangle);
    const readerPanel = properties(reader);
    await expect(readerPanel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(rectangle.text);
    await liveFormat(readerPanel, originalStyle);
    await expect(button(readerPanel, 'Copier le style')).toHaveCount(0);
    await expect(button(readerPanel, 'Appliquer le style')).toHaveCount(0);
    await expect(readerPanel.getByLabel('Remplissage', { exact: true })).toBeDisabled();

    await selectShape(editor, source);
    const panel = properties(editor);
    await expect(panel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(source.text);
    await panel.locator('summary').filter({ hasText: 'Apparence et format du texte' }).click();
    await button(panel, 'Copier le style').click();
    await expect(editor.getByText('Style copié.', { exact: true })).toBeVisible();
    expect(await read()).toEqual(before);
    expect(edits).toHaveLength(0);

    await selectShape(editor, rectangle);
    const field = panel.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(field).toHaveValue(rectangle.text);
    await field.press('ControlOrMeta+Alt+v');
    await expect(field).toHaveValue(rectangle.text);
    await expect(field).toBeFocused();
    expect(await read()).toEqual(before);
    expect(edits).toHaveLength(0);

    await selectShape(editor, ellipse, ['Shift']);
    await expect(panel.getByText('2 objets', { exact: true })).toBeVisible();
    await expect(button(panel, 'Appliquer le style')).toBeEnabled();
    await button(editor, 'Palette de commandes (Ctrl+K)').click();
    const palette = editor.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Appliquer le style');
    await expect(button(palette, 'Appliquer le style')).toBeVisible();
    await button(palette, 'Fermer').click();
    await canvas(editor).press('ControlOrMeta+Alt+v');

    const staged = before.objects.map(object => object.id === source.id ? object : { ...object, ...copiedStyle });
    async function expectBatch(index, expectedObjects, expectedPatch) {
      const revision = before.revision + (index + 1) * 2;
      await expect.poll(read).toEqual({ revision, objects: expectedObjects });
      await expect.poll(() => commits.length).toBe(index + 1);
      await expect.poll(() => edits.length).toBe(index + 1);
      const envelope = edits[index];
      expect(envelope.type).toBe('op-batch');
      expect(envelope.draftScope).toBeTruthy();
      expect(envelope.operations).toHaveLength(2);
      expect(new Set(envelope.operations.map(op => op.objectId))).toEqual(new Set([rectangle.id, ellipse.id]));
      for (const op of envelope.operations) {
        expect(op.kind).toBe('update');
        expect(op.patch).toEqual(expectedPatch);
      }
      expect(commits[index].type).toBe('ops');
      expect(commits[index].operations.map(entry => entry.op)).toEqual(envelope.operations);
      expect(commits[index].operations.map(entry => entry.revision)).toEqual([revision - 1, revision]);
    }
    await expectBatch(0, staged, copiedStyle);
    await liveFormat(readerPanel, copiedStyle);
    await expect(readerPanel.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(rectangle.text);

    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expectBatch(1, before.objects, originalStyle);
    await liveFormat(readerPanel, originalStyle);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expectBatch(2, staged, copiedStyle);
    await liveFormat(readerPanel, copiedStyle);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await selectShape(reader, rectangle);
    await liveFormat(readerPanel, copiedStyle);
    await expect(readerPanel.getByRole('combobox', { name: 'Forme', exact: true })).toHaveValue('diamond');
    expect(await read()).toEqual({ revision: before.revision + 6, objects: staged });
  } finally { await context.close(); }
});

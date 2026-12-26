import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Échap referme le panneau du format, puis termine la saisie en gardant le texte. */
async function finishEditing(page) {
  const panel = page.getByRole('group', { name: 'Format du texte', exact: true });
  if (await panel.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
  await page.getByTestId('canvas-text-editor').press('Escape');
}

test('an explicit rich text retry after losing confirmation reuses its receipt and restores undo', async ({ page }) => {
  await registerByApi(page, 'Anne Confirmation');
  const text = 'Review the draft';
  const note = { id: randomUUID(), type: 'sticky', text, x: -94, y: -80, w: 188, h: 160 };
  const seeded = await page.request.post('/api/boards/import', { data: { name: 'Rich text confirmation', objects: [note] } });
  expect(seeded.status()).toBe(201);
  const { board } = await seeded.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const identity = await page.request.get('/api/auth/me');
  expect(identity.ok()).toBe(true);
  const { user } = await identity.json();
  async function archive() {
    const response = await page.request.get(`${path}/native-archive`, { headers: {
      'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2',
    } });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const before = await archive();
  expect(before.textFormats).toEqual([]);

  const writes = [];
  const snapshots = [];
  const acknowledgements = [];
  let connection = 0;
  let firstSocket;
  let withheld;
  await page.routeWebSocket(url => url.pathname === `${path}/live`, downstream => {
    const index = ++connection;
    if (index === 1) firstSocket = downstream;
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op-rich-text') writes.push({ connection: index, message });
      upstream.send(wire);
    });
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const originalId = writes[0]?.message.op.id;
      if (message.type === 'snapshot') snapshots.push({ connection: index, revision: message.revision,
        scope: message.draftScope, textFormats: message.textFormats });
      if (index === 1 && message.type === 'op' && originalId && message.op.id === originalId) {
        withheld = message;
        return;
      }
      if (message.type === 'ack' && originalId && message.opId === originalId) {
        acknowledgements.push({ connection: index, opId: message.opId, revision: message.revision,
          richTextTargetCurrent: message.richTextTargetCurrent });
      }
      downstream.send(wire);
    });
  });

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => snapshots.length).toBe(1);
  expect(snapshots[0].scope).toBeTruthy();
  const canvas = page.getByTestId('board-canvas');
  const { width, height } = await canvas.boundingBox();
  await canvas.dblclick({ position: { x: width / 2, y: height / 2 } });
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(text);
  const existingEditor = await field.elementHandle();
  await field.evaluate(input => input.setSelectionRange(0, 6));
  await field.press('Shift');
  await button(page, 'Format du texte').click();
  await button(page.getByRole('group', { name: 'Format du texte', exact: true }), 'Souligner').click();
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await finishEditing(page);
  const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 6, underline: true }] } };
  await expect.poll(() => withheld).toMatchObject({ revision: before.revision + 1, textFormat: format });
  expect(writes).toHaveLength(1);
  const first = writes[0];
  expect(first).toMatchObject({ connection: 1, message: { draftScope: snapshots[0].scope,
    op: { objectId: note.id, expectedText: text, expectedTextFormat: null, patch: {}, textFormat: format } } });
  const committed = await archive();
  expect(committed.revision).toBe(before.revision + 1);
  expect(committed.textFormats).toEqual([{ objectId: note.id, format }]);
  await expect(undo).toBeDisabled();

  await firstSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
  await expect.poll(() => snapshots[1]).toEqual({ connection: 2, revision: committed.revision, scope: snapshots[0].scope,
    textFormats: committed.textFormats });
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(field).toHaveValue(text);
  expect(await field.evaluate((element, original) => element === original, existingEditor)).toBe(true);
  await field.focus();
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).focus();
  await expect(field).toHaveValue(text);
  await expect(field).toBeEditable();
  await expect(undo).toBeDisabled();
  // The replacement socket has applied its snapshot without replaying the draft.
  expect(writes).toEqual([first]);
  expect(acknowledgements).toEqual([]);

  await finishEditing(page);
  await expect.poll(() => acknowledgements).toEqual([{ connection: 2, opId: first.message.op.id, revision: committed.revision,
    richTextTargetCurrent: true }]);
  await expect(field).toHaveCount(0);
  expect(writes).toEqual([first, { connection: 2, message: first.message }]);
  expect(await archive()).toEqual(committed);

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(archive).toMatchObject({ revision: committed.revision + 1, objects: [note], textFormats: [] });
  await expect(undo).toBeDisabled();
});

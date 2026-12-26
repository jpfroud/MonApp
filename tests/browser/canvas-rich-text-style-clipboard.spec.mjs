import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function selectRange(editor, start, end) {
  await editor.focus();
  await editor.evaluate((input, range) => input.setSelectionRange(...range), [start, end]);
  await editor.press('Shift');
}

for (const modifier of ['Control', 'Meta']) test(`copying a text style with ${modifier} preserves the target text, link, and neighboring marks`, async ({ page, baseURL }) => {
  await registerByApi(page, 'Anne Style de plage');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const source = { id: randomUUID(), type: 'sticky', text: 'Le mot source demeure', x: -250, y: -130, w: 200, h: 130,
    textColor: '#113355' };
  const target = { id: randomUUID(), type: 'sticky', text: 'Avant Cible Apres', x: 100, y: -130, w: 200, h: 130 };
  const targetLink = 'https://example.test/destination';
  const sourceLink = 'https://example.test/source';
  const before = [
    { start: 0, end: 5, italic: true },
    { start: 7, end: 10, link: targetLink },
    { start: 12, end: 17, strikethrough: true },
  ];
  const textFormats = [
    { objectId: source.id, format: { version: 1, label: { basis: source.text,
      runs: [{ start: 3, end: 13, underline: true, link: sourceLink }] } } },
    { objectId: target.id, format: { version: 1, label: { basis: target.text, runs: before } } },
  ];
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Style de plage', scene: { objects: [source, target], textFormats },
  } });
  expect(imported.status()).toBe(201);
  const { board: { id: boardId } } = await imported.json();
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(`/api/boards/${boardId}/start-view`, { headers, data: startView })).status()).toBe(200);
  const updates = [];
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' && message.op?.objectId === target.id && Object.hasOwn(message, 'textFormat')) {
        updates.push(message.textFormat);
      }
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  const canvas = page.getByTestId('board-canvas');
  const editor = page.getByTestId('canvas-text-editor');
  const { width, height } = await canvas.boundingBox();
  const edit = async object => {
    await canvas.dblclick({ position: { x: width / 2 + object.x + object.w / 2, y: height / 2 + object.y + object.h / 2 } });
    await expect(editor).toHaveValue(object.text);
  };

  await edit(source);
  const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
  expect(cookie).toBeDefined();
  const peer = connectBoard(baseURL, boardId, `${cookie.name}=${cookie.value}`);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: source.id, patch: { textColor: 'rgb(154, 38, 71)' } };
    peer.send({ type: 'op', op, draftScope });
    expect(await peer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({ type: 'op' });
  } finally { peer.close(); }
  await expect.poll(() => canvas.evaluate(surface => {
    const { data } = surface.getContext('2d').getImageData(0, 0, surface.width, surface.height);
    let painted = 0;
    for (let index = 0; index < data.length; index += 4) if (data[index] === 154 && data[index + 1] === 38 && data[index + 2] === 71) painted++;
    return painted;
  })).toBeGreaterThan(0);
  await selectRange(editor, 4, 8);
  await editor.press(`${modifier}+Alt+c`);
  await expect(page.getByText('Style du texte copié.', { exact: true })).toBeVisible();
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);

  await edit(target);
  await selectRange(editor, 6, 11);
  await editor.press(`${modifier}+Alt+v`);
  await expect(editor).toHaveValue(target.text);
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => updates.length).toBe(1);
  const { basis, runs } = updates[0].label;
  expect(basis).toBe(target.text);
  expect(runs.filter(run => 'link' in run)).toEqual([
    expect.objectContaining({ start: 7, end: 10, link: targetLink, underline: true, color: '#9a2647' }),
  ]);
  expect(runs.filter(run => run.underline).map(({ start, end }) => [start, end])).toEqual([[6, 7], [7, 10], [10, 11]]);
  expect(runs.filter(run => run.end <= 6 || run.start >= 11)).toEqual([before[0], before[2]]);

  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => updates.at(-1)).toEqual(textFormats[1].format);
});

import { expect, test } from '@playwright/test';
import { grantByApi, makeBoard, register } from './support.mjs';

test('a translucent highlighter stays selected and preserves the strokes through undo and reload', async ({ page }) => {
  await register(page, 'Nima Joël');
  const boardId = await makeBoard(page, 'Annotations au surligneur');
  await page.getByRole('button', { name: 'Choisir un outil de dessin' }).click();
  const brushes = page.getByRole('dialog', { name: 'Dessin à main levée' });
  await brushes.getByRole('button', { name: 'Surligneur', exact: true }).click();
  await brushes.getByRole('button', { name: 'Utiliser le surligneur', exact: true }).click();
  const drawing = page.getByTestId('board-canvas');
  const bounds = await drawing.boundingBox();
  expect(bounds).toBeTruthy();

  for (const offset of [0, 30]) {
    await page.mouse.move(bounds.x + 150, bounds.y + 180 + offset);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 330, bounds.y + 191 + offset, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator('.board-lens')).toContainText('Surligneur');
  }

  const stored = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
  await expect.poll(async () => (await stored()).length).toBe(2);
  const strokes = await stored();
  for (const stroke of strokes) {
    expect(stroke).toMatchObject({ type: 'pen', opacity: 0.38, strokeWidth: 16 });
    expect(stroke.points.length).toBeGreaterThan(3);
  }
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await stored()).map(stroke => stroke.id)).toEqual([strokes[0].id]);
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(async () => (await stored()).length).toBe(2);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect((await stored()).map(stroke => stroke.opacity)).toEqual([0.38, 0.38]);
});

test('separate brush presets retain width and color while preserving highlight transparency', async ({ page }) => {
  await register(page, 'Diane Masson');
  const boardId = await makeBoard(page, 'Essais du crayon');
  const chooser = page.getByRole('button', { name: 'Choisir un outil de dessin' });
  const brushes = page.getByRole('dialog', { name: 'Dessin à main levée' });
  const thickness = brushes.getByRole('slider', { name: 'Épaisseur du tracé' });
  const draw = async (y) => {
    const area = await page.getByTestId('board-canvas').boundingBox();
    expect(area).toBeTruthy();
    await page.mouse.move(area.x + 150, area.y + y);
    await page.mouse.down();
    await page.mouse.move(area.x + 280, area.y + y + 12, { steps: 6 });
    await page.mouse.up();
  };

  await chooser.click();
  await expect(thickness).toHaveValue('2.5');
  await thickness.press('End');
  await thickness.press('ArrowLeft');
  await expect(thickness).toHaveValue('31.5');
  await brushes.getByRole('button', { name: 'Lilas', exact: true }).click();
  await brushes.getByRole('button', { name: 'Utiliser le crayon' }).click();
  await draw(185);

  await chooser.click();
  await brushes.getByRole('button', { name: 'Surligneur', exact: true }).click();
  await expect(thickness).toHaveValue('16');
  await thickness.press('Home');
  await thickness.press('ArrowRight');
  await expect(thickness).toHaveValue('1');
  await brushes.getByRole('button', { name: 'Rose', exact: true }).click();
  await brushes.getByRole('button', { name: 'Utiliser le surligneur' }).click();
  await draw(240);

  const stored = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
  await expect.poll(async () => (await stored()).map(({ strokeWidth, color, opacity }) => ({ strokeWidth, color, opacity }))).toEqual([
    { strokeWidth: 31.5, color: '#d8d2fc', opacity: 1 },
    { strokeWidth: 1, color: '#f5c8d3', opacity: 0.38 },
  ]);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await chooser.click();
  await expect(thickness).toHaveValue('31.5');
  await expect(brushes.getByRole('button', { name: 'Lilas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await brushes.getByRole('button', { name: 'Surligneur', exact: true }).click();
  await expect(thickness).toHaveValue('1');
  await brushes.getByRole('button', { name: 'Réinitialiser les réglages' }).click();
  await expect(thickness).toHaveValue('16');
  await expect(brushes.getByRole('button', { name: 'Couleur du tableau' })).toHaveAttribute('aria-pressed', 'true');
  expect((await stored()).map(({ strokeWidth }) => strokeWidth)).toEqual([31.5, 1]);
});

test('assisted drawing publishes native shapes and retains unrecognized strokes and undo', async ({ page, browser, baseURL }) => {
  await register(page, 'Capucine Vernet');
  const boardId = await makeBoard(page, 'Formes à main levée');
  const reader = await browser.newContext({ baseURL });
  try {
    const pageReader = await reader.newPage();
    const connectedTypes = [];
    pageReader.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(payload.toString());
        const commits = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
        for (const { op } of commits) if (op.kind === 'create') connectedTypes.push(op.object.type);
      });
    });
    const readerEmail = await register(pageReader, 'Farid Laurent');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    await pageReader.goto('/?board=' + boardId);
    await expect(pageReader.locator('#connection-status')).toContainText('En direct');
    await expect(pageReader.getByRole('button', { name: 'Choisir un outil de dessin' })).toHaveCount(0);

    const chooser = page.getByRole('button', { name: 'Choisir un outil de dessin' });
    const brushes = page.getByRole('dialog', { name: 'Dessin à main levée' });
    const assisted = brushes.getByRole('checkbox', { name: 'Convertir les tracés réguliers en formes' });
    await chooser.click();
    await brushes.getByRole('button', { name: 'Crayon', exact: true }).click();
    await expect(assisted).not.toBeChecked();
    await assisted.check();
    await brushes.getByRole('button', { name: 'Lilas', exact: true }).click();
    await brushes.getByRole('button', { name: 'Utiliser le crayon' }).click();
    const bounds = await page.getByTestId('board-canvas').boundingBox();
    expect(bounds).toBeTruthy();
    const draw = async (coordinates) => {
      const [[startX, startY], ...rest] = coordinates;
      await page.mouse.move(bounds.x + startX, bounds.y + startY);
      await page.mouse.down();
      for (const [x, y] of rest) await page.mouse.move(bounds.x + x, bounds.y + y, { steps: 5 });
      await page.mouse.up();
    };

    await draw([[145, 150], [232, 154], [366, 157]]);
    await draw([[161, 212], [432, 212], [432, 350], [161, 350], [161, 212]]);
    await draw([[149, 410], [203, 467], [242, 410], [307, 476], [355, 409]]);
    const read = async (client) => (await (await client.request.get('/api/boards/' + boardId)).json()).objects;
    await expect.poll(async () => (await read(pageReader)).map(({ type }) => type)).toEqual(['line', 'rect', 'pen']);
    const [line, box, freehand] = await read(page);
    expect(line).toMatchObject({ type: 'line', strokeWidth: 2.5, color: '#d8d2fc' });
    expect(line.points).toHaveLength(2);
    expect(box).toMatchObject({ type: 'rect', shape: 'rectangle', strokeWidth: 2.5, stroke: '#d8d2fc', fill: '#00000000' });
    expect(freehand.points.length).toBeGreaterThan(10);
    await expect.poll(() => connectedTypes).toEqual(['line', 'rect', 'pen']);

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await read(page)).map(object => object.id)).toEqual([line.id, box.id]);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(async () => (await read(page)).map(({ type }) => type)).toEqual(['line', 'rect', 'pen']);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await chooser.click();
    await expect(assisted).not.toBeChecked();
  } finally {
    await reader.close();
  }
});

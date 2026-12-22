import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

const names = ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept'];

/** Couleur affichée à un point de l’écran. */
async function pixel(page, [x, y]) {
  const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async bytes => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, [...shot]);
}

/** Sept post-it rangés sur trois colonnes, dans une grille qui tient à l’écran. */
async function gridBoard(page, { x, y, w, size, fills = {} }) {
  await registerByApi(page, 'Camille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const notes = names.map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: index * 200 - 700, y: 0, w: size, h: size,
    ...(fills[text] && { fill: fills[text] }) }));
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Grille de recette', objects: notes } })).json();
  const path = `/api/boards/${board.id}`;
  const read = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const { draftScope, revision, objects } = await read();
  const made = await page.request.post(path + '/grid-areas', { headers: { 'X-MonApp-Account': user.id }, data: {
    id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: randomUUID(), expected: null, next: { x, y, w, text: 'Idées', noteIds: notes.map(note => note.id) } }],
    notes: notes.map(({ id }) => { const note = objects.find(object => object.id === id);
      return { id, expected: { x: note.x, y: note.y, w: note.w, h: note.h, parentId: null } }; }),
  } });
  expect(made.status()).toBe(200);
  // Ordre des textes, et position de chacun : la grille est rangée si les post-it se suivent sans trou.
  const layout = async () => {
    const scene = new Map((await read()).objects.map(object => [object.id, object]));
    const grid = [...scene.values()].find(object => object.gridArea);
    return { height: grid.h, notes: grid.gridArea.noteIds.map(id => { const note = scene.get(id); return [note?.text, note?.x - grid.x, note?.y - grid.y]; }) };
  };
  const step = size + 24;
  const ordered = (...texts) => ({ height: 40 + Math.ceil(texts.length / 3) * step - 24,
    notes: texts.map((text, index) => [text, 20 + index % 3 * step, 20 + Math.floor(index / 3) * step]) });
  const expectOrder = (...texts) => expect.poll(layout).toEqual(ordered(...texts));
  const point = async text => {
    const [box, { objects: current }] = [await page.getByTestId('board-canvas').boundingBox(), await read()];
    const note = current.find(object => object.text === text);
    return [box.x + box.width / 2 + note.x + size / 2, box.y + box.height / 2 + note.y + size / 2];
  };
  const select = async (...texts) => {
    for (const [index, text] of texts.entries()) {
      if (index) await page.keyboard.down('Shift');
      await page.mouse.click(...await point(text));
      if (index) await page.keyboard.up('Shift');
    }
  };
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const redo = async () => { await redoReady(page); await page.keyboard.press('Control+y'); };
  return { id: board.id, expectOrder, point, select, undo, redo };
}

test.describe('sur un écran large', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const area = { x: -400, y: -250, w: 600, size: 160 };

  test('un post-it de grille se supprime et se coupe comme un autre, puis revient à sa place', async ({ page }) => {
    const { id, expectOrder, point, select, undo, redo } = await gridBoard(page, area);
    await openAtStartView(page, id);

    await select('Deux');
    await page.keyboard.press('Delete');
    await expectOrder('Un', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);
    await redo();
    await expectOrder('Un', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);

    // Plusieurs à la fois : une seule étape d’annulation.
    await select('Un', 'Quatre', 'Sept');
    await page.keyboard.press('Backspace');
    await expectOrder('Deux', 'Trois', 'Cinq', 'Six');
    await undo();
    await expectOrder(...names);

    await select('Trois');
    await page.keyboard.press('ControlOrMeta+x');
    await expectOrder('Un', 'Deux', 'Quatre', 'Cinq', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);

    await page.mouse.click(...await point('Sept'), { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Supprimer');
    await expectOrder(...names.slice(0, 6));
    await undo();
    await expectOrder(...names);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expectOrder(...names);
    await expect(page.getByText(/Retirez les post-it/)).toHaveCount(0);
  });

  test('des suppressions successives s’annulent une à une, chacune à son rang', async ({ page }) => {
    const { id, expectOrder, select, undo } = await gridBoard(page, area);
    await openAtStartView(page, id);
    await select('Un');
    await page.keyboard.press('Delete');
    await expectOrder(...names.slice(1));
    await select('Deux');
    await page.keyboard.press('Delete');
    await expectOrder(...names.slice(2));
    await select('Cinq');
    await page.keyboard.press('Delete');
    await expectOrder('Trois', 'Quatre', 'Six', 'Sept');
    await undo();
    await expectOrder(...names.slice(2));
    await undo();
    await expectOrder(...names.slice(1));
    await undo();
    await expectOrder(...names);
  });

  test('sans attendre le serveur, la grille se resserre puis rend sa place au post-it qui revient', async ({ page }) => {
    const { id, expectOrder, point, select, undo } = await gridBoard(page, { ...area, fills: { Deux: '#ff0000', Trois: '#0000ff', Quatre: '#00ff00' } });
    const held = [];
    let holding = false;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      server.onMessage(wire => { if (holding) held.push(() => socket.send(wire)); else socket.send(wire); });
    });
    const release = () => { holding = false; for (const send of held.splice(0)) send(); };
    await openAtStartView(page, id);
    const [second, third] = await Promise.all(['Deux', 'Trois'].map(async text => { const [left, top] = await point(text); return [left - 70, top - 70]; }));
    const main = color => ['rouge', 'vert', 'bleu'][color.indexOf(Math.max(...color))];
    const seen = async () => [main(await pixel(page, second)), main(await pixel(page, third))];

    await select('Deux');
    holding = true;
    await page.keyboard.press('Delete');
    await expect.poll(seen).toEqual(['bleu', 'vert']);
    release();
    await expectOrder('Un', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept');
    await expect.poll(seen).toEqual(['bleu', 'vert']);

    holding = true;
    await undo();
    await expect.poll(seen).toEqual(['rouge', 'bleu']);
    release();
    await expectOrder(...names);
    await expect.poll(seen).toEqual(['rouge', 'bleu']);
  });

  test('un serveur ancien garde sa consigne et ses post-it', async ({ page }) => {
    const { id, expectOrder, select } = await gridBoard(page, area);
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      server.onMessage(wire => {
        const message = JSON.parse(String(wire));
        socket.send(message.type === 'snapshot' ? JSON.stringify({ ...message, gridNoteEdits: undefined }) : wire);
      });
    });
    await openAtStartView(page, id);
    await select('Deux');
    await page.keyboard.press('Delete');
    await expect(page.getByText('Retirez les post-it de la zone avant de supprimer la sélection.')).toBeVisible();
    await expectOrder(...names);
  });
});

test.describe('sur un écran étroit', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('un post-it de grille se supprime depuis son menu et revient', async ({ page }) => {
    const { id, expectOrder, point, undo } = await gridBoard(page, { x: -180, y: -250, w: 362, size: 90 });
    await openAtStartView(page, id);
    await page.mouse.click(...await point('Cinq'), { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Supprimer');
    await expectOrder('Un', 'Deux', 'Trois', 'Quatre', 'Six', 'Sept');
    await undo();
    await expectOrder(...names);
  });
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('changes selected sticky text sizes together and restores their mixed automatic and fixed sizes on undo', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Taille de texte');
  const first = { id: randomUUID(), type: 'sticky', text: 'Première idée', x: -250, y: -79, w: 138, h: 96,
    color: '#bde9e1', fontWeight: 'bold', stickySketch: [[[200, 300], [750, 300]]] };
  const second = { ...first, id: randomUUID(), text: 'Deuxième idée', x: -28, color: '#cbdcfa', fill: '#f5c8d3', fontSize: 22,
    fontWeight: 'normal', fontStyle: 'italic' };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Taille du texte de plusieurs post-it', objects: [first, second] },
  });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  const path = '/api/boards/' + id;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);

  async function scene() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }

  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type.startsWith('op')) writes.push(message);
    });
  });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);

  const before = await scene();
  const canvas = page.getByTestId('board-canvas');
  async function pick(object, add = false) {
    const box = await canvas.boundingBox();
    const position = {
      x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
    };
    await canvas.click({ position, modifiers: add ? ['Shift'] : [] });
  }

  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const size = toolbar.getByRole('spinbutton', { name: 'Taille du texte des post-it sélectionnés', exact: true });
  const auto = button(toolbar, 'Ajuster automatiquement la taille du texte');
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const sizes = (fontSize, delta) => ({ revision: before.revision + delta, objects: before.objects.map(source => {
    const object = { ...source };
    if (fontSize === null) delete object.fontSize;
    else object.fontSize = fontSize;
    return object;
  }) });

  await pick(first);
  const singleSize = page.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await expect(singleSize).toHaveValue('');
  await expect(singleSize).toHaveAttribute('placeholder', /^\d+$/u);
  await expect(button(page, 'Ajuster automatiquement la taille du texte')).toHaveAttribute('aria-pressed', 'true');
  await pick(second, true);
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', 'Mixte');
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await expect(undo).toBeDisabled();

  await size.fill('42');
  await size.press('Enter');
  await expect.poll(scene).toEqual(sizes(42, 2));
  await expect(size).toHaveValue('42');
  await expect(auto).toHaveAttribute('aria-pressed', 'false');

  await auto.click();
  await expect.poll(scene).toEqual(sizes(null, 4));
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', 'Auto');
  await expect(auto).toHaveAttribute('aria-pressed', 'true');

  await undo.click();
  await expect.poll(scene).toEqual(sizes(42, 6));
  await expect(size).toHaveValue('42');
  await undo.click();
  await expect.poll(scene).toEqual({ revision: before.revision + 8, objects: before.objects });
  await expect(size).toHaveValue('');
  await expect(size).toHaveAttribute('placeholder', 'Mixte');

  const expected = [[42, 42], [null, null], [42, 42], [null, 22]];
  expect(writes).toHaveLength(expected.length);
  for (const [index, packet] of writes.entries()) {
    expect(packet.type).toBe('op-batch');
    expect(packet.operations).toHaveLength(2);
    for (const [noteIndex, object] of [first, second].entries()) {
      expect(packet.operations.find(operation => operation.objectId === object.id)?.patch)
        .toEqual({ fontSize: expected[index][noteIndex] });
    }
  }
});

test('reducing the text on a densely filled note never increases its automatic size', async ({ page }) => {
  await registerByApi(page, 'Anne Petite taille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Une note avec plusieurs lignes de texte. '.repeat(3), x: 0, y: 0, w: 60, h: 60 };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Petite note', objects: [note] },
  });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.goto('/?board=' + board.id + '#object=' + note.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const size = page.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await expect(size).toHaveAttribute('placeholder', /^[4-7]$/u);
  await expect(button(page, 'Réduire la taille du texte')).toBeDisabled();
  await button(page, 'Augmenter la taille du texte').click();
  await expect(size).toHaveValue('8');
});

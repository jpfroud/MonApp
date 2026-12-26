import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function open(page, note) {
  await registerByApi(page, 'Camille');
  const source = { id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, tags: ['Priorité'], ...note };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Croquis', objects: [source] } })).json();
  const path = `/api/boards/${board.id}`;
  await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  let view;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const frame = JSON.parse(String(payload));
    if (frame.type === 'view') view = frame.view;
  }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const center = [box.x + box.width / 2, box.y + box.height / 2];
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  return {
    source, canvas, center, menu, view: () => view,
    tools: page.getByRole('group', { name: 'Outils du croquis sur le post-it', exact: true }),
    note: async () => { const { text = '', stickySketch, tags } = (await (await page.request.get(path)).json()).objects[0]; return { text, drawn: Boolean(stickySketch?.length), tags }; },
    async choose(name) {
      await page.mouse.click(...center, { button: 'right' });
      await (await contextCommand(menu, name)).click();
    },
  };
}

test('un croquis remplace le texte après un seul avertissement, la vue revient et une annulation rend le texte', async ({ page }) => {
  const board = await open(page, { text: 'Idée' });
  const { center, tools, note } = board;
  const tags = ['Priorité'];
  const warning = page.getByRole('dialog', { name: 'Remplacer le texte par un croquis ?' });
  await board.choose('Passer au croquis');
  await expect(button(warning, 'Annuler')).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('avertissement.png') });
  await page.keyboard.press('Escape');
  await expect(warning).toHaveCount(0);
  await expect(tools).toHaveCount(0);

  await board.choose('Passer au croquis');
  await button(warning, 'Passer au croquis').click();
  await expect(tools).toBeVisible();
  await expect.poll(() => board.view().zoom).toBeGreaterThan(1);
  // Rien de dessiné : le texte reste.
  await button(tools, 'Terminer le croquis').click();
  await expect(tools).toHaveCount(0);
  await expect.poll(board.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  expect(await note()).toEqual({ text: 'Idée', drawn: false, tags });

  await board.choose('Passer au croquis');
  await expect(tools).toBeVisible();
  await expect(warning).toHaveCount(0);
  await expect.poll(() => board.view().zoom).toBeGreaterThan(1);
  await page.mouse.move(center[0] - 60, center[1] - 40);
  await page.mouse.down();
  await page.mouse.move(center[0] + 60, center[1] + 40, { steps: 8 });
  await page.mouse.up();
  await page.screenshot({ path: test.info().outputPath('croquis.png') });
  await button(tools, 'Terminer le croquis').click();
  await expect.poll(note).toEqual({ text: '', drawn: true, tags });
  await expect.poll(board.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  await board.canvas.press('Control+z');
  await expect.poll(note).toEqual({ text: 'Idée', drawn: false, tags });
  await board.canvas.press('Control+Shift+z');
  await expect.poll(note).toEqual({ text: '', drawn: true, tags });
});

test('« Revenir au texte » efface le croquis et ouvre la saisie ; deux clics sur un croquis le rouvrent', async ({ page }) => {
  const board = await open(page, { text: '', stickySketch: [[[200, 200], [800, 800]]] });
  const { center, tools, note } = board;
  await page.mouse.dblclick(...center);
  await expect(tools).toBeVisible();
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(tools).toHaveCount(0);

  await page.mouse.click(...center, { button: 'right' });
  await expect(await contextCommand(board.menu, 'Modifier le croquis')).toBeVisible();
  await (await contextCommand(board.menu, 'Revenir au texte')).click();
  await button(page.getByRole('dialog', { name: 'Effacer le croquis ?' }), 'Revenir au texte').click();
  await expect.poll(async () => (await note()).drawn).toBe(false);
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.type('Décision');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await note()).text).toBe('Décision');
  await board.canvas.press('Control+z');
  await expect.poll(async () => (await note()).text).toBe('');
  await board.canvas.press('Control+z');
  await expect.poll(async () => (await note()).drawn).toBe(true);
});

test('taper sur un post-it choisi qui porte un croquis n’écrit rien, ne lance aucun outil et propose « Revenir au texte »', async ({ page }) => {
  const board = await open(page, { text: '', stickySketch: [[[200, 200], [800, 800]]] });
  const { center, tools, note, canvas } = board;
  const toast = page.locator('.toast');
  const text = page.getByTestId('canvas-text-editor');
  const kept = { text: '', drawn: true, tags: ['Priorité'] };
  await page.mouse.click(...center);
  await expect(page.getByTestId('canvas-typing-field')).toBeFocused();
  // « n », « h » et « x » sont aussi des raccourcis.
  await page.keyboard.type('non hexa');
  await expect(toast).toContainText('Ce post-it porte un croquis : rien n’a été écrit.');
  await expect(text).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sélection/u }).first()).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('frappe-croquis.png') });
  expect(await note()).toEqual(kept);

  // Entrée rouvre le croquis, comme deux clics.
  await canvas.press('Enter');
  await expect(tools).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tools).toHaveCount(0);

  await page.mouse.click(center[0] - 300, center[1]);
  await page.mouse.click(...center);
  await page.keyboard.type('a');
  await toast.getByRole('button', { name: 'Revenir au texte', exact: true }).click();
  await button(page.getByRole('dialog', { name: 'Effacer le croquis ?' }), 'Revenir au texte').click();
  await expect(text).toBeFocused();
  await page.keyboard.type('Décision');
  await page.keyboard.press('Control+Enter');
  await expect.poll(note).toEqual({ text: 'Décision', drawn: false, tags: ['Priorité'] });
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

const guides = view => view.getByRole('checkbox', { name: 'Aligner sur les autres objets', exact: true });

async function appearance(page) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Affichage');
  await page.getByRole('button', { name: 'Apparence du tableau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
  await expect(guides(dialog)).toBeVisible();
  return dialog;
}

test('smart alignment shows a guide and snaps a whole group with one undo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const stroke = prototype.stroke;
    prototype.stroke = function (...args) {
      Reflect.apply(stroke, this, args);
      if (this.canvas.dataset.testid === 'board-canvas' && ['#8156c3', 'rgb(129, 86, 195)'].includes(this.strokeStyle)) {
        this.canvas.dataset.drewAlignmentGuide = 'true';
      }
    };
  });
  await registerByApi(page, 'Lou Dessin');
  const groupId = randomUUID();
  const first = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -154, y: -92, w: 70, h: 46, groupId };
  const second = { ...first, id: randomUUID(), x: -54, y: -32, w: 52, h: 52 };
  const target = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 160, y: 80, w: 72, h: 56 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Repères d’alignement', objects: [first, second, target] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const start = await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);

  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  };
  const before = await snapshot();
  const withMove = (dx, increments) => ({
    revision: before.revision + increments,
    objects: before.objects.map(object => object.groupId === groupId ? { ...object, x: object.x + dx } : object),
  });
  const ready = async () => {
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.locator('.zoom-percent')).toHaveText('100%');
  };
  await page.goto(`/?board=${board.id}`);
  await ready();
  const initial = await appearance(page);
  await expect(guides(initial)).not.toBeChecked();
  await expect(initial.getByRole('checkbox', { name: 'Aligner les gestes sur la grille', exact: true })).not.toBeChecked();
  await guides(initial).check();
  await initial.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.getByRole('button', { name: 'Sélection (V)', exact: true }).click();

  const canvas = page.getByTestId('board-canvas');
  const rawDx = target.x - (second.x + second.w) - 3;
  async function dragGroup(duringDrag) {
    const center = await canvas.evaluate(element => {
      const box = element.getBoundingClientRect();
      return { x: box.left + element.clientWidth / 2, y: box.top + element.clientHeight / 2 };
    });
    const x = center.x + first.x + first.w / 2;
    const y = center.y + first.y + first.h / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + rawDx, y, { steps: 6 });
      await duringDrag?.();
    } finally {
      await page.mouse.up();
    }
  }

  await dragGroup(async () => {
    await expect(canvas).toHaveAttribute('data-drew-alignment-guide', 'true');
    expect(await snapshot()).toEqual(before);
  });
  await expect.poll(snapshot).toEqual(withMove(rawDx + 3, 2));
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(snapshot).toEqual(withMove(0, 4));

  // Change the modifier at rest after the final pointermove.
  try {
    await dragGroup(() => page.keyboard.down('Control'));
  } finally { await page.keyboard.up('Control'); }
  await expect.poll(snapshot).toEqual(withMove(rawDx, 6));
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(snapshot).toEqual(withMove(0, 8));

  await page.keyboard.down('Meta');
  try {
    await dragGroup(() => page.keyboard.up('Meta'));
  } finally { await page.keyboard.up('Meta'); }
  await expect.poll(snapshot).toEqual(withMove(rawDx + 3, 10));
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(snapshot).toEqual(withMove(0, 12));

  await page.reload();
  await ready();
  const restored = await appearance(page);
  await expect(guides(restored)).toBeChecked();
  await guides(restored).uncheck();
  await restored.getByRole('button', { name: 'Fermer', exact: true }).click();
  await dragGroup();
  await expect.poll(snapshot).toEqual(withMove(rawDx, 14));
  await expect(canvas).not.toHaveAttribute('data-drew-alignment-guide', 'true');
});

import { expect, test } from '@playwright/test';
import { areaBoard, item } from './area-board-support.mjs';
import { redoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const table = item('table', `monapp-table/1\n${JSON.stringify(Array.from({ length: 3 }, () => ['', '', '']))}`, -500, -250, 600, 360);

/** Un geste, puis Ctrl+Z sans rien attendre : le tableau revient comme avant et n’en bouge plus, que la réponse du serveur soit arrivée ou non. */
const gestures = {
  'un post-it lâché en haut d’une cellule': { chosen: [], drag: [[340, -210], [-430, -210]] },
  'un post-it lâché au bas d’une cellule, qui grandit': { chosen: [], drag: [[340, -210], [-430, -150]] },
  'deux post-it lâchés sur le tableau': { chosen: [[340, -60], [440, -60]], drag: [[340, -60], [-240, -60]] },
  'le tableau déplacé': { chosen: [[-200, 60]], drag: [[-200, 60], [-160, 120]] },
  'une colonne élargie': { chosen: [[-200, 60]], drag: [[-100, 60], [-60, 60]] },
  'trois pas au clavier': { chosen: [[340, -210]], keys: ['Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft'], undone: 3 },
  'deux post-it supprimés': { chosen: [[340, -60], [440, -60]], keys: ['Delete'] },
  'un post-it dupliqué': { chosen: [[340, -210]], keys: ['ControlOrMeta+d'] },
  'un post-it mis au premier plan': { chosen: [[340, -210]], keys: ['ControlOrMeta+]'] },
  'deux post-it groupés': { chosen: [[340, -60], [440, -60]], keys: ['ControlOrMeta+g'] },
};

for (const [name, { chosen, drag, keys = [], undone = 1 }] of Object.entries(gestures)) test(`annuler aussitôt : ${name}`, async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Un', 300, -250, 80, 80), item('sticky', 'Deux', 300, -100, 80, 80),
    item('sticky', 'Trois', 400, -100, 80, 80), table] }, { x: 0, y: 0, zoom: 1 });
  const at = ([x, y]) => board.point({ x, y });
  const state = async () => (await board.archive()).objects
    .map(({ type, text, x, y, w, h, layer = 0, groupId = null }) => JSON.stringify([type, text, x, y, w, h, layer, groupId])).sort();
  const start = await state();
  await page.keyboard.press('Escape');
  for (const [index, point] of chosen.entries()) {
    if (index) await page.keyboard.down('Shift');
    await page.mouse.click(...await at(point));
    if (index) await page.keyboard.up('Shift');
  }
  if (chosen.length) await page.waitForTimeout(400);
  if (drag) {
    await page.mouse.move(...await at(drag[0]));
    await page.mouse.down();
    await page.mouse.move(...await at(drag[1]), { steps: 10 });
    await page.mouse.up();
  }
  for (const key of keys) await page.keyboard.press(key);
  for (let step = 0; step < undone; step += 1) await page.keyboard.press('ControlOrMeta+z');
  await expect(async () => {
    expect(await state()).toEqual(start);
    await page.waitForTimeout(1500);
    expect(await state()).toEqual(start);
  }).toPass({ timeout: 15000 });
  // Le geste a bien eu lieu : il y a de quoi le rétablir.
  await redoReady(page);
});

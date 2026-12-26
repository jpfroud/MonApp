import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

const shape = (text, x, y, more) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y, w: 120, h: 80, text, ...more });
const middle = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
function link(from, to) {
  const start = middle(from), end = middle(to);
  return { id: randomUUID(), type: 'connector', x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y),
    points: [start, end].map(({ x, y }) => ({ x: x - Math.min(start.x, end.x), y: y - Math.min(start.y, end.y) })),
    fromId: from.id, toId: to.id, lineAnchors: 'outline', lineRoute: 'elbow', lineEndArrow: 'arrow', stroke: '#d00000', strokeWidth: 4 };
}

test('une liaison en coude contourne la forme posée sur son chemin, puis reprend son tracé quand elle s’en va', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Coude');
  const [a, b, wall] = [shape('Début', -320, -40), shape('Fin', 200, -40), shape('Mur', -60, 180)];
  const others = [shape('Haut', 420, -300), shape('Bas', 420, 160), shape('Entre', 400, -80, { w: 160 })];
  const response = await page.request.post('/api/boards/import', { data: { name: 'Coudes', objects: [a, b, wall, ...others, link(a, b), link(others[0], others[1])] } });
  expect(response.status(), await response.text()).toBe(201);
  await openAtStartView(page, (await response.json()).board.id);
  const surface = page.getByTestId('board-canvas');
  const area = await surface.boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  /** Hauteurs où la liaison rouge coupe la verticale `x`. */
  const heights = x => surface.evaluate((canvas, column) => {
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    const { data } = canvas.getContext('2d').getImageData(Math.round((canvas.width / ratio / 2 + column) * ratio), 0, 1, canvas.height);
    const found = [];
    for (let y = 0; y < canvas.height; y += 1) if (data[y * 4] > 180 && data[y * 4 + 1] < 60 && data[y * 4 + 2] < 60) found.push(Math.round(y / ratio - canvas.height / ratio / 2));
    return found.filter((y, index) => !index || y - found[index - 1] > 1);
  }, x);
  await expect.poll(async () => (await heights(-90)).map(y => Math.abs(y) < 5)).toEqual([true]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-1.png' });

  const drag = async (from, to) => {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at(...to), { steps: 6 });
    await page.mouse.up();
  };
  await drag([-40, 200], [-40, 0]);
  await expect.poll(async () => (await heights(-90)).map(y => Math.abs(y) > 30)).toEqual([true]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-2.png' });
  await drag([-40, 0], [-40, 220]);
  await expect.poll(async () => (await heights(-90)).map(y => Math.abs(y) < 5)).toEqual([true]);
});

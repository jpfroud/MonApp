import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

const note = (x, y, text, extra = {}) => ({ id: randomUUID(), type: 'sticky', x, y, w: 200, h: 200, color: '#fff1a5', text, ...extra });

async function openBoard(page, objects, zoom) {
  await registerByApi(page, 'Lou Lointain');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Vu de loin', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom } })).status()).toBe(200);
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)?.zoom).toBeCloseTo(zoom, 4);
  return { id: board.id, canvas: page.getByTestId('board-canvas'), view: () => views.at(-1) };
}

/** Ce qui se détache du fond de chaque boîte : nombre de points, et part de la largeur couverte par la ligne la plus longue. */
function ink(canvas, view, boxes) {
  return canvas.evaluate((element, { view, boxes }) => {
    const ratio = element.width / element.clientWidth;
    const context = element.getContext('2d');
    return boxes.map(({ x, y, w, h }) => {
      const left = Math.ceil((element.clientWidth / 2 + (x - view.x) * view.zoom) * ratio);
      const top = Math.ceil((element.clientHeight / 2 + (y - view.y) * view.zoom) * ratio);
      const width = Math.max(1, Math.floor(w * view.zoom * ratio) - 1), height = Math.max(1, Math.floor(h * view.zoom * ratio) - 1);
      const { data } = context.getImageData(left, top, width, height);
      const light = index => data[index] * 0.3 + data[index + 1] * 0.59 + data[index + 2] * 0.11;
      const tones = Array.from({ length: width * height }, (_, index) => light(index * 4));
      const body = [...tones].sort((a, b) => a - b)[Math.floor(tones.length / 2)];
      const marked = tones.map(tone => Math.abs(tone - body) > 18);
      const spans = Array.from({ length: height }, (_, row) => {
        const line = marked.slice(row * width, (row + 1) * width);
        return line.includes(true) ? (line.lastIndexOf(true) - line.indexOf(true) + 1) / width : 0;
      });
      const covered = Array.from({ length: height }, (_, row) => tones.slice(row * width, (row + 1) * width).filter(tone => Math.abs(tone - body) > 10).length / width);
      return { points: marked.filter(Boolean).length, covered: Math.max(...covered), span: Math.max(...spans) };
    });
  }, { view, boxes });
}

/** Intérieur d’un objet, sans son bord. */
const inside = ({ x, y, w, h }, margin = 12) => ({ x: x + margin, y: y + margin, w: w - margin * 2, h: h - margin * 2 });

const zooms = [0.29, 0.17, 0.12, 0.08, 0.06];

for (const zoom of zooms) {
  test(`every kind of text keeps a mark at ${Math.round(zoom * 100)} %`, async ({ page }) => {
    const short = note(-700, -400, 'Oui', { fontSize: 24 });
    const long = note(-450, -400, 'Relancer le client avant vendredi', { fontSize: 24 });
    const root = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', fill: '#ffffff', x: -700, y: 250, w: 220, h: 80, fontSize: 24, text: 'Idée centrale', mindMapParentId: null };
    const kinds = {
      long, short, root,
      round: note(-200, -400, 'Budget à revoir', { fontSize: 24, shape: 'ellipse' }),
      shape: { id: randomUUID(), type: 'rect', x: 50, y: -400, w: 300, h: 120, fontSize: 24, fill: '#dbe7ff', text: 'Forme avec du texte' },
      ellipse: { id: randomUUID(), type: 'ellipse', x: 400, y: -400, w: 300, h: 160, fontSize: 24, fill: '#e4f7e4', text: 'Une ellipse' },
      text: { id: randomUUID(), type: 'text', x: -700, y: -100, w: 500, h: 100, fontSize: 24, text: 'Texte libre posé sur le tableau' },
      card: { id: randomUUID(), type: 'card', x: 50, y: -200, w: 300, h: 120, fontSize: 24, text: 'Une carte' },
      frame: { id: randomUUID(), type: 'frame', x: 50, y: 0, w: 600, h: 200, fontSize: 24, fill: '#ffffff', text: 'Zone des idées' },
      child: { ...root, id: randomUUID(), x: -400, text: 'Une branche', mindMapParentId: root.id },
      code: { id: randomUUID(), type: 'code', x: 50, y: 300, w: 300, h: 200, text: 'const reponse = 42;\nreturn reponse;' },
      table: { id: randomUUID(), type: 'table', x: 400, y: 300, w: 420, h: 150, fontSize: 24, strokeWidth: 0, text: `monapp-table/1\n${JSON.stringify([['Rôle', 'Échéance'], ['Notes', 'mardi']])}` },
      link: { id: randomUUID(), type: 'table', x: 400, y: 480, w: 420, h: 90, fontSize: 24, strokeWidth: 0, text: `monapp-table/1\n${JSON.stringify([['Voir https://example.test/plan']])}` },
    };
    const { canvas, view } = await openBoard(page, Object.values(kinds), zoom);
    const { frame } = kinds;
    const boxes = Object.entries(kinds).map(([name, object]) => name === 'frame' ? { x: frame.x, y: frame.y - 62, w: 240, h: 62 }
      : name === 'code' ? { x: object.x + 40, y: object.y + 40, w: 220, h: 60 } : inside(object));
    let marks;
    await expect.poll(async () => {
      marks = Object.fromEntries((await ink(canvas, view(), boxes)).map((mark, index) => [Object.keys(kinds)[index], mark]));
      // Sur le tableau, un point de la grille ne compte pas pour une ligne.
      return Object.entries(marks).filter(([name, { points, covered }]) => name === 'frame' || name === 'text' ? covered < 0.2 : points === 0).map(([name]) => name);
    }).toEqual([]);
    // Un trait garde la largeur de sa ligne.
    expect(marks.long.span).toBeGreaterThan(marks.short.span * 1.5);
    expect(marks.short.span).toBeLessThan(0.65);
  });
}

test('a large overview keeps the text of its notes and follows their changes', async ({ page, baseURL }) => {
  const filler = Array.from({ length: 320 }, (_, index) => note(-4000 + index % 20 * 220, 900 + Math.floor(index / 20) * 220, `Note ${index}`));
  const written = note(-100, -300, 'Relancer le client avant vendredi', { fontSize: 24 });
  const empty = note(200, -300, '');
  const { canvas, view, id } = await openBoard(page, [...filler, written, empty], 0.17);
  const points = async () => (await ink(canvas, view(), [inside(written), inside(empty)])).map(mark => mark.points > 0);
  await expect.poll(points).toEqual([true, false]);

  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  const writer = connectBoard(baseURL, id, `${session.name}=${session.value}`);
  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    for (const [object, text] of [[written, ''], [empty, 'Une nouvelle idée']]) {
      const op = { kind: 'update', id: randomUUID(), objectId: object.id, patch: { text } };
      writer.send({ type: 'op', draftScope, op });
      const receipt = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(receipt.type).toBe('op');
    }
    await expect.poll(points).toEqual([false, true]);
  } finally { await writer.close(); }
});

test('a large overview keeps thick borders across its tiles and stops painting once sharp', async ({ page }) => {
  await page.addInitScript(() => {
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    window.paints = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.dataset.testid === 'board-canvas') window.paints++;
      return Reflect.apply(clear, this, args);
    };
  });
  const filler = Array.from({ length: 320 }, (_, index) => note(-4000 + index % 20 * 220, 1100 + Math.floor(index / 20) * 220, `Note ${index}`));
  // Une tuile couvre 1 024 unités : le bord gauche se peint pour moitié dans la précédente.
  const bordered = { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 200, h: 200, fill: '#ffffff', stroke: '#d52c5a', strokeWidth: 32, text: '' };
  const { canvas, view } = await openBoard(page, [...filler, bordered], 0.3);
  const red = () => canvas.evaluate((element, { x, y, zoom }) => {
    const ratio = element.width / element.clientWidth;
    const at = (left, top) => element.getContext('2d').getImageData(Math.floor((element.clientWidth / 2 + (left - x) * zoom) * ratio),
      Math.floor((element.clientHeight / 2 + (top - y) * zoom) * ratio), 1, 1).data;
    return [at(-8, 100), at(100, -8)].every(([r, g]) => r > g + 90);
  }, view());
  await expect.poll(red).toBe(true);

  await canvas.hover();
  for (let notch = 0; notch < 4; notch++) await page.mouse.wheel(0, 100);
  await expect.poll(() => view().zoom).toBeLessThan(0.16);
  const quiet = () => page.evaluate(async () => {
    const before = window.paints;
    for (let frame = 0; frame < 20; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
    return window.paints - before;
  });
  await expect.poll(quiet).toBe(0);
  await expect.poll(red).toBe(true);
});

test('a wheel notch keeps 83 % of the zoom, a pinch keeps its own pace and the floor shows a whole board', async ({ page }) => {
  const { canvas, view } = await openBoard(page, [note(-100, -100, 'Repère')], 0.55);
  const turn = (deltaY, options = {}) => canvas.evaluate((element, event) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    element.dispatchEvent(new WheelEvent('wheel', { clientX: left + width * 0.6, clientY: top + height * 0.4, bubbles: true, cancelable: true, ...event }));
  }, { deltaY, ...options });
  let zoom = view().zoom;
  const step = async (factor, ...wheel) => {
    await turn(...wheel);
    await expect.poll(() => view().zoom / zoom).toBeCloseTo(factor, 2);
    zoom = view().zoom;
  };
  await step(0.83, 100);
  await step(1 / 0.83, -100);
  await step(0.83, 3, { deltaMode: 1 });
  await step(0.83, 100, { ctrlKey: true });

  for (let notch = 0; notch < 24; notch++) await turn(100);
  await expect.poll(() => view().zoom).toBeCloseTo(0.05, 4);

  zoom = view().zoom;
  await step(Math.exp(0.09), -10, { ctrlKey: true });
  await step(Math.exp(0.54), -60, { ctrlKey: true });
});

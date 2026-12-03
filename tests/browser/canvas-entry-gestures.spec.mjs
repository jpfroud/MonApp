import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, makeBoard, register, registerByApi } from './support.mjs';

async function boardObjects(page, boardId) {
  const snapshot = await page.request.get(`/api/boards/${boardId}`);
  expect(snapshot.ok()).toBe(true);
  return (await snapshot.json()).objects;
}

test('the first board supports zoom, direct note creation and drag without changing tools', async ({ page }) => {
  await register(page, 'Camille Première visite');
  const boardId = await makeBoard(page, 'Premiers gestes');
  const canvas = page.getByTestId('board-canvas');
  const zoom = page.getByRole('button', { name: /Réinitialiser le zoom/ });
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  const point = { x: Math.round(bounds.x + bounds.width * .49), y: Math.round(bounds.y + bounds.height * .38) };

  await expect(zoom).toHaveText('100%');
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => Number.parseInt(await zoom.innerText(), 10)).toBeGreaterThan(100);
  await page.mouse.wheel(0, 100);
  await expect(zoom).toHaveText('100%');

  await page.mouse.dblclick(point.x, point.y);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Première note');
  await page.mouse.click(point.x - 50, point.y - 30);
  await expect.poll(() => boardObjects(page, boardId)).toMatchObject([{ type: 'sticky', text: 'Première note' }]);
  const notes = await boardObjects(page, boardId);
  expect(notes).toHaveLength(1);
  const [note] = notes;

  const handle = { x: point.x + 45, y: point.y + 35 };
  const drag = { x: 180, y: 120 };
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + drag.x, handle.y + drag.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => {
    const moved = (await boardObjects(page, boardId)).find(object => object.id === note.id);
    return Math.hypot(moved.x - note.x - drag.x, moved.y - note.y - drag.y);
  }).toBeLessThan(1);
});

test('a second wheel gesture at a new pointer anchors the displayed view during animation', async ({ page }) => {
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, 'Zoom en mouvement');
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => views.at(-1)?.zoom).toBe(1);

  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  const first = { x: Math.round(bounds.width * .3), y: Math.round(bounds.height * .38) };
  const second = { x: Math.round(bounds.width * .7), y: Math.round(bounds.height * .59) };
  const initial = views.at(-1);
  const worldAtSecond = view => ({
    x: view.x + (second.x - bounds.width / 2) / view.zoom,
    y: view.y + (second.y - bounds.height / 2) / view.zoom,
  });
  const anchor = worldAtSecond(initial);

  // Queue both inputs before the first paint to deterministically exercise retargeting.
  await canvas.evaluate((element, points) => {
    const rect = element.getBoundingClientRect();
    for (const point of points) {
      element.dispatchEvent(new WheelEvent('wheel', {
        deltaY: -100, clientX: rect.left + point.x, clientY: rect.top + point.y, bubbles: true, cancelable: true,
      }));
    }
  }, [first, second]);

  await expect.poll(() => views.at(-1)?.zoom).toBeCloseTo(Math.exp(.5), 3);
  const destination = worldAtSecond(views.at(-1));
  expect(Math.abs(destination.x - anchor.x)).toBeLessThan(1);
  expect(Math.abs(destination.y - anchor.y)).toBeLessThan(1);
});

test('wheel input before the initial content arrives keeps its view when objects paint', async ({ page }) => {
  await registerByApi(page, 'Lou Ouverture');
  const response = await page.request.post('/api/boards/import', {
    data: {
      name: 'Tableau en chargement',
      objects: [
        { id: randomUUID(), type: 'rect', text: '', fill: '#d52c5a', x: -40, y: -40, w: 80, h: 80 },
        { id: randomUUID(), type: 'rect', text: '', fill: '#6793cc', x: 3000, y: 2000, w: 80, h: 80 },
      ],
    },
  });
  expect(response.status()).toBe(201);
  const { board } = await response.json();

  let releaseSnapshot;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board.id}/live`, route => {
    const server = route.connectToServer();
    server.onMessage(message => {
      if (!releaseSnapshot && JSON.parse(String(message)).type === 'snapshot') {
        releaseSnapshot = () => route.send(message);
      } else {
        route.send(message);
      }
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.getByText('Chargement des objets du tableau…')).toBeVisible();
  await expect.poll(() => typeof releaseSnapshot).toBe('function');

  const canvas = page.getByTestId('board-canvas');
  const zoom = page.getByRole('button', { name: /Réinitialiser le zoom/ });
  await canvas.hover();
  await page.mouse.wheel(0, -100);
  await expect(zoom).toHaveText('128%');

  releaseSnapshot();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => canvas.evaluate(element => {
    const context = element.getContext('2d');
    return Array.from(context.getImageData(element.width >> 1, element.height >> 1, 1, 1).data);
  })).toEqual([213, 44, 90, 255]);
  await expect(zoom).toHaveText('128%');
});

test('switching to reduced motion during a wheel animation keeps the zoom label accurate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await registerByApi(page, 'Lou Animations');
  const boardId = await createBoardByApi(page, 'Animations réduites');
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');

  const canvas = page.getByTestId('board-canvas');
  const zoom = page.getByRole('button', { name: /Réinitialiser le zoom/ });
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 500));
  const wheel = (target, { x, y }) => {
    const bounds = target.getBoundingClientRect();
    target.dispatchEvent(new WheelEvent('wheel', {
      deltaX: x, deltaY: y, clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2,
      bubbles: true, cancelable: true,
    }));
  };
  await canvas.evaluate(wheel, { x: 0, y: -100 });
  await page.clock.runFor(32);
  const during = Number.parseInt(await zoom.innerText(), 10);
  expect(during).toBeGreaterThan(100);
  expect(during).toBeLessThan(128);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => canvas.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await canvas.evaluate(wheel, { x: 60, y: 0 });
  await expect(zoom).toHaveText('128%');
});

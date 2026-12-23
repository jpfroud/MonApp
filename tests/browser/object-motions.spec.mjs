import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const viewport = { width: 1300, height: 840 };
const note = fields => ({ id: randomUUID(), type: 'sticky', x: -100, y: -100, w: 160, h: 160, color: '#ff5d8f', text: '', ...fields });

/** Vrai si un post-it rose est peint à cette distance du milieu du tableau. */
const painted = (view, x, y) => view.getByTestId('board-canvas').evaluate((canvas, [dx, dy]) => {
  const ratio = canvas.width / canvas.getBoundingClientRect().width;
  const [red, green, blue] = canvas.getContext('2d').getImageData(canvas.width / 2 + dx * ratio, canvas.height / 2 + dy * ratio, 1, 1).data;
  return red > 230 && green < 140 && blue < 190;
}, [x, y]);
const shows = (view, x, y, timeout = 5000) => expect.poll(() => painted(view, x, y), { timeout }).toBe(true);
const leaves = (view, x, y) => expect.poll(() => painted(view, x, y), { timeout: 8000 }).toBe(false);

/** `grid` : zone en grille qui range tous les objets de départ. */
async function board(page, browser, objects, people, grid) {
  const errors = [];
  await page.setViewportSize(viewport);
  await registerByApi(page, 'Anne Geste');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Voir bouger', objects } });
  expect(created.status()).toBe(201);
  const { board: { id, ownerId } } = await created.json();
  if (grid) {
    const scene = await (await page.request.get('/api/boards/' + id)).json();
    const made = await page.request.post(`/api/boards/${id}/grid-areas`, { headers: { 'X-MonApp-Account': ownerId }, data: {
      id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
      areas: [{ id: randomUUID(), expected: null, next: { ...grid, noteIds: objects.map(object => object.id) } }],
      notes: objects.map(object => ({ id: object.id, expected: { x: object.x, y: object.y, w: object.w, h: object.h, parentId: null } })) } });
    expect(made.status()).toBe(200);
  }
  await openAtStartView(page, id);
  const contexts = [];
  const others = [];
  for (const { name, role, former } of people) {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    const view = await context.newPage();
    // Une page restée sur la version précédente n’annonce pas ce qu’elle sait montrer.
    if (former) await view.addInitScript(() => {
      const Socket = window.WebSocket;
      window.WebSocket = class extends Socket { constructor(url, ...rest) { super(String(url).replace(/objectMotions=1&?/u, ''), ...rest); } };
    });
    view.received = [];
    view.on('websocket', socket => socket.on('framereceived', ({ payload }) => view.received.push(String(payload))));
    await grantByApi(page, id, await registerByApi(view, name), role);
    await openAtStartView(view, id, undefined, page);
    others.push(view);
  }
  for (const view of [page, ...others]) view.on('pageerror', error => errors.push(error.message));
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id, errors, others, close: () => Promise.all(contexts.map(context => context.close())),
    at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    saved: async objectId => (await (await page.request.get('/api/boards/' + id)).json()).objects.find(object => object.id === objectId) };
}

test('un post-it bouge chez les autres pendant le geste, sans s’enregistrer avant le lâcher', async ({ page, browser }) => {
  const item = note();
  const f = await board(page, browser, [item], [{ name: 'Bruno Regard', role: 'editor' }, { name: 'Chloé Lecture', role: 'viewer' }, { name: 'Dina Avant', role: 'editor', former: true }]);
  const [bruno, chloe, dina] = f.others;
  try {
    for (const view of f.others) await shows(view, -20, -20);
    await page.mouse.move(...f.at(-20, -20));
    await page.mouse.down();
    await page.mouse.move(...f.at(120, 80), { steps: 5 });
    await page.mouse.move(...f.at(280, 180), { steps: 5 });
    for (const view of [bruno, chloe]) {
      await shows(view, 280, 180);
      expect(await painted(view, -80, -80)).toBe(false);
    }
    expect(await f.saved(item.id)).toMatchObject({ x: -100, y: -100 });
    expect(await painted(dina, -20, -20)).toBe(true);
    expect(dina.received.some(raw => raw.includes('object-motions'))).toBe(false);
    // Bouton tenu sans bouger : l’objet reste où la personne le tient.
    await page.waitForTimeout(6000);
    expect(await painted(bruno, 280, 180)).toBe(true);
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(item.id)).x).toBeGreaterThan(150);
    for (const view of f.others) await shows(view, 280, 180);
    await page.waitForTimeout(400);
    for (const view of f.others) expect(await painted(view, 280, 180)).toBe(true);

    // Une liaison perdue pendant le geste rend l’objet à sa place.
    await page.mouse.down();
    await page.mouse.move(...f.at(-200, 180), { steps: 8 });
    await shows(bruno, -200, 180);
    // Quitter la page coupe ses demandes en cours : WebKit le signale comme une erreur, qui n’en est pas une ici.
    expect(f.errors).toEqual([]);
    page.removeAllListeners('pageerror');
    await page.goto('about:blank');
    await leaves(bruno, -200, 180);
    await shows(bruno, 280, 180);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('redimensionner et déplacer une zone pleine se voient aussi en direct', async ({ page, browser }) => {
  const area = { id: randomUUID(), type: 'frame', x: -400, y: -250, w: 300, h: 300, text: 'Zone', color: '#e8eefc' };
  const inside = note({ x: -330, y: -180, frameParentId: area.id });
  const free = note({ x: 100, y: 0 });
  const f = await board(page, browser, [area, inside, free], [{ name: 'Bruno Regard', role: 'viewer' }]);
  const [bruno] = f.others;
  try {
    await shows(bruno, 180, 80);
    await page.mouse.click(...f.at(180, 80));
    await page.mouse.move(...f.at(260, 160));
    await page.mouse.down();
    await page.mouse.move(...f.at(360, 260), { steps: 8 });
    await shows(bruno, 330, 230);
    expect((await f.saved(free.id)).w).toBe(160);
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(free.id)).w).toBeGreaterThan(200);
    await shows(bruno, 330, 230);

    await page.keyboard.press('Escape');
    await page.mouse.move(...f.at(-130, 30));
    await page.mouse.down();
    await page.mouse.move(...f.at(-130, 230), { steps: 8 });
    await shows(bruno, -250, 150);
    expect(await f.saved(inside.id)).toMatchObject({ y: -180 });
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(inside.id)).y).toBeGreaterThan(-50);
    await shows(bruno, -250, 150);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('200 objets choisis envoient leur liste une seule fois, puis un déplacement commun', async ({ page, browser }) => {
  const objects = Array.from({ length: 200 }, (_, index) => note({ x: -500 + index % 20 * 40, y: -300 + Math.floor(index / 20) * 40, w: 36, h: 36 }));
  const f = await board(page, browser, objects, [{ name: 'Bruno Regard', role: 'viewer' }]);
  const [bruno] = f.others;
  try {
    await shows(bruno, -482, -282);
    await page.getByTestId('board-canvas').focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.mouse.move(...f.at(-482, -282));
    await page.mouse.down();
    await page.mouse.move(...f.at(-482, -100), { steps: 10 });
    await page.mouse.move(...f.at(-482, 38), { steps: 10 });
    await shows(bruno, 278, 398);
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(objects[199].id)).y, { timeout: 15_000 }).toBeGreaterThan(300);
    const frames = bruno.received.filter(raw => raw.includes('"object-motions"')).map(raw => JSON.parse(raw));
    expect(frames.flatMap(({ started }) => started).map(({ ids }) => ids.length)).toEqual([200]);
    for (const frame of frames.filter(({ started }) => !started.length)) expect(JSON.stringify(frame).length).toBeLessThan(200);
    await page.waitForTimeout(400);
    expect(await painted(bruno, 278, 398)).toBe(true);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('une note sortie d’une grille, puis l’annulation, se voient chez les autres', async ({ page, browser }) => {
  const held = note({ x: -400, y: -240 });
  const f = await board(page, browser, [held], [{ name: 'Bruno Regard', role: 'viewer' }], { x: -420, y: -260, w: 420, text: 'Grille' });
  const [bruno] = f.others;
  try {
    const { x, y } = await f.saved(held.id);
    const from = [x + 80, y + 80];
    await shows(bruno, ...from);
    await page.mouse.move(...f.at(...from));
    await page.mouse.down();
    await page.mouse.move(...f.at(-200, 200), { steps: 8 });
    await shows(bruno, -200, 200);
    expect(await f.saved(held.id)).toMatchObject({ x, y });
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(held.id)).y).toBeGreaterThan(50);
    await shows(bruno, -200, 200);
    await page.getByTestId('board-canvas').focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await f.saved(held.id)).y).toBe(y);
    await shows(bruno, ...from);
    await leaves(bruno, -200, 200);

    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('un visiteur voit bouger les objets, et ses propres gestes se voient chez les membres', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const item = note({ id: randomUUID(), x: -80, y: -80 });
  const shared = await visitorBoard(browser, { objects: [item], viewport });
  try {
    const { address } = await shared.link();
    const { owner } = shared;
    await owner.goto(`/?board=${shared.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await shared.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(owner.locator('.board-presence').getByRole('button', { name: 'Ana (visiteur)', exact: true })).toBeVisible();
    for (const [author, watcher] of [[owner, guest], [guest, owner]]) {
      const place = async view => {
        // Chaque page a son cadrage : la place du post-it se lit à l’écran.
        const canvas = view.getByTestId('board-canvas');
        return canvas.evaluate(surface => {
          const { width, height } = surface;
          const ratio = width / surface.getBoundingClientRect().width;
          const { data } = surface.getContext('2d').getImageData(0, 0, width, height);
          let [left, right, top, bottom] = [Infinity, -1, Infinity, -1];
          for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
            const at = (y * width + x) * 4;
            if (data[at] < 240 || data[at + 1] > 110 || data[at + 2] > 160) continue;
            left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
          }
          return right < 0 ? null : { x: (left + right) / 2 / ratio, y: (top + bottom) / 2 / ratio };
        });
      };
      await expect.poll(() => place(author)).not.toBeNull();
      await expect.poll(() => place(watcher)).not.toBeNull();
      await author.waitForTimeout(1500);
      const [from, seen] = [await place(author), await place(watcher)];
      const box = await author.getByTestId('board-canvas').boundingBox();
      await author.mouse.move(box.x + from.x, box.y + from.y);
      await author.mouse.down();
      await author.mouse.move(box.x + from.x + 60, box.y + from.y + 90, { steps: 10 });
      const before = (await shared.scene()).objects.find(({ id }) => id === item.id);
      await expect.poll(async () => (await place(watcher)).y - seen.y).toBeGreaterThan(30);
      expect((await shared.scene()).objects.find(({ id }) => id === item.id)).toMatchObject({ x: before.x, y: before.y });
      // Bouton encore tenu : l’autre page rejoint la place exacte de la souris.
      const own = (await place(author)).y - from.y;
      expect(own).toBeGreaterThan(80);
      await expect.poll(async () => Math.abs((await place(watcher)).y - seen.y - own)).toBeLessThan(6);
      const during = await place(watcher);
      await author.mouse.up();
      await expect.poll(async () => (await shared.scene()).objects.find(({ id }) => id === item.id).y).toBeGreaterThan(before.y + 20);
      // Ni retour en arrière ni saut au moment de l’enregistrement.
      const trace = [];
      for (let step = 0; step < 15; step += 1) {
        trace.push((await place(watcher)).y - during.y);
        await watcher.waitForTimeout(100);
      }
      expect(trace.map(Math.abs).filter(gap => gap >= 12), `écarts : ${trace}`).toEqual([]);
    }
  } finally { await shared.close(); }
});

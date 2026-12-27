// Ce qu’une personne vient de lâcher ou d’écrire ne repasse jamais par son état d’avant chez les autres, même quand la page, la liaison
// ou le serveur répondent lentement. Chaque parcours relève toutes les images peintes.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { record, recorded, watchFrames, watchPink } from './fluidity.mjs';
import { grantByApi, gridAreaByApi, openAtStartView, registerByApi } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ serviceWorkers: 'block' });
const viewport = { width: 1300, height: 840 };
const pink = fields => ({ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, color: '#ff5d8f', text: '', ...fields });
/** Bords gauches peints, depuis le milieu, une fois l’objet lâché. */
const lefts = async view => (await recorded(view)).map(([, x]) => Math.round(x));

/** Anne agit, Bruno regarde. Après `slowDown`, chaque demande HTTP d’Anne attend `delay` ms ; sa liaison directe reste rapide. */
async function pair({ page, browser, baseURL }, objects, delay = 0) {
  await page.setViewportSize(viewport);
  let slow = false;
  if (delay) await page.route(url => url.pathname.startsWith('/api/boards/'), async route => {
    if (slow && route.request().method() !== 'GET') await new Promise(resolve => { setTimeout(resolve, delay); });
    await route.continue();
  });
  await registerByApi(page, 'Anne Geste');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Lâcher', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  const context = await browser.newContext({ baseURL, viewport, locale: 'fr-FR' });
  const view = await context.newPage();
  await watchFrames(view, { hz: 60 });
  await grantByApi(page, id, await registerByApi(view, 'Bruno Regard'), 'editor');
  const open = async () => {
    await openAtStartView(page, id);
    await openAtStartView(view, id, undefined, page);
    await expect(view.getByRole('group', { name: 'Présence : 2 personnes', exact: true })).toBeAttached();
    await watchPink(view);
  };
  const at = async (x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  return { id, view, at, open, slowDown: () => { slow = true; },
    async drag(from, to) {
      await page.mouse.move(...await at(...from));
      await page.mouse.down();
      await page.mouse.move(...await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 });
      await page.mouse.move(...await at(...to), { steps: 4 });
    },
    saved: async objectId => (await (await page.request.get('/api/boards/' + id)).json()).objects.find(object => object.id === objectId),
    shows: x => expect.poll(async () => Math.abs((await view.evaluate(() => window.fluidity.read()))[0] - viewport.width / 2 - x) < 30, { timeout: 15_000 }).toBe(true),
    close: () => context.close() };
}

test('un objet lâché ne repasse pas par sa place de départ quand la page qui regarde peint en retard', async ({ page, browser, baseURL }) => {
  const item = pink();
  const f = await pair({ page, browser, baseURL }, [item]);
  try {
    await f.open();
    await f.drag([0, 0], [300, 0]);
    await f.shows(220);
    // La page de Bruno cesse de peindre dès que l’enregistrement arrive, puis reprend : ses minuteurs, eux, ont continué.
    await f.view.evaluate(() => { window.fluidity.paused = true; });
    await page.mouse.up();
    await expect.poll(async () => (await f.saved(item.id)).x).toBeGreaterThan(150);
    await f.view.waitForTimeout(600);
    await record(f.view);
    await f.view.evaluate(() => { window.fluidity.paused = false; });
    await f.view.waitForTimeout(600);
    expect((await lefts(f.view)).filter(x => !(x > 150)), 'images à la place de départ').toEqual([]);
  } finally { await f.close(); }
});

for (const [name, follows] of [['', false], [', même si un autre geste suit', true]]) {
  test(`une note sortie d’une grille reste où elle est lâchée en attendant une réponse lente${name}`, async ({ page, browser, baseURL }) => {
    const [item, other] = [pink({ x: -400, y: -240 }), pink({ x: -500, y: 150, color: '#cbdcfa' })];
    const f = await pair({ page, browser, baseURL }, [item, other], 2000);
    try {
      await gridAreaByApi(page, f.id, [item.id], { x: -420, y: -260, w: 420, text: 'Grille' });
      await f.open();
      const { x, y } = await f.saved(item.id);
      await f.drag([x + 80, y + 80], [280, 0]);
      await f.shows(200);
      f.slowDown();
      await record(f.view);
      await page.mouse.up();
      if (follows) {
        await page.waitForTimeout(300);
        await f.drag([-420, 230], [-420, 300]);
        await page.waitForTimeout(300);
        await page.mouse.up();
      }
      await expect.poll(async () => (await f.saved(item.id)).x, { timeout: 10_000 }).toBeGreaterThan(150);
      await f.view.waitForTimeout(1000);
      expect((await lefts(f.view)).filter(left => !(left > 150)), 'images à la place de départ').toEqual([]);
    } finally { await f.close(); }
  });
}

test('un geste abandonné rend l’objet à sa place chez les autres', async ({ page, browser, baseURL }) => {
  const item = pink();
  const f = await pair({ page, browser, baseURL }, [item]);
  try {
    await f.open();
    await f.drag([0, 0], [300, 0]);
    await f.shows(220);
    await page.keyboard.press('Escape');
    await expect.poll(() => f.view.evaluate(() => Math.round(window.fluidity.read()[0])), { timeout: 2000 }).toBe(viewport.width / 2 - 80);
    await page.mouse.up();
    expect((await f.saved(item.id)).x).toBe(-80);
  } finally { await f.close(); }
});

test('chez un visiteur au réseau lent, l’objet lâché et le texte écrit ne reviennent pas en arrière', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const [item, other] = [pink(), pink({ x: -500, y: -300, color: '#cbdcfa' })];
  const shared = await visitorBoard(browser, { objects: [item, other], viewport });
  try {
    const { address } = await shared.link();
    const { owner } = shared;
    await owner.goto(`/?board=${shared.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await shared.open();
    // Les changements du tableau, un message à la fois, attendent un aller-retour ; les gestes n’attendent rien.
    let slow = false;
    await guest.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const server = route.connectToServer();
      route.onMessage(raw => server.send(raw));
      server.onMessage(raw => {
        if (slow && String(raw).includes('projection-delta')) setTimeout(() => { try { route.send(raw); } catch { /* page fermée */ } }, 1500);
        else route.send(raw);
      });
    });
    await watchFrames(guest, { hz: 60 });
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(owner.locator('.board-presence').getByRole('button', { name: 'Ana (visiteur)', exact: true })).toBeVisible();
    await watchPink(guest);
    const left = () => guest.evaluate(() => window.fluidity.read()[0]);
    const start = await left();
    const box = await owner.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await owner.mouse.move(x, y);
    await owner.mouse.down();
    await owner.mouse.move(x + 200, y, { steps: 8 });
    await expect.poll(left).toBeGreaterThan(start + 150);
    slow = true;
    await record(guest);
    await owner.mouse.up();
    await guest.waitForTimeout(3000);
    const middle = await guest.getByTestId('board-canvas').evaluate(canvas => canvas.clientWidth / 2);
    expect((await recorded(guest)).filter(([, at]) => !(at + middle > start + 150)).length, 'images à la place de départ').toBe(0);

    // Le texte : son encre, relevée image par image dans le post-it, ne disparaît plus une fois écrite.
    const ink = () => guest.evaluate(() => {
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const ratio = canvas.width / canvas.clientWidth;
      const [edge] = window.fluidity.read();
      const { data } = canvas.getContext('2d').getImageData(Math.round((edge + 10) * ratio), Math.round((canvas.clientHeight / 2 - 60) * ratio), Math.round(140 * ratio), Math.round(120 * ratio));
      let dark = 0;
      for (let index = 0; index < data.length; index += 4) if (data[index] < 120 && data[index + 1] < 120) dark++;
      return dark;
    });
    await owner.mouse.dblclick(x + 200, y);
    await owner.keyboard.type('Bonjour');
    await expect.poll(ink).toBeGreaterThan(50);
    await guest.evaluate(() => {
      window.inks = [];
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const ratio = canvas.width / canvas.clientWidth;
      const read = window.fluidity.read;
      window.fluidity.read = () => {
        const [edge, line] = read();
        const { data } = canvas.getContext('2d').getImageData(Math.round((edge + 10) * ratio), Math.round((canvas.clientHeight / 2 - 60) * ratio), Math.round(140 * ratio), Math.round(120 * ratio));
        let dark = 0;
        for (let index = 0; index < data.length; index += 4) if (data[index] < 120 && data[index + 1] < 120) dark++;
        window.inks.push(dark);
        return [edge, line];
      };
    });
    await record(guest);
    await owner.keyboard.press('Escape');
    await expect.poll(async () => (await shared.scene()).objects.find(({ id }) => id === item.id).text).toBe('Bonjour');
    await guest.waitForTimeout(3000);
    expect((await guest.evaluate(() => window.inks)).filter(dark => dark < 50).length, 'images sans le texte').toBe(0);
  } finally { await shared.close(); }
});

/** Encre du post-it rose, relevée à chaque image : zéro quand son texte manque. */
const watchInk = page => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="board-canvas"]');
  const read = window.fluidity.read;
  window.inks = [];
  window.fluidity.read = () => {
    const place = read(), ratio = canvas.width / canvas.clientWidth;
    const { data } = canvas.getContext('2d').getImageData(Math.round((place[0] + 10) * ratio), Math.round((canvas.clientHeight / 2 - 60) * ratio), Math.round(140 * ratio), Math.round(120 * ratio));
    let dark = 0;
    for (let index = 0; index < data.length; index += 4) if (data[index] < 120 && data[index + 1] < 120) dark++;
    window.inks.push(dark);
    return place;
  };
});
/** Une page chargée finit son affichage en deux temps, bien séparés : le second arrive ici après `late` ms. */
const lateEffects = (page, late) => page.addInitScript(wait => {
  const { postMessage } = MessagePort.prototype;
  MessagePort.prototype.postMessage = function (...args) { setTimeout(() => Reflect.apply(postMessage, this, args), window.lateEffects ? wait : 0); };
}, late);

for (const visitor of [false, true]) test(`le texte écrit ne disparaît pas un instant chez ${visitor ? 'un visiteur' : 'un membre'} dont la page est chargée`, async ({ page, browser, baseURL }) => {
  test.skip(visitor && !visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const item = pink();
  const [f, shared] = visitor ? [undefined, await visitorBoard(browser, { objects: [item], viewport })] : [await pair({ page, browser, baseURL }, [item])];
  try {
    const writer = shared?.owner ?? page, reader = shared ? await shared.open() : f.view;
    await lateEffects(reader, 250);
    if (shared) {
      const { address } = await shared.link();
      await writer.goto(`/?board=${shared.boardId}`);
      await expect(writer.locator('#connection-status')).toContainText('En direct');
      await watchFrames(reader, { hz: 60 });
      await enterVisit(reader, address, { name: 'Ana' });
      await watchPink(reader);
    } else await f.open();
    const box = await writer.getByTestId('board-canvas').boundingBox();
    await writer.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await writer.keyboard.type('Bonjour');
    await watchInk(reader);
    await expect.poll(() => reader.evaluate(() => { window.fluidity.read(); return window.inks.at(-1); })).toBeGreaterThan(50);
    await reader.evaluate(() => { window.lateEffects = true; window.inks = []; });
    await record(reader);
    await writer.keyboard.press('Escape');
    await reader.waitForTimeout(2500);
    const inks = await reader.evaluate(() => window.inks);
    expect(inks.length).toBeGreaterThan(50);
    expect(inks.filter(dark => dark < 50).length, 'images sans le texte').toBe(0);
  } finally { await (shared ?? f).close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { fluidity, moveHand, record, recorded, watchFrames, watchLaser, watchPink } from './fluidity.mjs';
import { armTool, grantByApi, openAtStartView, registerByApi } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const pink = fields => ({ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, color: '#ff5d8f', text: '', ...fields });

/** Chaque mesure se lit dans le journal, pour la comparer d’une version à l’autre. */
const measures = [];
test.afterAll(() => { for (const line of measures) console.log(line); });
function measured(name, frames, hand, options) {
  const result = fluidity(frames, hand, options);
  measures.push(`MESURE ${name} ${JSON.stringify(result)}`);
  return result;
}

/** Avant le lot 73 : 0,57 d’écart de vitesse entre deux images et un rapport de 6 pour un curseur ; 0,44 et 9,5 pour un objet. */
function expectFluid(result, { uneven = 0.25, spread = 3 } = {}) {
  expect(result.images).toBeGreaterThan(40);
  expect(result.uneven, `vitesse d’une image à la suivante : ${result.pixels}`).toBeLessThan(uneven);
  expect(result.spread, `images rapides et lentes : ${result.pixels}`).toBeLessThan(spread);
  expect(result.lag, 'retard sur la main').toBeLessThan(250);
}

/** Anne bouge, Bruno regarde. `delay` : retard du réseau de Bruno, tiré pour chaque message, dans l’ordre d’envoi. */
async function pair({ page, browser, baseURL }, { objects = [], viewport = desktop, hz, reducedMotion = 'no-preference', delay } = {}) {
  await page.setViewportSize(desktop);
  await registerByApi(page, 'Anne Main');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Voir bouger', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const context = await browser.newContext({ baseURL, viewport, reducedMotion, locale: 'fr-FR' });
  const view = await context.newPage();
  if (delay) await view.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    let free = 0;
    server.onMessage(raw => {
      free = Math.max(free, performance.now() + delay());
      setTimeout(() => { try { route.send(raw); } catch { /* la page est fermée */ } }, free - performance.now());
    });
  });
  await watchFrames(view, { hz });
  await grantByApi(page, id, await registerByApi(view, 'Bruno Regard'), 'editor');
  await openAtStartView(view, id, undefined, page);
  await expect(view.getByRole('group', { name: 'Présence : 2 personnes', exact: true })).toBeAttached();
  return { id, view, close: () => context.close() };
}

for (const [name, options, limits] of [
  ['à 1440 px', {}],
  ['à 390 px', { viewport: phone }],
  ['à 120 images par seconde', { hz: 120 }],
  ['avec moins d’animations', { reducedMotion: 'reduce' }],
  // Chaque message arrive 20 à 60 ms plus tard, au hasard.
  ['malgré un réseau irrégulier', { delay: () => 20 + Math.random() * 40 }, { uneven: 0.35, spread: 4 }],
]) {
  test(`le curseur d’une autre personne avance d’un pas régulier ${name}`, async ({ page, browser, baseURL }) => {
    const f = await pair({ page, browser, baseURL }, options);
    try {
      await record(f.view);
      const hand = await moveHand(page, { kind: 'circle', speed: 900, duration: 3000, radius: 150 });
      expectFluid(measured(`curseur ${name}`, await recorded(f.view), hand), limits);
    } finally { await f.close(); }
  });
}

test('le curseur tourne et s’arrête sans dépasser, puis plus rien ne se dessine', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL });
  try {
    await record(f.view);
    const hand = await moveHand(page, { kind: 'corner', speed: 1200, duration: 600, radius: 200 });
    const [, x, y] = hand.at(-1);
    const at = () => f.view.evaluate(() => window.fluidity.frames.at(-1).slice(1));
    await expect.poll(async () => { const [left, top] = await at(); return Math.hypot(left - x, top - y) < 1; }).toBe(true);
    // Après l’arrêt, la page ne demande plus d’image.
    await f.view.waitForTimeout(300);
    const requested = await f.view.evaluate(() => window.fluidity.requested);
    await f.view.waitForTimeout(1000);
    expect(await f.view.evaluate(() => window.fluidity.requested) - requested, 'aucune boucle quand rien ne bouge').toBeLessThan(5);
    const path = (await recorded(f.view)).filter(([, left]) => Number.isFinite(left));
    expect(path.length).toBeGreaterThan(10);
    expect(Math.max(...path.map(([, left]) => left))).toBeLessThan(200 + 1);
    expect(Math.min(...path.map(([, , top]) => top))).toBeGreaterThan(-100 - 1);
    expect(Math.max(...path.map(([, , top]) => top))).toBeLessThan(y + 1);
  } finally { await f.close(); }
});

test('un curseur parti revient sans traverser l’écran, et un onglet resté en arrière-plan reprend au présent', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, { hz: 60 });
  try {
    const place = async (x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); await page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y); };
    const last = () => f.view.evaluate(() => window.fluidity.frames.at(-1)?.slice(1).map(Math.round) ?? []);
    await record(f.view);
    await place(-400, 100);
    await expect.poll(last).toEqual([-400, 100]);
    await page.getByTestId('board-canvas').dispatchEvent('pointerout', { pointerType: 'mouse', isPrimary: true });
    await expect.poll(async () => (await last())[0]).toBeNaN();
    await place(400, 100);
    await expect.poll(last).toEqual([400, 100]);
    // Une main immobile plus d’une seconde, qui se pose ailleurs d’un coup.
    await f.view.waitForTimeout(1200);
    await place(-300, 100);
    await expect.poll(last).toEqual([-300, 100]);
    const crossed = (await recorded(f.view)).filter(([, x]) => x > -290 && x < 390);
    expect(crossed, 'aucune image entre les deux places').toEqual([]);

    await f.view.evaluate(() => { window.fluidity.paused = true; });
    const moving = moveHand(page, { kind: 'circle', speed: 900, duration: 3500 });
    await f.view.waitForTimeout(1800);
    await record(f.view);
    await f.view.evaluate(() => { window.fluidity.paused = false; });
    const hand = await moving;
    const frames = await recorded(f.view);
    // Dès le premier quart de seconde, il est où la main se trouve, sans rejouer ce qui a été manqué.
    const early = frames.filter(([time]) => time > frames[0][0] + 50 && time < frames[0][0] + 700);
    const result = measured('retour au premier plan', [...early], hand.filter(([time]) => time > early[0][0] - 500 && time < early.at(-1)[0] + 50), { settle: 500 });
    expect(result.lag).toBeLessThan(250);
    expect(result.off).toBeLessThan(40);
  } finally { await f.close(); }
});

/** Ici tout le tableau se redessine. WebKit sans carte graphique n’en montre qu’une douzaine d’images par seconde, avant comme après le
 * lot 73 : on y vérifie l’arrivée du geste, et sa régularité sous les deux autres moteurs. */
const scene = { objects: [pink()], hz: 60 };
test('un objet déplacé avance d’un pas régulier et se pose à sa place sans à-coup', async ({ page, browser, baseURL, browserName }) => {
  const f = await pair({ page, browser, baseURL }, scene);
  try {
    await watchPink(f.view);
    await record(f.view);
    const hand = await moveHand(page, { kind: 'sweep', speed: 400, duration: 3000, radius: 100, button: true, pause: 200, from: [200, 0] });
    const saved = async () => (await (await page.request.get(`/api/boards/${f.id}`)).json()).objects[0].x;
    await expect.poll(saved).not.toBe(-80);
    await f.view.waitForTimeout(500);
    const frames = await recorded(f.view);
    const result = measured('objet déplacé', frames, hand.map(([time, x]) => [time, x - 80, 0]));
    if (browserName === 'webkit') expect(result.images).toBeGreaterThan(10);
    else expectFluid(result, { uneven: 0.35, spread: 4 });
    // Le lâcher ne fait ni revenir ni sauter l’objet.
    const end = frames.filter(([time, x]) => time > hand.at(-1)[0] && Number.isFinite(x)).map(([, x]) => x);
    expect(Math.abs(end.at(-1) - await saved())).toBeLessThan(2);
    if (browserName !== 'webkit') expect(Math.max(...end.slice(1).map((x, index) => Math.abs(x - end[index])))).toBeLessThan(45);
  } finally { await f.close(); }
});

test('le pointeur laser se découvre à l’allure de la main', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL });
  try {
    await button(page, 'Présenter').click();
    await button(page, 'Pointeur laser').click();
    await watchLaser(f.view);
    await record(f.view);
    const hand = await moveHand(page, { kind: 'circle', speed: 900, duration: 3000, radius: 150, button: true });
    expectFluid(measured('laser', await recorded(f.view), hand), { uneven: 0.35, spread: 4 });
  } finally { await f.close(); }
});

test('la vue d’une personne suivie défile d’un pas régulier, même après un changement de taille', async ({ page, browser, baseURL, browserName }) => {
  const f = await pair({ page, browser, baseURL }, scene);
  try {
    await button(f.view.getByRole('banner'), 'Personnes').click();
    const panel = f.view.getByRole('complementary', { name: 'Personnes', exact: true });
    await panel.getByRole('button', { name: /Anne Main/u }).click();
    await button(panel, 'Suivre sa vue').click();
    await expect(page.getByRole('status').filter({ hasText: 'Bruno Regard suit votre vue' })).toBeVisible();
    await armTool(page, 'h');
    await watchPink(f.view);
    for (const [name, size] of [['vue suivie', desktop], ['vue suivie, fenêtres changées', { width: 1100, height: 700 }]]) {
      // Même forme des deux côtés : la vue suivie garde son échelle.
      for (const side of [page, f.view]) await side.setViewportSize(size);
      await f.view.waitForTimeout(1200);
      await record(f.view);
      // Deux allers et retours entiers : le tableau finit où il a commencé.
      const hand = await moveHand(page, { kind: 'sweep', speed: 400, duration: 4000, radius: 100, button: true, from: [200, 0] });
      await f.view.waitForTimeout(500);
      const frames = await recorded(f.view);
      const result = measured(name, frames, hand.map(([time, x]) => [time, x - 80, 0]));
      if (browserName === 'webkit') expect(result.images).toBeGreaterThan(10);
      else expectFluid(result, { uneven: 0.35, spread: 4 });
    }
  } finally { await f.close(); }
});

test('quarante curseurs à la fois se dessinent sans ralentir la page', async ({ page, browser, baseURL }) => {
  // Avec l’horloge du parcours, le relevé contient tout le travail d’une image.
  const f = await pair({ page, browser, baseURL }, { hz: 60 });
  const crowd = [];
  try {
    const emails = [];
    for (let index = 0; index < 40; index++) {
      const person = await browser.newContext({ baseURL });
      const tab = await person.newPage();
      emails.push(await registerByApi(tab, `Personne ${index}`));
      await grantByApi(page, f.id, emails.at(-1), 'viewer');
      const { value } = (await person.cookies(baseURL)).find(({ name }) => name === 'canevif_session');
      await person.close();
      crowd.push(connectBoard(baseURL, f.id, `canevif_session=${value}`, [['cursorPaths', '1']]));
      await crowd.at(-1).open;
    }
    await record(f.view);
    const beats = setInterval(() => {
      const time = performance.now();
      crowd.forEach((live, index) => live.send({ type: 'presence', x: 300 * Math.cos(time / 400 + index), y: 6 * index - 120, at: Math.round(time) }));
    }, 42);
    await f.view.waitForTimeout(2500);
    clearInterval(beats);
    const costs = (await f.view.evaluate(() => window.fluidity.costs)).sort((a, b) => a - b);
    measures.push(`MESURE quarante curseurs ${JSON.stringify({ images: costs.length, median: costs[Math.floor(costs.length / 2)], p95: costs[Math.floor(costs.length * .95)] })}`);
    expect(costs[Math.floor(costs.length / 2)], 'temps de dessin d’une image, en ms').toBeLessThan(8);
  } finally {
    for (const { socket } of crowd) socket.terminate();
    await f.close();
  }
});

test('un membre et un visiteur voient chacun le curseur de l’autre avancer d’un pas régulier', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser, { objects: [pink()] });
  try {
    const { address } = await board.link();
    const { owner } = board;
    const guest = await board.open();
    await Promise.all([owner, guest].map(view => watchFrames(view)));
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(button(owner.locator('.board-presence'), 'Ana (visiteur)')).toBeVisible();
    await expect(button(guest.locator('.board-presence'), 'Lou Atelier')).toBeVisible();
    for (const [name, mover, viewer] of [['visiteur vu par un membre', guest, owner], ['membre vu par un visiteur', owner, guest]]) {
      await record(viewer);
      const hand = await moveHand(mover, { kind: 'circle', speed: 900, duration: 2500, radius: 150 });
      expectFluid(measured(name, await recorded(viewer), hand));
    }
  } finally { await board.close(); }
});

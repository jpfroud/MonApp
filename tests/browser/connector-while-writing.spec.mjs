import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady } from './support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });

const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const note = fields => ({ id: randomUUID(), type: 'sticky', x: -320, y: -80, w: 160, h: 160, text: 'Idée', fill: '#fceca3', ...fields });
const target = () => ({ id: randomUUID(), type: 'rect', x: 100, y: -60, w: 160, h: 120, fill: '#d6f0ff' });
const sides = ({ x, y, w, h }, zoom = 1) => [[x + w / 2, y - 16 / zoom], [x + w + 16 / zoom, y + h / 2], [x + w / 2, y + h + 16 / zoom], [x - 16 / zoom, y + h / 2]];

async function setup(page, objects, zoom = 1) {
  await registerByApi(page, 'Anne Liaison');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Relier en écrivant', objects } });
  expect(imported.status()).toBe(201);
  const path = '/api/boards/' + (await imported.json()).board.id;
  await openAtStartView(page, path.split('/').at(-1), { x: 0, y: 0, zoom });
  const box = await surface(page).boundingBox();
  const at = (x, y) => ({ x: box.x + box.width / 2 + x * zoom, y: box.y + box.height / 2 + y * zoom });
  const objectsNow = async () => (await (await page.request.get(path)).json()).objects;
  return { at, objects: objectsNow, links: async () => (await objectsNow()).filter(({ type }) => type === 'connector'),
    text: async id => (await objectsNow()).find(object => object.id === id)?.text };
}

/** Vrai pour chaque point peint en blanc que rien ne recouvre. */
const reachable = (page, points) => surface(page).evaluate((canvas, places) => {
  const box = canvas.getBoundingClientRect(), scale = canvas.width / box.width, context = canvas.getContext('2d');
  return places.map(({ x, y }) => {
    const [red, green, blue, alpha] = context.getImageData(Math.round((x - box.x) * scale), Math.round((y - box.y) * scale), 1, 1).data;
    const top = document.elementFromPoint(x, y);
    return red > 250 && green > 250 && blue > 250 && alpha > 200 ? top === canvas || (top?.getAttribute('aria-label') ?? top?.className ?? 'autre') : 'absent';
  });
}, points);

async function pull(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

for (const zoom of [1, 0.4]) for (const kind of ['sticky', 'rect']) {
  test(`les quatre points restent visibles et libres pendant la saisie : ${kind} à ${zoom * 100} %`, async ({ page }) => {
    const source = note({ type: kind, x: -80, y: -80 });
    const { at } = await setup(page, [source], zoom);
    const points = sides(source, zoom).map(([x, y]) => at(x, y));
    const middle = at(0, 0);
    await page.mouse.click(middle.x, middle.y);
    await expect.poll(() => reachable(page, points)).toEqual([true, true, true, true]);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type(' en cours');
    await expect.poll(() => reachable(page, points)).toEqual([true, true, true, true]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/points-${kind}-${zoom * 100}.png` });
  });
}

for (const [name, fields] of [['un post-it', {}], ['une forme', { type: 'rect' }]]) {
  test(`tirer un point pendant la saisie garde le texte puis relie : ${name}`, async ({ page }) => {
    const source = note(fields), shape = target();
    const { at, links, text } = await setup(page, [source, shape]);
    const middle = at(-240, 0);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' reliée');
    await pull(page, at(...sides(source)[1]), at(120, 0));
    await expect.poll(links).toHaveLength(1);
    expect((await links())[0]).toMatchObject({ fromId: source.id, toId: shape.id });
    await expect.poll(() => text(source.id)).toBe('Idée reliée');
    await expect(editor(page)).toHaveCount(0);

    // La liaison s’annule seule : le texte reste.
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(links).toEqual([]);
    expect(await text(source.id)).toBe('Idée reliée');
  });
}

test('un passage mis en forme pendant la saisie se garde aussi', async ({ page }) => {
  const source = note(), shape = target();
  const { at, links, text } = await setup(page, [source, shape]);
  const middle = at(-240, 0);
  await page.mouse.dblclick(middle.x, middle.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' en gras');
  await pull(page, at(...sides(source)[1]), at(120, 0));
  await expect.poll(links).toHaveLength(1);
  await expect.poll(() => text(source.id)).toBe('Idée en gras');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(links).toEqual([]);
  expect(await text(source.id)).toBe('Idée en gras');
});

test('un post-it tout neuf se relie sans quitter la saisie d’abord', async ({ page }) => {
  const shape = target();
  const { at, objects, links } = await setup(page, [shape]);
  await surface(page).focus();
  await page.keyboard.press('n');
  const place = at(-300, 0);
  await page.mouse.click(place.x, place.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Neuve');
  let fresh;
  await expect.poll(async () => { fresh = (await objects()).find(({ type }) => type === 'sticky'); return Boolean(fresh); }).toBe(true);
  await pull(page, at(...sides(fresh)[1]), at(120, 0));
  await expect.poll(links).toHaveLength(1);
  expect((await links())[0]).toMatchObject({ fromId: fresh.id, toId: shape.id });
  await expect.poll(async () => (await objects()).find(({ id }) => id === fresh.id).text).toBe('Neuve');
});

test('lâcher dans le vide pendant la saisie propose de prolonger, texte gardé', async ({ page }) => {
  const source = note();
  const { at, links, text } = await setup(page, [source]);
  const middle = at(-240, 0);
  await page.mouse.dblclick(middle.x, middle.y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' libre');
  await pull(page, at(...sides(source)[1]), at(120, 60));
  const palette = page.getByRole('group', { name: 'Prolonger la liaison', exact: true });
  await expect(palette).toBeVisible();
  await expect.poll(() => text(source.id)).toBe('Idée libre');
  await palette.getByRole('button').first().click();
  await expect.poll(links).toHaveLength(1);
});

test.describe('visiteur', () => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  for (const role of ['read', 'contribute']) test(`un visiteur ${role === 'read' ? 'en lecture ne voit aucun point' : 'qui écrit relie son post-it, texte gardé'}`, async ({ browser }) => {
    const source = note(), shape = target();
    const board = await visitorBoard(browser, { objects: [source, shape] });
    try {
      const { address } = await board.link({ role });
      const guest = await board.open();
      await enterVisit(guest, address, { name: 'Ana' });
      if (role !== 'read') await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      const stage = await canvasStage(guest);
      await stage.dblclick(-240, 0);
      const scene = async () => (await board.scene()).objects;
      const links = async () => (await scene()).filter(({ type }) => type === 'connector');
      const box = await surface(guest).boundingBox();
      const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
      const points = sides(source).map(([x, y]) => at(x, y));
      if (role === 'read') {
        expect(await reachable(guest, points)).toEqual(['absent', 'absent', 'absent', 'absent']);
        return;
      }
      await expect(editor(guest)).toBeFocused();
      await guest.keyboard.press('Control+End');
      await guest.keyboard.type(' visiteur');
      await expect.poll(() => reachable(guest, points)).toEqual([true, true, true, true]);
      await pull(guest, points[1], at(120, 0));
      await expect.poll(links).toHaveLength(1);
      await expect.poll(async () => (await scene()).find(({ id }) => id === source.id).text).toBe('Idée visiteur');
    } finally { await board.close(); }
  });
});

test.describe('au doigt', () => {
  test.use({ hasTouch: true });
  test('tirer un point du doigt enregistre aussi le texte en cours', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Le geste du doigt passe par le protocole de Chromium.');
    const source = note(), shape = target();
    const { at, links, text } = await setup(page, [source, shape]);
    const middle = at(-240, 0);
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' tactile');
    const from = at(...sides(source)[1]), to = at(120, 0);
    const session = await page.context().newCDPSession(page);
    const touch = (type, point) => session.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] });
    await touch('touchStart', from);
    for (const step of [0.3, 0.6, 1]) await touch('touchMove', { x: from.x + (to.x - from.x) * step, y: from.y });
    await touch('touchEnd');
    await expect.poll(links).toHaveLength(1);
    await expect.poll(() => text(source.id)).toBe('Idée tactile');
  });
});

test('le réglage des points : allumé au départ, éteint par le seul interrupteur, et rendu par « Annuler »', async ({ page }) => {
  // Un navigateur garde l’ancienne valeur éteinte : elle ne compte plus.
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) { return key.startsWith('canevif.canvas-connection-points.v1:') ? 'false' : get.call(this, key); };
  });
  const source = note({ x: -80 });
  const { at } = await setup(page, [source]);
  const points = sides(source).map(([x, y]) => at(x, y));
  const free = [true, true, true, true], none = ['absent', 'absent', 'absent', 'absent'];
  const choose = async () => { await page.mouse.click(at(0, 0).x, at(0, 0).y); };
  await choose();
  await expect.poll(() => reachable(page, points)).toEqual(free);

  await page.getByRole('button', { name: 'Formes et connecteurs', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
  const toggle = panel.getByRole('switch', { name: 'Points de connexion', exact: true });
  await panel.getByText('Points de connexion', { exact: true }).click();
  await expect(toggle).toBeChecked();
  // La cible du doigt : 44 px, dépassant le dessin de l’interrupteur.
  const shown = await toggle.boundingBox();
  await page.mouse.click(shown.x + shown.width / 2, shown.y - 10);
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => reachable(page, points)).toEqual(none);
  await expect(panel.getByText('Les points ne paraissent plus autour des objets.', { exact: true })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/reglage.png` });
  await panel.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
  await expect.poll(() => reachable(page, points)).toEqual(free);

  // Un choix éteint exprès se garde.
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await choose();
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  expect(await reachable(page, points)).toEqual(none);
});

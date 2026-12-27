import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf, item } from './area-board-support.mjs';
import { canvasStage, enterVisit, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

// Points de connexion, comme dans Mural : un clic crée le même objet à côté, relié ; seul un glisser dans le vide propose un choix.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', actionTimeout: 10_000 });

const view = { x: 0, y: 0, zoom: 1 };
const gap = 135;
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const palette = page => page.getByRole('group', { name: 'Prolonger la liaison', exact: true });
const scene = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
/** Point de connexion d’un objet droit, à 16 px de son côté à l’écran. */
const pointOf = ({ x, y, w, h }, side, zoom = 1) => ({ n: { x: x + w / 2, y: y - 16 / zoom }, e: { x: x + w + 16 / zoom, y: y + h / 2 }, s: { x: x + w / 2, y: y + h + 16 / zoom }, w: { x: x - 16 / zoom, y: y + h / 2 } })[side];
const middleOf = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const steps = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const beside = ({ x, y, w, h }, side) => ({ x: x + steps[side][0] * (w + gap), y: y + steps[side][1] * (h + gap) });

async function chosen(page, objects, source = objects[0], extra) {
  const board = await areaBoard(page, { objects, ...extra }, view);
  await board.select(middleOf(source));
  const click = async point => page.mouse.click(...await board.point(point));
  const added = async () => (await scene(page, board.id)).filter(({ id }) => !objects.some(object => object.id === id));
  return { board, click, added };
}

const note = item('sticky', 'Idée', -84, -84, 168, 168, { color: '#b2efe1', fontSize: 20 });

test('un clic sur chaque point crée le même post-it vide de ce côté, relié, sans menu, et une annulation retire les deux', async ({ page }) => {
  const { board, click, added } = await chosen(page, [note]);
  for (const side of ['e', 's', 'w', 'n']) {
    await click(pointOf(note, side));
    await expect.poll(async () => (await added()).length).toBe(2);
    const [copy, line] = (await added()).sort((a, b) => a.type < b.type ? 1 : -1);
    expect(copy).toMatchObject({ type: 'sticky', text: '', w: 168, h: 168, color: note.color, fontSize: 20, ...beside(note, side) });
    expect(line).toMatchObject({ type: 'connector', fromId: note.id, toId: copy.id, lineAnchors: 'outline', lineEndArrow: 'arrow' });
    await expect(palette(page)).toHaveCount(0);
    await board.undo();
    await expect.poll(added).toEqual([]);
    await board.select(middleOf(note));
  }
});

test('le nouvel objet est choisi : on enchaîne les clics, puis on écrit ; rétablir garde les flèches', async ({ page }) => {
  const start = { ...note, x: -600 };
  const { board, click, added } = await chosen(page, [start]);
  const second = { ...start, x: start.x + 168 + gap }, third = { ...second, x: second.x + 168 + gap };
  await click(pointOf(start, 'e'));
  await click(pointOf(second, 'e'));
  await expect.poll(async () => (await added()).filter(({ type }) => type === 'sticky').map(({ x }) => x)).toEqual([second.x, third.x]);
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).map(({ text }) => text).filter(Boolean)).toEqual(['Suite']);
  for (let turn = 0; turn < 3; turn++) await board.undo();
  await expect.poll(added).toEqual([]);
  const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  for (const count of [2, 4]) { await redo.click(); await expect.poll(async () => (await added()).length).toBe(count); }
  const objects = await added();
  const [b, c] = objects.filter(({ type }) => type === 'sticky').sort((left, right) => left.x - right.x);
  const links = objects.filter(({ type }) => type === 'connector').map(({ fromId, toId }) => [fromId, toId]);
  expect(links.sort()).toEqual([[start.id, b.id], [b.id, c.id]].sort());
});

test('la frappe suit la création sans attendre l’image suivante, après un clic comme après Ctrl+D', async ({ page }) => {
  const start = { ...note, x: -500, text: '' };
  const { board, click, added } = await chosen(page, [start]);
  // Une machine chargée dessine tard : la première lettre ne doit pas se perdre pour autant.
  await page.evaluate(() => { const later = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = draw => window.setTimeout(() => later(draw), 400); });
  await click(pointOf(start, 'e'));
  await page.keyboard.type('Clic');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).map(({ text }) => text).filter(Boolean)).toEqual(['Clic']);
  await board.undo();
  await board.undo();
  await expect.poll(added).toEqual([]);
  await board.select(middleOf(start));
  await page.keyboard.press('Control+d');
  await page.keyboard.type('Copie');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).map(({ text }) => text).filter(Boolean)).toEqual(['Copie']);
});

test('au clavier seul, Alt, Maj et une flèche créent la suite reliée de ce côté, à la chaîne, puis on écrit', async ({ page }) => {
  // Points masqués : le clavier garde la commande, et la vue suit.
  await page.addInitScript(prefix => {
    const { getItem } = Storage.prototype;
    Storage.prototype.getItem = function (key) { return key.startsWith(prefix) ? 'false' : getItem.call(this, key); };
  }, 'canevif.canvas-connection-points.v2:');
  const board = await areaBoard(page, { objects: [note] }, view);
  const added = async () => (await scene(page, board.id)).filter(({ id }) => id !== note.id);
  await canvas(page).focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect.poll(async () => (await added()).length).toBe(4);
  const right = beside(note, 'e'), below = beside({ ...note, ...right }, 's');
  const objects = await added(), copies = objects.filter(({ type }) => type === 'sticky');
  const [second, third] = [right, below].map(place => copies.find(({ x, y }) => x === place.x && y === place.y));
  expect(objects.filter(({ type }) => type === 'connector').map(({ fromId, toId }) => [fromId, toId]).sort()).toEqual([[note.id, second.id], [second.id, third.id]].sort());
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).find(({ id }) => id === third.id).text).toBe('Suite');
  for (let turn = 0; turn < 3; turn++) await board.undo();
  await expect.poll(added).toEqual([]);
});

test('tourné d’un quart de tour, la flèche du clavier suit ce que l’on voit ; un objet verrouillé ne crée rien', async ({ page }) => {
  const turned = { ...note, w: 260, x: -130, rotation: 90, turned: true }, held = { ...item('sticky', 'Fixe', 400, -84, 168, 168), locked: true };
  const { added, board } = await chosen(page, [turned, held], turned);
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expect.poll(async () => (await added()).length).toBe(2);
  const copy = (await added()).find(({ type }) => type === 'sticky');
  expect(middleOf(copy).x).toBeGreaterThan(middleOf(turned).x + 200);
  expect(Math.abs(middleOf(copy).y - middleOf(turned).y)).toBeLessThan(1);
  await board.undo();
  await expect.poll(added).toEqual([]);
  await board.select(middleOf(held));
  await expect(page.getByRole('button', { name: 'Déverrouiller le post-it', exact: true })).toBeVisible();
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await page.waitForTimeout(300);
  expect(await added()).toEqual([]);
});

test('survoler un point montre la suite en pâle, sans rien créer', async ({ page }) => {
  const { board, added } = await chosen(page, [note]);
  const place = beside(note, 'e');
  const [x, y] = await board.point({ x: place.x + 20, y: place.y + 20 });
  const seen = async () => (await page.screenshot({ clip: { x, y, width: 60, height: 60 } })).toString('base64');
  await page.mouse.move(...await board.point({ x: 0, y: 260 }));
  const empty = await seen();
  await page.mouse.move(...await board.point(pointOf(note, 'e')));
  await expect(canvas(page)).toHaveCSS('cursor', 'crosshair');
  await expect.poll(seen).not.toBe(empty);
  await page.screenshot({ path: test.info().outputPath('apercu.png') });
  await page.mouse.move(...await board.point({ x: 0, y: 260 }));
  await expect.poll(seen).toBe(empty);
  expect(await added()).toEqual([]);
});

const others = {
  texte: item('text', 'Phrase', -90, -20, 180, 40),
  forme: item('rect', 'Forme', -80, -60, 160, 120, { shape: 'diamond', fill: '#eaddca', stroke: '#564824', strokeWidth: 3 }),
  image: { ...item('image', undefined, -60, -45, 120, 90), url: pixel },
  tableau: item('table', 'canevif/table\n[["Nom","Statut"],["Accueil",""]]', -100, -60, 200, 120),
  carte: item('card', 'Tâche', -114, -62, 228, 125),
};
for (const [name, source] of Object.entries(others)) test(`le clic vaut pour ${name === 'image' || name === 'forme' || name === 'carte' ? 'une' : 'un'} ${name}`, async ({ page }) => {
  const { click, added } = await chosen(page, [source]);
  await click(pointOf(source, 'e'));
  await expect.poll(async () => (await added()).length).toBe(2);
  const copy = (await added()).find(({ type }) => type === source.type);
  expect(copy).toMatchObject({ w: source.w, h: source.h, ...beside(source, 'e'), ...(source.shape && { shape: source.shape, fill: source.fill }) });
  if (name === 'image') expect(copy.url).toBeTruthy();
  else expect(copy.text ?? '').not.toMatch(/Phrase|Forme|Accueil|Tâche/u);
});

test('tourné ou en zone : la suite se pose où il faut', async ({ page }) => {
  const turned = item('rect', 'Tournée', -600, -250, 160, 80, { rotation: 90, rotationActive: true });
  const other = item('sticky', 'Voisin', -300, 0, 100, 100);
  const zone = item('frame', 'Zone', 0, -300, 500, 200), inside = item('sticky', 'Dedans', 20, -260, 100, 100, { frameParentId: zone.id });
  const objects = [turned, other, zone, inside];
  const { board, click, added } = await chosen(page, objects);
  const copies = async () => (await added()).filter(({ type }) => type !== 'connector');
  // Son côté « est », tourné d’un quart, regarde vers le bas.
  await click({ x: -520, y: -210 + 80 + 16 });
  await expect.poll(async () => (await copies()).map(({ x, y, rotation }) => [x, y, rotation])).toEqual([[-600, -250 + 160 + gap, 90]]);
  await board.undo();
  await page.keyboard.press('Escape');
  await board.select(middleOf(inside));
  await click(pointOf(inside, 'e'));
  await expect.poll(async () => (await copies()).map(({ x, frameParentId }) => [x, frameParentId])).toEqual([[255, zone.id]]);
});

test('une place prise ne pousse rien ; un post-it de grille se prolonge hors de sa grille', async ({ page }) => {
  const grid = gridOf('Grille', -650, -200, 408, ['Un', 'Deux']);
  const [frame, first] = grid.objects;
  const { board, added } = await chosen(page, grid.objects, first, { gridAreas: [grid.area] });
  const before = await board.contents();
  await page.mouse.click(...await board.point(pointOf(first, 'w')));
  await expect.poll(async () => (await added()).filter(({ type }) => type === 'sticky').map(({ x, frameParentId }) => [x, frameParentId ?? null]))
    .toEqual([[frame.x - gap - first.w, null]]);
  expect((await board.contents()).filter(([name]) => name)).toEqual(before);
});

test('au bord d’un tableau fermé, la suite se rapproche, puis le dit quand la place manque', async ({ page }) => {
  const { board, added } = await chosen(page, [note]);
  const { draftScope } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  const bounded = await page.request.patch(`/api/boards/${board.id}/appearance/canvas-bounds`, { headers: board.headers,
    data: { expectedVersion: 0, bounds: { width: 640, height: 480 }, draftScope } });
  expect(bounded.status(), await bounded.text()).toBe(200);
  await page.reload();
  // Le tableau s’ouvre ajusté à ses bords : les points restent à 16 px de l’objet, quelle que soit l’échelle.
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const zoom = parseInt(await page.getByText(/^\d+ ?%$/u).first().textContent(), 10) / 100;
  const at = ({ x, y }) => [720 + x * zoom, 450 + y * zoom];
  await page.mouse.click(...at(middleOf(note)));
  await page.mouse.click(...at(pointOf(note, 'e', zoom)));
  // Le bord est à 320 : l’écart passe de 135 à 68.
  await expect.poll(async () => (await added()).filter(({ type }) => type === 'sticky').map(({ x }) => x)).toEqual([152]);
  await page.mouse.click(...at(pointOf({ ...note, x: 152 }, 'n', zoom)));
  await expect(page.getByText('Il n’y a pas la place de ce côté du tableau.')).toBeVisible();
  expect(await added()).toHaveLength(2);
});

test('le choix s’écrit aussi quand l’objet de départ attend encore le serveur', async ({ page }) => {
  const start = { ...note, x: -500 };
  let hold = false;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), client => {
    const server = client.connectToServer();
    server.onMessage(wire => { if (hold) waiting.push(() => client.send(wire)); else client.send(wire); });
  });
  const { click, board, added } = await chosen(page, [start]);
  hold = true;
  await click(pointOf(start, 'e'));
  const second = { ...start, x: start.x + 168 + gap };
  await page.mouse.move(...await board.point(pointOf(second, 'e')));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 260, y: 0 }), { steps: 5 });
  await page.mouse.up();
  await palette(page).getByRole('button', { name: 'Même objet', exact: true }).click();
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  hold = false;
  for (const send of waiting.splice(0)) send();
  await expect.poll(async () => (await added()).filter(({ type }) => type === 'sticky').map(({ x, text }) => [x, text]).sort((a, b) => a[0] - b[0]))
    .toEqual([[second.x, ''], [260, 'Suite']]);
});

test('une forme tirée avec sa flèche garde son texte, même quitté avant la réponse du serveur', async ({ page }) => {
  let hold = false;
  const waiting = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), client => {
    const server = client.connectToServer();
    server.onMessage(wire => { if (hold) waiting.push(() => client.send(wire)); else client.send(wire); });
  });
  const { board, added } = await chosen(page, [note]);
  await page.mouse.move(...await board.point(pointOf(note, 'e')));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 300, y: 0 }), { steps: 5 });
  await page.mouse.up();
  hold = true;
  await palette(page).getByRole('button', { name: 'Losange', exact: true }).click();
  await page.keyboard.type('Décider');
  await page.keyboard.press('Escape');
  // La forme et sa flèche sont déjà au serveur, mais la page ne le sait pas encore : elle attend, sans se plaindre.
  await expect.poll(async () => (await added()).length).toBe(2);
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  await expect(page.getByText('Le texte n’est pas encore enregistré. Votre brouillon est conservé.')).toHaveCount(0);
  hold = false;
  for (const send of waiting.splice(0)) send();
  await expect.poll(async () => (await added()).find(({ type }) => type === 'rect')).toMatchObject({ shape: 'diamond', text: 'Décider', x: 300 });
  await expect(page.getByRole('textbox', { name: 'Texte de l’objet', exact: true })).toHaveCount(0);
});

test('tirer dans le vide ouvre le choix : même objet d’abord, puis post-it et formes nommés ; le choix s’écrit aussitôt', async ({ page }) => {
  const { board, added } = await chosen(page, [note]);
  const pull = async (x, y) => {
    await page.mouse.move(...await board.point(pointOf(note, 'e')));
    await page.mouse.down();
    await page.mouse.move(...await board.point({ x, y }), { steps: 5 });
    await page.mouse.up();
  };
  await pull(300, 0);
  const menu = palette(page);
  await expect(menu.getByRole('button').first()).toHaveText('Même objet');
  const [left, second, third, fourth] = await Promise.all(['Post-it', 'Post-it rectangulaire', 'Post-it rond', 'Rectangle'].map(name => menu.getByRole('button', { name, exact: true }).boundingBox()));
  expect([second.y, third.y].map(y => Math.round(y - left.y))).toEqual([0, 0]);
  expect(fourth.y).toBeGreaterThan(left.y + 20);
  await page.screenshot({ path: test.info().outputPath('panneau.png') });
  await menu.getByRole('button', { name: 'Losange', exact: true }).click();
  await page.keyboard.type('Décider');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).find(({ type }) => type === 'rect')).toMatchObject({ shape: 'diamond', text: 'Décider', x: 300 });
  await board.undo();
  await board.undo();
  await expect.poll(added).toEqual([]);
  await board.select(middleOf(note));
  await pull(300, 0);
  await menu.getByRole('button', { name: 'Même objet', exact: true }).click();
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await added()).find(({ type }) => type === 'sticky')).toMatchObject({ w: 168, h: 168, text: 'Suite', color: note.color });
});

test('un tremblement reste un clic, et tirer sur un objet relie sans rien créer', async ({ page }) => {
  const other = item('rect', 'Cible', 300, -50, 120, 100);
  const { board, added } = await chosen(page, [note, other], note);
  await page.mouse.move(...await board.point(pointOf(note, 'e')));
  await page.mouse.down();
  await page.mouse.move(...await board.point(middleOf(other)), { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await added()).map(({ type, toId }) => [type, toId])).toEqual([['connector', other.id]]);
  await board.undo();
  await board.select(middleOf(note));
  const { x, y } = pointOf(note, 's');
  await page.mouse.move(...await board.point({ x, y }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: x + 3, y: y + 2 }));
  await page.mouse.up();
  await expect.poll(async () => (await added()).length).toBe(2);
  await expect(palette(page)).toHaveCount(0);
});

test.describe('à 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('toucher un point crée la suite et la montre', async ({ page }) => {
    const small = item('sticky', 'Idée', -100, -60, 120, 120);
    const { board, added } = await chosen(page, [small]);
    await page.touchscreen.tap(...await board.point(pointOf(small, 'e')));
    await expect.poll(async () => (await added()).length).toBe(2);
    await expect.poll(() => (board.camera()?.x ?? 0) + 195).toBeGreaterThan(small.x + 120 + gap + 60 - 1);
    await page.screenshot({ path: test.info().outputPath('telephone.png') });
  });
});

test('au téléphone, faire défiler les formes n’en choisit aucune', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Le toucher suivi n’est simulé que dans Chromium.');
  const context = await browser.newContext({ ...phoneContext, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const small = item('sticky', 'Idée', -150, -60, 120, 120);
    const { board, added } = await chosen(page, [small]);
    const session = await context.newCDPSession(page);
    const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const slide = async ([x, y], [toX, toY]) => {
      await touch('touchStart', x, y);
      for (let step = 1; step <= 6; step++) await touch('touchMove', x + (toX - x) * step / 6, y + (toY - y) * step / 6);
      await touch('touchEnd');
    };
    await slide(await board.point(pointOf(small, 'e')), await board.point({ x: 100, y: 0 }));
    const grid = palette(page).locator('.connector-drop__grid');
    await expect(grid).toBeVisible();
    const box = await grid.boundingBox();
    const middle = [box.x + box.width / 2, box.y + box.height - 30];
    await slide(middle, [middle[0], middle[1] - 90]);
    await expect.poll(() => grid.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await expect(palette(page)).toBeVisible();
    expect(await added()).toEqual([]);
    await palette(page).getByRole('button', { name: 'Même objet', exact: true }).tap();
    await expect.poll(async () => (await added()).length).toBe(2);
  } finally { await context.close(); }
});

for (const [size, context] of Object.entries({ 'à 1440 px': undefined, 'au téléphone': phoneContext })) test(`un visiteur prolonge un post-it d’un clic, en une annulation, ${size}`, async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const small = item('sticky', 'Idée', -150, -60, 100, 100), id = randomUUID();
  const board = await visitorBoard(browser, { objects: [{ ...small, id }] });
  try {
    const { address } = await board.link();
    const guest = await board.open(context);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const press = point => { const { x, y } = stage.at(point.x, point.y); return context ? guest.touchscreen.tap(x, y) : guest.mouse.click(x, y); };
    await press(middleOf(small));
    await expect(guest.locator('.object-bar')).toBeVisible();
    await press(pointOf(small, 'e'));
    const read = async () => (await board.scene()).objects;
    await expect.poll(async () => (await read()).length).toBe(3);
    const objects = await read();
    const copy = objects.find(object => object.type === 'sticky' && object.id !== id);
    expect(copy).toMatchObject({ text: '', w: 100, h: 100, x: small.x + 100 + gap, y: small.y });
    expect(objects.find(({ type }) => type === 'connector')).toMatchObject({ fromId: id, toId: copy.id });
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await read()).length).toBe(1);
    await guest.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await read()).find(({ type }) => type === 'connector')?.fromId).toBe(id);
    if (context) return;
    await press(middleOf(small));
    await expect(guest.locator('.object-bar')).toBeVisible();
    await guest.keyboard.press('Alt+Shift+ArrowDown');
    await expect.poll(async () => (await read()).filter(({ type, fromId }) => type === 'connector' && fromId === id).length).toBe(2);
  } finally { await board.close(); }
});

import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item } from './area-board-support.mjs';
import { openPlan, planBoard } from './planned-board.mjs';
import { alwaysFirstVisit, chooseContextCommand, grantByApi, openAtStartView, registerByApi, withoutGuides } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const view = { x: 0, y: 0, zoom: 0.5 };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const node = (text, x, y, parent, fields = {}) => item('rect', text, x, y, 176, 56,
  { shape: 'rounded-rectangle', fill: '#dff8f5', stroke: '#17877f', strokeWidth: 1.5, mindMapParentId: parent?.id ?? null, ...fields });
/** Un sujet, deux idées et un détail, avec un libellé sur une branche : 660 × 256 depuis (x, y). */
function mindMap(x, y, fields = {}) {
  const root = node('Projet', x, y + 100, null, fields);
  const first = node('Idée', x + 240, y, root, { ...fields, mindMapBranchLabel: { text: 'puis' } });
  const second = node('Suite', x + 240, y + 200, root, fields);
  const deep = node('Détail', x + 484, y, first, fields);
  return [root, first, second, deep];
}
const names = ['Projet', 'Idée', 'Suite', 'Détail'];
const all = zone => Object.fromEntries(names.map(name => [name, zone]));
const byText = objects => new Map(objects.map(object => [object.text, object]));

function hands(page, board) {
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const press = async (from, to) => {
    await page.mouse.move(...await board.point(from));
    await page.mouse.down();
    await page.mouse.move(...await board.point({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }), { steps: 5 });
    await page.mouse.move(...await board.point(to), { steps: 5 });
  };
  return { read, press,
    drag: async (from, to) => { await press(from, to); await page.mouse.up(); },
    /** Zone de chaque nœud, par son nom. */
    homes: async () => {
      const objects = await read(), titles = new Map(objects.map(({ id, text }) => [id, text]));
      return Object.fromEntries(objects.filter(object => object.mindMapParentId !== undefined).map(({ text, frameParentId }) => [text, titles.get(frameParentId) ?? null]));
    },
    places: async () => Object.fromEntries((await read()).map(({ text, x, y }) => [text, [Math.round(x), Math.round(y)]])) };
}
const shifted = (places, dx, dy, only = Object.keys(places)) => Object.fromEntries(Object.entries(places)
  .map(([name, [x, y]]) => [name, only.includes(name) ? [x + dx, y + dy] : [x, y]]));

test('une zone dessinée par-dessus une carte mentale la prend entière et l’emporte, chez tous, en une annulation', async ({ page, browser, baseURL }, info) => {
  const board = await areaBoard(page, { objects: mindMap(-900, -400) }, view);
  const { drag, press, homes, places } = hands(page, board);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    await withoutGuides(other);
    await grantByApi(page, board.id, await registerByApi(other, 'Lou'), 'editor');
    await other.goto(`/?board=${board.id}`);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    const seen = other.getByTestId('board-canvas');

    await page.keyboard.press('f');
    await press({ x: -960, y: -520 }, { x: -160, y: -40 });
    await info.attach('zone en cours de dessin', { body: await page.screenshot(), contentType: 'image/png' });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await expect.poll(homes).toEqual(all('Zone'));

    const start = await places(), before = await seen.screenshot();
    await page.keyboard.press('Escape');
    await drag({ x: -500, y: -80 }, { x: 100, y: 320 });
    await expect.poll(places).toEqual(shifted(start, 600, 400));
    await expect.poll(async () => (await seen.screenshot()).equals(before)).toBe(false);
    await info.attach('zone déplacée', { body: await page.screenshot(), contentType: 'image/png' });
    await info.attach('chez une autre personne, à 390 px', { body: await other.screenshot(), contentType: 'image/png' });
    await board.undo();
    await expect.poll(places).toEqual(start);
    expect(await homes()).toEqual(all('Zone'));
    await board.redo();
    await expect.poll(places).toEqual(shifted(start, 600, 400));
  } finally { await context.close(); }
});

test('une carte glissée dans une zone y entre, une carte à cheval reste dehors, et la zone agrandie la prend', async ({ page }) => {
  const zone = item('frame', 'Atelier', -100, -400, 900, 500);
  const board = await areaBoard(page, { objects: [zone, ...mindMap(-1000, -300)] }, view);
  const { drag, homes, places } = hands(page, board);
  const start = await places();
  // Par son sujet, toute la carte suit. Un détail dépasse encore à droite : rien n’entre.
  await drag({ x: -990, y: -180 }, { x: 300, y: -180 });
  await expect.poll(places).toEqual(shifted(start, 1290, 0, names));
  expect(await homes()).toEqual(all(null));
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: 0, y: 60 }));
  await drag({ x: 800, y: -100 }, { x: 1100, y: -100 });
  await expect.poll(homes).toEqual(all('Atelier'));
  await board.undo();
  await expect.poll(homes).toEqual(all(null));
  await page.keyboard.press('Escape');
  await drag({ x: 300, y: -180 }, { x: 10, y: -180 });
  await expect.poll(homes).toEqual(all('Atelier'));

  // Une branche tirée dehors fait sortir la carte entière, et la ramener la fait rentrer.
  await page.keyboard.press('Escape');
  await drag({ x: 260, y: -72 }, { x: 260, y: 228 });
  await expect.poll(homes).toEqual(all(null));
  await board.undo();
  await expect.poll(homes).toEqual(all('Atelier'));
  const inside = await places();
  await page.keyboard.press('Escape');
  await drag({ x: 0, y: 60 }, { x: 0, y: 260 });
  await expect.poll(places).toEqual(shifted(inside, 0, 200));
});

test('un nœud ajouté ou rattaché suit la zone de sa carte', async ({ page }) => {
  const zone = item('frame', 'Atelier', -1000, -450, 1000, 700);
  const inside = mindMap(-900, -300, { frameParentId: zone.id });
  const outside = [node('Ailleurs', 300, 300, null)];
  outside.push(node('Rattaché', 560, 300, outside[0]));
  const board = await areaBoard(page, { objects: [zone, ...inside, ...outside] }, view);
  const { drag, homes, places } = hands(page, board);
  await page.mouse.click(...await board.point({ x: -650, y: -72 }));
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('Neuf');
  await page.keyboard.press('Escape');
  await expect.poll(homes).toEqual({ ...all('Atelier'), Neuf: 'Atelier', Ailleurs: null, Rattaché: null });

  // La saisie a rapproché la vue : on rouvre comme à la première visite.
  await alwaysFirstVisit(page);
  await openAtStartView(page, board.id, view);
  await drag({ x: 640, y: 328 }, { x: -570, y: -72 });
  await expect.poll(homes).toEqual({ ...all('Atelier'), Neuf: 'Atelier', Ailleurs: null, Rattaché: 'Atelier' });
  await board.undo();
  await expect.poll(async () => (await homes()).Rattaché).toBe(null);
  await board.redo();
  await expect.poll(async () => (await homes()).Rattaché).toBe('Atelier');

  const start = await places();
  await page.keyboard.press('Escape');
  await drag({ x: -950, y: 200 }, { x: -950, y: 400 });
  await expect.poll(places).toEqual(shifted(start, 0, 200, Object.keys(start).filter(name => name !== 'Ailleurs')));
});

test('un rattachement refusé rend la branche à sa place et à sa zone', async ({ page }) => {
  await page.routeWebSocket(/./u, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => {
      const frame = String(message).startsWith('{') ? JSON.parse(String(message)) : {};
      // Comme si quelqu’un avait changé cette liaison juste avant.
      if (frame.op?.expectedMindMapLink) frame.op.expectedMindMapLink.parentId = null;
      server.send(frame.op ? JSON.stringify(frame) : message);
    });
  });
  const zone = item('frame', 'Atelier', -1000, -450, 1000, 700);
  const outside = [node('Ailleurs', 300, 300, null)];
  outside.push(node('Rattaché', 560, 300, outside[0]));
  const board = await areaBoard(page, { objects: [zone, ...mindMap(-900, -300, { frameParentId: zone.id }), ...outside] }, view);
  const { drag, homes, places } = hands(page, board);
  const [start, areas] = [await places(), await homes()];
  await drag({ x: 640, y: 328 }, { x: -570, y: -72 });
  await expect(page.getByText('La liaison de carte mentale a changé. Vérifiez-la avant de réessayer.')).toBeVisible();
  await expect.poll(async () => [await places(), await homes()]).toEqual([start, areas]);
});

test('la carte suit sa zone dupliquée, copiée, verrouillée ou supprimée', async ({ page }) => {
  const zone = item('frame', 'Atelier', -1200, -450, 900, 460);
  const board = await areaBoard(page, { objects: [zone, ...mindMap(-1100, -300, { frameParentId: zone.id })] }, view);
  const { read } = hands(page, board);
  /** Cartes du tableau : chacune entière dans sa propre zone, à la même place par rapport à elle. */
  const maps = async () => {
    const objects = await read(), byId = new Map(objects.map(object => [object.id, object]));
    return objects.filter(({ type }) => type === 'frame').map(frame => objects.filter(({ frameParentId }) => frameParentId === frame.id)
      .map(({ text, x, y, mindMapParentId }) => [text, Math.round(x - frame.x), Math.round(y - frame.y), byId.get(mindMapParentId)?.frameParentId === frame.id || mindMapParentId === null])
      .sort(([a], [b]) => a < b ? -1 : 1));
  };
  const [one] = await maps();
  expect(one).toHaveLength(4);
  const blank = { x: -1150, y: -40 };
  await page.mouse.click(...await board.point(blank));
  await page.keyboard.press('Control+d');
  await expect.poll(maps).toEqual([one, one]);
  await board.undo();
  await expect.poll(maps).toEqual([one]);

  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point(blank));
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(async () => (await read()).some(({ locked }) => locked)).toBe(true);
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(async () => (await read()).some(({ locked }) => locked)).toBe(false);

  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point(blank));
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Supprimer la zone « Atelier » ?' });
  await button(dialog, 'Zone et son contenu').click();
  await expect.poll(async () => (await read()).length).toBe(0);
  await board.undo();
  await expect.poll(maps).toEqual([one]);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point(blank));
  await page.keyboard.press('Delete');
  await button(dialog, 'Zone seule').click();
  await expect.poll(async () => (await read()).map(({ text, frameParentId }) => [text, frameParentId ?? null])).toEqual(names.map(name => [name, null]));
  await board.undo();
  await expect.poll(maps).toEqual([one]);
});

test('une étape masquée cache la carte de la zone, qui la suit et revient entière à la révélation', async ({ page }) => {
  const zone = item('frame', 'Atelier', -400, -250, 900, 460);
  const board = await areaBoard(page, { objects: [zone, ...mindMap(-300, -150, { frameParentId: zone.id })] }, { x: 0, y: 0, zoom: 1 });
  const { homes, places, drag } = hands(page, board);
  await planBoard(page, board.id, [zone]);
  const plan = await openPlan(page, board.id);
  const curtain = page.getByRole('img', { name: 'Étape masquée', exact: true });
  // Le fond d’un nœud, à droite de son texte.
  const uncovered = async () => (await board.pixels({ x: -160, y: -40, w: 1, h: 1 })).startsWith('223,248,245,255');
  await expect.poll(uncovered).toBe(true);
  await button(plan, 'Masquer Atelier').click();
  await expect(curtain).toHaveCount(1);
  await expect.poll(uncovered).toBe(false);
  expect(await homes()).toEqual(all('Atelier'));
  await button(plan, 'Révéler Atelier').click();
  await expect(curtain).toHaveCount(0);
  await expect.poll(uncovered).toBe(true);
  const start = await places();
  await drag({ x: -350, y: 150 }, { x: -350, y: 250 });
  await expect.poll(places).toEqual(shifted(start, 0, 100));
});

test('« Ajouter › Zone » et la zone parente du volet prennent la carte entière', async ({ page }) => {
  const board = await areaBoard(page, { objects: mindMap(-400, -200) }, view);
  const { homes, read } = hands(page, board);
  await page.mouse.click(...await board.point({ x: -300, y: -72 }));
  await chooseContextCommand(await board.openMenu({ x: -300, y: -72 }), 'Zone');
  await page.keyboard.press('Escape');
  await expect.poll(homes).toEqual(all('Zone'));
  const objects = byText(await read()), zone = objects.get('Zone');
  for (const name of names) {
    const { x, y, w, h } = objects.get(name);
    expect(x >= zone.x && y >= zone.y && x + w <= zone.x + zone.w && y + h <= zone.y + zone.h, name).toBe(true);
  }
  await expect(canvas(page)).toBeVisible();
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`un visiteur emporte la carte avec la zone, à ${viewport.width} px`, async ({ browser }) => {
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const zoom = viewport.width < 840 ? 0.4 : 0.6, start = { x: 0, y: 0, zoom };
    const zone = item('frame', 'Atelier', -400, 200, 800, 400);
    const board = await visitorBoard(browser, { objects: [zone, ...mindMap(-330, -250)], viewport, startView: start });
    try {
      const guest = await board.open();
      await withoutGuides(guest);
      await enterVisit(guest, (await board.link()).address, { name: 'Ana' });
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      const box = await guest.getByTestId('board-canvas').boundingBox();
      const at = (x, y) => [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom];
      const drag = async (from, to) => {
        await guest.mouse.move(...at(...from));
        await guest.mouse.down();
        await guest.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 5 });
        await guest.mouse.move(...at(...to), { steps: 5 });
        await guest.mouse.up();
      };
      const nodes = async () => {
        const { objects } = await board.scene();
        return objects.filter(({ mindMapParentId }) => mindMapParentId !== undefined).map(({ text, x, y, frameParentId }) => [text, Math.round(x), Math.round(y), frameParentId ?? null]);
      };
      const first = await nodes();
      // La zone passe sur la carte, puis repart avec elle.
      await drag([-350, 560], [-350, 80]);
      await expect.poll(nodes).toEqual(first.map(([text, x, y]) => [text, x, y, zone.id]));
      await guest.keyboard.press('Escape');
      await drag([-350, 80], [-350, 180]);
      await expect.poll(nodes).toEqual(first.map(([text, x, y]) => [text, x, y + 100, zone.id]));
      await guest.keyboard.press('Control+z');
      await expect.poll(nodes).toEqual(first.map(([text, x, y]) => [text, x, y, zone.id]));
      // La page tient la réponse du serveur avant le geste suivant ; à 390 px, ce bouton existe sans se voir.
      await expect(guest.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true, includeHidden: true })).toBeEnabled();
      // Une branche tirée hors de la zone en sort la carte entière.
      await guest.keyboard.press('Escape');
      await drag([40, -30], [40, 270]);
      await expect.poll(nodes).toEqual(first.map(([text, x, y]) => [text, x, text === 'Suite' ? y + 300 : y, null]));
    } finally { await board.close(); }
  });
}

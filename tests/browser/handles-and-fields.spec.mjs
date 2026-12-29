// Poignées, champs de taille, gomme, connecteurs, groupes au clavier : chaque geste fait ce qu’il montre, et rien de plus.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { newPlanner } from '../../server/planner.mjs';
import { choosePaletteCommand, grantByApi, openAtStartView, registerByApi, showObjectProperties, showSelectionProperties, writeAs } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const shape = (text, x, y, extra = {}) => ({ id: randomUUID(), type: 'rect', text, x, y, w: 200, h: 120, ...extra });
async function open(page, objects, zoom = 1) {
  await registerByApi(page, 'Camille');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Poignées', objects } });
  expect(created.status(), await created.text()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom });
  const box = await page.getByTestId('board-canvas').boundingBox();
  const objectsNow = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  return { id, objects: objectsNow, at: (x, y) => [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom],
    async frame(text) { const { x, y, w, h } = (await objectsNow()).find(object => object.text === text); return [x, y, w, h].map(value => Math.round(value * 10) / 10); } };
}
async function drag(page, from, by, steps = 5) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + by[0], from[1] + by[1], { steps });
  await page.mouse.up();
}

test('saisir une poignée sans la tirer ne change pas la taille ; la tirer suit la main exactement', async ({ page }) => {
  const b = await open(page, [shape('A', -200, -60)]);
  await page.mouse.click(...b.at(-100, 30));
  const [x, y] = b.at(0, 60);
  await drag(page, [x + 5, y + 4], [1, 0], 1);
  await page.waitForTimeout(400);
  expect(await b.frame('A')).toEqual([-200, -60, 200, 120]);
  await drag(page, [x + 5, y + 4], [40, 24]);
  await expect.poll(() => b.frame('A')).toEqual([-200, -60, 240, 144]);
});

test('réduit au minimum par son coin haut gauche, un objet garde son coin opposé', async ({ page }) => {
  const b = await open(page, [shape('A', -400, -60)]);
  await page.mouse.click(...b.at(-300, 30));
  await drag(page, b.at(-400, -60), [195, 117], 8);
  await expect.poll(async () => (await b.frame('A'))[2]).toBeLessThan(40);
  const [x, y, w, h] = await b.frame('A');
  expect([x + w, y + h]).toEqual([-200, 60]);
});

test('vu de loin, un petit post-it tiré par un coin obéit à ce coin', async ({ page }) => {
  const b = await open(page, [{ id: randomUUID(), type: 'sticky', text: 'P', x: -18, y: -18, w: 36, h: 36, color: '#fff1a5' }], 0.25);
  await page.mouse.click(...b.at(0, 0));
  await drag(page, b.at(18, -18), [20, -10]);
  await expect.poll(async () => (await b.frame('P'))[2]).toBeGreaterThan(60);
});

test('une dimension se valide avec Entrée, et une valeur impossible rend la vraie', async ({ page }) => {
  const b = await open(page, [shape('A', -200, -60)]);
  await page.mouse.click(...b.at(-100, 30));
  const properties = await showObjectProperties(page);
  const width = properties.getByRole('spinbutton', { name: 'Largeur', exact: true });
  await width.fill('333');
  await width.press('Enter');
  await expect.poll(async () => (await b.frame('A'))[2]).toBe(333);
  for (const wrong of ['-50', '0', '']) {
    await width.fill(wrong);
    await width.press('Tab');
    await expect(width).toHaveValue('333');
  }
  expect((await b.frame('A'))[2]).toBe(333);
});

test('un dessin choisi puis coupé à la gomme garde tous ses morceaux choisis', async ({ page }) => {
  const b = await open(page, [{ id: randomUUID(), type: 'pen', x: -100, y: 0, w: 200, h: 1, points: Array.from({ length: 41 }, (_, index) => ({ x: index * 5, y: 0 })), stroke: '#20243a', strokeWidth: 6 }]);
  await page.mouse.click(...b.at(20, 0));
  await page.keyboard.press('e');
  await drag(page, b.at(-34, -40), [0, 80], 8);
  await expect.poll(async () => (await b.objects()).length).toBe(2);
  await page.keyboard.press('v');
  // Le serveur a les deux morceaux avant que la page ait lu sa réponse et les ait choisis.
  await expect(async () => {
    await page.keyboard.press('Alt+KeyD');
    await expect(page.getByTestId('canvas-object-announcement')).toHaveText(/^2 objets sélectionnés/u, { timeout: 300 });
  }).toPass({ timeout: 8000 });
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await b.objects()).length).toBe(0);
});

test('reposer un bout de connecteur à sa place n’ajoute pas d’étape à annuler', async ({ page }) => {
  const [from, to] = [shape('A', -500, -60), shape('B', 100, -60)];
  const b = await open(page, [from, to, { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: from.id, toId: to.id }]);
  await page.mouse.click(...b.at(-100, 0));
  const revision = async () => (await (await page.request.get(`/api/boards/${b.id}`)).json()).revision;
  // Le bout déposé sur l’objet s’affiche ensuite à son bord : le tirer de nouveau au centre ne change rien.
  const drop = async from => { await drag(page, b.at(from, 0), [200 - from, 4], 6); await page.waitForTimeout(600); return revision(); };
  const first = await drop(208);
  expect(first).toBeGreaterThan(0);
  expect(await drop(100)).toBe(first);
  // Ailleurs, il se déplace.
  await drag(page, b.at(100, 0), [-60, 200], 6);
  await expect.poll(revision).toBeGreaterThan(first);
});

test('après Échap, Alt+H entre de nouveau dans le groupe que l’on vient de choisir', async ({ page }) => {
  const groupId = randomUUID();
  const b = await open(page, [-400, -100, 200].map((x, index) => shape(`G${index}`, x, -60, { groupId })));
  const spoken = page.getByText('Rien à ouvrir ici. Choisissez une zone ou un groupe.', { exact: true });
  await page.mouse.click(...b.at(-300, 0));
  await page.keyboard.press('Alt+h');
  await page.keyboard.press('Escape');
  await page.mouse.click(...b.at(-300, 0));
  await page.keyboard.press('Alt+h');
  await expect(spoken).toHaveCount(0);
  // Un seul membre est choisi : lui seul avance.
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await b.objects()).filter(({ x }) => ![-400, -100, 200].includes(x)).length).toBe(1);
});

const zoned = () => {
  const zone = randomUUID();
  return [{ id: zone, type: 'frame', text: 'Z1', x: -500, y: -300, w: 300, h: 250 }, { id: randomUUID(), type: 'sticky', text: 'N', x: -450, y: -240, w: 100, h: 100, color: '#fff1a5', frameParentId: zone }];
};

test('aligner des zones emmène leur contenu', async ({ page }) => {
  const b = await open(page, [...zoned(), { id: randomUUID(), type: 'frame', text: 'Z2', x: 0, y: 0, w: 300, h: 200 }]);
  await page.mouse.click(...b.at(-220, -80));
  await page.keyboard.down('Shift');
  await page.mouse.click(...b.at(200, 150));
  await page.keyboard.up('Shift');
  await showSelectionProperties(page);
  await page.getByRole('button', { name: 'À droite', exact: true }).click();
  await expect.poll(async () => [(await b.frame('Z1'))[0], (await b.frame('N'))[0]]).toEqual([0, 50]);
});

test('deux zones garnies qui se superposent en s’alignant gardent chacune leur contenu, même choisi avec elles', async ({ page }) => {
  const [one, two] = [randomUUID(), randomUUID()];
  const zone = (id, text, x) => ({ id, type: 'frame', text, x, y: -150, w: 300, h: 250 });
  const note = (text, x, frameParentId) => ({ id: randomUUID(), type: 'sticky', text, x, y: -90, w: 100, h: 100, color: '#fff1a5', frameParentId });
  const b = await open(page, [zone(one, 'Z1', -450), note('N1', -400, one), zone(two, 'Z2', 100), note('N2', 150, two)]);
  await page.getByTestId('board-canvas').press('Control+a');
  await showSelectionProperties(page);
  await page.getByRole('button', { name: 'À droite', exact: true }).click();
  await expect.poll(async () => { const now = Object.fromEntries((await b.objects()).map(object => [object.text, object])); return [now.Z1.x, now.N1.x, now.N1.frameParentId, now.Z2.x, now.N2.x, now.N2.frameParentId]; })
    .toEqual([100, 150, one, 100, 150, two]);
});

test('un objet placé hors de sa zone par ses coordonnées la quitte', async ({ page }) => {
  const b = await open(page, zoned());
  await page.mouse.click(...b.at(-400, -190));
  const across = (await showObjectProperties(page, 'Disposition et position')).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
  await across.fill('200');
  await across.press('Tab');
  await expect.poll(async () => { const note = (await b.objects()).find(({ text }) => text === 'N'); return [note.x, note.frameParentId ?? null]; }).toEqual([200, null]);
});

test('« Supprimer la zone et son contenu » laisse la note déposée pendant la question', async ({ page, browser }) => {
  const zone = randomUUID();
  const b = await open(page, [{ id: zone, type: 'frame', text: 'Zone', x: -300, y: -200, w: 600, h: 400 }, shape('Dedans', -280, -150, { frameParentId: zone })]);
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await grantByApi(page, b.id, await registerByApi(other, 'Bruno'), 'editor');
    await other.goto('/');
    await page.mouse.click(...b.at(200, 150));
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const late = { id: randomUUID(), type: 'sticky', text: 'Arrivée', x: 50, y: 0, w: 120, h: 120, color: '#fff1a5', frameParentId: zone };
    await writeAs(other, b.id, { kind: 'create', object: late });
    await page.waitForTimeout(500);
    await dialog.getByRole('button', { name: /contenu$/u }).last().click();
    await expect(page.getByText('Un objet vient d’y être ajouté. Vérifiez le contenu, puis recommencez.')).toBeVisible();
    expect((await b.objects()).map(({ text }) => text).sort()).toEqual(['Arrivée', 'Dedans', 'Zone']);
  } finally { await context.close(); }
});

test('supprimer un tableau garni laisse la note posée dessus pendant la question', async ({ page, browser }) => {
  const table = `canevif/table\n${JSON.stringify([['Quoi', 'Qui'], ['Salle', 'Luc']])}`;
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -60, w: 60, h: 60, color: '#fff1a5' });
  const b = await open(page, [{ id: randomUUID(), type: 'table', text: table, x: -200, y: -100, w: 400, h: 200 }, note('Dessus', -180)]);
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await grantByApi(page, b.id, await registerByApi(other, 'Bruno'), 'editor');
    await other.goto('/');
    await page.mouse.click(...b.at(180, 80));
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await writeAs(other, b.id, { kind: 'create', object: note('Arrivée', 60) });
    await page.waitForTimeout(500);
    await dialog.getByRole('button', { name: /contenu$/u }).last().click();
    await expect(page.getByText('Un objet vient d’y être ajouté. Vérifiez le contenu, puis recommencez.')).toBeVisible();
    expect(await b.objects()).toHaveLength(3);
  } finally { await context.close(); }
});

test('hors connexion, couper une zone garnie parle de la connexion', async ({ page }) => {
  let live, down = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => { if (down) { socket.close(); return; } live = socket; socket.connectToServer(); });
  const b = await open(page, zoned());
  down = true;
  await live.close();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await page.mouse.click(...b.at(-230, -80));
  await page.keyboard.press('Control+x');
  await expect(page.getByText('Reconnectez le tableau avant de couper une zone et son contenu.')).toBeVisible();
});

test('au téléphone, la vue Kanban montre une date entière', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page, [{ id: randomUUID(), type: 'card', text: 'Carte', x: -100, y: -60, w: 200, h: 140, cardDueDate: '2026-12-20' }]);
  await choosePaletteCommand(page, 'Vue Kanban');
  const date = page.getByLabel(/^Échéance de/u).first();
  await expect(date).toBeVisible();
  expect((await date.boundingBox()).width).toBeGreaterThan(140);
});

test('retirer une colonne d’un planificateur verrouillé est refusé, et la page dit pourquoi', async ({ page }) => {
  const { zone, columns } = newPlanner({ x: -340, y: -200 }, randomUUID);
  const b = await open(page, []);
  const path = `/api/boards/${b.id}`;
  const { draftScope } = await (await page.request.get(path)).json();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const laid = await page.request.post(`${path}/scene-placements`, { headers: { 'X-Canevif-Account': user.id }, data: { id: randomUUID(), draftScope, action: 'place', scene: {
    objects: [zone, ...columns.map(({ gridArea, ...column }) => column)], gridAreas: columns.map(({ id: objectId }) => ({ objectId, noteIds: [] })) } } });
  expect(laid.status(), await laid.text()).toBe(201);
  await writeAs(page, b.id, { kind: 'update', objectId: zone.id, patch: { locked: true } });
  await page.waitForTimeout(400);
  const [first] = columns;
  await page.mouse.click(...b.at(first.x + first.w / 2, first.y + first.h - 12));
  await page.keyboard.press('Delete');
  await expect(page.getByText(/Le planificateur est verrouillé/u)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('planificateur.png') });
  const now = await b.objects();
  expect(now.filter(({ type }) => type === 'frame')).toHaveLength(columns.length + 1);
  expect(now.find(({ id }) => id === zone.id).w).toBe(zone.w);
});

// Constats laissés par les lots 112 et 126 : ce qu’« Annuler », « Coller » et « Déplacer » laissaient de travers.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, gridAreaByApi, openAtStartView, openBoardHistory, registerByApi, slowReceipts, undoReady, redoReady, withoutGuides } from './support.mjs';
import { item, pair } from './undo-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
test.beforeEach(async ({ page, context, browserName }) => {
  await withoutGuides(page);
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
});
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function alone(page, objects, grid) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Restes', objects } })).json();
  if (grid) await gridAreaByApi(page, board.id, grid.noteIds, grid.area);
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  return { id: board.id, at, read, texts: async () => (await read()).map(({ text }) => text).toSorted(),
    async undo() { await undoReady(page); await page.keyboard.press('Control+z'); }, async redo() { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}
const notes = texts => texts.map((text, index) => item('sticky', 0, 600 + index * 200, 160, 160, { text }));

test('la copie d’une grille, supprimée puis remise, s’annule encore', async ({ page }) => {
  const inside = notes(['Un', 'Deux']);
  const f = await alone(page, inside, { noteIds: inside.map(({ id }) => id), area: { x: -600, y: -300, w: 400, text: 'Grille' } });
  const before = await f.texts();
  await page.mouse.click(...f.at(-560, -320 + 30));
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await f.read()).length).toBe(6);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await f.read()).length).toBe(3);
  await f.undo();
  await expect.poll(async () => (await f.read()).length).toBe(6);
  await f.undo();
  await expect.poll(f.texts).toEqual(before);
});

test('un cercle sans fond ni texte laisse cliquer ce qu’il entoure', async ({ page }) => {
  const note = item('sticky', -80, -80, 160, 160, { text: 'Entouré' });
  const ring = item('ellipse', -200, -200, 400, 400, { fill: 'transparent', color: '#333333', layer: 5 });
  const f = await alone(page, [note, ring]);
  await page.mouse.move(...f.at(0, 40));
  await page.mouse.down();
  await page.mouse.move(...f.at(100, 40), { steps: 5 });
  await page.mouse.up();
  const place = async id => Math.round((await f.read()).find(object => object.id === id).x);
  await expect.poll(() => place(note.id)).toBeGreaterThan(-20);
  expect(await place(ring.id)).toBe(-200);
  // Par son bord, c’est le cercle qui se prend.
  await page.keyboard.press('Escape');
  await page.mouse.move(...f.at(0, -200));
  await page.mouse.down();
  await page.mouse.move(...f.at(0, -260), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await f.read()).find(({ id }) => id === ring.id).y)).toBeLessThan(-230);
});

test('une grille récupérée par le journal garde l’ordre de ses post-it', async ({ page }) => {
  const inside = notes(['un', 'deux', 'trois']);
  const f = await alone(page, inside, { noteIds: [inside[0].id, inside[2].id, inside[1].id], area: { x: -500, y: -200, w: 700, text: 'Grille' } });
  const order = async () => { const objects = await f.read(); return objects.find(({ gridArea }) => gridArea)?.gridArea.noteIds.map(id => objects.find(object => object.id === id)?.text); };
  expect(await order()).toEqual(['un', 'trois', 'deux']);
  await page.mouse.click(...f.at(0, 350));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  const ask = page.getByRole('dialog').getByRole('button', { name: 'Zone et son contenu' });
  await expect.poll(async () => { if (await ask.isVisible()) await ask.click(); return (await f.read()).length; }).toBe(0);
  await openBoardHistory(page);
  await page.getByRole('button', { name: /^Récupérer les 4 objets/u }).click();
  await expect.poll(async () => (await f.read()).length).toBe(4);
  await expect.poll(order).toEqual(['un', 'trois', 'deux']);
});

test('coller une image copiée du tableau dans un post-it ouvert n’y écrit pas « Sélection Canevif »', async ({ page }) => {
  const square = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAF0lEQVR4nAXBAQEAAACCIKb33EAkQxUHQdUHepwfNGcAAAAASUVORK5CYII=';
  const picture = item('image', -400, -80, 160, 160, { url: square });
  const note = item('sticky', 0, -80, 160, 160, { text: 'Garde' });
  const f = await alone(page, [picture, note]);
  await page.mouse.click(...f.at(-320, 0));
  await page.keyboard.press('Control+c');
  await page.mouse.dblclick(...f.at(80, 0));
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  expect((await f.read()).find(({ id }) => id === note.id).text).toBe('Garde');
});

test('couper un texte en gras puis coller aussitôt recolle ce texte', async ({ page }) => {
  const [old, text] = [item('sticky', -400, -80, 160, 160, { text: 'ancien' }), item('text', 0, -20, 200, 40, { text: 'gras' })];
  const f = await alone(page, [old, text]);
  await page.mouse.dblclick(...f.at(30, 0));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  await page.mouse.click(...f.at(-320, 0));
  await page.keyboard.press('Control+c');
  await page.mouse.click(...f.at(100, 0));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Control+x');
  await page.keyboard.press('Control+v');
  await expect.poll(f.texts).toEqual(['ancien', 'gras']);
  await page.waitForTimeout(700);
  expect(await f.texts()).toEqual(['ancien', 'gras']);
});

test('un post-it de la dernière rangée, coupé puis recollé, ne se retrouve pas sous un autre', async ({ page }) => {
  const inside = notes(['un', 'deux', 'trois']);
  const f = await alone(page, inside, { noteIds: [inside[0].id, inside[2].id, inside[1].id], area: { x: -300, y: -300, w: 400, text: 'Grille' } });
  const byText = async text => (await f.read()).find(object => object.text === text);
  const { x, y } = await byText('deux');
  await page.mouse.click(...f.at(x + 80, y + 80));
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await f.read()).length).toBe(3);
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await f.read()).length).toBe(4);
  const first = await byText('un');
  await page.mouse.click(...f.at(first.x + 80, first.y + 80));
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await f.read()).length).toBe(5);
  await page.waitForTimeout(400);
  const places = (await f.read()).filter(({ type }) => type === 'sticky').map(object => `${Math.round(object.x)}:${Math.round(object.y)}`);
  expect(new Set(places).size).toBe(places.length);
});

test('une grille et un post-it choisis ensemble se déplacent ensemble', async ({ page }) => {
  const inside = notes(['un', 'deux']);
  const loose = item('sticky', 200, -200, 160, 160, { text: 'libre' });
  const f = await alone(page, [...inside, loose], { noteIds: inside.map(({ id }) => id), area: { x: -500, y: -300, w: 400, text: 'Grille' } });
  const places = async () => Object.fromEntries((await f.read()).map(({ text, x, y }) => [text, [Math.round(x), Math.round(y)]]));
  const before = await places();
  await page.mouse.click(...f.at(0, 300));
  await page.keyboard.press('Control+a');
  const handle = await button(page, 'Déplacer la sélection').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + handle.height / 2 + 90, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => { const now = await places(); return Object.keys(before).map(text => [text, now[text][0] - before[text][0] > 30, now[text][1] - before[text][1] > 60]); })
    .toEqual(Object.keys(before).map(text => [text, true, true]));
  const moved = await places();
  for (const text of Object.keys(before)) expect([moved[text][0] - before[text][0], moved[text][1] - before[text][1]]).toEqual([moved.libre[0] - before.libre[0], moved.libre[1] - before.libre[1]]);
  await f.undo();
  await expect.poll(places).toEqual(before);
});

for (const change of ['supprimé', 'complété', 'groupé', 'déplacé', 'déplacé pendant une coupure', 'mis au premier plan pendant une coupure']) test(`changer de type s’annule quand quelqu’un a ${change} un des objets`, async ({ page, browser, baseURL }) => {
  const link = await slowReceipts(page);
  const objects = [-400, -150, 100].map((x, index) => item('sticky', x, -80, 160, 160, { text: `Note ${index}` }));
  const f = await pair({ page, browser, baseURL }, objects);
  try {
    await page.mouse.click(...f.at(400, 300));
    await page.keyboard.press('Control+a');
    await button(page, 'Changer de type').click();
    await page.getByRole('menuitem', { name: 'Paragraphe', exact: true }).click();
    await expect.poll(async () => (await f.read()).map(({ type }) => type)).toEqual(['text', 'text', 'text']);
    await undoReady(page);
    if (change.includes('coupure')) await link.down();
    await f.write(change === 'supprimé' ? { kind: 'delete', objectId: objects[1].id } : change === 'groupé' ? { kind: 'update', objectId: objects[1].id, patch: { groupId: randomUUID() } } : change.startsWith('mis au') ? { kind: 'update', objectId: objects[1].id, patch: { layer: 5 } } : change.startsWith('déplacé') ? { kind: 'update', objectId: objects[1].id, patch: { y: 200 } }
      : { kind: 'update', objectId: objects[1].id, patch: { text: 'Note 1, complétée' }, expectedText: 'Note 1' });
    if (change.includes('coupure')) { link.up(); await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 }); }
    await f.undo();
    await expect.poll(async () => (await f.read()).filter(({ id }) => id !== objects[1].id).map(({ type }) => type)).toEqual(['sticky', 'sticky']);
    if (change === 'complété') expect((await f.read()).find(({ id }) => id === objects[1].id).text).toBe('Note 1, complétée');
  } finally { await f.close(); }
});

for (const change of ['supprimé', 'complété']) test(`« Tout remplacer » s’annule quand quelqu’un a ${change} un des textes`, async ({ page, browser, baseURL }) => {
  const objects = [-400, -150, 100].map((x, index) => item('sticky', x, -80, 160, 160, { text: `plan ${index}` }));
  const f = await pair({ page, browser, baseURL }, objects);
  try {
    const outline = page.getByRole('complementary', { name: 'Rechercher' });
    await page.keyboard.press('Control+f');
    await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('plan');
    await button(outline, 'Remplacer du texte').click();
    await outline.getByRole('textbox', { name: 'Remplacer par', exact: true }).fill('projet');
    await button(outline, 'Tout remplacer').click();
    await expect.poll(async () => (await f.read()).map(({ text }) => text)).toEqual(['projet 0', 'projet 1', 'projet 2']);
    await f.write(change === 'supprimé' ? { kind: 'delete', objectId: objects[1].id } : { kind: 'update', objectId: objects[1].id, patch: { text: 'projet 1, complété' }, expectedText: 'projet 1' });
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(400, 300));
    await f.undo();
    await expect.poll(async () => (await f.read()).filter(({ id }) => id !== objects[1].id).map(({ text }) => text)).toEqual(['plan 0', 'plan 2']);
    if (change === 'complété') expect((await f.read()).find(({ id }) => id === objects[1].id).text).toBe('projet 1, complété');
  } finally { await f.close(); }
});

test('après une coupure, changer de type s’annule encore pour tous', async ({ page, browser, baseURL }) => {
  const link = await slowReceipts(page);
  const objects = [-400, -150, 100].map((x, index) => item('sticky', x, -80, 160, 160, { text: `Note ${index}` }));
  const other = item('sticky', 350, -80, 160, 160, { text: 'Ailleurs' });
  const f = await pair({ page, browser, baseURL }, [...objects, other]);
  try {
    // Déplacé par quelqu’un d’autre avant la conversion : ce n’est pas une raison de le laisser au retour.
    await f.write({ kind: 'update', objectId: objects[0].id, patch: { y: -90 } });
    await expect.poll(async () => (await f.read()).find(({ id }) => id === objects[0].id).y).toBe(-90);
    for (const [index, { x }] of objects.entries()) { if (index) await page.keyboard.down('Shift'); await page.mouse.click(...f.at(x + 80, 0)); }
    await page.keyboard.up('Shift');
    await button(page, 'Changer de type').click();
    await page.getByRole('menuitem', { name: 'Paragraphe', exact: true }).click();
    const types = async () => (await f.read()).map(({ type }) => type).sort();
    await expect.poll(types).toEqual(['sticky', 'text', 'text', 'text']);
    await undoReady(page);
    await link.down();
    await f.write({ kind: 'update', objectId: other.id, patch: { x: 380 } });
    link.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await f.undo();
    await expect.poll(types).toEqual(['sticky', 'sticky', 'sticky', 'sticky']);
  } finally { await f.close(); }
});

test('changer de type, confirmé après une coupure, s’annule encore', async ({ page, browser, baseURL }) => {
  const link = await slowReceipts(page);
  const objects = [-400, -150, 100].map((x, index) => item('sticky', x, -80, 160, 160, { text: `Note ${index}` }));
  const other = item('sticky', 350, -80, 160, 160, { text: 'Ailleurs' });
  const f = await pair({ page, browser, baseURL }, [...objects, other]);
  try {
    for (const [index, { x }] of objects.entries()) { if (index) await page.keyboard.down('Shift'); await page.mouse.click(...f.at(x + 80, 0)); }
    await page.keyboard.up('Shift');
    // Le serveur enregistre, mais la page n’en apprend rien avant la coupure.
    link.hold();
    await page.route('**/object-conversion', async route => { await route.fetch(); await route.abort(); }, { times: 2 });
    await button(page, 'Changer de type').click();
    await page.getByRole('menuitem', { name: 'Paragraphe', exact: true }).click();
    const types = async () => (await f.read()).map(({ type }) => type).sort();
    await expect.poll(types).toEqual(['sticky', 'text', 'text', 'text']);
    await expect(button(page, 'Confirmer la conversion')).toBeVisible();
    await link.down();
    await f.write({ kind: 'update', objectId: other.id, patch: { x: 380 } });
    link.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await button(page, 'Confirmer la conversion').click();
    await undoReady(page);
    await f.undo();
    await expect.poll(types).toEqual(['sticky', 'sticky', 'sticky', 'sticky']);
  } finally { await f.close(); }
});

test('une grille choisie avec ses seuls post-it se déplace aussi', async ({ page }) => {
  const inside = notes(['un', 'deux']);
  const f = await alone(page, inside, { noteIds: inside.map(({ id }) => id), area: { x: -500, y: -300, w: 400, text: 'Grille' } });
  const place = async () => { const { x, y } = (await f.read()).find(({ gridArea }) => gridArea); return [x, y]; };
  const [x, y] = await place();
  await page.mouse.click(...f.at(0, 300));
  await page.keyboard.press('Control+a');
  const handle = await button(page, 'Déplacer la sélection').boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x + 70, handle.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => { const now = await place(); return now[0] > x + 30 && now[1] > y + 60; }).toBe(true);
});

for (const mark of ['Surligner en bleu', 'Gras']) test(`un post-it mis en forme (${mark}), dupliqué puis vidé : tout s’annule et se rétablit`, async ({ page }) => {
  const f = await alone(page, [item('sticky', -300, -80, 160, 160, { text: 'Une idée' })]);
  const texts = async () => (await f.read()).map(({ text }) => text ?? '');
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await page.mouse.click(...f.at(-220, 0));
  if (mark === 'Gras') await button(bar, mark).click();
  else { await button(bar, 'Format du texte').click(); await button(page, mark).click(); await page.keyboard.press('Escape'); }
  await undoReady(page);
  await page.keyboard.press('Control+d');
  await expect.poll(texts).toEqual(['Une idée', 'Une idée']);
  await undoReady(page);
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu').first(), 'Vider le contenu');
  await expect.poll(async () => (await texts()).sort()).toEqual(['', 'Une idée']);
  await f.undo();
  await expect.poll(texts).toEqual(['Une idée', 'Une idée']);
  await f.undo();
  await expect.poll(texts).toEqual(['Une idée']);
  await f.redo();
  await expect.poll(texts).toEqual(['Une idée', 'Une idée']);
  await f.redo();
  await expect.poll(async () => (await texts()).sort()).toEqual(['', 'Une idée']);
});

test('une copie mise en forme s’annule encore quand le retour d’un autre post-it a renuméroté les rangs', async ({ page }) => {
  // « Dessous » tient déjà l’original : la copie s’y pose aussi. Ctrl+D évite les autres voisins.
  const f = await alone(page, [item('sticky', 60, 100, 160, 160, { text: 'Au fond' }), item('sticky', -280, -110, 420, 320, { text: 'Dessous' }), item('sticky', -250, -80, 160, 160, { text: 'Une idée' })]);
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await page.mouse.click(...f.at(-170, 0));
  await button(bar, 'Format du texte').click();
  await button(page, 'Surligner en bleu').click();
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+d');
  await expect.poll(f.texts).toEqual(['Au fond', 'Dessous', 'Une idée', 'Une idée']);
  await undoReady(page);
  await page.mouse.click(...f.at(40, 160));
  await page.keyboard.press('Delete');
  await expect.poll(f.texts).toEqual(['Au fond', 'Une idée', 'Une idée']);
  await f.undo();
  await expect.poll(f.texts).toEqual(['Au fond', 'Dessous', 'Une idée', 'Une idée']);
  // Remis entre deux post-it qui le chevauchent, il décale le rang de la copie.
  await expect.poll(async () => (await f.read()).filter(({ text, x, layer }) => text === 'Une idée' && x !== -250 && layer !== undefined).length).toBe(1);
  await f.undo();
  await expect.poll(f.texts).toEqual(['Au fond', 'Dessous', 'Une idée']);
  await f.redo();
  await expect.poll(f.texts).toEqual(['Au fond', 'Dessous', 'Une idée', 'Une idée']);
});

test('coller puis couper aussitôt met dans le presse-papiers ce qui vient d’être coupé', async ({ page }) => {
  const [first, second] = [item('text', -400, -20, 200, 40, { text: 'premier' }), item('text', 0, -20, 200, 40, { text: 'second' })];
  const f = await alone(page, [first, second]);
  for (const x of [-370, 30]) {
    await page.mouse.dblclick(...f.at(x, 0));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  }
  await undoReady(page);
  await page.mouse.click(...f.at(-320, 0));
  await page.keyboard.press('Control+c');
  await page.mouse.click(...f.at(100, 0));
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+x');
  await page.waitForTimeout(1200);
  const left = await f.texts();
  await page.mouse.click(...f.at(300, 250));
  await page.keyboard.press('Control+v');
  // Ce qui a quitté le tableau revient, quel que soit l’objet que la touche a visé.
  await expect.poll(f.texts).toHaveLength(left.length + 1);
  const gone = ['premier', 'premier', 'second'].filter((text, index, all) => left.filter(one => one === text).length < all.filter(one => one === text).length)[0];
  await expect.poll(f.texts).toEqual([...left, gone].sort());
});

test('la copie d’un tableau de cellules, supprimée puis remise, s’annule et se rétablit encore', async ({ page }) => {
  const f = await alone(page, [item('table', -300, -200, 300, 120, { text: 'a\tb\nc\td' })]);
  const count = expected => expect.poll(async () => (await f.read()).length).toBe(expected);
  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+d');
  await count(2);
  await page.keyboard.press('Delete');
  await count(1);
  await f.undo();
  await count(2);
  await f.undo();
  await count(1);
  expect((await f.read())[0].x).toBe(-300);
  await f.redo();
  await count(2);
  await f.undo();
  await count(1);
});

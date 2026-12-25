import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, everythingConfirmed, openBoard, undoOf, viewport } from './slow-support.mjs';
import { choosePaletteCommand, grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

const cell = page => page.getByTestId('table-cell-editor');

test('un objet se saisit là où il est affiché, même quand son déplacement attend encore', async ({ page }) => {
  const { drag, moved, receipts, settle, step, canvas } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await drag([-230, 90], [-230, 260]);
  // Le groupe est affiché 170 plus bas, rien n’est encore parti : la prise suivante se fait à cet endroit.
  await drag([-230, 260], [-180, 330]);
  await settle(moved, [60, 240]);
  for (const expected of [[10, 170], [10, 0], [0, 0]]) {
    await canvas.press('Control+z');
    await settle(moved, expected);
  }
});

test('des flèches retenues puis un glissement arrivent dans l’ordre, au point affiché', async ({ page }) => {
  const { canvas, drag, moved, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowDown', [0, 10]);
  await canvas.press('Shift+ArrowDown');
  await canvas.press('Shift+ArrowDown');
  // Trois pas affichés, un seul envoyé.
  expect(await moved()).toEqual([0, 10]);
  await drag([-230, 45], [-230, 245]);
  await settle(moved, [0, 230]);
  await canvas.press('Control+z');
  await settle(moved, [0, 30]);
});

test('dézoomer ou déplacer la vue pendant l’attente ne change pas le geste retenu', async ({ page }) => {
  const { at, drag, moved, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowDown', [0, 10]);
  await drag([-230, 60], [-230, 67]);
  await page.mouse.move(...at(0, 250));
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 1500);
  await page.keyboard.up('Control');
  await page.mouse.wheel(0, 60);
  // À cette échelle, sept unités ne feraient plus qu’un clic.
  await settle(moved, [0, 17]);
});

test('une cellule ouverte pendant l’attente d’un geste garde sa saisie', async ({ page }) => {
  const table = { id: randomUUID(), type: 'table', x: -240, y: -300, w: 480, h: 180,
    text: `canevif/table\n${JSON.stringify([['Nom', 'Statut'], ['Accueil', ''], ['Paiement', '']])}` };
  const { at, drag, moved, noted, receipts, settle, step } = await openBoard(page, undefined, [table]);
  receipts.hold();
  await step('Shift+ArrowDown', [0, 10]);
  await drag([-230, 60], [-230, 260]);
  await page.mouse.dblclick(...at(120, -210));
  await expect(cell(page)).toBeFocused();
  await page.keyboard.type('En cours');
  await settle(moved, [0, 210]);
  await expect(cell(page)).toBeFocused();
  await page.keyboard.type(' demain');
  await page.keyboard.press('Escape');
  await expect(cell(page)).toHaveCount(0);
  await settle(async () => (await noted(undefined, table.id)).text.includes('En cours demain'), true);
});

test('une flèche pressée juste après un déverrouillage déplace la sélection', async ({ page }) => {
  const { canvas, each, moved, receipts, settle } = await openBoard(page);
  await canvas.press('Control+Shift+l');
  await expect.poll(() => each('locked')).toEqual([true, true]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await canvas.press('Control+Shift+l');
  await canvas.press('Shift+ArrowRight');
  await settle(moved, [10, 0]);
  expect(await each('locked')).toEqual([false, false]);
});

/** Presse `Maj`+`→` dans la page à l’instant voulu, avant tout nouvel affichage : trop court pour une touche venue de l’essai. */
const armArrow = (page, moment) => page.evaluate(moment => {
  const press = () => {
    // L’essai ne vaut que si l’écran montre encore le verrou.
    window.stillLocked = Boolean(document.querySelector('button[aria-label^="Déverrouiller"]'));
    document.querySelector('[data-testid="board-canvas"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }));
  };
  window.arrowPresses = 0;
  // Quelques tours laissent la page traiter la nouvelle, sans lui laisser le temps d’afficher.
  const once = async () => { for (let turn = 0; turn < 300; turn++) await null; if (!window.arrowPresses++) press(); };
  if (moment === 'réponse') {
    const { json, text } = Response.prototype;
    for (const [name, read] of Object.entries({ json, text })) Response.prototype[name] = async function () {
      const value = await read.call(this);
      if (this.url.endsWith('/object-lock')) void once();
      return value;
    };
  } else window.afterLive = once;
}, moment);

/** Prévient `afterLive` dès que la page a lu un déverrouillage venu du direct. */
const watchLive = page => page.addInitScript(() => {
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, ...rest) {
    if (type !== 'message' || !(this instanceof WebSocket) || typeof listener !== 'function') return listen.call(this, type, listener, ...rest);
    return listen.call(this, type, function (event) {
      listener.call(this, event);
      if (window.afterLive && String(event.data).includes('"locked":false')) window.afterLive();
    }, ...rest);
  };
});

for (const moment of ['réponse', 'direct']) {
  test(`une flèche pressée entre la ${moment === 'réponse' ? 'réponse du déverrouillage' : 'nouvelle du déverrouillage'} et son affichage déplace la sélection`, async ({ page }) => {
    await watchLive(page);
    const { canvas, each, moved, receipts, settle } = await openBoard(page);
    await canvas.press('Control+Shift+l');
    await expect.poll(() => each('locked')).toEqual([true, true]);
    await expect(undoOf(page)).toBeEnabled();
    receipts.hold();
    if (moment === 'réponse') await armArrow(page, moment);
    const answered = page.waitForResponse(response => response.url().endsWith('/object-lock'));
    await canvas.press('Control+Shift+l');
    if (moment === 'direct') {
      // La réponse est affichée ; seule la nouvelle du direct manque.
      await (await answered).finished();
      await expect.poll(() => receipts.waiting('ops')).toBeGreaterThan(0);
      await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
      await armArrow(page, moment);
      receipts.confirm();
    }
    await expect.poll(() => page.evaluate(() => window.arrowPresses)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.stillLocked)).toBe(true);
    await settle(moved, [10, 0]);
    expect(await each('locked')).toEqual([false, false]);
  });
}

test('une flèche pressée après le déverrouillage d’un seul post-it par un éditeur le déplace', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const owner = await peer.newPage();
    await registerByApi(owner, 'Bruno Propriétaire');
    const note = { id: randomUUID(), type: 'sticky', text: 'Seul', x: -60, y: 0, w: 120, h: 120 };
    const created = await owner.request.post('/api/boards/import', { data: { name: 'Verrou d’un éditeur', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board: { id } } = await created.json();
    await page.setViewportSize(viewport);
    const writes = [];
    const receipts = await slowReceipts(page, message => { if (message.type.startsWith('op')) writes.push(message); });
    await grantByApi(owner, id, await registerByApi(page, 'Anne Éditrice'), 'editor');
    await openAtStartView(page, id, undefined, owner);
    const saved = async () => (await (await owner.request.get('/api/boards/' + id)).json()).objects[0];
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 90);
    await canvas.focus();
    await canvas.press('Control+Shift+l');
    await expect.poll(async () => (await saved()).locked).toBe(true);
    await expect(page.locator('button[aria-label^="Déverrouiller"]').first()).toBeVisible();
    receipts.hold();
    await canvas.press('Control+Shift+l');
    await expect.poll(async () => Boolean((await saved()).locked)).toBe(false);
    await expect(page.locator('button[aria-label^="Déverrouiller"]').first()).toBeVisible();
    await canvas.press('Shift+ArrowRight');
    await expect.poll(async () => { receipts.confirm(); return (await saved()).x; }).toBe(note.x + 10);
  } finally { await peer.close(); }
});

test('le déverrouillage fait par une autre personne laisse la flèche faire défiler la vue', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    await watchLive(page);
    const { apart, canvas, id, noted, pick, writes } = await openBoard(page, member);
    await guest.goto('/');
    await pick(apart);
    await canvas.press('Control+Shift+l');
    await expect.poll(async () => (await noted('À part')).locked).toBe(true);
    await everythingConfirmed(page);
    const before = writes.length;
    await armArrow(page, 'direct');
    await writeAs(guest, id, { kind: 'update', objectId: apart.id, patch: { locked: false } });
    await expect.poll(() => page.evaluate(() => window.arrowPresses)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.stillLocked)).toBe(true);
    await expect(page.locator('button[aria-label^="Verrouiller"]').first()).toBeVisible();
    expect(writes.slice(before)).toEqual([]);
    expect((await noted('À part')).x).toBe(apart.x);
    // Une fois le changement affiché, la même flèche déplace la note.
    await canvas.press('Shift+ArrowRight');
    await expect.poll(async () => (await noted('À part')).x).toBe(apart.x + 10);
  } finally { await peer.close(); }
});

test('le titre d’une zone saisi pendant l’attente survit à la couleur choisie par une autre personne', async ({ browser, page }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -320, y: -300, w: 500, h: 260, fill: '#ffffff' };
  const inside = { id: randomUUID(), type: 'sticky', text: 'Dedans', x: -280, y: -260, w: 120, h: 120, frameParentId: area.id };
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { at, canvas, id, noted, receipts, settle } = await openBoard(page, member, [area, inside]);
    await guest.goto('/');
    const zone = () => noted(undefined, area.id);
    const [paper, title] = [[area.x + 420, area.y + 60], [area.x + 40, area.y - 14]];
    await page.mouse.click(...at(...paper));
    receipts.hold();
    // La zone et son contenu partent en un lot, dont la réponse tarde.
    await canvas.press('Shift+ArrowRight');
    await expect.poll(async () => (await zone()).x).toBe(area.x + 10);
    await page.mouse.dblclick(...at(...title));
    await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Décisions');
    await page.mouse.click(...at(420, 300));
    await expect(page.locator('.canevif-canvas__editor')).toHaveCount(0);
    await writeAs(guest, id, { kind: 'update', objectId: area.id, patch: { fill: '#fff3bf' } });
    await expect.poll(async () => (await zone()).fill).toBe('#fff3bf');
    expect((await zone()).text).toBe('Idées');
    await settle(async () => (await zone()).text, 'Décisions');
  } finally { await peer.close(); }
});

test('un post-it rangé à l’instant se reprend dans sa case, avant la confirmation de la grille', async ({ page }) => {
  const free = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -330, w: 100, h: 100 });
  const [first, second] = [free('Un', -300), free('Deux', -170)];
  const { drag, noted, read, receipts, settle } = await openBoard(page, undefined, [first, second]);
  await choosePaletteCommand(page, 'Zone en grille');
  const grid = async () => (await read()).find(object => object.gridArea);
  const order = async () => (await grid())?.gridArea.noteIds;
  await expect.poll(order).toEqual([]);
  await expect(undoOf(page)).toBeEnabled();
  const { x, y } = await grid();
  await drag([first.x + 50, first.y + 50], [x + 60, y + 40]);
  await expect.poll(order).toEqual([first.id]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await drag([second.x + 50, second.y + 50], [x + 300, y + 40]);
  await expect.poll(order).toEqual([first.id, second.id]);
  // La page montre déjà la case, sans avoir reçu la confirmation : c’est bien « Deux » qui est repris.
  const placed = await noted('Deux');
  await drag([placed.x + 50, placed.y + 50], [x + 25, placed.y + 50]);
  await settle(order, [second.id, first.id]);
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, everythingConfirmed, openBoard, undoOf } from './slow-support.mjs';
import { registerByApi, writeAs } from './support.mjs';

const byOthers = page => page.getByText('Commande non appliquée : une autre personne a modifié cet objet entre-temps.', { exact: true });
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });

/** Un second compte, qui écrit pendant que les réponses de la première page tardent. */
const shared = (title, scenario) => test(title, async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const open = async (extra, textFormats) => {
      const board = await openBoard(page, member, extra, textFormats);
      await guest.goto('/');
      return { ...board, theirs: body => writeAs(guest, board.id, body) };
    };
    await scenario({ page, open });
  } finally { await peer.close(); }
});

/** Livre d’un coup tout ce qui attend : les messages arrivent pendant que la page est occupée, qui les lit ensuite d’affilée. */
async function deliverTogether(page, receipts) {
  const busy = page.evaluate(() => { const end = performance.now() + 400; while (performance.now() < end); });
  await new Promise(resolve => { setTimeout(resolve, 100); });
  receipts.resume();
  await busy;
}

const zone = more => ({ id: randomUUID(), type: 'frame', text: 'Idées', x: -320, y: -330, w: 420, h: 240, fill: '#ffffff', ...more });
const inside = area => ({ id: randomUUID(), type: 'sticky', text: 'Dedans', x: area.x + 20, y: area.y + 40, w: 120, h: 120, frameParentId: area.id });

test('la copie retenue d’une note laisse à la personne les objets choisis depuis, et « Suppr » n’efface qu’eux', async ({ page }) => {
  const { apart, canvas, drag, left, noted, pick, read, receipts } = await openBoard(page);
  await pick(apart);
  receipts.hold();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(async () => (await noted('À part')).x).toBe(apart.x + 10);
  await page.keyboard.down('Alt');
  await drag([apart.x + 70, 90], [apart.x + 70, 290]);
  await page.keyboard.up('Alt');
  await pick(left);
  await canvas.press('Delete');
  receipts.resume();
  await expect.poll(async () => (await read()).map(({ text, y }) => [text, y])).toEqual([['À part', 0], ['À part', 200]]);
  await everythingConfirmed(page);
  await expect(bar(page)).toHaveCount(0);
});

for (const [change, write, left] of [
  ['réécrit', async (theirs, objectId) => { await theirs({ kind: 'update', objectId, patch: { text: 'Plan de Bruno' } }); }, 'Plan de Bruno'],
  ['verrouille', async (theirs, objectId) => { await theirs({ kind: 'update', objectId, patch: { locked: true } }); }, 'Idées'],
  ['supprime', async (theirs, objectId, content) => { for (const id of [content, objectId]) await theirs({ kind: 'delete', objectId: id }); }, undefined],
]) shared(`un titre retenu est rendu à son auteur quand une autre personne ${change} la zone`, async ({ page, open }) => {
  const area = zone(), content = inside(area);
  const { at, canvas, noted, receipts, theirs } = await open([area, content]);
  const title = async () => (await noted(undefined, area.id))?.text;
  // Bruno écrit avant Anne : la confirmation qu’elle attend arrive après ce changement. Dans l’autre ordre, son titre pourrait partir entre
  // les deux messages, et le dernier écrit l’emporterait.
  const first = change === 'réécrit';
  await page.mouse.click(...at(area.x + 380, area.y + 200));
  receipts.hold();
  if (first) await write(theirs, area.id, content.id);
  await canvas.press('Shift+ArrowRight');
  await expect.poll(async () => (await noted(undefined, area.id)).x).toBe(area.x + 10);
  await page.mouse.dblclick(...at(area.x + 40, area.y - 14));
  await expect(page.locator('.monapp-canvas__editor')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Décisions');
  await page.mouse.click(...at(420, 300));
  await expect(page.locator('.monapp-canvas__editor')).toHaveCount(0);
  if (!first) await write(theirs, area.id, content.id);
  await expect.poll(title).toBe(left);
  // Le déplacement d’Anne et ce que Bruno a écrit doivent arriver ensemble : la page ne peut pas deviner un changement encore en route.
  await expect.poll(() => ['ops', 'op'].map(type => receipts.waiting(type))).toEqual([1, change === 'supprime' ? 2 : 1]);
  await deliverTogether(page, receipts);
  const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
  await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Décisions');
  await expect(returned).toContainText('Texte non enregistré');
  expect(await title()).toBe(left);
});

shared('un texte déjà parti quand la page apprend la suppression de l’objet est rendu à son auteur', async ({ page, open }) => {
  const { apart, at, receipts, theirs } = await open();
  receipts.hold();
  await theirs({ kind: 'delete', objectId: apart.id });
  await page.mouse.dblclick(...at(apart.x + 60, apart.y + 60));
  await expect(page.locator('.monapp-canvas__editor')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('À garder');
  await page.mouse.click(...at(420, 300));
  await expect(page.locator('.monapp-canvas__editor')).toHaveCount(0);
  receipts.resume();
  const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
  await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('À garder');
  await expect(returned).toContainText('Texte non enregistré : cet objet a été supprimé');
});

shared('agrandir un objet qu’une autre personne vient de déplacer ne le ramène pas à son ancienne place', async ({ page, open }) => {
  const { apart, at, noted, pick, receipts, theirs } = await open();
  const place = async () => { const { x, y, w, h } = await noted(undefined, apart.id); return [x, y, w, h]; };
  await pick(apart);
  await page.mouse.move(...at(apart.x + apart.w, apart.y + apart.h));
  await page.mouse.down();
  await page.mouse.move(...at(apart.x + apart.w + 60, apart.y + apart.h + 60), { steps: 5 });
  receipts.hold();
  await theirs({ kind: 'update', objectId: apart.id, patch: { x: apart.x, y: apart.y + 200 } });
  // Le déplacement est arrivé sur la page avant le relâchement.
  await expect.poll(() => receipts.waiting('op')).toBe(1);
  await deliverTogether(page, receipts);
  await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await page.mouse.up();
  await expect(page.getByText('L’objet a changé. Reprenez le redimensionnement.', { exact: true })).toBeVisible();
  expect(await place()).toEqual([apart.x, apart.y + 200, 120, 120]);
});

shared('« Gras » retenu ne retire pas le gras qu’une autre personne vient de mettre', async ({ page, open }) => {
  const { each, left, receipts, right, step, theirs } = await open();
  // Bruno, puis Anne : sa commande attend une confirmation qui arrive après le changement de Bruno.
  receipts.hold();
  for (const { id } of [left, right]) await theirs({ kind: 'update', objectId: id, patch: { fontWeight: 'bold' } });
  await step('Shift+ArrowRight', [10, 0]);
  await button(bar(page), 'Gras').click();
  receipts.resume();
  await expect(byOthers(page)).toBeVisible();
  expect(await each('fontWeight')).toEqual(['bold', 'bold']);
});

shared('un glissement retenu s’abandonne si une autre personne a modifié l’un des objets, et l’écran revient à leur place', async ({ page, open }) => {
  const { drag, each, moved, receipts, right, step, theirs } = await open();
  receipts.hold();
  await theirs({ kind: 'update', objectId: right.id, patch: { fill: '#fff3bf' } });
  await step('Shift+ArrowRight', [10, 0]);
  await drag([-230, 90], [-230, 290]);
  receipts.resume();
  await expect(byOthers(page)).toBeVisible();
  await everythingConfirmed(page);
  expect(await moved()).toEqual([10, 0]);
  expect(await each('fill')).toEqual([null, '#fff3bf']);
  // Le groupe se reprend là où il est revenu.
  await drag([-230, 90], [-230, -110]);
  await expect.poll(moved).toEqual([10, -200]);
});

test('un post-it posé sur une zone dont le déplacement attend part avec elle, pas celui posé à son ancienne place', async ({ page }) => {
  const area = zone({ x: -560, y: -330, w: 300, h: 220 });
  const { at, canvas, drag, noted, read, receipts, settle } = await openBoard(page, undefined, [area, inside(area)]);
  const corner = async () => { const { x, y } = await noted(undefined, area.id); return [x, y]; };
  const create = async (x, y, text) => {
    const known = new Set((await read()).map(({ id }) => id));
    await page.mouse.dblclick(...at(x, y));
    await expect(page.locator('.monapp-canvas__editor')).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    let note;
    await expect.poll(async () => { note = (await read()).find(({ id }) => !known.has(id)); return note && (note.frameParentId ?? null); }).toBeNull();
    return note;
  };
  await page.mouse.click(...at(area.x + 280, area.y + 200));
  receipts.hold();
  await canvas.press('Shift+ArrowDown');
  await expect.poll(corner).toEqual([area.x, area.y + 10]);
  await drag([area.x + 280, area.y + 200], [area.x + 820, area.y + 200]);
  // La zone est affichée 540 plus à droite ; son déplacement attend encore.
  const here = await create(area.x + 540 + 190, area.y + 120, 'Sur la zone');
  const there = await create(area.x + 190, area.y + 120, 'Ancienne place');
  await settle(corner, [area.x + 540, area.y + 10]);
  await settle(async () => (await noted('Sur la zone'))?.frameParentId, area.id);
  expect(await noted('Sur la zone')).toMatchObject({ x: here.x, y: here.y });
  await settle(async () => Boolean(await noted('Ancienne place')), true);
  const { x, y, frameParentId } = await noted('Ancienne place');
  expect([x, y, frameParentId ?? null]).toEqual([there.x, there.y, null]);
});

test('« Déplacer la note » place la note même quand un rangement en grille s’enregistre encore', async ({ page }) => {
  const free = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -330, w: 100, h: 100 });
  const note = free('Un', -300);
  const { at, drag, noted, read, receipts, settle } = await openBoard(page, undefined, [note]);
  await button(page, 'Tableaux et zones').click();
  await button(page.locator('#tables-panel'), 'Zone en grille').click();
  const grid = async () => (await read()).find(object => object.gridArea);
  await expect.poll(async () => (await grid())?.gridArea.noteIds).toEqual([]);
  // La page montre la grille : sa création s’annule.
  await expect(undoOf(page)).toBeEnabled();
  const { x, y } = await grid();
  receipts.hold();
  await drag([note.x + 50, note.y + 50], [x + 60, y + 40]);
  await expect.poll(async () => (await grid()).gridArea.noteIds).toEqual([note.id]);
  const placed = await noted('Un');
  await page.mouse.click(...at(placed.x + 50, placed.y + 80));
  await button(bar(page), 'Déplacer la note').click();
  await page.mouse.move(...at(420, 260));
  await page.mouse.click(...at(420, 300));
  await settle(async () => (await grid()).gridArea.noteIds, []);
  const { x: noteX, w } = await noted('Un');
  expect(Math.round(noteX + w / 2)).toBe(420);
});

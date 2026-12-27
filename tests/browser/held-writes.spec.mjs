// Ce qu’une personne fait pendant une coupure n’efface plus ce qu’une autre a fait entre-temps, et ne se perd plus sans un mot.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const note = (x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: -80, w: 160, h: 160, text: 'Note', color: '#fff1a5', ...fields });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });

async function pair({ page, browser, baseURL }, objects) {
  const link = await slowReceipts(page);
  await registerByApi(page, 'Olga Propriétaire');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Coupure', objects } })).json();
  const context = await browser.newContext({ baseURL });
  const bob = await context.newPage();
  const email = await registerByApi(bob, 'Bob Direct');
  await grantByApi(page, board.id, email, 'editor');
  await openAtStartView(page, board.id);
  await bob.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const read = async () => (await (await bob.request.get(`/api/boards/${board.id}`)).json()).objects;
  return { board, link, bob, email, at, read, write: body => writeAs(bob, board.id, body), close: () => context.close(),
    async drag(from, dx, dy) { await page.mouse.move(...at(...from)); await page.mouse.down(); await page.mouse.move(...at(from[0] + dx, from[1] + dy), { steps: 5 }); await page.mouse.up(); },
    async back() { link.up(); await live(page); } };
}

test('trois post-it supprimés hors ligne : celui qu’une autre personne a récrit reste, et la page le dit', async ({ page, browser, baseURL }) => {
  const notes = [note(-300), note(-100), note(100)];
  const f = await pair({ page, browser, baseURL }, notes);
  try {
    await f.link.down();
    await page.mouse.click(...f.at(-220));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await f.write({ kind: 'update', objectId: notes[1].id, patch: { text: 'Récrit par Bob' }, expectedText: 'Note' });
    await f.back();
    await expect(page.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible();
    await expect.poll(async () => (await f.read()).map(({ text }) => text)).toEqual(['Récrit par Bob']);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await f.read()).map(({ text }) => text).sort()).toEqual(['Note', 'Note', 'Récrit par Bob']);
  } finally { await f.close(); }
});

test('déplacé hors ligne : un objet déplacé ou verrouillé par une autre personne reste à sa place, un texte récrit suit le déplacement', async ({ page, browser, baseURL }) => {
  const [moved, locked, written] = [note(-500), note(-100), note(300)];
  const f = await pair({ page, browser, baseURL }, [moved, locked, written]);
  try {
    await f.link.down();
    for (const { x } of [moved, locked, written]) { await f.drag([x + 80, 0], 20, 200); await page.keyboard.press('Escape'); }
    await f.write({ kind: 'update', objectId: moved.id, patch: { x: -480, y: -320 } });
    await f.write({ kind: 'update', objectId: locked.id, patch: { locked: true } });
    await f.write({ kind: 'update', objectId: written.id, patch: { text: 'Bob' }, expectedText: 'Note' });
    await f.back();
    await expect(page.getByText('2 objets ont changé depuis votre geste', { exact: false })).toBeVisible();
    const places = async () => Object.fromEntries((await f.read()).map(({ id, y, text }) => [id, [Math.sign(y), text]]));
    await expect.poll(places).toEqual({ [moved.id]: [-1, 'Note'], [locked.id]: [-1, 'Note'], [written.id]: [1, 'Bob'] });
  } finally { await f.close(); }
});

test('supprimé hors ligne, verrouillé entre-temps : l’objet reste', async ({ page, browser, baseURL }) => {
  const target = note(-80);
  const f = await pair({ page, browser, baseURL }, [target]);
  try {
    await f.link.down();
    await page.mouse.click(...f.at(0));
    await page.keyboard.press('Delete');
    await f.write({ kind: 'update', objectId: target.id, patch: { locked: true } });
    await f.back();
    await expect(page.getByText('Une autre personne a verrouillé cet objet depuis votre geste', { exact: false })).toBeVisible();
    expect((await f.read()).length).toBe(1);
  } finally { await f.close(); }
});

test('droit de modifier retiré pendant une coupure : un simple déplacement perdu se dit', async ({ browser, page, baseURL }) => {
  const f = await pair({ page: await (await browser.newContext({ baseURL })).newPage(), browser, baseURL }, [note(-80)]);
  const link = await slowReceipts(page);
  const email = await registerByApi(page, 'Camille Lectrice');
  const owner = f.bob;
  try {
    const { board } = await (await owner.request.post('/api/boards/import', { data: { name: 'Droits', objects: [note(-80)] } })).json();
    await grantByApi(owner, board.id, email, 'editor');
    await openAtStartView(page, board.id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await link.down();
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 80, { steps: 5 }); await page.mouse.up();
    await grantByApi(owner, board.id, email, 'viewer');
    link.up();
    await expect(page.getByText('Certaines modifications n’ont pas été enregistrées', { exact: false })).toBeVisible({ timeout: 20_000 });
  } finally { await f.close(); }
});

test('la file d’un onglet fermé est reprise par l’autre, sans passer sur un travail plus récent', async ({ page, context }) => {
  const link = await slowReceipts(page);
  await registerByApi(page, 'Anne Onglets');
  const [repris, seul] = [note(-300), note(100)];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Deux onglets', objects: [repris, seul] } })).json();
  await openAtStartView(page, board.id);
  const second = await context.newPage();
  await openAtStartView(second, board.id);
  const read = async () => Object.fromEntries((await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ id, y }) => [id, Math.sign(y)]));
  const box = await page.getByTestId('board-canvas').boundingBox();
  const drag = async (view, x, dy) => {
    const [left, top] = [box.x + box.width / 2 + x, box.y + box.height / 2];
    await view.mouse.move(left, top); await view.mouse.down(); await view.mouse.move(left, top + dy, { steps: 5 }); await view.mouse.up(); await view.keyboard.press('Escape');
  };
  await page.bringToFront();
  await link.down();
  await drag(page, -220, 220);
  await drag(page, 180, 220);
  await page.waitForTimeout(600);
  await second.bringToFront();
  await drag(second, -220, -220);
  await expect.poll(read).toEqual({ [repris.id]: -1, [seul.id]: -1 });
  await second.waitForTimeout(300);
  const before = (await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === repris.id).y;
  await page.close();
  await expect.poll(read, { timeout: 15_000 }).toEqual({ [repris.id]: -1, [seul.id]: 1 });
  await expect(second.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible();
  expect((await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === repris.id).y).toBe(before);
});

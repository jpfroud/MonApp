import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';
import { finger, holdFor } from './touch-support.mjs';
import { enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const objectMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const boardMenu = page => page.getByRole('menu', { name: 'Actions du tableau', exact: true });
const choosing = page => page.getByRole('group', { name: 'Choisir plusieurs objets', exact: true });
const objectBar = page => page.locator('.object-bar');

async function open(page, more = []) {
  await registerByApi(page, 'Anne au doigt');
  const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 90, h: 90 });
  const notes = [note('Un', -150, -200), note('Deux', -45, -200), note('Trois', 60, -200)];
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Au doigt', objects: [...notes, ...more] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
  return { at, over: index => at(notes[index].x + 45, notes[index].y + 45), notes,
    tap: ({ x, y }) => page.touchscreen.tap(x, y),
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}

for (const [size, viewport] of Object.entries({ 390: { width: 390, height: 844 }, 820: { width: 820, height: 1180 }, 1180: { width: 1180, height: 820 } })) {
  test.describe(`${size} px`, () => {
    test.use({ viewport, hasTouch: true, reducedMotion: 'reduce' });

    test('un appui long ouvre le menu, puis chaque toucher ajoute ou retire un objet', async ({ page }) => {
      const { over, at, tap, objects } = await open(page);
      const before = await objects();
      await holdFor(page, over(0), objectMenu(page));
      await expect(objectMenu(page)).toBeVisible();
      await objectMenu(page).getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
      const count = choosing(page).getByRole('status');
      await expect(count).toHaveText('1 objet choisi');
      await expect(objectBar(page)).toHaveCount(0);
      await tap(over(1));
      await expect(count).toHaveText('2 objets choisis');
      await tap(over(2));
      await expect(count).toHaveText('3 objets choisis');
      await tap(over(1));
      await expect(count).toHaveText('2 objets choisis');
      // Dans le vide, rien ne se perd et aucune note ne se crée.
      await tap(at(0, 100));
      await tap(at(0, 100));
      await expect(count).toHaveText('2 objets choisis');
      await page.screenshot({ path: test.info().outputPath('choisir.png') });

      await button(choosing(page), 'Terminé').tap();
      await expect(choosing(page)).toHaveCount(0);
      await expect(objectBar(page)).toBeVisible();
      expect(await objects()).toEqual(before);
      await button(page, 'Plus d’actions pour la sélection').tap();
      await (await contextCommand(objectMenu(page), 'Grouper')).click();
      await expect.poll(async () => (await objects()).map(({ groupId }) => Boolean(groupId))).toEqual([true, false, true]);
      const [first, , third] = await objects();
      expect(first.groupId).toBe(third.groupId);
    });

    test('l’appui long sur le tableau propose « Rétablir »', async ({ page }) => {
      const { over, at, objects } = await open(page);
      await holdFor(page, over(0), objectMenu(page));
      await objectMenu(page).getByRole('menuitem', { name: 'Supprimer', exact: true }).tap();
      await expect.poll(async () => (await objects()).length).toBe(2);
      await undoReady(page);
      await button(page, 'Annuler (Ctrl+Z)').tap();
      await expect.poll(async () => (await objects()).length).toBe(3);
      await holdFor(page, at(0, 60), boardMenu(page));
      const redo = boardMenu(page).getByRole('menuitem', { name: 'Rétablir', exact: true });
      await expect(redo).toBeEnabled();
      await page.screenshot({ path: test.info().outputPath('tableau.png') });
      await redo.tap();
      await expect.poll(async () => (await objects()).length).toBe(2);
    });
  });
}

for (const role of ['viewer', 'commenter']) test(`l’appui long d’un ${role === 'viewer' ? 'lecteur' : 'commentateur'} permet de choisir, sans rien modifier`, async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [email] = await Promise.all([registerByApi(reader, 'Noa au doigt'), registerByApi(page, 'Anne')]);
    const objects = [-120, 0].map(x => ({ id: randomUUID(), type: 'sticky', text: `Note ${x}`, x, y: -200, w: 90, h: 90 }));
    const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Rôles au doigt', objects } })).json();
    await grantByApi(page, id, email, role);
    await openAtStartView(reader, id, undefined, page);
    const box = await reader.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
    await holdFor(reader, at(-75, -155), objectMenu(reader));
    for (const name of ['Supprimer', 'Dupliquer']) await expect(objectMenu(reader).getByRole('menuitem', { name, exact: true })).toHaveCount(0);
    await objectMenu(reader).getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
    const second = at(45, -155);
    await reader.touchscreen.tap(second.x, second.y);
    await expect(choosing(reader).getByRole('status')).toHaveText('2 objets choisis');
    await button(choosing(reader), 'Terminé').tap();
    const empty = at(0, 60);
    await holdFor(reader, empty, boardMenu(reader));
    for (const name of ['Rétablir', 'Coller ici', 'Ajouter un post-it']) await expect(boardMenu(reader).getByRole('menuitem', { name, exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

for (const role of ['contribute', 'read']) test(`visiteur, lien « ${role} » : l’appui long choisit plusieurs objets`, async ({ browser }) => {
  test.skip(!visitorCertificates, 'Certificats TLS jetables requis.');
  const objects = [-120, 0].map(x => ({ id: newId(), type: 'sticky', text: `Note ${x}`, x, y: -200, w: 90, h: 90, color: '#fff1a5' }));
  const board = await visitorBoard(browser, { objects });
  try {
    const { address } = await board.link({ role });
    // L’émulation complète d’un téléphone n’existe pas sous Firefox.
    const guest = await board.open({ ...phoneContext, isMobile: false });
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, role === 'contribute' ? { name: 'Ana' } : {});
    const box = await guest.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
    const menu = guest.getByRole('menu');
    await holdFor(guest, at(-75, -155), menu);
    await expect(menu.getByRole('menuitem', { name: 'Supprimer', exact: true })).toHaveCount(role === 'read' ? 0 : 1);
    await menu.getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
    const second = at(45, -155);
    await guest.touchscreen.tap(second.x, second.y);
    await expect(choosing(guest).getByRole('status')).toHaveText('2 objets choisis');
    await button(choosing(guest), 'Terminé').tap();
    await expect(choosing(guest)).toHaveCount(0);
    expect(writes).toEqual([]);
  } finally { await board.close(); }
});

test.describe('ce que l’appui long laisse en paix', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('un doigt qui bouge déplace l’objet, sans menu', async ({ page }) => {
    const { over, objects, notes } = await open(page);
    const touch = await finger(page);
    const { x, y } = over(0);
    await touch.down(x, y);
    await touch.move(x + 20, y + 40);
    await page.waitForTimeout(700);
    await expect(objectMenu(page)).toHaveCount(0);
    await touch.move(x + 40, y + 90);
    await touch.up(x + 40, y + 90);
    await expect.poll(async () => (await objects())[0].y).toBeGreaterThan(notes[0].y + 50);
  });

  test('en choisissant, un point de connexion ou un bout de ligne ne prend pas le toucher', async ({ page }) => {
    const line = { id: randomUUID(), type: 'line', x: -60, y: 60, w: 120, h: 0 };
    const { over, at, tap, objects } = await open(page, [line]);
    const before = await objects();
    await holdFor(page, over(0), objectMenu(page));
    await objectMenu(page).getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
    const count = choosing(page).getByRole('status');
    // Le point de droite de la première note se trouve sur le bord de la deuxième.
    await tap(at(-43, -155));
    await expect(count).toHaveText('2 objets choisis');
    await button(choosing(page), 'Terminé').tap();
    await holdFor(page, at(0, 60), objectMenu(page));
    await objectMenu(page).getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
    await expect(count).toHaveText('1 objet choisi');
    await tap(at(59, 60));
    await expect(count).toHaveText('Touchez les objets à choisir');
    expect(await objects()).toEqual(before);
  });

  test('un choix à plusieurs se déplace d’un bloc', async ({ page }) => {
    const { over, tap, objects, notes } = await open(page);
    await holdFor(page, over(0), objectMenu(page));
    await objectMenu(page).getByRole('menuitem', { name: 'Choisir plusieurs', exact: true }).tap();
    await tap(over(1));
    const touch = await finger(page);
    const { x, y } = over(0);
    await touch.down(x, y);
    await touch.move(x, y + 60);
    await touch.move(x, y + 120);
    await touch.up(x, y + 120);
    await expect.poll(async () => (await objects()).map((object, index) => Math.sign(Math.round(object.y - notes[index].y)))).toEqual([1, 1, 0]);
    await expect(choosing(page).getByRole('status')).toHaveText('2 objets choisis');
  });

  test('le crayon trace sans ouvrir de menu', async ({ page }) => {
    const { at } = await open(page);
    await page.keyboard.press('d');
    await expect(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true })).toBeVisible();
    const touch = await finger(page);
    const { x, y } = at(0, 60);
    await touch.down(x, y);
    await page.waitForTimeout(700);
    await expect(boardMenu(page)).toHaveCount(0);
    await touch.up(x, y);
  });

  test('un second doigt garde le pincement', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Deux contacts natifs n’existent que sous Chromium.');
    const { at } = await open(page);
    const session = await page.context().newCDPSession(page);
    const first = { ...at(-40, 60), id: 1 }, second = { ...at(60, 60), id: 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] });
    await page.waitForTimeout(700);
    await expect(boardMenu(page)).toHaveCount(0);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });

  test('« Coller ici » reprend le presse-papiers à l’endroit touché', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'La lecture du presse-papiers ne s’autorise que sous Chromium.');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { over, at, objects } = await open(page);
    await holdFor(page, over(0), objectMenu(page));
    await (await contextCommand(objectMenu(page), 'Copier', 'Copier')).tap();
    await expect(page.getByText('Sélection copiée.', { exact: true })).toBeVisible();
    await holdFor(page, at(0, 60), boardMenu(page));
    await boardMenu(page).getByRole('menuitem', { name: 'Coller ici', exact: true }).tap();
    await expect.poll(async () => (await objects()).length).toBe(4);
    const pasted = (await objects())[3];
    expect(pasted.text).toBe('Un');
    expect(pasted.y).toBeGreaterThan(-20);
  });
});

for (const [size, viewport] of Object.entries({ 320: { width: 320, height: 640 }, 390: { width: 390, height: 844 }, 820: { width: 820, height: 1180 } })) {
  test.describe(`barre d’objet à ${size} px`, () => {
    test.use({ viewport, hasTouch: true, reducedMotion: 'reduce' });

    test('la corbeille et « … » restent visibles, et un toucher supprime', async ({ page }) => {
      const { over, tap, objects, notes } = await open(page);
      await tap(over(1));
      const trash = button(objectBar(page), 'Supprimer');
      const more = objectBar(page).getByRole('button', { name: /^Plus d’actions/u });
      await expect(trash).toBeVisible();
      for (const control of [trash, more]) {
        const box = await control.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      const row = page.locator('.object-bar__row');
      if (size !== '820') {
        await expect(row).toHaveAttribute('data-more-after');
        await expect(row).not.toHaveAttribute('data-more-before');
        await page.screenshot({ path: test.info().outputPath('barre.png') });
        await row.evaluate(element => { element.scrollLeft = element.scrollWidth; });
        await expect(row).toHaveAttribute('data-more-before');
        await expect(row).not.toHaveAttribute('data-more-after');
      } else await page.screenshot({ path: test.info().outputPath('barre.png') });
      await trash.tap();
      await expect.poll(async () => (await objects()).map(({ id }) => id)).toEqual([notes[0].id, notes[2].id]);
    });
  });
}

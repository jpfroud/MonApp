import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { acknowledgePrivateMode, choosePaletteCommand, createBoardByApi, grantByApi, openFacilitation, presentInWindow, privateModeRead, registerByApi } from './support.mjs';
import { enterVisit, visitorTool } from './visitor-board.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const guide = page => page.getByRole('region', { name: 'Guide de démarrage', exact: true });
const step = (page, name) => guide(page).getByRole('heading', { name, exact: true });
const helpMenu = page => page.getByRole('menu', { name: 'Aide', exact: true });

/** Un navigateur piloté ne voit jamais le guide s’ouvrir seul : ces parcours se présentent comme une personne. */
const asPerson = context => context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));

async function open(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

const records = page => page.evaluate(() => [localStorage, sessionStorage].map(store =>
  Object.keys(store).filter(key => key.startsWith('canevif:first-steps:')).map(key => store.getItem(key))));

/** Le guide n’est ni ouvert ni caché. Avec `decided`, la décision de ne pas l’ouvrir est attendue ; sinon, rien n’est décidé du tout. */
async function expectNoGuide(page, { decided = true } = {}) {
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  if (!decided) await page.waitForTimeout(700);
  await expect.poll(() => records(page)).toEqual([decided ? ['seen'] : [], []]);
  await expect(page.locator('.first-steps')).toHaveCount(0);
}

async function firstBoard(page, name = 'Atelier produit') {
  await asPerson(page.context());
  await registerByApi(page, 'Camille Martin');
  const board = await createBoardByApi(page, name);
  await open(page, board);
  return board;
}

test.use({ reducedMotion: 'reduce', locale: 'fr-FR' });

test('the first board of a new person opens the guide once, step by step, and Help brings it back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const board = await firstBoard(page);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await expect(guide(page).getByRole('list', { name: 'Étapes du guide' }).getByRole('button')).toHaveCount(5);
  for (const title of ['Posez un post-it', 'Ajoutez une forme ou une image', 'Déplacez-vous, zoomez', 'Invitez les autres', 'À vous de jouer']) {
    await button(guide(page), 'Suivant').click();
    await expect(step(page, title)).toBeVisible();
  }
  await expect(guide(page).getByRole('button', { name: /, faite$/u })).toHaveCount(5);
  await button(guide(page), 'Terminer').click();
  await expect(guide(page)).toHaveCount(0);

  await open(page, board);
  await expectNoGuide(page);
  await button(page, 'Aide').click();
  await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await expect(button(guide(page), 'Suivant')).toBeFocused();
  // Revenir à une étape passe par son point.
  await guide(page).getByRole('button', { name: /^Étape 4/u }).click();
  await expect(step(page, 'Déplacez-vous, zoomez')).toBeVisible();
});

test('each gesture on the board validates its step without « Suivant »', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();

  await button(page.locator('.board-title'), 'Atelier produit').click();
  await page.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill('Plan de la semaine');
  await page.keyboard.press('Enter');
  await expect(guide(page)).toContainText('Le tableau a son nom');
  await expect(step(page, 'Posez un post-it')).toBeVisible();

  await page.getByTestId('board-canvas').dblclick({ position: { x: 760, y: 420 } });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  // La bulle s’efface pendant la frappe, puis revient féliciter.
  await expect(guide(page)).toBeHidden();
  await page.keyboard.type('Première idée');
  await page.keyboard.press('Escape');
  await expect(guide(page)).toContainText('Premier post-it posé');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();

  await button(page, 'Formes et connecteurs').click();
  const panel = page.locator('.tool-panel');
  await expect(panel).toBeVisible();
  await expect(guide(page)).toBeVisible();
  const [bubble, tools] = await Promise.all([guide(page).boundingBox(), panel.boundingBox()]);
  expect(bubble.x).toBeGreaterThanOrEqual(tools.x + tools.width);
  await panel.getByRole('button', { name: /^Rectangle/u }).first().click();
  await expect(step(page, 'Déplacez-vous, zoomez')).toBeVisible();

  await page.keyboard.press('Escape');
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.move(canvas.x + 900, canvas.y + 300);
  await page.mouse.click(canvas.x + 900, canvas.y + 300);
  await page.waitForTimeout(500);
  await expect(step(page, 'Déplacez-vous, zoomez')).toBeVisible();
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(canvas.x + 760, canvas.y + 360, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await expect(step(page, 'Invitez les autres')).toBeVisible();

  await button(page, 'Partager').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(guide(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(step(page, 'À vous de jouer')).toBeVisible();
});

test('a selected note leaves the bubble in place, and its first letter hides it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await button(guide(page), 'Suivant').click();
  await page.getByTestId('board-canvas').dblclick({ position: { x: 760, y: 420 } });
  await page.keyboard.type('Idée');
  await page.keyboard.press('Escape');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.click(420, 640);
  await page.getByTestId('board-canvas').click({ position: { x: 760, y: 420 } });
  // Le champ qui attend la première lettre a le curseur : la bulle reste, rien n’est encore écrit.
  await expect(page.locator('.canevif-canvas__editor[data-typing-field]')).toBeFocused();
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await page.keyboard.type('s à trier');
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue('Idées à trier');
  await expect(guide(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
});

test('on a phone, touching Post-it writes the note and validates its step alone', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await firstBoard(page);
    await guide(page).getByRole('button', { name: 'Suivant', exact: true }).tap();
    await expect(guide(page)).toContainText('Touchez ce bouton et écrivez');
    await page.locator('.board-toolbar [data-tool="sticky"]').tap();
    await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
    await expect(guide(page)).toBeHidden();
    await page.keyboard.type('Première idée');
    // Toucher à côté finit la note et rend la vue d’avant : ce n’est pas un déplacement voulu.
    await page.touchscreen.tap(60, 640);
    await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
    await expect(guide(page).getByRole('button', { name: 'Étape 2 : Posez un post-it, faite', exact: true })).toBeVisible();
    await expect(guide(page).getByRole('button', { name: 'Étape 4 : Déplacez-vous, zoomez', exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('a tool dragged over the bubble drops its object there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await button(guide(page), 'Suivant').click();
  const [tool, bubble] = await Promise.all([page.locator('.board-toolbar [data-tool="sticky"]').boundingBox(), guide(page).boundingBox()]);
  await page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2);
  await page.mouse.down();
  await page.mouse.move(bubble.x + bubble.width / 2, bubble.y + bubble.height / 2, { steps: 6 });
  await expect(page.locator('.placement-preview')).toBeVisible();
  await expect(page.locator('.first-steps')).toHaveCSS('opacity', '0');
  await page.mouse.up();
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.type('Première idée');
  await page.keyboard.press('Escape');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await expect(page.locator('.first-steps')).toHaveCSS('opacity', '1');
});

test('after « Suivant » the keyboard is back on the board: Space and a drag move it, and the overview stays visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await guide(page).getByRole('button', { name: /^Étape 4/u }).click();
  await expect(step(page, 'Déplacez-vous, zoomez')).toBeVisible();
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  // Le nom d’un bouton de la barre passe devant la bulle.
  const map = button(page, 'Vue d’ensemble');
  await map.click();
  await expect.poll(async () => {
    const [bubble, overview] = await Promise.all([guide(page).boundingBox(), page.locator('.canevif-minimap').boundingBox()]);
    return bubble.y + bubble.height <= overview.y;
  }).toBe(true);
  await page.getByTestId('board-canvas').focus();
  // Un cadre de sélection arrêté par Échap ne ferme pas le guide.
  await page.mouse.move(600, 300);
  await page.mouse.down();
  await page.mouse.move(760, 420, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(step(page, 'Déplacez-vous, zoomez')).toBeVisible();
  // L’étape va changer seule : un clic parti à cet instant visait la précédente, il ne saute pas la nouvelle.
  await guide(page).evaluate(bubble => {
    new MutationObserver((_, observer) => {
      if (!bubble.querySelector('h2')?.textContent.includes('Invitez les autres')) return;
      observer.disconnect();
      [...bubble.querySelectorAll('button')].find(({ textContent }) => textContent === 'Suivant').click();
      requestAnimationFrame(() => requestAnimationFrame(() => { window.lateClick = bubble.querySelector('h2').textContent; }));
    }).observe(bubble, { childList: true, characterData: true, subtree: true });
  });
  await page.keyboard.down('Space');
  await page.mouse.move(760, 420);
  await page.mouse.down();
  await page.mouse.move(600, 340, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect.poll(() => page.evaluate(() => window.lateClick)).toBe('Invitez les autres');
  await expect(step(page, 'Invitez les autres')).toBeVisible();
});

test('the keyboard is never lost when the last bubble replaces the button it held', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await guide(page).getByRole('button', { name: /^Étape 5/u }).click();
  await button(page, 'Partager').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toContainText('Le partage, c’est ici');
  await button(guide(page), 'Passer').focus();
  await expect(step(page, 'À vous de jouer')).toBeVisible();
  await expect(button(guide(page), 'Terminer')).toBeFocused();
});

test('closing the guide midway is final, and a reload in the middle resumes the same step', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const board = await firstBoard(page);
  await button(guide(page), 'Suivant').click();
  await button(guide(page), 'Suivant').click();
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await open(page, board);
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await expect(guide(page).getByRole('button', { name: /, faite$/u })).toHaveCount(2);

  await button(guide(page), 'Passer').click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Le guide reste dans le menu Aide.');
  await open(page, board);
  await expectNoGuide(page);

  const other = await page.context().newPage();
  await open(other, await createBoardByApi(page, 'Deuxième tableau'));
  await expectNoGuide(other);
});

test('Escape closes the guide, after the selection it would otherwise clear', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await page.getByTestId('board-canvas').dblclick({ position: { x: 760, y: 420 } });
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.type('Idée');
  await page.keyboard.press('Escape');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeVisible();
});

test('the guide is reachable and usable with the keyboard alone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  // Le guide n’a pas pris le focus : le clavier reste au tableau, une seule touche y mène.
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(button(guide(page), 'Suivant')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(step(page, 'Posez un post-it')).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(button(guide(page), 'Passer')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(guide(page).getByRole('button', { name: /^Étape 5/u })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);

  const help = button(page, 'Aide');
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(guide(page), 'Suivant')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await expect(help).toBeFocused();
});

for (const size of [{ width: 1440, height: 900 }, { width: 1024, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`every bubble stays in the window beside the button it shows at ${size.width} × ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await firstBoard(page);
    await expect(step(page, 'Nommez le tableau')).toBeVisible();
    const compact = size.width < 840;
    const targets = [
      ['Nommez le tableau', button(page.locator('.board-title'), 'Atelier produit')],
      ['Posez un post-it', page.locator('.board-toolbar [data-tool="sticky"]')],
      // À 390 px, « Formes » passe dans « Plus d’outils » : la bulle montre « Photo ».
      ['Ajoutez une forme ou une image', page.locator(`.board-toolbar [data-tool="${size.width === 390 ? 'photo' : 'shapes'}"]`)],
      ['Déplacez-vous, zoomez', page.getByRole('group', { name: 'Navigation dans le tableau', exact: true })],
      ['Invitez les autres', page.locator('#share-board')],
      ['À vous de jouer', compact ? page.getByRole('button', { name: /^Plus de commandes/u }) : button(page, 'Aide')],
    ];
    for (const [title, target] of targets) {
      await expect(step(page, title)).toBeVisible();
      const [bubble, shown] = await Promise.all([guide(page).boundingBox(), target.boundingBox()]);
      const where = `${title} ${JSON.stringify(bubble)} ${JSON.stringify(shown)}`;
      const apart = bubble.x >= shown.x + shown.width || shown.x >= bubble.x + bubble.width || bubble.y >= shown.y + shown.height || shown.y >= bubble.y + bubble.height;
      expect(apart, where).toBe(true);
      expect(bubble.x >= 0 && bubble.y >= 0 && bubble.x + bubble.width <= size.width && bubble.y + bubble.height <= size.height, where).toBe(true);
      // Le bouton montré reste cliquable.
      const { x, y, width, height } = shown;
      expect(await target.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), { x: x + width / 2, y: y + height / 2 }), where).toBe(true);
      const action = button(guide(page), title === 'À vous de jouer' ? 'Terminer' : 'Suivant');
      await expect(action).toBeInViewport({ ratio: 0.9 });
      await action.click();
    }
    await expect(guide(page)).toHaveCount(0);
  });
}

test('on a narrow screen the guide is in « Plus de commandes », under Help', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await firstBoard(page);
  await guide(page).getByRole('button', { name: 'Passer', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Le guide reste dans « Plus de commandes », rubrique Aide.');
  await page.getByRole('button', { name: /^Plus de commandes/u }).click();
  await page.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Aide', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('a person who already works in Canevif is left alone, and finds the guide in Help', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await asPerson(page.context());
  await registerByApi(page, 'Dominique Ancienne');
  const [old, recent] = [await createBoardByApi(page, 'Plan annuel'), await createBoardByApi(page, 'Tableau du jour')];
  await open(page, recent);
  await expectNoGuide(page);
  await open(page, old);
  await expectNoGuide(page);
  await button(page, 'Aide').click();
  await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('an invited editor gets four steps, a reader and a commenter none', async ({ browser, baseURL }) => {
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } })));
  try {
    const [owner, editor, ...others] = await Promise.all(contexts.map(async context => {
      await asPerson(context);
      return context.newPage();
    }));
    await registerByApi(owner, 'Camille Martin');
    const guests = await Promise.all([[editor, 'Noa Édition'], [others[0], 'Sacha Lecture'], [others[1], 'Lou Remarque']].map(([page, name]) => registerByApi(page, name)));
    const board = await createBoardByApi(owner, 'Atelier produit');
    for (const [index, role] of ['editor', 'viewer', 'commenter'].entries()) await grantByApi(owner, board, guests[index], role);
    await open(editor, board);
    await expect(step(editor, 'Posez un post-it')).toBeVisible();
    await expect(guide(editor).getByRole('list', { name: 'Étapes du guide' }).getByRole('button')).toHaveCount(4);
    for (const page of others) {
      await open(page, board);
      await expectNoGuide(page, { decided: false });
      await button(page, 'Aide').click();
      await expect(helpMenu(page).getByRole('menuitem', { name: 'Raccourcis clavier', exact: true })).toBeVisible();
      await expect(helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true })).toHaveCount(0);
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('the guide waits for the end of a private round, even until the next visit of an invited person', async ({ browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } })));
  try {
    const [owner, guest] = await Promise.all(contexts.map(context => context.newPage()));
    await asPerson(guest.context());
    await acknowledgePrivateMode(guest.context());
    await registerByApi(owner, 'Camille Martin');
    const email = await registerByApi(guest, 'Noa Édition');
    const board = await createBoardByApi(owner, 'Atelier produit');
    await grantByApi(owner, board, email, 'editor');
    await open(owner, board);
    await openFacilitation(owner, 'Mode privé');
    await button(owner, 'Lancer le mode privé').click();
    const round = page => page.getByRole('region', { name: 'Mode privé en cours', exact: true });
    await expect(round(owner)).toBeVisible();

    await open(guest, board);
    await expect(round(guest)).toBeVisible();
    await expect.poll(() => records(guest)).toEqual([['due'], []]);
    await expect(guest.locator('.first-steps')).toHaveCount(0);
    // La fenêtre d’explication de la manche couvre le tableau : la personne la valide avant d’aller plus loin.
    await privateModeRead(guest);
    await button(guest, 'Aide').click();
    await expect(helpMenu(guest).getByRole('menuitem', { name: 'Guide de démarrage', exact: true })).toBeDisabled();
    await guest.goto('/');

    const reveal = async () => {
      await button(owner, 'Terminer').click();
      await button(owner.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
      await expect(round(owner)).toHaveCount(0);
    };
    await reveal();
    await open(guest, board);
    await expect(step(guest, 'Posez un post-it')).toBeVisible();

    // Une manche lancée pendant qu’on tient la bulle au clavier rend le clavier au tableau.
    await button(guide(guest), 'Suivant').focus();
    await openFacilitation(owner, 'Mode privé');
    await button(owner, 'Lancer le mode privé').click();
    await expect(round(guest)).toBeVisible();
    await expect(guide(guest)).toBeHidden();
    await expect(guest.getByTestId('board-canvas')).toBeFocused();
    await reveal();
    await expect(step(guest, 'Posez un post-it')).toBeVisible();
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('the guide opens by itself only once the timer is over, and Help still opens it meanwhile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await asPerson(page.context());
  await registerByApi(page, 'Camille Martin');
  const board = await createBoardByApi(page, 'Atelier produit');
  const workshop = async data => expect((await page.request.post(`/api/boards/${board}/workshop`, { data })).ok()).toBe(true);
  const running = page.getByRole('timer', { name: 'Temps restant de l’atelier', exact: true });
  await workshop({ action: 'timer-start', durationSeconds: 300 });
  await open(page, board);
  await expect(running).toBeVisible();
  await expect.poll(() => records(page)).toEqual([['due'], []]);
  await page.waitForTimeout(700);
  await expect(page.locator('.first-steps')).toHaveCount(0);
  await workshop({ action: 'timer-stop' });
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);

  await workshop({ action: 'timer-start', durationSeconds: 300 });
  await expect(running).toBeVisible();
  await button(page, 'Aide').click();
  await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('the guide opens after a timer that runs out by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await asPerson(page.context());
  await registerByApi(page, 'Camille Martin');
  const board = await createBoardByApi(page, 'Atelier produit');
  expect((await page.request.post(`/api/boards/${board}/workshop`, { data: { action: 'timer-start', durationSeconds: 8 } })).ok()).toBe(true);
  await open(page, board);
  await expect(page.getByRole('timer', { name: 'Temps restant de l’atelier', exact: true })).toBeVisible();
  await expect(page.locator('.first-steps')).toHaveCount(0);
  // Le serveur n’annonce pas la fin : la page la constate, puis laisse « Temps écoulé » à l’écran.
  await expect(step(page, 'Nommez le tableau')).toBeVisible({ timeout: 30_000 });
});

test('the guide is not offered during a vote or a presentation, and starting it closes what covers the board', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Camille Martin');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier produit', objects: [
    { id: randomUUID(), type: 'frame', text: 'Idées', x: -400, y: -250, w: 800, h: 500, fill: '#eef4f8' },
    { id: randomUUID(), type: 'sticky', text: 'Départ', x: -80, y: -80, w: 160, h: 160, color: '#f5c8d3' }] } });
  expect(imported.status()).toBe(201);
  await open(page, (await imported.json()).board.id);
  const entry = helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true });

  await button(page, 'Animer').click();
  await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
  await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
  await button(page.getByRole('dialog', { name: 'Lancer un vote', exact: true }), 'Lancer le vote').click();
  await button(page, 'Commencer à voter').click();
  await expect(button(page, 'Terminer')).toBeVisible();
  // Pendant qu’on vote, le tableau ne se modifie pas : l’Aide n’a plus ce qui apprend à le remplir.
  await button(page, 'Aide').click();
  await expect(helpMenu(page).getByRole('menuitem', { name: 'Raccourcis clavier', exact: true })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await page.keyboard.press('Escape');
  await button(page, 'Terminer').click();
  // Seule à voter, elle n’a personne à attendre, mais le total serait son choix : la question prévient.
  await button(page.getByRole('dialog', { name: 'Terminer le vote ?', exact: true }), 'Terminer').click();
  await expect(page.getByRole('dialog', { name: 'Résultats des votes', exact: true })).toBeVisible();

  await page.goto(page.url());
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await presentInWindow(page);
  await expect(page.getByRole('main', { name: 'Présentation de Atelier produit' })).toBeVisible();
  await expect(page.locator('.first-steps')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main', { name: 'Tableau Atelier produit' })).toBeVisible();

  await button(page, 'Commentaires').click();
  const comments = page.getByRole('complementary', { name: 'Commentaires', exact: true });
  await expect(comments).toBeVisible();
  await button(page, 'Aide').click();
  await entry.click();
  await expect(comments).toHaveCount(0);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await expect(button(guide(page), 'Suivant')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await choosePaletteCommand(page, 'Guide de démarrage');
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('a guide that cannot be loaded says so and leaves the board usable', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.route(/\/FirstSteps-[^/]+\.js$/u, route => route.abort());
    await registerByApi(page, 'Camille Martin');
    await open(page, await createBoardByApi(page, 'Atelier produit'));
    await button(page, 'Aide').click();
    await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
    await expect(page.locator('.toast')).toContainText('Le guide de démarrage n’a pas pu être chargé.');
    expect(await records(page)).toEqual([['seen'], []]);
  } finally { await context.close(); }
});

test('a browser driven by a program, such as the other journeys, never sees the guide open by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Camille Martin');
  await open(page, await createBoardByApi(page, 'Atelier produit'));
  await expectNoGuide(page, { decided: false });
  await button(page, 'Aide').click();
  await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('a visitor who may contribute never meets the guide', async ({ browser }) => {
  const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const db = await temporaryDatabase();
  let app;
  let context;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(origin, db.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
    const owner = await context.newPage();
    await registerByApi(owner, 'Camille Martin');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, Origin: origin };
    const imported = await owner.request.post('/api/boards/import', { headers, data: { name: 'Atelier produit',
      objects: [{ id: randomUUID(), type: 'sticky', text: 'Départ', x: -320, y: -80, w: 160, h: 160, color: '#f5c8d3' }] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const issued = await owner.request.post(`/api/boards/${board.id}/visitor-link`, { headers, data: { role: 'contribute', durationHours: 1 } });
    const { token } = await issued.json();
    const visitor = await (await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage();
    try {
      await asPerson(visitor.context());
      await enterVisit(visitor, `/visiteur#visiteur=${token}`);
      await expect(visitorTool(visitor, 'sticky')).toBeEnabled();
      await expectNoGuide(visitor, { decided: false });
    } finally { await visitor.context().close(); }
  } finally {
    await context?.close();
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await db.close();
  }
});

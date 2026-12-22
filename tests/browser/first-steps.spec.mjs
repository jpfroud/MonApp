import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi } from './support.mjs';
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

/** Laisse au guide le temps de s’ouvrir : la liste des tableaux est lue, puis plus rien ne change. */
async function expectNoGuide(page) {
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  await page.waitForTimeout(700);
  await expect(guide(page)).toHaveCount(0);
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
  await expect(page.locator('.monapp-canvas__editor[data-typing-field]')).toBeFocused();
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await page.keyboard.type('s à trier');
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue('Idées à trier');
  await expect(guide(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
});

test('on a phone, touching Post-it writes the note and validates the step', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await firstBoard(page);
  await button(guide(page), 'Suivant').click();
  await expect(guide(page)).toContainText('ce bouton et écrivez');
  await page.locator('.board-toolbar [data-tool="sticky"]').click();
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await expect(guide(page)).toBeHidden();
  await page.keyboard.type('Première idée');
  await page.keyboard.press('Escape');
  await expect(step(page, 'Ajoutez une forme ou une image')).toBeVisible();
  await expect(guide(page).getByRole('button', { name: 'Étape 2 : Posez un post-it, faite', exact: true })).toBeVisible();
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
      ['Ajoutez une forme ou une image', page.locator('.board-toolbar [data-tool="shapes"]')],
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

test('an invited editor gets four steps, a reader none', async ({ browser, baseURL }) => {
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } })));
  try {
    const [owner, editor, reader] = await Promise.all(contexts.map(async context => {
      await asPerson(context);
      return context.newPage();
    }));
    await registerByApi(owner, 'Camille Martin');
    const guests = await Promise.all([[editor, 'Noa Édition'], [reader, 'Sacha Lecture']].map(([page, name]) => registerByApi(page, name)));
    const board = await createBoardByApi(owner, 'Atelier produit');
    await grantByApi(owner, board, guests[0], 'editor');
    await grantByApi(owner, board, guests[1], 'viewer');
    await open(editor, board);
    await expect(step(editor, 'Posez un post-it')).toBeVisible();
    await expect(guide(editor).getByRole('list', { name: 'Étapes du guide' }).getByRole('button')).toHaveCount(4);
    await open(reader, board);
    await expectNoGuide(reader);
    await button(reader, 'Aide').click();
    await expect(helpMenu(reader).getByRole('menuitem', { name: 'Raccourcis clavier', exact: true })).toBeVisible();
    await expect(helpMenu(reader).getByRole('menuitem', { name: 'Guide de démarrage', exact: true })).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('the guide waits for the end of a private round', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await firstBoard(page);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
  await openFacilitation(page, 'Mode privé');
  await expect(guide(page)).toBeHidden();
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await expect(guide(page)).toBeHidden();
  await button(page, 'Tout révéler').click();
  await button(page.getByRole('dialog', { name: 'Révéler tous les post-it ?' }), 'Révéler').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('a browser driven by a program, such as the other journeys, never sees the guide open by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Camille Martin');
  await open(page, await createBoardByApi(page, 'Atelier produit'));
  await expectNoGuide(page);
  await button(page, 'Aide').click();
  await helpMenu(page).getByRole('menuitem', { name: 'Guide de démarrage', exact: true }).click();
  await expect(step(page, 'Nommez le tableau')).toBeVisible();
});

test('a visitor who may contribute never meets the guide', async ({ browser }) => {
  const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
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
    const headers = { 'X-MonApp-Account': user.id, Origin: origin };
    const imported = await owner.request.post('/api/boards/import', { headers, data: { name: 'Atelier produit',
      objects: [{ id: randomUUID(), type: 'sticky', text: 'Départ', x: -320, y: -80, w: 160, h: 160, color: '#f5c8d3' }] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const issued = await owner.request.post(`/api/boards/${board.id}/visitor-link`, { headers, data: { role: 'contribute', durationHours: 1 } });
    const { token } = await issued.json();
    const visitor = await (await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage();
    try {
      await asPerson(visitor.context());
      await visitor.goto(`/visiteur#visiteur=${token}&contribution=1`);
      await button(visitor, 'Ouvrir pour contribuer').click();
      await expect(button(visitor, 'Post-it')).toBeEnabled();
      await expectNoGuide(visitor);
    } finally { await visitor.context().close(); }
  } finally {
    await context?.close();
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await db.close();
  }
});

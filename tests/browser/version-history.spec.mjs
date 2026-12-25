import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseVersionAction, closeVersionHistory, grantByApi, openBoardMenu, openVersionHistory, registerByApi, showVersion, versionActions } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const slider = view => view.getByRole('slider', { name: 'Version affichée' });
const historyOf = page => page.getByRole('dialog', { name: 'Historique des versions', exact: true });
const sticky = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, fill: '#fdf0a0' });

/** Tableau dont la première version contient tout, et dont le contenu a été effacé ensuite. */
async function fixture(page, objects, { width = 1280, height = 800 } = {}) {
  await page.setViewportSize({ width, height });
  await registerByApi(page, 'Inès Versions');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier de recette', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const scene = async () => (await page.request.get(path)).json();
  const save = async name => {
    const saved = await page.request.post(`${path}/versions`, { data: { name } });
    expect(saved.status()).toBe(201);
    return (await saved.json()).version;
  };
  const complete = await save('Avant le tri');
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await canvas.press('Delete');
  await expect.poll(async () => (await scene()).objects.length).toBe(0);
  return { board, path, scene, save, complete };
}

test('the timeline shows each version read-only, with the slider, the flags and the keyboard', async ({ page }) => {
  const { scene, save } = await fixture(page, [sticky('Clients', 0, 0), sticky('Délais', 180, 0)]);
  await save('Après le tri');
  const before = await scene();
  const history = await openVersionHistory(page);
  await expect(slider(history)).toBeFocused();
  await expect(slider(history)).toHaveAttribute('aria-valuetext', 'Tableau actuel');
  await expect(button(history, 'Version suivante')).toBeDisabled();
  await expect(history.locator('[data-past]')).toHaveCount(0);

  const read = page.waitForResponse(response => /\/versions\/[^/]+$/u.test(new URL(response.url()).pathname));
  await slider(history).press('ArrowLeft');
  await read;
  await expect(slider(history)).toHaveAttribute('aria-valuetext', /^Après le tri, /u);
  await expect(button(history, 'Afficher la version Après le tri')).toHaveAttribute('aria-pressed', 'true');
  await expect(history.getByText(/· Sélection seulement$/u)).toBeVisible();
  await expect(history.locator('.version-timeline-activity')).toBeVisible();
  await expect(history.locator('[data-past]')).toHaveCount(1);
  await slider(history).press('Home');
  await expect(slider(history)).toHaveAttribute('aria-valuetext', /^Avant le tri, /u);
  await expect(button(history, 'Version précédente')).toBeDisabled();
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');

  // Rien ne s’écrit depuis une version : ni la suppression, ni le double-clic.
  const canvas = frozen.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await expect(history.getByText('2 objets sélectionnés', { exact: true })).toBeVisible();
  await canvas.press('Delete');
  await canvas.dblclick();
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  await canvas.press('Control+a');
  await page.keyboard.press('Escape');
  await expect(history.getByText('2 objets sélectionnés', { exact: true })).toHaveCount(0);
  await expect(history).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(button(page, 'Options du tableau')).toBeFocused();
  expect(await scene()).toEqual(before);
});

test('objects recovered from a version land where the owner clicks, as new objects', async ({ page }) => {
  const [first, second, third] = [sticky('Clients', 0, 0), sticky('Délais', 180, 0), sticky('Budget', 360, 0)];
  const { scene } = await fixture(page, [first, second, third]);
  const history = await showVersion(page, 'Avant le tri');
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await frozen.getByTestId('board-canvas').press('Control+a');
  await button(history, 'Récupérer').click();
  await expect(history).toHaveCount(0);

  const canvas = page.getByTestId('board-canvas');
  const area = await canvas.boundingBox();
  const target = { x: Math.round(area.x + area.width / 2), y: Math.round(area.y + 300) };
  const ghost = page.getByTestId('placement-preview');
  await expect(page.getByText('Cliquez à l’endroit où poser les 3 objets récupérés.', { exact: true })).toBeVisible();
  await page.mouse.move(target.x - 40, target.y - 40);
  await page.mouse.move(target.x, target.y);
  await expect(ghost).toBeVisible();
  const outline = await ghost.boundingBox();
  await page.mouse.click(target.x, target.y);
  await expect.poll(async () => (await scene()).objects.length).toBe(3);
  await expect(button(page, 'Placer au centre')).toHaveCount(0);
  const objects = [...(await scene()).objects].sort((left, right) => left.x - right.x);
  expect(objects.map(({ text }) => text)).toEqual(['Clients', 'Délais', 'Budget']);
  expect(objects.map(({ x }) => Math.round(x - objects[0].x))).toEqual([0, 180, 360]);
  expect(objects.some(({ id }) => [first.id, second.id, third.id].includes(id))).toBe(false);
  // La silhouette annonçait bien l’emplacement : centrée sur le pointeur.
  expect(Math.abs(outline.x + outline.width / 2 - target.x)).toBeLessThan(16);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await scene()).objects.length).toBe(0);
});

test('a recovery can be placed from the keyboard, or abandoned without a trace', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', text: 'Décisions', x: 0, y: 0, w: 320, h: 260 };
  const inside = { ...sticky('On garde le pilote', 40, 60), frameParentId: zone.id };
  const { scene } = await fixture(page, [zone, inside]);
  const recover = async () => {
    const history = await showVersion(page, 'Avant le tri');
    const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
    await expect(frozen).toHaveAttribute('aria-busy', 'false');
    await frozen.getByTestId('board-canvas').press('Control+a');
    await button(history, 'Récupérer').press('Enter');
    await expect(button(page, 'Placer au centre')).toBeFocused();
  };
  await recover();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Placer au centre')).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  expect((await scene()).objects).toEqual([]);

  await recover();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await scene()).objects.length).toBe(2);
  const { objects } = await scene();
  const frame = objects.find(({ type }) => type === 'frame');
  // La zone revient avec son contenu, qui lui reste attaché.
  expect(objects.find(({ type }) => type === 'sticky').frameParentId).toBe(frame.id);
});

test('the owner names, renames and deletes versions, and is told what a deletion cuts', async ({ page }) => {
  const { path, save, complete } = await fixture(page, [{ id: randomUUID(), type: 'frame', text: 'Ouverture', x: 0, y: 0, w: 320, h: 240 }]);
  const history = await openVersionHistory(page);
  await button(history, 'Enregistrer une version').click();
  const saving = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
  await saving.getByLabel('Nom de la version').fill('Après le tri');
  await button(saving, 'Enregistrer la version').click();
  await expect(button(history, 'Afficher la version Après le tri')).toBeVisible();
  await expect(button(history, 'Enregistrer une version')).toBeFocused();

  await chooseVersionAction(page, 'Avant le tri', 'Renommer');
  const renaming = page.getByRole('dialog', { name: 'Renommer la version', exact: true });
  const name = renaming.getByLabel('Nom de la version');
  await expect(name).toHaveValue('Avant le tri');
  await expect(name).toBeFocused();
  // Une autre fenêtre du propriétaire a renommé la version entre-temps : rien n’est écrasé.
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  expect((await page.request.patch(`${path}/versions/${complete.id}`, { headers, data: { name: 'Version du matin', expectedName: 'Avant le tri' } })).status()).toBe(200);
  await name.fill('Version complète');
  await name.press('Enter');
  await expect(renaming.getByRole('alert')).toBeVisible();
  await expect(button(history, 'Afficher la version Version du matin')).toBeAttached();
  await name.press('Enter');
  await expect(renaming).toHaveCount(0);
  await expect(versionActions(page, 'Version complète')).toBeFocused();

  const { replay } = await (await page.request.post(`${path}/replays`, { headers, data: { versionId: complete.id } })).json();
  await chooseVersionAction(page, 'Version complète', 'Supprimer cette version');
  const deleting = page.getByRole('dialog', { name: 'Supprimer cette version', exact: true });
  await expect(deleting.getByText(/son lien de relecture et sa publication sur un site cesseront de fonctionner/u)).toBeVisible();
  await expect(button(deleting, 'Annuler')).toBeFocused();
  await button(deleting, 'Annuler').click();
  await expect(versionActions(page, 'Version complète')).toBeFocused();
  await chooseVersionAction(page, 'Version complète', 'Supprimer cette version');
  await button(deleting, 'Supprimer la version').click();
  await expect(history.getByText('Version supprimée.', { exact: true })).toBeVisible();
  await expect(button(history, 'Afficher la version Version complète')).toHaveCount(0);
  await expect(slider(history)).toHaveAttribute('aria-valuetext', 'Tableau actuel');
  await expect(slider(history)).toBeFocused();
  expect((await page.request.get(`${path}/replays/${replay.id}`, { headers })).status()).toBe(404);

  for (let index = 1; index < 20; index++) await save(`Étape ${index}`);
  await closeVersionHistory(page);
  await expect(button(await openVersionHistory(page), 'Enregistrer une version')).toBeDisabled();
});

test('a version deleted or renamed in another tab leaves the history open on a state that still exists', async ({ page }) => {
  const { path, complete, save } = await fixture(page, [sticky('Clients', 0, 0), sticky('Délais', 180, 0)]);
  const kept = await save('Après le tri');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const history = await showVersion(page, 'Avant le tri');
  await versionActions(page, 'Avant le tri').click();
  await page.getByRole('menuitem', { name: 'Renommer', exact: true }).click();
  const renaming = page.getByRole('dialog', { name: 'Renommer la version', exact: true });
  await expect(renaming.getByLabel('Nom de la version')).toHaveValue('Avant le tri');

  // L’autre onglet la supprime : la fenêtre se ferme, le tableau actuel revient, et la frise suit.
  expect((await page.request.delete(`${path}/versions/${complete.id}`, { headers })).ok()).toBe(true);
  await expect(renaming).toHaveCount(0);
  await expect(history.getByText('Cette version n’existe plus.', { exact: true })).toBeVisible();
  await expect(slider(history)).toHaveAttribute('aria-valuetext', 'Tableau actuel');
  await expect(button(history, 'Afficher la version Avant le tri')).toHaveCount(0);
  expect((await page.request.patch(`${path}/versions/${kept.id}`, { headers, data: { name: 'Version finale', expectedName: 'Après le tri' } })).status()).toBe(200);
  await expect(button(history, 'Afficher la version Version finale')).toBeVisible();
});

test('an unreadable version is read again once, and the message goes away as soon as it can be read', async ({ browser, baseURL }) => {
  // Sous WebKit, une réponse posée par la page ne passe pas devant le service worker.
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const { path, complete, save } = await fixture(page, [sticky('Clients', 0, 0)]);
    const empty = await save('Après le tri');
    const refusals = { [complete.id]: 1, [empty.id]: Infinity };
    const reads = { [complete.id]: 0, [empty.id]: 0 };
    for (const { id } of [complete, empty]) await page.route(`**${path}/versions/${id}`, route => {
      reads[id] += 1;
      return reads[id] > refusals[id] ? route.continue() : route.fulfill({ status: 404, json: { error: 'Version introuvable.' } });
    });
    const history = await openVersionHistory(page);
    await page.clock.install();
    await button(history, 'Afficher la version Avant le tri').click();
    await expect.poll(() => reads[complete.id]).toBe(2);
    await expect(history.getByRole('alert')).toHaveCount(0);

    // Toujours listée et toujours illisible : elle ne se redemande pas en boucle.
    await button(history, 'Afficher la version Après le tri').click();
    await expect.poll(() => reads[empty.id]).toBe(2);
    await expect(history.getByRole('alert')).toBeVisible();
    for (let again = 0; again < 3; again += 1) {
      await page.clock.fastForward(2_000);
      await page.evaluate(() => fetch('/api/health').then(response => response.text()));
    }
    expect(reads[empty.id]).toBe(2);
  } finally { await context.close(); }
});

test('two fingers move the view while recovered objects wait to be placed', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native multi-touch is injected via the Chromium DevTools Protocol.');
  const { scene } = await fixture(page, [sticky('Clients', 0, 0)]);
  const history = await showVersion(page, 'Avant le tri');
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await frozen.getByTestId('board-canvas').press('Control+a');
  await button(history, 'Récupérer').click();
  await expect(button(page, 'Placer au centre')).toBeVisible();

  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const touch = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  const zoom = page.locator('.zoom-percent');
  const [left, right] = [{ x: 520, y: 420, id: 1 }, { x: 640, y: 420, id: 2 }];
  await touch('touchStart', left);
  await touch('touchStart', left, right);
  await touch('touchMove', { ...left, x: 460 }, { ...right, x: 700 });
  await expect(zoom).toHaveText('200%');
  await touch('touchEnd');
  expect((await scene()).objects).toHaveLength(0);
  await expect(button(page, 'Placer au centre')).toBeVisible();

  // Un seul doigt pose toujours, là où il se lève.
  await touch('touchStart', left);
  await touch('touchEnd');
  await expect.poll(async () => (await scene()).objects.length).toBe(1);
  await expect(button(page, 'Placer au centre')).toHaveCount(0);
});

test('an editor has no version command, and a phone keeps every command of the history', async ({ page, browser, baseURL }) => {
  const { board, path, scene } = await fixture(page, [sticky('Clients', 0, 0)], { width: 390, height: 844 });
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(editor, 'Lou Édition'), 'editor');
    await editor.goto(`/?board=${board.id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const menu = await openBoardMenu(editor);
    await expect(button(menu, 'Journal d’activité')).toBeVisible();
    await expect(button(menu, 'Historique des versions')).toHaveCount(0);
    expect((await editor.request.get(`${path}/versions`)).status()).toBe(403);
  } finally { await context.close(); }

  const history = await showVersion(page, 'Avant le tri');
  const commands = ['Revenir au tableau', 'Actions pour la version Avant le tri', 'Version précédente', 'Version suivante', 'Enregistrer une version', 'Tout afficher (0)'];
  for (const name of commands) {
    const box = await button(history, name).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(box.height).toBeGreaterThanOrEqual(36);
  }
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await frozen.getByTestId('board-canvas').press('Control+a');
  await button(history, 'Récupérer').click();
  await button(page, 'Placer au centre').click();
  await expect.poll(async () => (await scene()).objects.length).toBe(1);
  await expect(historyOf(page)).toHaveCount(0);
});

test('the name of a version is typed straight away, and twenty named versions do not block the next one', async ({ page }) => {
  const { save, path } = await fixture(page, [sticky('Clients', 0, 0)]);
  for (let index = 2; index < 20; index++) await save(`Étape ${index}`);
  const history = await openVersionHistory(page);
  await button(history, 'Enregistrer une version').click();
  const saving = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
  await expect(saving.getByRole('textbox', { name: 'Nom de la version', exact: true })).toBeFocused();
  // Sans viser le champ : une espace fermait la fenêtre quand le focus restait sur « Fermer ».
  await page.keyboard.type('Avant atelier');
  await page.keyboard.press('Enter');
  await expect(saving).toHaveCount(0);
  await expect(history.getByText('Version enregistrée.', { exact: true })).toBeVisible();

  await expect(button(history, 'Enregistrer une version')).toBeDisabled();
  await expect(history.getByText('20 versions nommées sur 20. Supprimez-en une pour en enregistrer une autre.', { exact: true })).toBeVisible();
  expect((await page.request.post(`${path}/versions`, { data: { name: 'De trop' } })).status()).toBe(409);
  await chooseVersionAction(page, 'Étape 2', 'Supprimer cette version');
  await button(page.getByRole('dialog', { name: 'Supprimer cette version', exact: true }), 'Supprimer la version').click();
  await expect(button(history, 'Enregistrer une version')).toBeEnabled();
  await expect(history.getByText(/versions nommées sur 20/u)).toHaveCount(0);
  await save('Après atelier');
});

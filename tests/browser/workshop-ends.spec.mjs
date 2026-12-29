import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { acknowledgePrivateMode, armTool, chooseContextCommand, grantByApi, openAtStartView, presentationOutlinePanel, registerByApi } from './support.mjs';

// La fin du chantier des ateliers : ce qui se ferme, se rétrécit ou se coupe pendant qu’une personne écrit ou réagit.
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const region = (page, name) => page.getByRole('region', { name, exact: true });
const object = (type, text, x, y, more) => ({ id: randomUUID(), type, text, x, y, w: 180, h: 160, ...more });
test.use({ actionTimeout: 10_000 });

async function room(browser, baseURL, objects, options = {}) {
  const contexts = await Promise.all([{}, options].map(more => browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR',
    serviceWorkers: 'block', ...more })));
  await Promise.all(contexts.map(acknowledgePrivateMode));
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  await registerByApi(host, 'Camille Atelier');
  const email = await registerByApi(member, 'Noa Contribution');
  const imported = await host.request.post('/api/boards/import', { data: { name: 'Atelier', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await grantByApi(host, id, email, 'editor');
  await openAtStartView(host, id);
  await openAtStartView(member, id, undefined, host);
  const { user } = await (await host.request.get('/api/auth/me')).json();
  const post = async (path, data) => expect((await host.request.post(`/api/boards/${id}/${path}`, { headers: { 'X-Canevif-Account': user.id }, data })).status()).toBe(200);
  const scene = async () => (await (await host.request.get(`/api/boards/${id}`)).json()).objects;
  /** Un point du tableau, vu à 100 % depuis son origine. */
  const at = async (page, x, y) => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { host, member, id, email, post, scene, at, close: () => Promise.all(contexts.map(context => context.close())) };
}

test('E57 · l’étape masquée pendant la frappe d’une cellule rend la fin du texte à son auteur', async ({ browser, baseURL }) => {
  const area = object('frame', 'Décision', -300, -200, { w: 600, h: 400 });
  const table = object('table', `canevif/table\n${JSON.stringify([['Qui', 'Quand'], ['Anne', 'Mars']])}`, -160, -60, { w: 320, h: 120, frameParentId: area.id });
  const { host, member, id, scene, at, close } = await room(browser, baseURL, [area, table]);
  try {
    const plan = await planBoard(host, id, [area]);
    await member.mouse.dblclick(...await at(member, 80, 30));
    const cell = member.getByRole('textbox', { name: 'Cellule B2', exact: true });
    await expect(cell).toBeFocused();
    const typing = member.keyboard.type(' ou avril, selon le retour de la mairie', { delay: 90 });
    await expect(cell).toHaveValue(/selon/u);
    await plan.cover('hide', area);
    await typing;
    const given = member.getByRole('textbox', { name: 'Votre texte', exact: true });
    await expect(given).toHaveValue('Mars ou avril, selon le retour de la mairie');
    await expect(member.getByText('La cellule s’est fermée pendant votre frappe : la fin du texte n’y est pas.')).toBeVisible();
    // Le début est dans la cellule, et rien d’autre n’est né sur le tableau commun.
    const objects = await scene();
    expect(objects.map(({ id }) => id).sort()).toEqual([area.id, table.id].sort());
    expect(objects.find(({ id }) => id === table.id).text).toContain('Mars ou avril');
  } finally { await close(); }
});

test('E55 · sur un écran bas, la barre d’outils ne cache pas la bande du mode privé ni du vote', async ({ browser, baseURL }) => {
  const { member, host, post, id, close } = await room(browser, baseURL, [object('sticky', 'Idée', 0, 0)], { viewport: { width: 844, height: 390 } });
  const clear = async band => {
    await expect(band).toBeVisible();
    await expect.poll(async () => {
      const [text, tools] = await Promise.all([band.locator('strong').first().boundingBox(), member.locator('.board-toolbar').boundingBox()]);
      return text && tools && text.x >= tools.x + tools.width;
    }).toBe(true);
  };
  try {
    await post('private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
    await clear(region(member, 'Mode privé en cours'));
    const { user } = await (await host.request.get('/api/auth/me')).json();
    const { round } = await (await host.request.get(`/api/boards/${id}/private-workshop`, { headers: { 'X-Canevif-Account': user.id } })).json();
    await post('private-workshop', { action: 'close', roundId: round.id });
    await expect(region(member, 'Mode privé en cours')).toHaveCount(0);
    await post('voting', { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await button(member, 'Plus tard').click();
    await clear(region(member, 'Vote en cours'));
  } finally { await close(); }
});

test('E56 · le clavier d’un téléphone qui rétrécit la page laisse la note neuve en vue, puis rend la vue d’avant', async ({ browser, baseURL, browserName }) => {
  const { member, close } = await room(browser, baseURL, [object('sticky', 'Loin', 4_000, 200)],
    { viewport: { width: 390, height: 844 }, hasTouch: true, ...(browserName !== 'firefox' && { isMobile: true }) });
  try {
    const zoom = member.getByRole('button', { name: /^Niveau de zoom/u });
    const before = await zoom.textContent();
    await member.getByRole('button', { name: /^Post-it/u }).first().tap();
    const field = member.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await expect(zoom).not.toHaveText(before);
    await member.setViewportSize({ width: 390, height: 480 });
    await expect.poll(async () => {
      const [note, header, tools] = await Promise.all([field, member.locator('.board-header'), member.locator('.board-bottom')].map(async part => (await part).boundingBox()));
      return note.y >= header.y + header.height && note.y + note.height <= tools.y;
    }).toBe(true);
    await member.keyboard.type('Ma note');
    await expect(field).toHaveValue('Ma note');
    await member.keyboard.press('Escape');
    await member.setViewportSize({ width: 390, height: 844 });
    await expect(zoom).toHaveText(before);
  } finally { await close(); }
});

test('E56 · écrire dans un post-it du bas de l’écran le montre au-dessus du clavier, puis rend la vue', async ({ browser, baseURL, browserName }) => {
  const { member, at, close } = await room(browser, baseURL, [object('sticky', 'En bas', -80, 120)],
    { viewport: { width: 390, height: 844 }, hasTouch: true, ...(browserName !== 'firefox' && { isMobile: true }) });
  try {
    const zoom = member.getByRole('button', { name: /^Niveau de zoom/u });
    const [x, y] = await at(member, 0, 200);
    const field = member.getByTestId('canvas-text-editor');
    const write = async () => { await member.mouse.dblclick(x, y); await expect(field).toBeFocused(); await expect(field).toHaveValue('En bas'); };
    await write();
    const [before, scale] = [await field.boundingBox(), await zoom.textContent()];
    await member.setViewportSize({ width: 390, height: 480 });
    await expect.poll(async () => {
      const [note, tools] = await Promise.all([field.boundingBox(), member.locator('.board-bottom').boundingBox()]);
      return note.y + note.height <= tools.y;
    }).toBe(true);
    await member.keyboard.press('Escape');
    await member.setViewportSize({ width: 390, height: 844 });
    await expect(zoom).toHaveText(scale);
    await member.waitForTimeout(900);
    // La même place à l’écran, au pixel près.
    await write();
    const after = await field.boundingBox();
    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(2);
  } finally { await close(); }
});

test('E56 · passer à un autre objet sans fermer le clavier ne ramène la vue qu’à la fin', async ({ browser, baseURL, browserName }) => {
  const { member, at, close } = await room(browser, baseURL, [object('sticky', 'À gauche', -180, 120, { w: 160 }), object('sticky', 'À droite', 0, 120, { w: 160 })],
    { viewport: { width: 390, height: 844 }, hasTouch: true, ...(browserName !== 'firefox' && { isMobile: true }) });
  try {
    const field = member.getByTestId('canvas-text-editor');
    const place = await at(member, -100, 200);
    await member.mouse.dblclick(...place);
    await expect(field).toHaveValue('À gauche');
    await member.setViewportSize({ width: 390, height: 480 });
    await expect.poll(async () => (await field.boundingBox()).y).toBeLessThan(300);
    const first = await field.boundingBox();
    await member.mouse.dblclick(first.x + 210, first.y + 90);
    await expect(field).toHaveValue('À droite');
    await member.waitForTimeout(400);
    expect(Math.abs((await field.boundingBox()).y - first.y)).toBeLessThan(2);
    await member.keyboard.press('Escape');
    await member.setViewportSize({ width: 390, height: 844 });
    await member.waitForTimeout(900);
    await member.mouse.dblclick(...place);
    await expect(field).toHaveValue('À gauche');
  } finally { await close(); }
});

test('K30 · qui anime coupe les réactions des participants, et garde les siennes', async ({ browser, baseURL }) => {
  const { host, member, id, close } = await room(browser, baseURL, []);
  const command = 'Couper les réactions des participants';
  const own = page => page.locator('.board-presence').getByRole('button', { name: /vous/u }).first();
  const toggle = async () => {
    await own(host).click();
    await host.getByRole('menuitemcheckbox', { name: command, exact: true }).click();
    await host.keyboard.press('Escape');
  };
  try {
    await expect(button(member, 'Réagir')).toBeEnabled();
    await own(member).click();
    await expect(member.getByRole('menuitemcheckbox', { name: 'Couper les réactions sur mon écran', exact: true })).toBeVisible();
    await expect(member.getByRole('menuitemcheckbox', { name: command, exact: true })).toHaveCount(0);
    await member.keyboard.press('Escape');

    await toggle();
    await expect(button(member, 'Réactions coupées par l’animation')).toBeDisabled();
    await expect(button(host, 'Réagir')).toBeEnabled();
    // Une page rechargée le sait aussi.
    await member.goto(`/?board=${id}`);
    await expect(button(member, 'Réactions coupées par l’animation')).toBeDisabled();
    await toggle();
    await expect(button(member, 'Réagir')).toBeEnabled();
  } finally { await close(); }
});

test('K10 · plusieurs objets rejoignent le plan en un geste, une étape chacun, dans l’ordre de lecture', async ({ browser, baseURL }) => {
  const notes = [object('sticky', 'Troisième', -300, 60), object('sticky', 'Deuxième', 0, -190), object('sticky', 'Première', -300, -200), object('sticky', 'Seule', 300, 60)];
  const { host, at, close } = await room(browser, baseURL, notes);
  const names = panel => panel.locator('.presentation-row-label strong');
  const pick = async chosen => {
    for (const [index, { x, y }] of chosen.entries()) {
      if (index) await host.keyboard.down('Shift');
      await host.mouse.click(...await at(host, x + 90, y + 130));
      if (index) await host.keyboard.up('Shift');
    }
  };
  try {
    // Au clic droit, volet fermé : le tableau dit le résultat.
    await pick(notes.slice(0, 2));
    await host.mouse.click(...await at(host, 90, -60), { button: 'right' });
    await chooseContextCommand(host.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Plan, une étape par objet (2)', 'Ajouter à');
    await expect(host.getByText('2 étapes ajoutées au plan.', { exact: true })).toBeVisible();
    await armTool(host, 'v');
    await button(host, 'Plan de présentation').click();
    const plan = presentationOutlinePanel(host);
    await expect(names(plan)).toHaveText(['Deuxième', 'Troisième']);

    // Depuis le volet : ce que le plan contient déjà ne s’ajoute pas deux fois, et la zone reste proposée.
    const canvas = await host.getByTestId('board-canvas').boundingBox();
    expect(canvas.width).toBeGreaterThan(1_000);
    await host.getByTestId('board-canvas').focus();
    await host.keyboard.press('ControlOrMeta+a');
    await button(plan, 'Ajouter la sélection').click();
    const menu = host.getByRole('menu', { name: 'Ajouter la sélection', exact: true });
    await expect(menu.getByRole('menuitem')).toHaveText(['Une étape par objet (2)', 'Une zone autour de la sélection']);
    await menu.getByRole('menuitem', { name: 'Une étape par objet (2)', exact: true }).click();
    await expect(names(plan)).toHaveText(['Deuxième', 'Troisième', 'Première', 'Seule']);

    // La zone autour de tous se crée aussitôt, et son titre se tape dans le plan.
    await host.getByTestId('board-canvas').click({ position: { x: 300, y: 700 } });
    await pick(notes.slice(2));
    await button(plan, 'Ajouter la sélection').click();
    await expect(plan.getByRole('textbox')).toBeFocused();
    await host.keyboard.type('Tour de table');
    await host.keyboard.press('Enter');
    await expect(names(plan)).toHaveText(['Deuxième', 'Troisième', 'Première', 'Seule', 'Tour de table']);
  } finally { await close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { chooseBarCommand, chooseContextCommand, chooseOutlineAction, facilitateByApi, grantByApi, inBarMenu, leaveFullscreen, openAtStartView, openOutlineActions, presentationOutlinePanel, presentInWindow, registerByApi, setTimerDuration } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const steps = page => bar(page).getByRole('combobox', { name: 'Étape présentée', exact: true });
const shown = (page, name) => expect(steps(page).locator('option:checked')).toHaveText(name);
const zone = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 420, h: 300 });
const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 140, h: 140 });

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('presenting follows the plan, with its keys, its panel and its hidden steps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  // L’ordre du plan n’est pas celui des zones sur le tableau, et une zone n’y figure pas.
  const [context, decision, spare, question] = [zone('Contexte', 0), zone('Décision', 520), zone('Réserve', 1040), note('Questions ?', 60, 400)];
  const board = await plannedBoard(page, [context, decision, spare, question], [question, decision, context]);
  await open(page, board.id);
  await presentInWindow(page);

  await expect(steps(page).locator('option')).toHaveText(['Questions ?', 'Décision', 'Contexte']);
  await shown(page, 'Questions ?');
  await expect(bar(page)).toContainText('1 / 3');
  await expect(button(page, 'Étape précédente')).toBeDisabled();
  await inBarMenu(page, command => expect(command('Notes du présentateur')).toHaveCount(0));
  await page.keyboard.press('ArrowDown');
  await shown(page, 'Décision');
  await inBarMenu(page, command => expect(command('Notes du présentateur')).toBeVisible());
  await page.keyboard.press('ArrowRight');
  await shown(page, 'Contexte');
  await expect(button(page, 'Étape suivante')).toBeDisabled();
  await page.keyboard.press('ArrowUp');
  await shown(page, 'Décision');

  // Le plan s’ouvre à côté de l’étape ; un clic y va, et la saisie n’y fait pas défiler les étapes.
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(button(plan, 'Présenter Décision')).toHaveAttribute('aria-current', 'true');
  await button(plan, 'Présenter Contexte').click();
  await shown(page, 'Contexte');
  await chooseOutlineAction(plan, 'Contexte', 'Renommer');
  const title = plan.getByRole('textbox');
  await title.press('Home');
  await title.press('ArrowLeft');
  await title.press('ArrowUp');
  await shown(page, 'Contexte');
  await title.fill('Point de départ');
  await title.press('Enter');
  await shown(page, 'Point de départ');

  // Le menu d’une étape garde ses flèches et son Échap, et reste à l’écran en plein écran.
  const actions = await openOutlineActions(plan, 'Décision');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await shown(page, 'Point de départ');
  await page.keyboard.press('Escape');
  await expect(actions).toHaveCount(0);
  await expect(plan).toBeVisible();
  await expect(bar(page)).toBeVisible();
  await chooseBarCommand(page, 'Plein écran');
  await inBarMenu(page, command => expect(command('Quitter le plein écran')).toBeVisible());
  await chooseOutlineAction(plan, 'Décision', 'Renommer');
  await plan.getByRole('textbox').fill('Choix final');
  await plan.getByRole('textbox').press('Enter');
  await expect(button(plan, 'Présenter Choix final')).toBeVisible();
  await leaveFullscreen(page);

  // Une étape masquée garde sa place ; le texte d’un post-it ne se lit plus nulle part.
  await button(plan, 'Masquer Questions ?').click();
  await expect(steps(page).locator('option').first()).toHaveText('Étape masquée');
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);

  // Échap ferme d’abord le volet, puis la présentation.
  await button(plan, 'Présenter Choix final').press('Escape');
  await expect(plan).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(button(page, 'Présenter')).toBeVisible();
});

test('the bar carries the countdown and a celebration reaches everyone', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Animation'), registerByApi(reader, 'Ari Lecture')]);
    const [first, second] = [zone('Ouverture', 0), zone('Bilan', 520)];
    const board = await plannedBoard(page, [first, second], [second, first]);
    await grantByApi(page, board.id, email, 'viewer');
    await Promise.all([open(page, board.id), open(reader, board.id)]);
    // Chacun présente pour soi, même en lecture seule, sans les commandes qui demandent un droit.
    await button(reader, 'Présenter').click();
    await shown(reader, 'Bilan');
    await expect(button(bar(reader), 'Minuteur')).toHaveCount(0);
    await expect(button(bar(reader), 'Célébrer')).toHaveCount(0);
    // Le droit arrive pendant qu’il présente : modifier donne « Célébrer », animer donne aussi « Minuteur ».
    await grantByApi(page, board.id, email, 'editor');
    await expect(button(bar(reader), 'Célébrer')).toBeVisible();
    await expect(button(bar(reader), 'Minuteur')).toHaveCount(0);
    await facilitateByApi(page, board.id, reader);
    await expect(button(bar(reader), 'Minuteur')).toBeVisible();

    await button(page, 'Présenter').click();
    await button(bar(page), 'Célébrer').click();
    for (const view of [page, reader]) await expect(view.getByTestId('celebration')).toBeAttached();

    await button(bar(reader), 'Minuteur').click();
    const card = reader.getByRole('dialog', { name: 'Minuteur', exact: true });
    await setTimerDuration(card, 2);
    await button(card, 'Démarrer le minuteur').click();
    for (const view of [page, reader]) await expect(bar(view).getByRole('timer')).toBeVisible();
    await expect(button(bar(page), 'Minuteur')).toHaveCount(0);
    // Le temps écoulé et masqué, le bouton qui relance un minuteur revient, le clavier reste dans la barre et elle peut s’effacer.
    await button(bar(page), 'Masquer le minuteur').press('Enter');
    await expect(button(bar(page), 'Minuteur')).toBeAttached();
    await expect(bar(page).getByRole('timer')).toHaveCount(0);
    await expect(bar(page)).toBeFocused();
    const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.mouse.move(width / 2, height - 20);
    await page.mouse.move(width / 2, height / 3);
    await expect(bar(page).locator('.presentation__controls')).toHaveCSS('opacity', '0');
  } finally { await context.close(); }
});

test('a presentation keeps its place when the plan changes, and shows the whole board without a plan', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  // Aucune zone : le plan suffit pour présenter.
  const [one, two, three] = [note('Un', 0, 0), note('Deux', 220, 0), note('Trois', 440, 0)];
  const board = await plannedBoard(page, [one, two, three], [one, two, three]);
  const plan = await openPlan(page, board.id);
  await button(plan, 'Présenter').click();
  await shown(page, 'Un');
  await button(page, 'Étape suivante').click();
  await shown(page, 'Deux');
  // Le volet se range au départ : la barre le rouvre.
  await expect(plan).toHaveCount(0);
  await button(page, 'Plan de présentation').click();
  await chooseOutlineAction(plan, 'Deux', 'Retirer du plan');
  await shown(page, 'Trois');
  await expect(steps(page).locator('option')).toHaveText(['Un', 'Trois']);
  await chooseOutlineAction(plan, 'Trois', 'Retirer du plan');
  await shown(page, 'Un');
  await chooseOutlineAction(plan, 'Un', 'Retirer du plan');
  await expect(bar(page)).toContainText('Tableau entier');
  await button(page, 'Terminer la présentation').click();

  await button(plan, 'Présenter').click();
  await expect(bar(page)).toContainText('Tableau entier');
  await expect(steps(page)).toHaveCount(0);
  await expect(button(page, 'Étape suivante').or(button(page, 'Zone suivante'))).toBeDisabled();
});

test('on a phone the plan closes when the presentation starts, and opens again from the bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const areas = [zone('Ouverture', 0), zone('Bilan', 520)];
  const board = await plannedBoard(page, areas, areas);
  const plan = await openPlan(page, board.id);
  // Masquer une étape ajoute un rappel sous la liste, qui ne bouge pas : le doigt reste sur la même étape.
  const list = plan.getByRole('list', { name: 'Étapes du plan de présentation', exact: true });
  const top = (await list.boundingBox()).y;
  await button(plan, 'Masquer Bilan').click();
  await expect(plan.getByText('Masquer cache une étape à l’écran seulement')).toBeVisible();
  expect((await list.boundingBox()).y).toBe(top);
  await button(plan, 'Révéler Bilan').click();
  await expect(button(plan, 'Masquer Bilan')).toBeVisible();
  await presentInWindow(page, plan);
  await shown(page, 'Ouverture');
  await expect(plan).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await shown(page, 'Bilan');
  await chooseBarCommand(page, 'Plan de présentation');
  // Choisir une étape la montre : la fenêtre du plan se referme.
  await button(plan, 'Présenter Ouverture').click();
  await shown(page, 'Ouverture');
  await expect(plan).toHaveCount(0);
  await button(page, 'Terminer la présentation').click();
  await expect(bar(page)).toHaveCount(0);
  await expect(plan).toHaveCount(0);
});

test('a right click adds any single object to the plan, which names it, shows it and hides it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const shape = { id: randomUUID(), type: 'rect', text: 'Boîte à idées', x: -300, y: -60, w: 240, h: 120, color: '#cfeee0' };
  const grid = { id: randomUUID(), type: 'table', text: `canevif/table\n${JSON.stringify([['Idée', 'Coût'], ['Accueil', '']])}`, x: 60, y: -80, w: 320, h: 160, color: '#ffffff' };
  const board = await plannedBoard(page, [shape, grid], []);
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas').first();
  const box = await canvas.boundingBox();
  const outline = async () => (await (await page.request.get(`${board.path}/presentation-outline`, { headers: { ...board.headers, 'X-Canevif-Outline-Objects': '1' } })).json()).outline.steps;
  for (const [index, object] of [shape, grid].entries()) {
    await canvas.click({ button: 'right', position: { x: box.width / 2 + object.x + 30, y: box.height / 2 + object.y + object.h - 12 } });
    const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    // Sur une cellule, les commandes de l’objet sont rangées dans « Tableau ».
    const onCell = object === grid;
    if (onCell) await menu.getByRole('menuitem', { name: 'Tableau', exact: true }).press('ArrowRight');
    await chooseContextCommand(onCell ? menu.getByRole('menu', { name: 'Tableau', exact: true }) : menu, 'Plan de présentation');
    await expect.poll(async () => (await outline()).length).toBe(index + 1);
  }
  expect((await outline()).map(({ id, kind }) => [id, kind])).toEqual([[shape.id, 'rect'], [grid.id, 'table']]);

  await button(page, 'Présenter').click();
  await expect(steps(page).locator('option')).toHaveText(['Boîte à idées', 'Idée · Coût · Accueil']);
  await page.keyboard.press('ArrowRight');
  await shown(page, 'Idée · Coût · Accueil');
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await button(plan, 'Masquer Boîte à idées').click();
  await expect(steps(page).locator('option').first()).toHaveText('Étape masquée');
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
});

test('a note turned into a shape stays in the plan, and in the plan of the other pages', async ({ page, context }) => {
  await registerByApi(page, 'Lou Animation');
  const idea = note('Boîte à idées', -70, -70);
  const board = await plannedBoard(page, [idea, note('Repère', 300, -70)], [idea]);
  const other = await context.newPage();
  await Promise.all([openAtStartView(page, board.id), openPlan(other, board.id)]);
  await button(page, 'Plan de présentation').click();
  await expect(presentationOutlinePanel(page).getByRole('listitem')).toHaveCount(1);
  const canvas = page.getByTestId('board-canvas').first();
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 + 50 } });
  const objectBar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const stored = async () => (await (await page.request.get(board.path)).json()).objects.find(({ id }) => id === idea.id).type;
  for (const [name, type, shownAs] of [['Rectangle', 'rect', 'la forme'], ['Post-it carré', 'sticky', 'le post-it']]) {
    await button(objectBar, 'Changer de type').click();
    await objectBar.getByRole('menuitem', { name, exact: true }).click();
    await expect.poll(stored).toBe(type);
    await expect(button(objectBar, `Verrouiller ${shownAs}`)).toBeVisible();
    for (const where of [page, other]) {
      const plan = presentationOutlinePanel(where);
      await expect(plan.getByRole('listitem')).toHaveCount(1);
      await expect(plan.getByRole('listitem')).toContainText('Boîte à idées');
    }
  }
});

test('a sketch joins the plan as one step, framed and selected with all its strokes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Croquis');
  const groupId = randomUUID();
  const stroke = (x, y, w, h) => ({ id: randomUUID(), type: 'pen', x, y, w, h, points: [{ x: 0, y: 0 }, { x: w, y: h }], strokeWidth: 8, stroke: '#7048a8', groupId });
  const strokes = [stroke(-200, -80, 160, 0), stroke(-40, -80, 0, 160), stroke(-200, 80, 160, 0)];
  const shape = { id: randomUUID(), type: 'rect', text: 'Boîte', x: 700, y: 500, w: 200, h: 120 };
  const board = await plannedBoard(page, [...strokes, shape], []);
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas').first();
  const box = await canvas.boundingBox();
  const outline = async () => (await (await page.request.get(`${board.path}/presentation-outline`, { headers: { ...board.headers, 'X-Canevif-Outline-Objects': '1' } })).json()).outline.steps;
  await canvas.click({ button: 'right', position: { x: box.width / 2 - 120, y: box.height / 2 - 80 } });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Plan de présentation');
  await expect.poll(outline).toHaveLength(1);
  // Le croquis entre tel quel : aucune zone ne l’entoure.
  const { objects } = await (await page.request.get(board.path)).json();
  expect(objects.map(({ type, frameParentId }) => [type, frameParentId ?? null])).toEqual([...strokes.map(() => ['pen', null]), ['rect', null]]);

  await button(page, 'Présenter').click();
  await expect(steps(page).locator('option')).toHaveText(['Dessin']);
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(button(plan, 'Présenter Dessin')).toBeVisible();
  // Masquer ne cacherait qu’un trait : la commande n’est pas proposée.
  await expect(button(plan, 'Masquer Dessin')).toHaveCount(0);
  await plan.getByRole('button', { name: 'Tuiles' }).click();
  await expect(plan.locator('.presentation-outline-sketch polyline')).toHaveCount(3);
});

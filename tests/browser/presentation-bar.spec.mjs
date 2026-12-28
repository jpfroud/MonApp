import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { acknowledgePrivateMode, chooseBarCommand, chooseOutlineAction, createBoardByApi, facilitateByApi, grantByApi, leaveFullscreen, openFacilitation, presentationOutlinePanel, presentInWindow, presentTogether, registerByApi, setTimerDuration } from './support.mjs';

// Un travailleur de service actif répondrait à la place des attentes posées sur le réseau.
test.use({ serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const shown = (page, name) => expect(bar(page).getByRole('combobox', { name: 'Étape présentée', exact: true }).locator('option:checked')).toHaveText(name);
const zone = (text, x, w = 420, h = 300) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w, h });
const curtains = page => page.getByRole('img', { name: 'Étape masquée', exact: true });
/** Place exacte à l’écran d’une étape masquée : son rideau, reconnu à ses proportions. */
const placeOf = async (page, { w, h }) => (await curtains(page).evaluateAll(all => all.map(node => node.getBoundingClientRect().toJSON())))
  .find(box => Math.abs(box.width / box.height - w / h) < .01);
/** Un temps bien plus long que tout délai d’effacement de la barre. */
const pause = page => page.clock.fastForward(8_000);

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

/** Réseau lent : la lecture du plan attend `release`. */
async function holdPlan(page) {
  const waiting = [];
  let held = false;
  await page.route('**/presentation-outline', async route => {
    if (held) await new Promise(resolve => { waiting.push(resolve); });
    await route.continue();
  });
  return {
    async during(action) {
      held = true;
      await button(page, 'Présenter').click();
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      await action();
      held = false;
      for (const answer of waiting.splice(0)) answer();
    },
  };
}

test('presenting fills the screen, and its bar rests until the pointer or the keyboard needs it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Atelier', 520), zone('Bilan', 1040)];
  const board = await plannedBoard(page, steps, steps);
  await open(page, board.id);
  await button(page, 'Présenter').click();
  await shown(page, 'Ouverture');
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.matches('.board-app'))).toBe(true);

  const controls = bar(page).locator('.presentation__controls');
  const point = async bottom => {
    const [width, height] = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    await page.mouse.move(width / 2, bottom ? height - 30 : height / 3);
  };
  await point(false);
  await expect(controls).toHaveCSS('opacity', '0');
  await point(true);
  await expect(controls).toHaveCSS('opacity', '1');
  await button(page, 'Étape suivante').click();
  await shown(page, 'Atelier');
  await point(false);
  await expect(controls).toHaveCSS('opacity', '0');
  await page.keyboard.press('Tab');
  await expect(controls).toHaveCSS('opacity', '1');

  // Quitter le plein écran ne quitte pas la présentation. Échap range d’abord le laser.
  await leaveFullscreen(page);
  await shown(page, 'Atelier');
  await button(page, 'Pointeur laser').click();
  await expect(button(page, 'Pointeur laser')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pointeur laser')).toHaveAttribute('aria-pressed', 'false');
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(button(page, 'Présenter')).toBeVisible();
});

test('a step leaves room for its title and for its whole instruction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  // Une petite zone s’agrandit beaucoup à l’écran, son titre aussi. Un post-it masqué, de la largeur de la zone, donne sa place exacte.
  const [opening, end] = [zone('Ouverture', 0, 160, 100), zone('Bilan', 520)];
  const [above, below] = [{ ...opening, h: 40 }, { ...end, y: end.h - 60, h: 60 }].map(place => ({ ...place, id: randomUUID(), type: 'sticky', text: 'Repère' }));
  const board = await plannedBoard(page, [opening, end, above, below], [opening, end, above, below]);
  const instruction = `${'Écrivez une idée par post-it. '.repeat(8).trim()}\nRegroupez-les ensuite.`;
  await board.instruct(end, instruction);
  for (const step of [above, below]) await board.cover('hide', step);
  await open(page, board.id);
  await presentInWindow(page);
  const card = page.getByRole('region', { name: 'Consigne de l’étape', exact: true });
  const onScreen = async step => {
    const box = await placeOf(page, step);
    const { width, height } = page.viewportSize();
    return box && box.top >= 0 && box.bottom <= height && box.left >= 0 && box.right <= width ? box : undefined;
  };

  await shown(page, 'Ouverture');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => { const box = await onScreen(above); return box && box.top >= 23 * box.height / above.h - 1; }).toBe(true);

  await page.keyboard.press('ArrowRight');
  await shown(page, 'Bilan');
  await expect(card).toHaveText(instruction);
  await expect.poll(async () => { const box = await onScreen(below); return box && box.bottom <= (await card.boundingBox()).y; }).toBe(true);
  // Le plan s’ouvre à côté de la consigne, sans qu’elle le couvre.
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await expect.poll(async () => {
      const [text, panel] = [await card.boundingBox(), await plan.boundingBox()];
      return text.x >= 0 && text.width > 400 && text.x + text.width <= panel.x && panel.x > width / 2;
    }).toBe(true);
  }
  await button(page, 'Plan de présentation').click();
  await expect(plan).toHaveCount(0);

  const { height } = await onScreen(below);
  await button(card, 'Masquer la consigne').press('Enter');
  await expect(card).toHaveCount(0);
  // Le clavier reste dans la présentation, et la place rendue agrandit l’étape.
  await expect(bar(page)).toBeFocused();
  await expect.poll(async () => (await onScreen(below)).height).toBeGreaterThan(height);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(card).toHaveText(instruction);

  // Une relecture qui échoue garde la consigne entière. Changer d’étape depuis la consigne garde le clavier.
  await page.route('**/presentation-outline/instructions?*', route => route.abort());
  const failed = page.waitForEvent('requestfailed', request => request.url().includes('/presentation-outline/instructions'));
  await board.instruct(above, 'Lisez le repère.');
  await failed;
  await board.cover('reveal', above);
  await expect(curtains(page)).toHaveCount(1);
  await expect(card).toHaveText(instruction);
  await card.focus();
  await page.keyboard.press('ArrowLeft');
  await shown(page, 'Ouverture');
  await expect(card).toHaveCount(0);
  await expect(bar(page)).toBeFocused();

  // La consigne d’une étape masquée se tait comme son titre, jusqu’à ce qu’elle soit révélée.
  await page.unroute('**/presentation-outline/instructions?*');
  await board.cover('hide', end);
  await page.keyboard.press('ArrowRight');
  await shown(page, 'Bilan');
  await expect(card).toHaveCount(0);
  await board.cover('reveal', end);
  await expect(card).toHaveText(instruction);
});

test('the bar stays while the keyboard, a menu or a countdown uses it, then rests again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
  const board = await plannedBoard(page, steps, steps);
  await page.clock.install();
  await open(page, board.id);
  await presentInWindow(page);
  const controls = bar(page).locator('.presentation__controls');
  const near = () => page.mouse.move(640, 700);
  const away = () => page.mouse.move(640, 240);
  const leaveBar = () => page.getByTestId('board-canvas').first().focus();

  await near();
  await bar(page).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Étape suivante')).toBeFocused();
  await away();
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '1');
  await leaveBar();
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '0');

  // Le pointeur qui sort par le bas de la fenêtre ne la retient pas.
  await near();
  await expect(controls).toHaveCSS('opacity', '1');
  await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })));
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '0');

  await near();
  await button(bar(page), 'Minuteur').click();
  const card = page.getByRole('dialog', { name: 'Minuteur', exact: true });
  await setTimerDuration(card, 30);
  await away();
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '1');
  await button(card, 'Démarrer le minuteur').click();
  await expect(bar(page).getByRole('timer')).toBeVisible();
  await away();
  await leaveBar();
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '1');
  // Le temps écoulé puis masqué de lui-même, la barre s’efface de nouveau.
  await page.clock.fastForward(60_000);
  await expect(button(bar(page), 'Minuteur')).toBeAttached();
  await pause(page);
  await expect(controls).toHaveCSS('opacity', '0');
});

test('without a hovering pointer the bar stays on screen, and folds away by its button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Les trois moteurs n’imitent pas de la même façon un écran sans survol.
  await page.addInitScript(() => {
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => native(query.includes('hover') ? 'not all' : query);
  });
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Atelier', 520)];
  const board = await plannedBoard(page, steps, steps);
  await page.clock.install();
  await open(page, board.id);
  await presentInWindow(page);
  await pause(page);
  await expect(bar(page).locator('.presentation__controls')).toHaveCSS('opacity', '1');
  await button(page, 'Replier les commandes').click();
  await expect(button(page, 'Pointeur laser')).toBeHidden();
  await button(page, 'Étape suivante').click();
  await shown(page, 'Atelier');
  await button(page, 'Déplier les commandes').click();
  await expect(button(page, 'Pointeur laser')).toBeVisible();
});

test('on a touch screen with a mouse, the tap that brings the bar back chooses nothing', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const native = window.matchMedia.bind(window);
      window.matchMedia = query => native(query.includes('hover') ? 'all' : query);
    });
    await registerByApi(page, 'Lou Animation');
    const steps = [zone('Ouverture', 0), zone('Atelier', 520)];
    const board = await plannedBoard(page, steps, steps);
    await page.clock.install();
    await open(page, board.id);
    await presentInWindow(page);
    await page.mouse.move(640, 240);
    const controls = bar(page).locator('.presentation__controls');
    await pause(page);
    await expect(controls).toHaveCSS('opacity', '0');
    const next = await button(page, 'Étape suivante').boundingBox();
    const tap = () => page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2);
    await tap();
    await expect(controls).toHaveCSS('opacity', '1');
    await shown(page, 'Ouverture');
    await tap();
    await shown(page, 'Atelier');
    await pause(page);
    await expect(controls).toHaveCSS('opacity', '0');
  } finally { await context.close(); }
});

test('a board without a plan or a zone is presented as a whole', async ({ page }) => {
  await registerByApi(page, 'Lou Animation');
  await open(page, await createBoardByApi(page, 'Tableau vide'));
  await presentInWindow(page);
  await expect(bar(page)).toContainText('Tableau entier');
  await expect(bar(page).getByRole('combobox')).toHaveCount(0);
  await expect(button(page, 'Zone suivante')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
});

test('the whole board stays in view when the screen changes size, until someone moves it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  // Une seule forme, bien plus large que l’écran : ses bords sont ceux du tableau, et rien d’autre n’est peint.
  const board = await plannedBoard(page, [{ id: randomUUID(), type: 'rect', text: '', x: 0, y: 0, w: 3000, h: 1200, color: '#287278' }], []);
  const canvas = page.getByTestId('board-canvas').first();
  const painted = () => canvas.evaluate(surface => {
    const { width, height, clientWidth, clientHeight } = surface;
    // Juste après un changement de taille, le canevas garde l’image d’avant, étirée aux mesures neuves : rien à y lire encore.
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (width !== Math.round(clientWidth * ratio) || height !== Math.round(clientHeight * ratio)) return { screen: clientWidth, x: [-1, -1], y: [-1, -1] };
    const { data } = surface.getContext('2d').getImageData(0, 0, width, height);
    const [across, down] = [[], []];
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] < 250) continue;
      across[index / 4 % width] = true;
      down[Math.floor(index / 4 / width)] = true;
    }
    const span = line => [line.indexOf(true), line.lastIndexOf(true)].map(value => Math.round(value * clientWidth / width));
    return { screen: clientWidth, x: span(across), y: span(down) };
  });
  // La marge du cadrage : 32 pixels de chaque côté.
  const fills = width => expect.poll(async () => { const { screen, x } = await painted(); return [screen, Math.abs(x[0] - 32) < 4, Math.abs(width - x[1] - 32) < 4]; })
    .toEqual([width, true, true]);
  await open(page, board.id);
  await presentInWindow(page);
  await expect(bar(page)).toContainText('Tableau entier');
  await fills(1280);
  await page.setViewportSize({ width: 900, height: 600 });
  await fills(900);

  // En quittant, la vue d’avant la présentation revient ; « Tout afficher » recadre, sur la nouvelle taille.
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await button(page, 'Tout afficher (0)').click();
  /** Première image peinte qui convient : la suivante peut être vide, le temps d’un changement de taille. */
  const paintedWhen = async suits => {
    let seen;
    await expect.poll(async () => { seen = await painted(); return seen.x[0] >= 0 && suits(seen); }).toBe(true);
    return seen;
  };
  const whole = await paintedWhen(({ screen, x }) => screen === 1280 && x[0] > 40 && x[1] < 1270 && x[1] - x[0] > 900);
  await button(page, 'Tout afficher (0)').click();
  await canvas.press('ArrowRight');
  const { y } = await paintedWhen(({ x }) => x[0] < whole.x[0]);
  expect(Math.abs(y[1] - y[0] - (whole.y[1] - whole.y[0]))).toBeLessThan(3);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect.poll(async () => { const moved = await painted(); return moved.screen === 1100 && Math.abs(moved.y[1] - moved.y[0] - (y[1] - y[0])) < 3; }).toBe(true);
});

test('up and down go from step to step in the plan, and the view follows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  // Trois proportions : le rideau de chaque étape dit où elle est à l’écran.
  const steps = [zone('Ouverture', 0), zone('Atelier', 520, 420, 220), zone('Bilan', 1040, 420, 150)];
  const board = await plannedBoard(page, steps, steps);
  for (const step of steps) await board.cover('hide', step);
  const plan = await openPlan(page, board.id);
  const centred = step => expect.poll(async () => {
    const [box, panel] = [await placeOf(page, step), await plan.boundingBox()];
    return Boolean(box) && box.left > 0 && box.right < panel.x && Math.abs((box.left + box.right - panel.x) / 2) < 60;
  }).toBe(true);
  await button(plan, 'Cadrer Ouverture').focus();
  await page.keyboard.press('ArrowDown');
  await centred(steps[1]);
  await page.keyboard.press('ArrowDown');
  await expect(button(plan, 'Cadrer Bilan')).toBeFocused();
  await expect(button(plan, 'Cadrer Bilan')).toHaveAttribute('aria-current', 'true');
  await centred(steps[2]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(button(plan, 'Cadrer Atelier')).toBeFocused();
  await expect(button(plan, 'Cadrer Atelier')).toHaveAttribute('aria-current', 'true');
  await centred(steps[1]);
  // Hors présentation, le plan montre l’étape sans retenir la vue : la fenêtre change de taille, le zoom reste.
  const before = await placeOf(page, steps[1]);
  await page.setViewportSize({ width: 1000, height: 640 });
  await expect.poll(async () => Math.abs((await placeOf(page, steps[1])).left - before.left + 140) < 2).toBe(true);
  expect(Math.abs((await placeOf(page, steps[1])).width - before.width)).toBeLessThan(1);
  await page.setViewportSize({ width: 1280, height: 720 });
  await button(plan, 'Tuiles').click();
  await button(plan, 'Cadrer Atelier').press('ArrowUp');
  await expect(button(plan, 'Cadrer Ouverture')).toHaveAttribute('aria-current', 'true');
  await centred(steps[0]);
});

test('a board that changes while its plan is being read says so, and nothing starts by surprise', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(page, 'Ari Lecture')]);
    const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
    const board = await plannedBoard(owner, steps, steps);
    await grantByApi(owner, board.id, email, 'viewer');
    await open(page, board.id);
    await (await holdPlan(page)).during(async () => {
      await grantByApi(owner, board.id, email, 'editor');
      await expect(button(page, 'Post-it (N)')).toBeEnabled();
    });
    await expect(page.getByText('Le tableau vient de changer. Relancez la présentation.', { exact: true })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await button(page, 'Présenter').click();
    await shown(page, 'Ouverture');
  } finally { await context.close(); }
});

test('a guided view and a common show come before one’s own presentation, and a private round or groups leave the plan aside', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await acknowledgePrivateMode(context);
  try {
    const page = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(page, 'Ari Équipe')]);
    const [opening, closing] = [zone('Ouverture', 0), zone('Bilan', 520)];
    const board = await plannedBoard(owner, [opening, closing], [closing, opening]);
    await grantByApi(owner, board.id, email, 'editor');
    await Promise.all([open(owner, board.id), open(page, board.id)]);
    const status = text => page.getByRole('status').filter({ hasText: text });
    const zones = view => bar(view).getByRole('combobox', { name: 'Zone présentée', exact: true });
    const plan = await holdPlan(page);

    // Quelqu’un prend la main pendant la lecture du plan : la vue guidée reste, et la page le dit.
    await plan.during(async () => {
      await button(owner, 'Lou Animation (vous)').click();
      await owner.getByRole('menuitem', { name: 'Rassembler les participants ici', exact: true }).click();
      await button(owner, 'Garder les vues avec moi').click();
      await expect(status('Lou Animation guide votre vue')).toHaveCount(1);
    });
    await expect(page.getByText('Lou Animation guide votre vue.', { exact: true })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await button(owner, 'Les libérer').click();
    await expect(status('Vous suivez Lou Animation')).toBeVisible();

    // Une présentation commune rejointe pendant cette lecture n’est pas remplacée : elle suit toujours qui présente.
    await plan.during(async () => {
      await presentTogether(owner);
      await button(page, 'Rejoindre la présentation').click();
      await shown(page, 'Bilan');
    });
    await button(owner, 'Étape suivante').click();
    await shown(page, 'Ouverture');
    await button(owner, 'Terminer la présentation').click();
    for (const view of [owner, page]) await expect(bar(view)).toHaveCount(0);

    // En mode privé le plan ne se lit pas : les zones défilent dans leur ordre, et la page dit pourquoi.
    const round = async data => {
      const response = await owner.request.post(`${board.path}/private-workshop`, { headers: board.headers, data });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()).round;
    };
    const { id: roundId } = await round({ action: 'start', anonymous: false, allowOthersToClose: false });
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await button(page, 'Présenter').click();
    await expect(page.getByText('En mode privé, la présentation suit les zones du tableau, pas son plan.', { exact: true })).toBeVisible();
    await expect(zones(page).locator('option')).toHaveText(['Ouverture', 'Bilan']);
    await button(page, 'Terminer la présentation').click();
    await round({ action: 'close', roundId });
    await button(page, 'Présenter').click();
    await shown(page, 'Bilan');
    await button(page, 'Terminer la présentation').click();

    // Pendant le travail en groupes, qui est retenu dans sa zone ne présente pas ; les autres présentent les zones.
    await openFacilitation(owner, 'Groupes d’atelier');
    const groups = owner.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const { text } of [opening, closing]) await groups.getByRole('checkbox', { name: text, exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de Ari Équipe', exact: true }).selectOption(opening.id);
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await button(groups, 'Démarrer les groupes').click();
    await expect(button(groups, 'Terminer les groupes')).toBeVisible();
    await expect(button(page, 'Présenter')).toHaveCount(0);
    await owner.keyboard.press('Escape');
    await expect(groups).toHaveCount(0);
    await button(owner, 'Présenter').click();
    await expect(owner.getByText('Pendant le travail en groupes, la présentation suit les zones du tableau, pas son plan.', { exact: true })).toBeVisible();
    await expect(zones(owner).locator('option')).toHaveText(['Ouverture', 'Bilan']);
  } finally { await context.close(); }
});

test('a facilitator whose role ends keeps the plan open and the text they were typing', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Lou Organisation'), registerByApi(page, 'Jo Animation')]);
    const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
    const board = await plannedBoard(owner, steps, steps);
    await grantByApi(owner, board.id, email, 'editor');
    await facilitateByApi(owner, board.id, page);
    const plan = await openPlan(page, board.id);
    await chooseOutlineAction(plan, 'Ouverture', 'Ajouter la consigne');
    const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
    await draft.fill('Posez vos questions');
    await expect(button(plan, 'Enregistrer la consigne')).toBeEnabled();

    await facilitateByApi(owner, board.id, page, false);
    await expect(plan.getByText('Vous ne pouvez plus modifier le plan pour le moment. Votre texte reste ici : copiez-le si besoin.', { exact: true })).toBeVisible();
    await expect(draft).toHaveText('Posez vos questions');
    await expect(draft).not.toBeEditable();
    await expect(button(plan, 'Enregistrer la consigne')).toHaveCount(0);
    await expect(plan.getByRole('button', { name: /^(Masquer|Révéler) / })).toHaveCount(0);
    await expect(plan.getByRole('listitem')).toHaveCount(2);

    await facilitateByApi(owner, board.id, page);
    await expect(draft).toBeEditable();
    await button(plan, 'Enregistrer la consigne').click();
    await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
    await expect(draft).toHaveText('Posez vos questions');
  } finally { await context.close(); }
});

test('a text typed while the plan changes elsewhere is saved, and a step that closes gives it back', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Lou Organisation'), registerByApi(page, 'Jo Animation')]);
    const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
    const later = [zone('Pause', 1_040), zone('Suite', 1_560)];
    const board = await plannedBoard(owner, [...steps, ...later], steps);
    await grantByApi(owner, board.id, email, 'editor');
    await facilitateByApi(owner, board.id, page);
    const plan = await openPlan(page, board.id);
    const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
    const entries = plan.getByRole('listitem');

    // Une étape ajoutée ailleurs change le plan, ni la consigne ni le titre : ils s’enregistrent du premier coup.
    await chooseOutlineAction(plan, 'Ouverture', 'Ajouter la consigne');
    await draft.fill('Posez vos questions');
    await board.pin(later[0]);
    await expect(entries).toHaveCount(3);
    await button(plan, 'Enregistrer la consigne').click();
    await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
    await button(plan, 'Fermer la consigne').click();
    await chooseOutlineAction(plan, 'Bilan', 'Renommer');
    const title = plan.getByRole('textbox', { name: 'Titre de l’étape', exact: true });
    await title.fill('Conclusion');
    await board.pin(later[1]);
    await expect(entries).toHaveCount(4);
    await title.press('Enter');
    await expect(entries.nth(1)).toContainText('Conclusion');

    // Une étape masquée se tait avec le rôle : le texte non enregistré revient à la personne qui l’écrivait.
    await board.cover('hide', steps[1]);
    await chooseOutlineAction(plan, 'Conclusion', 'Ajouter la consigne');
    await draft.fill('Ce que nous retenons');
    await facilitateByApi(owner, board.id, page, false);
    const kept = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(kept).toContainText('La consigne s’est fermée avant d’être enregistrée. Gardez votre texte avant de fermer.');
    await expect(kept.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Ce que nous retenons');
    await button(kept, 'Fermer').last().click();
    await expect(draft).toHaveCount(0);
  } finally { await context.close(); }
});

test('an instruction is typed at once and never replaces another person’s in silence', async ({ page }) => {
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
  const board = await plannedBoard(page, steps, steps);
  const plan = await openPlan(page, board.id);
  const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
  let answer;
  await page.route('**/presentation-outline/instructions?*', async route => {
    await new Promise(resolve => { answer = resolve; });
    await route.continue();
  });
  const write = async (step, text, meanwhile) => {
    await chooseOutlineAction(plan, step, 'Ajouter la consigne');
    await expect(draft).toBeFocused();
    await page.keyboard.type(text);
    await expect.poll(() => typeof answer).toBe('function');
    await meanwhile?.();
    answer();
    answer = undefined;
  };
  await write('Ouverture', 'Posez vos questions');
  await expect(draft).toHaveText('Posez vos questions');
  await button(plan, 'Enregistrer la consigne').click();
  await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
  // Fermer la consigne de soi-même, sans l’enregistrer, y renonce : rien ne revient.
  await draft.fill('Un texte dont je ne veux plus');
  await button(plan, 'Fermer la consigne').click();
  await expect(draft).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Texte non ajouté', exact: true })).toHaveCount(0);

  // L’autre consigne arrive pendant la lecture : le plan l’annonce, la saisie reste, l’enregistrement est refusé.
  await write('Bilan', 'Mon texte', () => board.instruct(steps[1], 'Texte d’une autre personne'));
  await expect(plan.getByRole('alert')).toHaveText('Une autre personne vient d’écrire cette consigne.');
  await expect(draft).toHaveText('Mon texte');
  await button(plan, 'Enregistrer la consigne').click();
  await expect(plan.getByRole('alert')).toContainText('La consigne a changé');
  await page.unroute('**/presentation-outline/instructions?*');
  await button(plan, 'Remplacer la saisie par la consigne actuelle').click();
  await expect(draft).toHaveText('Texte d’une autre personne');
  await button(plan, 'Fermer la consigne').click();

  // Une consigne déjà écrite se relit : le volet dit qu’elle arrive avant de la rendre modifiable.
  await page.route('**/presentation-outline/instructions?*', async route => {
    await new Promise(resolve => { answer = resolve; });
    await route.continue();
  });
  await chooseOutlineAction(plan, 'Ouverture', 'Modifier la consigne');
  await expect(plan.getByText('Chargement de la consigne…', { exact: true })).toBeVisible();
  await expect(draft).not.toBeEditable();
  await expect.poll(() => typeof answer).toBe('function');
  answer();
  await expect(draft).toHaveText('Posez vos questions');
  await expect(draft).toBeEditable();
  await expect(plan.getByText('Chargement de la consigne…', { exact: true })).toHaveCount(0);
});

test('an address written in a step instruction opens its site in a new window', async ({ page, context }) => {
  await context.route('https://exemple.fr/**', route => route.fulfill({ contentType: 'text/html', body: '<p>Site</p>' }));
  await registerByApi(page, 'Iris Consigne');
  const step = zone('Lecture', 0);
  const board = await plannedBoard(page, [step], [step]);
  await board.instruct(step, 'Lisez https://exemple.fr/guide, puis votez.');
  await open(page, board.id);
  await presentInWindow(page);
  const link = page.getByRole('region', { name: 'Consigne de l’étape', exact: true }).getByRole('link', { name: 'https://exemple.fr/guide', exact: true });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const opened = context.waitForEvent('page');
  await link.click();
  await expect(await opened).toHaveURL('https://exemple.fr/guide');
});

test('an instruction whose address may imitate another site warns before it opens', async ({ page }) => {
  await registerByApi(page, 'Lou Prudence');
  const step = zone('Ouverture', 0);
  const board = await plannedBoard(page, [step], [step]);
  await board.instruct(step, 'Lisez https://ex\u0430mple.org/guide puis https://exemple.fr/suite.');
  await open(page, board.id);
  await presentInWindow(page);
  const card = page.getByRole('region', { name: 'Consigne de l’étape', exact: true });
  await card.getByRole('link', { name: /guide$/u }).click();
  const warning = page.getByRole('dialog', { name: 'Ouvrir ce site ?', exact: true });
  await expect(warning.locator('.link-warning__site')).toHaveText(/^xn--/u);
  await expect(warning).toContainText('peuvent imiter celui d’un autre site');
  await button(warning, 'Annuler').click();
  await expect(warning).toHaveCount(0);
  expect(page.context().pages()).toHaveLength(1);
  // Une adresse ordinaire, lue en entier, s’ouvre sans détour.
  await page.context().route('https://exemple.fr/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Suite</title>' }));
  const opened = page.context().waitForEvent('page');
  await card.getByRole('link', { name: /suite$/u }).click();
  await (await opened).close();
  await expect(warning).toHaveCount(0);
});

for (const [size, viewport, tools, tucked] of [
  ['grand écran', { width: 1440, height: 900 }, ['Pointeur laser', 'Minuteur', 'Célébrer', 'Plein écran', 'Plan de présentation'], []],
  ['téléphone', { width: 390, height: 844 }, [], ['Pointeur laser', 'Minuteur', 'Célébrer', 'Plan de présentation']],
]) {
  test(`la barre tient sur une ligne et garde l’essentiel, le reste est dans son menu, sur ${size}`, async ({ page, browser, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    const wide = viewport.width > 840;
    // Sur téléphone, une page n’a pas toujours le plein écran ; dans Firefox il changerait aussi la largeur de l’essai.
    if (!wide) await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
    const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
      const reader = await context.newPage();
      const [, email] = await Promise.all([registerByApi(page, 'Lou Animation'), registerByApi(reader, 'Zoé Lecture')]);
      const steps = [zone('Ouverture', 0), zone('Atelier', 520)];
      const board = await plannedBoard(page, steps, steps);
      await grantByApi(page, board.id, email, 'commenter');
      await Promise.all([open(page, board.id), open(reader, board.id)]);
      await presentTogether(page);
      await button(reader, 'Rejoindre la présentation').click();
      await expect(bar(reader).getByRole('combobox', { name: 'Étape présentée', exact: true })).toBeVisible();

      const names = view => bar(view).locator('.presentation__controls').getByRole('button')
        .evaluateAll(all => all.map(item => (item.getAttribute('aria-label') ?? item.textContent).replace('Quitter le plein écran', 'Plein écran')));
      const menuButton = 'Autres commandes de présentation';
      expect(await names(page)).toEqual(['Étape précédente', 'Étape suivante', 'Faire suivre', ...tools, menuButton, 'Terminer la présentation']);
      for (const view of [page, reader]) {
        const box = await bar(view).locator('.presentation__controls').boundingBox();
        expect(box.height).toBeLessThan(50);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      }

      // Au clavier : le menu s’ouvre, se parcourt, et rend le clavier à son bouton.
      await button(page, menuButton).press('Enter');
      const menu = page.getByRole('menu', { name: menuButton, exact: true });
      await expect(menu.locator('button').first()).toBeFocused();
      const commands = await menu.locator('button').evaluateAll(all => all.map(item => item.getAttribute('aria-label')));
      for (const name of [...tucked, 'Réagir', 'Notes du présentateur', 'Quiz de la présentation', 'Commentaires des participants', 'Passer la main',
        'Mettre la projection en pause', 'Ouvrir le canevas']) expect(commands).toContain(name);
      await page.keyboard.press('ArrowDown');
      await shown(page, 'Ouverture');
      if (testInfo.project.name === 'chromium') {
        await page.screenshot({ path: testInfo.outputPath('barre-conduire.png') });
        await reader.screenshot({ path: testInfo.outputPath('barre-suivre.png') });
      }
      // En plein écran, Échap appartient au navigateur.
      if (wide) {
        await button(page, menuButton).press('Enter');
        await expect(menu).toHaveCount(0);
        await button(page, 'Quitter le plein écran').press('Enter');
        await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
        await button(page, menuButton).press('Enter');
        await expect(menu).toBeVisible();
      }
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(button(page, menuButton)).toBeFocused();

      // Le quiz s’ouvre depuis le menu, et le rend en se fermant.
      await chooseBarCommand(page, 'Quiz de la présentation', 'keyboard');
      const quiz = page.getByRole('region', { name: 'Quiz de la présentation', exact: true });
      await expect(quiz).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(quiz).toHaveCount(0);
      await expect(button(page, menuButton)).toBeFocused();
      await expect(button(reader, 'Réagir')).toBeVisible();
    } finally { await context.close(); }
  });
}

test('ending before the server answers « Faire suivre » opens nothing again, for anyone', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Animation'), registerByApi(reader, 'Zoé Lecture')]);
    const steps = [zone('Ouverture', 0), zone('Atelier', 520)];
    const board = await plannedBoard(page, steps, steps);
    await grantByApi(page, board.id, email, 'commenter');
    // Réseau lent : l’annonce de la présentation commune attend.
    let held = [];
    let stops = 0;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      socket.onMessage(wire => { if (String(wire).includes('"shared-presentation-stop"')) stops++; server.send(wire); });
      server.onMessage(wire => {
        if (held && String(wire).includes('"type":"shared-presentation"')) held.push(() => socket.send(wire));
        else socket.send(wire);
      });
    });
    await Promise.all([open(page, board.id), open(reader, board.id)]);
    await button(page, 'Présenter').click();
    await shown(page, 'Ouverture');
    await button(page, 'Faire suivre').click();
    await expect(button(reader, 'Rejoindre la présentation')).toBeVisible();
    await button(page, 'Terminer la présentation').click();
    await expect(bar(page)).toHaveCount(0);
    const waiting = held;
    held = null;
    for (const deliver of waiting) deliver();
    await expect.poll(() => stops).toBe(1);
    await expect(button(reader, 'Rejoindre la présentation')).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('the quiz ranking only offers zones, not the other steps of the plan', async ({ page }) => {
  await registerByApi(page, 'Lou Animation');
  const zones = [zone('Ouverture', 0), zone('Atelier', 520), zone('Bilan', 1040)];
  const note = { id: randomUUID(), type: 'sticky', text: 'Une idée du plan', x: 0, y: 600, w: 200, h: 200 };
  const board = await plannedBoard(page, [...zones, note], [...zones, note]);
  await board.cover('hide', note);
  await open(page, board.id);
  await expect(curtains(page)).toHaveCount(1);
  await presentTogether(page);
  await chooseBarCommand(page, 'Quiz de la présentation', 'keyboard');
  const quiz = page.getByRole('region', { name: 'Quiz de la présentation', exact: true });
  await button(quiz, 'Nouveau classement de quiz').click();
  const choices = await quiz.getByRole('combobox', { name: 'Zone à ajouter', exact: true }).locator('option').allTextContents();
  expect(choices).toEqual(['Sélectionner une zone de quiz', 'Ouverture', 'Atelier', 'Bilan']);
});

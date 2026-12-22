import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { chooseOutlineAction, createBoardByApi, presentInWindow, registerByApi } from './support.mjs';

// Un travailleur de service actif répondrait à la place des attentes posées sur le réseau.
test.use({ serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const shown = (page, name) => expect(bar(page).getByRole('combobox', { name: 'Étape présentée', exact: true }).locator('option:checked')).toHaveText(name);
const zone = (text, x, w = 420, h = 300) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w, h });

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('presenting fills the screen, and its bar rests until the pointer or the keyboard needs it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Atelier', 520), zone('Bilan', 1040)];
  const board = await plannedBoard(page, steps, steps);
  await open(page, board.id);
  await button(page, 'Présenter').click();
  await shown(page, 'Ouverture');
  await expect(button(page, 'Quitter le plein écran')).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement?.matches('.board-app'))).toBe(true);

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
  await button(page, 'Quitter le plein écran').click();
  await expect(button(page, 'Plein écran')).toBeVisible();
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
  // Une petite zone s’agrandit beaucoup à l’écran, son titre aussi. Le rideau d’une étape masquée donne sa place exacte.
  const [opening, end] = [zone('Ouverture', 0, 160, 100), zone('Bilan', 520)];
  const board = await plannedBoard(page, [opening, end], [opening, end]);
  const instruction = `${'Écrivez une idée par post-it. '.repeat(8).trim()}\nRegroupez-les ensuite.`;
  await board.instruct(end, instruction);
  for (const step of [opening, end]) await board.cover('hide', step);
  await open(page, board.id);
  await presentInWindow(page);
  const card = page.getByRole('region', { name: 'Consigne de l’étape', exact: true });
  const curtain = page.getByRole('img', { name: 'Étape masquée', exact: true });
  const onScreen = async step => (await curtain.evaluateAll(all => all.map(node => node.getBoundingClientRect().toJSON())))
    .find(box => box.top >= 0 && box.bottom <= page.viewportSize().height && Math.abs(box.width / box.height - step.w / step.h) < .01);

  await shown(page, 'Ouverture');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => { const box = await onScreen(opening); return box && box.top >= 23 * box.height / opening.h - 1; }).toBe(true);

  await page.keyboard.press('ArrowRight');
  await shown(page, 'Bilan');
  await expect(card).toHaveText(instruction);
  await expect.poll(async () => { const box = await onScreen(end); return box && box.bottom <= (await card.boundingBox()).y; }).toBe(true);
  const { height } = await onScreen(end);
  await button(card, 'Masquer la consigne').click();
  await expect(card).toHaveCount(0);
  // La place rendue agrandit l’étape.
  await expect.poll(async () => (await onScreen(end)).height).toBeGreaterThan(height);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(card).toHaveText(instruction);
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

test('up and down go from step to step in the plan, and the view follows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0), zone('Atelier', 520), zone('Bilan', 1040)];
  const board = await plannedBoard(page, steps, steps);
  const plan = await openPlan(page, board.id);
  await button(plan, 'Cadrer Ouverture').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(button(plan, 'Cadrer Bilan')).toBeFocused();
  await expect(button(plan, 'Cadrer Bilan')).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(button(plan, 'Cadrer Atelier')).toBeFocused();
  await expect(button(plan, 'Cadrer Atelier')).toHaveAttribute('aria-current', 'true');
  await button(plan, 'Tuiles').click();
  await button(plan, 'Cadrer Atelier').press('ArrowUp');
  await expect(button(plan, 'Cadrer Ouverture')).toHaveAttribute('aria-current', 'true');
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
  await expect(draft).toHaveValue('Posez vos questions');
  await button(plan, 'Enregistrer la consigne').click();
  await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
  await button(plan, 'Fermer la consigne').click();

  // L’autre consigne arrive pendant la lecture : le plan l’annonce, la saisie reste, l’enregistrement est refusé.
  await write('Bilan', 'Mon texte', () => board.instruct(steps[1], 'Texte d’une autre personne'));
  await expect(plan.getByRole('alert')).toHaveText('Une autre personne vient d’écrire cette consigne.');
  await expect(draft).toHaveValue('Mon texte');
  await button(plan, 'Enregistrer la consigne').click();
  await expect(plan.getByRole('alert')).toContainText('La consigne a changé');
  await page.unroute('**/presentation-outline/instructions?*');
  await button(plan, 'Remplacer la saisie par la consigne actuelle').click();
  await expect(draft).toHaveValue('Texte d’une autre personne');
});

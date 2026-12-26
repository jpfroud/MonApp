import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { chooseOutlineAction, grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const zone = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 480, h: 300 });
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

test('une consigne mise en forme se lit pareil dans le plan et pendant la présentation, chez chacun', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Animation'), registerByApi(reader, 'Ari Lecture')]);
    const steps = [zone('Ouverture', 0), zone('Bilan', 520)];
    const board = await plannedBoard(page, steps, steps);
    await grantByApi(page, board.id, email, 'viewer');
    const plan = await openPlan(page, board.id);
    await chooseOutlineAction(plan, 'Ouverture', 'Ajouter la consigne');
    const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
    await expect(draft).toBeFocused();
    await page.keyboard.press('ControlOrMeta+b');
    await expect(button(plan, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.type('Dix minutes');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type(' en silence');
    await page.keyboard.press('Enter');
    await button(plan, 'Liste à puces').click();
    await page.keyboard.type('Lire la ');
    await button(plan, 'Italique').click();
    await page.keyboard.type('question');
    await button(plan, 'Italique').click();
    await page.keyboard.type(' en entier');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Écrire');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await button(plan, 'Liste numérotée').click();
    await page.keyboard.type('Partager');
    await page.keyboard.press('Enter');
    await button(plan, 'Souligné').click();
    await page.keyboard.type('Voter');
    await shot(page, 'consigne-saisie');
    const sent = page.waitForRequest(request => request.method() === 'PATCH' && request.url().endsWith('/presentation-outline/instructions'));
    await button(plan, 'Enregistrer la consigne').click();
    const { text, marks } = (await sent).postDataJSON();
    expect(text).toBe('Dix minutes en silence\n• Lire la question en entier\n• Écrire\n1. Partager\n2. Voter');
    expect(marks.map(([start, end, style]) => [text.slice(start, end), style])).toEqual([['Dix minutes', 1], ['question', 2], ['Voter', 4]]);
    await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
    await expect(button(plan, 'Enregistrer la consigne')).toBeDisabled();

    // Relue, elle ne se croit pas modifiée ; une correction garde le reste.
    await button(plan, 'Fermer la consigne').click();
    await chooseOutlineAction(plan, 'Ouverture', 'Modifier la consigne');
    await expect(draft.locator('ul li')).toHaveText(['Lire la question en entier', 'Écrire']);
    await expect(button(plan, 'Enregistrer la consigne')).toBeDisabled();
    await draft.locator('ol li').last().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' !');
    await button(plan, 'Enregistrer la consigne').click();
    await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();

    const reads = async scope => {
      await expect(scope.locator('strong')).toHaveText('Dix minutes');
      await expect(scope.locator('em')).toHaveText('question');
      await expect(scope.locator('u')).toHaveText('Voter !');
      await expect(scope.locator('ul li')).toHaveText(['Lire la question en entier', 'Écrire']);
      await expect(scope.locator('ol li')).toHaveText(['Partager', 'Voter !']);
    };
    await reader.setViewportSize({ width: 390, height: 844 });
    const readerPlan = await openPlan(reader, board.id);
    await chooseOutlineAction(readerPlan, 'Ouverture', 'Lire la consigne');
    await reads(readerPlan.locator('.presentation-outline-instruction-text'));
    await shot(reader, 'consigne-lue');
    for (const [name, person] of [['anime', page], ['participe', reader]]) {
      await button(person, 'Présenter').first().click();
      await reads(person.getByRole('region', { name: 'Consigne de l’étape', exact: true }));
      await shot(person, `consigne-presentee-${name}`);
    }
  } finally { await context.close(); }
});

test('un collage garde ses lignes sans sa mise en page, et une consigne trop longue le dit', async ({ page }) => {
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0)];
  const board = await plannedBoard(page, steps, steps);
  const plan = await openPlan(page, board.id);
  await chooseOutlineAction(plan, 'Ouverture', 'Ajouter la consigne');
  const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
  const paste = (text, html) => draft.evaluate((field, [text, html]) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    clipboardData.setData('text/html', html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    field.dispatchEvent(event);
  }, [text, html]);
  await expect(draft).toBeFocused();
  await paste('Première ligne\nSeconde ligne', '<h1 style="color:red">Première ligne</h1><img src="x"><p>Seconde ligne</p>');
  await expect(draft.locator('h1, img, [style]')).toHaveCount(0);
  const sent = page.waitForRequest(request => request.method() === 'PATCH' && request.url().endsWith('/presentation-outline/instructions'));
  await button(plan, 'Enregistrer la consigne').click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'Première ligne\nSeconde ligne', marks: [] });
  await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
  await draft.fill('a'.repeat(2001));
  await expect(plan.getByRole('alert')).toContainText('la consigne en accepte 2');
  await expect(button(plan, 'Enregistrer la consigne')).toBeDisabled();
  await draft.fill('a'.repeat(2000));
  await expect(button(plan, 'Enregistrer la consigne')).toBeEnabled();
});

test('une adresse à moitié en gras mène au bon site, et une consigne vidée s’efface', async ({ page }) => {
  await registerByApi(page, 'Lou Animation');
  const steps = [zone('Ouverture', 0)];
  const board = await plannedBoard(page, steps, steps);
  const plan = await openPlan(page, board.id);
  await chooseOutlineAction(plan, 'Ouverture', 'Ajouter la consigne');
  const draft = plan.getByRole('textbox', { name: 'Texte de la consigne', exact: true });
  await expect(draft).toBeFocused();
  await page.keyboard.type('Voir https://example.co');
  await button(plan, 'Gras').click();
  await page.keyboard.type('m');
  await button(plan, 'Gras').click();
  await page.keyboard.type(' ensuite');
  await button(plan, 'Enregistrer la consigne').click();
  await expect(plan.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
  await button(page, 'Présenter').first().click();
  const shown = page.getByRole('region', { name: 'Consigne de l’étape', exact: true });
  await expect(shown.getByRole('link')).toHaveCount(1);
  await expect(shown.getByRole('link')).toHaveAttribute('href', /^https:\/\/example\.com\/?$/u);
  await expect(shown.getByRole('link')).toHaveText('https://example.com');
  await expect(shown.locator('strong')).toHaveText('m');
  await expect(shown).toContainText('Voir https://example.com ensuite');

  await page.reload();
  const again = await openPlan(page, board.id);
  await chooseOutlineAction(again, 'Ouverture', 'Modifier la consigne');
  await again.getByRole('textbox', { name: 'Texte de la consigne', exact: true }).fill('');
  await button(again, 'Enregistrer la consigne').click();
  await expect(again.getByText('Consigne effacée.', { exact: true })).toBeVisible();
});

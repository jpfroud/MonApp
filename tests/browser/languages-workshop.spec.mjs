import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';
import { button, english, reads, shoot } from './languages-support.mjs';

const own = ['Ana Stone', 'Roadmap', 'Ideas', 'Results'];

/** Un tableau en anglais : deux zones, des post-it, et leur plan. */
async function openBoard(page, areas = true) {
  await registerByApi(page, 'Ana Stone');
  await english(page);
  const area = (text, x) => ({ id: randomUUID(), type: 'frame', x, y: 0, w: 500, h: 400, text });
  const note = (text, x, color) => ({ id: randomUUID(), type: 'sticky', x, y: 500, w: 150, h: 120, text, color });
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Roadmap', objects: [...areas ? [area('Ideas', 0), area('Results', 600)] : [], note('Alpha', 0, '#fff1a8'), note('Beta', 200, '#b8f3dc')] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('Live');
  return board;
}
/** Lance une commande par la fenêtre des actions, la même aux deux largeurs. */
async function run(page, name) {
  await page.getByTestId('board-canvas').press('ControlOrMeta+/');
  const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
  await actions.getByRole('searchbox').or(actions.getByRole('textbox')).first().fill(name);
  await button(actions, name).first().click();
  await expect(actions).toHaveCount(0);
}

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: 'reduce', actionTimeout: 5000 });

  for (const [moment, names] of [
    ['tools', ['Board chat', 'Timer', 'Private mode', 'Lock objects', 'Unlock objects', 'Participant tools', 'Start a voting session', 'Voting session results']],
    ['panels', ['Multiple-choice poll', 'Activities', 'Breakout groups', 'Preview the prototype', 'Outline', 'Comments', 'People']],
  ]) test(`the ${moment} of a workshop read in English`, async ({ page }) => {
    test.setTimeout(60_000);
    await openBoard(page);
    for (const name of names) {
      await run(page, name);
      await expect(page.locator('dialog[open], [role="dialog"]:visible, .side-panel:visible').first()).toBeVisible();
      await reads(page, own);
      await shoot(page, name);
      await page.keyboard.press('Escape');
    }
  });

  test('private mode, a voting session and the timer read in English from start to end', async ({ browser, page }) => {
    test.setTimeout(60_000);
    const board = await openBoard(page);
    const seen = async name => { await reads(page, own); await shoot(page, name); };

    await run(page, 'Private mode');
    await button(page, 'Start private mode').click();
    const round = page.getByRole('region', { name: 'Private mode on', exact: true });
    await expect(round).toBeVisible();
    await seen('prive');
    await button(round, 'List my objects').click();
    await button(page, 'Add a sticky note').click();
    const text = page.getByRole('textbox', { name: 'Text of sticky note 1', exact: true });
    await text.fill('Gamma');
    await seen('prive-liste');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: 'My private sticky note: Gamma', exact: true })).toBeVisible();
    await expect(round).toContainText('1 object of yours');
    await seen('prive-objet');
    await button(round, 'Reveal all').click();
    await expect(page.getByRole('dialog', { name: 'Reveal everything?' })).toContainText('1 object: everyone will be able to see it and private mode will end.');
    await seen('prive-fin');
    await button(page.getByRole('dialog', { name: 'Reveal everything?' }), 'Reveal').click();
    await expect(round).toHaveCount(0);

    await run(page, 'Start a voting session');
    await button(page, 'One more vote').click();
    await button(page, 'Start the voting session').click();
    await seen('vote-invitation-animation');
    await button(page, 'Start voting').click();
    const vote = page.getByRole('region', { name: 'Voting session in progress', exact: true });
    const context = await browser.newContext({ viewport: page.viewportSize(), reducedMotion: 'reduce' });
    const member = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(member, 'Bo Reed'), 'editor');
    await english(member);
    await member.goto(`/?board=${board.id}`);
    await expect(button(member, 'Start voting')).toBeVisible();
    await reads(member, [...own, 'Bo Reed']);
    await shoot(member, 'vote-invitation');
    await expect(vote).toContainText('votes left');
    await expect(vote).toContainText('2 people are still voting');
    await seen('vote');
    await button(vote, 'Vote from a list').click();
    await button(page, 'Vote for “Alpha”').click();
    await seen('vote-liste');
    await page.keyboard.press('Escape');
    await button(vote, 'End').click();
    const ending = page.getByRole('dialog', { name: 'End the voting session?', exact: true });
    await expect(ending).toContainText('1 other person still has votes to place.');
    await seen('vote-fin');
    await button(ending, 'End').click();
    await expect(page.getByRole('dialog', { name: 'Voting session results' })).toBeVisible();
    await seen('vote-classement');
    await page.keyboard.press('Escape');
    await expect(button(page, 'Hide votes')).toBeVisible();
    await context.close();

    await run(page, 'Timer');
    await button(page, 'Start the timer').click();
    await seen('minuteur');
    // La fenêtre se ferme au départ : l’horloge du haut la rouvre.
    await button(page, 'Set the timer').click();
    await seen('minuteur-reglage');
    await button(page, 'Pause').click();
    await expect(button(page, 'Resume')).toBeVisible();
    await seen('minuteur-pause');
  });

  test('a comment thread reads in English', async ({ page }) => {
    await openBoard(page);
    const seen = async name => { await reads(page, own); await shoot(page, name); };
    await run(page, 'Comments');
    const panel = page.locator('.side-panel');
    await panel.getByRole('textbox').first().fill('Too vague');
    await button(panel, 'Send').click();
    await expect(panel.getByText('Too vague').first()).toBeVisible();
    await seen('fil');
    await button(panel, 'Comment options').first().click();
    await seen('fil-options');
    await page.keyboard.press('Escape');
    await button(panel, 'Reply').click();
    await page.keyboard.type('Better now?');
    await seen('fil-reponse');
    await page.keyboard.press('Control+Enter');
    await expect(page.getByText('Better now?').first()).toBeVisible();
    await seen('fil-repondu');
    await run(page, 'Comments');
    await button(panel, 'Resolve the thread').first().click();
    await expect(panel.getByRole('tab', { name: /^Resolved/u }).or(panel.getByRole('button', { name: /^Resolved/u })).first()).toContainText('1');
    await seen('fil-resolu');
  });

  test('the outline and the presentation read in English', async ({ page }) => {
    await openBoard(page);
    const seen = async name => { await reads(page, own); await shoot(page, name); };
    await run(page, 'Outline');
    await button(page, 'Add a step').click();
    await seen('plan-ajout');
    await page.getByRole('menuitem', { name: /^All areas/u }).click();
    await expect(page.getByRole('list', { name: 'Outline steps' }).getByRole('listitem')).toHaveCount(2);
    await seen('plan');
    await button(page, 'Actions for Ideas').click();
    await seen('plan-actions');
    await page.getByRole('menuitem', { name: 'Add instructions', exact: true }).click();
    await page.getByRole('textbox', { name: 'Instructions text', exact: true }).fill('Read in silence');
    await seen('plan-consigne');
    await button(page, 'Save the instructions').click();
    await expect(page.getByText('Instructions saved.')).toBeVisible();
    await seen('plan-consigne-enregistree');
    await page.keyboard.press('Escape');
    await run(page, 'Present');
    await expect(page.getByRole('region', { name: 'Presentation controls', exact: true })).toBeVisible();
    await seen('presentation');
    await button(page, 'More presentation controls').click();
    await seen('presentation-menu');
  });

  test('activities, a multiple-choice poll and breakout groups read in English', async ({ page }) => {
    test.setTimeout(60_000);
    await openBoard(page);
    const seen = async name => { await reads(page, own); await shoot(page, name); };
    await run(page, 'Activities');
    await button(page, 'Create an activity').click();
    const type = page.getByRole('combobox', { name: 'Activity type', exact: true });
    for (const label of await type.locator('option').allTextContents()) {
      await type.selectOption({ label });
      await seen(`activite-${label}`);
    }
    await type.selectOption({ label: 'Scale' });
    await page.getByRole('textbox', { name: 'Activity question', exact: true }).fill('How clear is it?');
    await button(page, 'Start the activity').click();
    await expect(page.getByRole('heading', { name: 'How clear is it?' })).toBeVisible();
    await seen('activite');
    await button(page, 'Close the activity').click();
    await expect(page.getByText('0 responses').first()).toBeVisible();
    await seen('activite-resultat');
    await button(page, 'Activity history').click();
    await seen('activite-historique');
    await run(page, 'Multiple-choice poll');
    await button(page, 'Create a poll').click();
    await seen('question');
    await page.keyboard.press('Escape');
    await run(page, 'Breakout groups');
    for (const name of ['Ideas', 'Results']) await page.getByRole('dialog').getByRole('checkbox', { name, exact: true }).check();
    await seen('groupes');
    await button(page, 'Start the groups').click();
    await expect(page.getByText('Ana Stone started the groups.')).toBeVisible();
    await seen('groupes-ouverts');
  });

  test('clustering sticky notes reads in English', async ({ page }) => {
    await openBoard(page, false);
    const canvas = page.getByTestId('board-canvas');
    await canvas.press('ControlOrMeta+a');
    await canvas.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Details', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Properties', exact: true }).click();
    await button(page, 'Group into an area').click();
    const dialog = page.getByRole('dialog', { name: 'Cluster sticky notes', exact: true });
    const mode = dialog.getByRole('combobox', { name: 'How to cluster the sticky notes', exact: true });
    // La barre de la sélection, derrière, appartient à une autre tranche.
    for (const label of ['In a single area', 'By color', 'By tag', 'By author', 'By keyword']) {
      await mode.selectOption({ label });
      await reads(page, own, dialog);
      await dialog.getByRole('button', { name: /^Preview the (area|clusters)$/u }).click();
      await expect(dialog.getByRole('button', { name: /^Create the area/u })).toBeVisible();
      // Le serveur nomme ainsi la zone à créer : c’est un contenu du tableau, encore écrit en français.
      await reads(page, [...own, 'Attribution indisponible'], dialog);
      await shoot(page, `regrouper-${label}`);
    }
  });
});

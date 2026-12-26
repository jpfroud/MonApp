import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, french, reads, shoot } from './languages-support.mjs';
import { visitorBoard, visitorCertificates } from './visitor-board.mjs';

// Personne ne choisit de langue ici : le navigateur est anglais, comme celui de quelqu’un qui découvre Canevif.
test.use({ locale: 'en-US', trace: 'off', actionTimeout: 8000, reducedMotion: 'reduce' });

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  const viewport = { width, height: width === 390 ? 844 : 900 };
  test.use({ viewport });

  test('a newcomer signs up, fills a first board, holds a voting session and exports it, all in English', async ({ page }) => {
    test.setTimeout(120_000);
    const own = ['Ana Stone', 'Launch plan', 'Français'];
    const seen = async name => { await reads(page, own); await shoot(page, `tour-${name}`); };
    const run = async name => {
      await page.getByTestId('board-canvas').press('ControlOrMeta+/');
      const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
      await actions.getByRole('searchbox').or(actions.getByRole('textbox')).first().fill(name);
      await button(actions, name).first().click();
      await expect(actions).toHaveCount(0);
    };
    await page.goto('/');
    await seen('entree');
    await button(page, 'Create an account').click();
    await page.getByLabel('Name', { exact: true }).fill('Ana Stone');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: false }).fill(`Qa-${randomUUID()}`);
    await button(page, 'Create my account').click();
    await expect(page.locator('#create-board')).toBeVisible();
    await seen('accueil');
    await page.locator('#create-board').click();
    const creation = page.getByRole('dialog');
    await seen('creation');
    await creation.getByRole('textbox').first().fill('Launch plan');
    await creation.getByRole('button', { name: /^Create/u }).last().click();
    await expect(page.locator('#connection-status')).toContainText('Live');
    await seen('tableau-vide');

    for (const [index, text] of ['Price', 'Delivery', 'Support'].entries()) {
      const canvas = page.getByTestId('board-canvas');
      await canvas.press('n');
      await canvas.click({ position: { x: 110 + index * (width === 390 ? 70 : 300), y: 110 + index * 60 } });
      await page.keyboard.type(text);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    await seen('post-it');
    await run('Start a voting session');
    await seen('vote-reglage');
    await button(page, 'Start the voting session').click();
    await seen('vote-invitation');
    await button(page, 'Start voting').click();
    const vote = page.getByRole('region', { name: 'Voting session in progress', exact: true });
    await seen('vote');
    await button(vote, 'End').click();
    // Personne n’a voté : la question se pose toujours à moins de trois votants.
    const ending = page.getByRole('dialog', { name: 'End the voting session?', exact: true });
    await seen('vote-fin');
    await button(ending, 'End').click();
    await expect(page.getByRole('dialog', { name: 'Voting session results' })).toBeVisible();
    await seen('vote-resultats');
    await page.keyboard.press('Escape');

    await button(page, 'Board options').click();
    await page.locator('#board-options-panel').getByRole('button', { name: /^Export/u }).click();
    const exporting = page.getByRole('dialog', { name: 'Export', exact: true });
    await expect(exporting).toBeVisible();
    await exporting.getByRole('radio', { name: 'SVG', exact: true }).check();
    await seen('export');
    const [download] = await Promise.all([page.waitForEvent('download'), exporting.getByRole('button', { name: /^Export/u }).last().click()]);
    const written = await readFile(await download.path(), 'utf8');
    expect(download.suggestedFilename()).not.toMatch(/tableau|modifiable/iu);
    expect(written).toContain('Delivery');
    await seen('fin');
  });

  test('an English visitor enters and works without choosing a language', async ({ browser }) => {
    test.setTimeout(90_000);
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    process.env.CANEVIF_ACTIVITY_AUDIENCE = '1';
    const board = await visitorBoard(browser, { name: 'Roadmap', viewport, objects: [{ id: randomUUID(), type: 'sticky', x: -100, y: 0, w: 150, h: 110, text: 'Alpha' }] })
      .finally(() => { delete process.env.CANEVIF_ACTIVITY_AUDIENCE; });
    try {
      const guest = await board.open();
      const { address } = await board.link();
      await guest.goto(address);
      await expect(guest.locator('html')).toHaveAttribute('lang', 'en');
      await expect(guest.getByRole('heading', { name: 'Open a shared board', exact: true })).toBeVisible();
      await reads(guest, ['Roadmap', 'Français', 'Lou Atelier']);
      await shoot(guest, 'tour-visiteur-entree');
      await button(guest, 'Enter as a visitor').click();
      await expect(guest.locator('#connection-status')).toContainText('Live');
      expect(await french(guest.locator('body'), ['Roadmap', 'Français', 'Lou Atelier'])).toEqual([]);
      await shoot(guest, 'tour-visiteur');
      await guest.goto('/participer');
      await expect(guest.locator('html')).toHaveAttribute('lang', 'en');
      await expect(guest.getByRole('heading', { name: 'Join without an account', exact: true })).toBeVisible();
    } finally { await board.close(); }
  });
});

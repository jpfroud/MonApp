import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { english, reads, shoot } from './languages-support.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const read = path => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
const translated = new Set(readdirSync(new URL('../../src/i18n/en/', import.meta.url)).filter(name => name.endsWith('.json')).flatMap(name => Object.keys(JSON.parse(read(`i18n/en/${name}`)))));
/** Commandes que l’application affiche encore en français : l’aide les nomme comme elles sont. La liste se vide avec les autres tranches. */
const waiting = [...new Set([...read('help/topics.ts').matchAll(/«\s*([^»]+?)\s*»/gu)].map(([, name]) => name))].filter(name => !translated.has(name));
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  test('every help topic reads in English, at the same addresses', async ({ page }) => {
    await english(page);
    await page.goto('/aide');
    await expect(heading(page, 'What do you want to do?')).toBeVisible();
    await expect(page).toHaveTitle('Canevif Help');
    expect(await page.locator('html').getAttribute('lang')).toBe('en');
    await reads(page, waiting);
    await shoot(page, 'aide');
    const links = await page.locator('.help-cards a').evaluateAll(found => found.map(({ hash }) => hash));
    expect(links.length).toBeGreaterThan(30);
    expect(links).toContain('#post-it');
    for (const hash of links) {
      await page.locator(`.help-cards a[href="${hash}"]`).click();
      await expect(page.locator('article')).toBeVisible();
      await reads(page, waiting);
      if (['#ecran', '#zones', '#clavier'].includes(hash)) await shoot(page, `aide${hash.slice(1)}`);
      await page.goBack();
      await expect(heading(page, 'What do you want to do?')).toBeVisible();
    }
    await page.goto('/aide#ecran');
    await expect(page.getByRole('img', { name: /^Screen of a board: 1, the board;/u })).toBeVisible();
    await page.goto('/aide#once');
    await expect(page.getByText('This topic no longer exists. Here are the others.')).toBeVisible();
  });

  test('help is searched in English and counts its answers', async ({ page }) => {
    await english(page);
    await page.goto('/aide');
    const search = page.getByRole('searchbox', { name: 'Search help', exact: true });
    await search.fill('How do I connect two sticky notes?');
    await expect(page.locator('.help-found a').first()).toHaveAttribute('href', '#fleches');
    await expect(page.getByRole('status')).toHaveText(/^\d+ topics found\.$/u);
    await reads(page, waiting);
    await shoot(page, 'aide-recherche');
    await search.fill('ctrl+z');
    await expect(page.locator('.help-found mark').first()).toHaveText('Ctrl');
    await search.fill('xylophone');
    await expect(heading(page, 'No matching topic')).toBeVisible();
    await reads(page, waiting);
    await search.fill('timer');
    await page.keyboard.press('Enter');
    await expect(heading(page, 'Timer')).toBeFocused();
    await expect(page).toHaveTitle('Timer — Canevif Help');
  });
});

test('the shortcuts panel names keys and gestures in English', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Ana Stone');
  await english(page);
  await page.goto(`/?board=${await createBoardByApi(page, 'Roadmap')}`);
  await expect(page.locator('#connection-status')).toContainText('Live');
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('?');
  const search = page.getByRole('searchbox', { name: 'Search shortcuts', exact: true });
  await expect(search).toBeFocused();
  const panel = page.locator('.shortcuts-panel');
  while (await panel.getByRole('button', { expanded: false }).count()) await panel.getByRole('button', { expanded: false }).first().click();
  await expect(panel.locator('dt')).not.toHaveCount(0);
  expect(await panel.locator('kbd').allTextContents()).toEqual(expect.arrayContaining(['Shift', 'Esc', 'Enter', 'Delete', 'Backspace', 'Space', 'Home', 'End', 'Page Up', 'Page Down']));
  await reads(page, ['Ana Stone', 'Roadmap'], panel);
  await shoot(page, 'raccourcis');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeVisible();
  await reads(page, ['Ana Stone', 'Roadmap'], panel);
  await shoot(page, 'raccourcis');
  await page.setViewportSize({ width: 1440, height: 900 });
  await search.fill('mouse wheel');
  await expect(panel.locator('dt')).toHaveText(['Zoom in, zoom out']);
  await expect(panel.getByRole('status')).toHaveText('One shortcut found.');
  await search.fill('paste');
  await expect(panel.getByRole('status')).toHaveText(/^(One shortcut|\d+ shortcuts) found\.$/u);
  await expect(panel.getByRole('link', { name: 'Open the documentation in a new tab', exact: true })).toBeVisible();
});

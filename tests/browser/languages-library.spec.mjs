import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { readTemplateCatalog } from '../../server/template-catalog.mjs';
import { button, english, reads, shoot } from './languages-support.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const own = ['Ana Stone', 'Roadmap'];
async function open(page) {
  await registerByApi(page, 'Ana Stone');
  await english(page);
  await page.goto(`/?board=${await createBoardByApi(page, 'Roadmap')}`);
  await expect(page.locator('#connection-status')).toContainText('Live');
}
/** Au téléphone, les outils moins courants attendent derrière « More tools ». */
async function openTool(page, name) {
  const tool = page.getByRole('button', { name }).first();
  if (!await tool.isVisible()) await button(page, 'More tools').click();
  await tool.click();
}
async function api(page, path, method = 'GET', data) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.fetch(path, { method, data, headers: { 'X-Canevif-Account': user.id } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
const boardOf = page => new URL(page.url()).searchParams.get('board');
const note = text => ({ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text, fill: '#fff2a8' });

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  test('icons are found with English and French words, and the panel reads in English', async ({ page }) => {
    const lists = [];
    page.on('request', request => { const [, list] = /\/(icons|emojis)-[\w-]+\.js$/u.exec(request.url()) ?? []; if (list) lists.push(list); });
    await open(page);
    expect(lists).toEqual([]);
    await openTool(page, /^Icons/u);
    const panel = page.locator('#icons-panel');
    await expect(button(panel, 'Lightbulb')).toBeVisible();
    expect(lists).toEqual(['icons']);
    await reads(page, own);
    await shoot(page, 'icones');
    const search = panel.getByRole('searchbox');
    for (const [query, name] of [['batteries', 'Battery'], ['fusée', 'Rocket'], ['traffic lights', 'Traffic lights']]) {
      await search.fill(query);
      await expect(button(panel, name)).toBeVisible();
      await expect(panel.getByRole('status').first()).toHaveText(/^\d+ results?$/u);
      await reads(page, own);
    }
    await shoot(page, 'icones-recherche');
    await search.fill('zzzz');
    await expect(panel.getByText('No icons found.')).toBeVisible();
  });

  test('emojis are found with English and French words, and the panel reads in English', async ({ page }) => {
    await open(page);
    await openTool(page, /^Images/u);
    const panel = page.locator('#images-panel');
    await expect(button(panel, 'Thumbs up')).toBeVisible();
    await reads(page, own);
    await shoot(page, 'images');
    await button(panel, 'See all emojis').click();
    await expect(button(panel, 'Grinning face')).toBeVisible();
    await expect(button(panel, 'Medium-light skin tone')).toBeVisible();
    await reads(page, own);
    await shoot(page, 'emojis');
    const search = panel.getByRole('searchbox');
    for (const [query, name] of [['birthday', 'Birthday cake'], ['fusée', 'Rocket']]) {
      await search.fill(query);
      await expect(button(panel, name)).toBeVisible();
      await reads(page, own);
    }
  });

  test('the content library reads in English, empty and filled', async ({ page }) => {
    await open(page);
    await openTool(page, /^Content library/u);
    const panel = page.locator('#library-panel');
    await expect(panel.getByText('Find what you reuse here.')).toBeVisible();
    await reads(page, own);
    await shoot(page, 'bibliotheque-vide');
    await api(page, `/api/content-library/${randomUUID()}`, 'PUT', { name: 'Kickoff', boardId: boardOf(page), scene: { objects: [note('Hello')], textFormats: [], gridAreas: [] } });
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('Live');
    await openTool(page, /^Content library/u);
    await expect(button(panel, 'Kickoff, 1 object')).toBeVisible();
    await reads(page, [...own, 'Kickoff']);
    await shoot(page, 'bibliotheque');
    for (const [action, title] of [['Rename', 'Rename content'], ['Remove from library', 'Remove “Kickoff”?']]) {
      await button(panel, 'Actions for Kickoff').click();
      await page.getByRole('menuitem', { name: action, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await reads(page, [...own, 'Kickoff'], dialog);
      await shoot(page, `bibliotheque-${action}`);
      await button(dialog, 'Cancel').click();
    }
  });

  test('templates read in English and write English on the board, for good', async ({ page }) => {
    await open(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'New board', exact: true }).first().click();
    await button(page, 'Start from a template').click();
    const templates = page.getByRole('dialog', { name: 'Templates', exact: true });
    await expect(templates.getByText('Team retrospective').first()).toBeVisible();
    await expect(templates.locator('.template-card')).toHaveCount(readTemplateCatalog().length);
    await reads(page, own, templates);
    await shoot(page, 'modeles');
    await templates.getByRole('searchbox', { name: 'Search templates' }).fill('meetings');
    const meetings = readTemplateCatalog().map(({ translations }) => translations.en)
      .filter(({ name, description, keywords, category, also = [] }) => [category, ...also].includes('meetings') || /meetings/iu.test(`${name} ${description} ${keywords}`));
    await expect(templates.locator('[data-template]')).toHaveCount(meetings.length);
    // Le nom français le trouve aussi.
    await templates.getByRole('searchbox', { name: 'Search templates' }).fill('Bilan d’équipe');
    await expect(templates.locator('[data-template]').first()).toHaveAttribute('data-template', 'canevif.bilan-equipe');
    await templates.locator('[data-template]').first().click();
    await reads(page, own, page.getByRole('dialog'));
    await page.getByRole('dialog').getByRole('button', { name: 'Create board' }).click();
    await expect(page.locator('#connection-status')).toContainText('Live');
    const texts = async () => (await (await page.request.get(`/api/boards/${boardOf(page)}`)).json()).objects.map(({ text }) => text).filter(Boolean);
    const written = await texts();
    expect(written).toContain('What we learned');
    expect(written.join(' ')).not.toMatch(/[À-ÖØ-öø-ÿ«»]/u);
    await shoot(page, 'modele-pose');
    // Le contenu posé reste tel quel dans l’autre langue.
    await page.context().addCookies([{ name: 'canevif_language', value: 'fr', url: test.info().project.use.baseURL }]);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await texts()).toEqual(written);

    await english(page);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('Live');
    await button(page, 'Board options').click();
    await button(page, 'Publish as template').click();
    const publishing = page.getByRole('dialog', { name: 'Publish as template', exact: true });
    await reads(page, own, publishing);
    await shoot(page, 'modele-publier');
    await button(publishing, 'Publish').click();
    await expect(page.getByText('Template “Team retrospective” published to My templates.', { exact: true })).toBeVisible();
  });

  test('the getting started guide reads in English at every step', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));
    await open(page);
    const guide = page.getByRole('region', { name: 'Getting started guide', exact: true });
    for (const title of ['Name the board', 'Add a sticky note', 'Add a shape or an image', 'Move around and zoom', 'Invite others', 'Over to you']) {
      await expect(guide.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await reads(page, own);
      await shoot(page, `guide-${title}`);
      await button(guide, title === 'Over to you' ? 'Finish' : 'Next').click();
    }
    await expect(guide).toHaveCount(0);
  });
});

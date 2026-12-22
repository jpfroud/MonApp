import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const label = 'Étiquettes du post-it';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

test('edits sticky tags from the selection toolbar and returns keyboard focus when closed', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Anne Étiquettes'), registerByApi(reader, 'Camille Lecture Étiquettes'),
    ]);
    const first = { id: randomUUID(), type: 'sticky', text: 'Préparer le compte rendu', x: -180, y: -70, w: 240, h: 150 };
    const reused = 'Synthèse de terrain';
    const second = { ...first, id: randomUUID(), x: 130, text: 'Déjà classé', tags: [reused] };
    const response = await page.request.post('/api/boards/import', {
      data: { name: 'Étiquettes directes', objects: [first, second] },
    });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const url = '/?board=' + board.id + '#object=' + first.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await Promise.all([live(page), live(reader)]);
    // Un lien vers un objet le sélectionne sans ouvrir ses propriétés.
    await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
    await expect(properties(page)).toBeHidden();

    const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const quickTags = button(selection, label);
    const panel = page.getByRole('group', { name: label, exact: true });
    const input = panel.getByRole('textbox', { name: 'Nouvelle étiquette', exact: true });
    const saved = async () => {
      const current = await page.request.get('/api/boards/' + board.id);
      expect(current.ok()).toBe(true);
      const { objects } = await current.json();
      return objects.find(object => object.id === first.id)?.tags ?? [];
    };
    const custom = 'À revoir';
    await quickTags.press('Enter');
    await expect(panel).toBeVisible();
    await expect(input).toBeFocused();
    expect(await saved()).toEqual([]);
    await input.fill(custom);
    await input.press('Enter');
    await expect.poll(saved).toEqual([custom]);
    await expect(input).toHaveValue('');
    await expect(panel.getByText(custom, { exact: true })).toBeVisible();
    await expect(button(panel, custom)).toHaveAttribute('aria-pressed', 'true');
    await button(panel, custom).click();
    await expect.poll(saved).toEqual([]);
    // Retirée du post-it, elle reste proposée pour ce tableau, comme toute étiquette créée ici.
    await expect(button(panel, custom)).toHaveAttribute('aria-pressed', 'false');
    await expect(button(panel, custom)).toBeFocused();

    await expect(button(panel, reused)).toHaveAttribute('aria-pressed', 'false');
    await button(panel, reused).click();
    await expect.poll(saved).toEqual([reused]);
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('etiquettes-post-it.png') });
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(quickTags).toBeFocused();
    await expect(properties(page)).toBeHidden();

    await showObjectProperties(reader, 'Étiquettes, liens et actions');
    await expect(properties(reader).getByRole('region', { name: 'Étiquettes de la note', exact: true })
      .getByText(reused, { exact: true })).toBeVisible();
    await expect(button(reader, label)).toHaveCount(0);
    await expect(reader.getByRole('textbox', { name: 'Nouvelle étiquette', exact: true })).toHaveCount(0);
  } finally { await readerContext.close(); }
});

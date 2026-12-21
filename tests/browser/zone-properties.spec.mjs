import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const sectionTitles = ['Apparence et format du texte', 'Disposition et position', 'Animation et présentation', 'Exporter la zone', 'Liens et actions'];

test('a zone properties panel keeps its title first, folds advanced actions, and preserves reader and owner workflows', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Zone'), registerByApi(reader, 'Lecture Zone')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Préparer le projet', x: -180, y: -100, w: 360, h: 220 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Propriétés de zone', objects: [frame] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = `/?board=${board.id}#object=${frame.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const ownerPanel = await showObjectProperties(page);
    const readerPanel = await showObjectProperties(reader);
    await expect(ownerPanel.getByRole('textbox', { name: 'Texte' })).toHaveValue(frame.text);
    await expect(ownerPanel.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toBeVisible();
    await expect(readerPanel.getByRole('textbox', { name: 'Texte' })).not.toBeEditable();
    await expect(readerPanel.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true })).toHaveCount(0);
    for (const panel of [ownerPanel, readerPanel]) {
      for (const title of sectionTitles) {
        const summary = panel.locator('summary').getByText(title, { exact: true });
        await expect(summary).toBeVisible();
        expect(await summary.evaluate(item => item.closest('details').open)).toBe(false);
      }
      await expect(panel.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toBeHidden();
      await expect(button(panel, 'Exporter le cadre en SVG')).toBeHidden();
      await expect(button(panel, 'Notes du présentateur')).toBeHidden();
    }
    await expect(button(ownerPanel, 'Ouvrir le diagramme')).toBeVisible();
    await page.bringToFront();
    await showObjectProperties(page, 'Disposition et position');
    await expect(ownerPanel.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('360');
    await showObjectProperties(page, 'Animation et présentation');
    await expect(button(ownerPanel, 'Préparer une révélation')).toBeVisible();
    const notes = button(ownerPanel, 'Notes du présentateur');
    await notes.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Notes du présentateur', exact: true });
    await expect(dialog).toBeVisible();
    await button(dialog, 'Fermer').click();
    await expect(notes).toBeFocused();
    await reader.bringToFront();
    await showObjectProperties(reader, 'Exporter la zone');
    await expect(button(readerPanel, 'Exporter le cadre en SVG')).toBeEnabled();
    await expect(button(readerPanel, 'Exporter le cadre en JPEG')).toBeEnabled();
    await showObjectProperties(reader, 'Animation et présentation');
    await expect(button(readerPanel, 'Préparer une révélation')).toHaveCount(0);
    await showObjectProperties(reader, 'Disposition et position');
    await expect(readerPanel.getByRole('spinbutton', { name: 'Largeur', exact: true })).toBeDisabled();
  } finally { await context.close(); }
});

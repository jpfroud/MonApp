import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const exact = { exact: true };
const button = (where, name) => where.getByRole('button', { name, ...exact });

async function checkGroups(panel) {
  for (const title of ['Apparence et format du texte', 'Disposition et position', 'Liens et actions']) {
    const summary = panel.locator('summary').getByText(title, exact);
    await expect(summary).toBeVisible();
    expect(await summary.evaluate(item => item.closest('details').open)).toBe(false);
  }
  await expect(panel.getByRole('spinbutton', { name: 'Largeur', ...exact })).toBeHidden();
  await expect(panel.getByRole('spinbutton', { name: 'Opacité (%)', ...exact })).toBeHidden();
}

test('native media properties put content first and preserve narrow keyboard access and reader restrictions', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Média'), registerByApi(reader, 'Lecture Média')]);
    const code = { id: randomUUID(), type: 'code', text: 'const x = 1;', x: -180, y: -100, w: 360, h: 220 };
    const zone = { id: randomUUID(), type: 'frame', text: 'Zone', x: 320, y: 120, w: 360, h: 220 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Médias', objects: [code, zone] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = `/?board=${board.id}#object=${code.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const ownerPanel = await showObjectProperties(page);
    const readerPanel = await showObjectProperties(reader);
    for (const panel of [ownerPanel, readerPanel]) {
      await checkGroups(panel);
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await expect(ownerPanel.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toBeVisible();
    await expect(readerPanel.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toHaveCount(0);
    await page.bringToFront();
    const edit = button(ownerPanel, 'Modifier le code');
    await edit.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Bloc de code', ...exact });
    await expect(dialog.getByRole('textbox', { name: 'Code', ...exact })).toBeFocused();
    await button(dialog, 'Fermer').click();
    await expect(edit).toBeFocused();
    const position = ownerPanel.locator('summary').getByText('Disposition et position', exact);
    await position.press('Enter');
    await expect(ownerPanel.getByRole('spinbutton', { name: 'Largeur', ...exact })).toHaveValue('360');
    await reader.bringToFront();
    await expect(button(readerPanel, 'Lire le code')).toBeEnabled();
    await showObjectProperties(reader, 'Disposition et position');
    await expect(readerPanel.getByRole('spinbutton', { name: 'Largeur', ...exact })).toBeDisabled();
    await page.bringToFront();
    await page.goto(`/?board=${board.id}#object=${zone.id}`);
    // Même page, autre objet : le panneau du code se ferme avant qu’on ouvre celui de la zone.
    await expect(ownerPanel).toHaveCount(0);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const zonePanel = await showObjectProperties(page);
    await checkGroups(zonePanel);
    const geometry = zonePanel.locator('summary').getByText('Disposition et position', exact);
    await geometry.press('Enter');
    await expect(zonePanel.getByRole('spinbutton', { name: 'Largeur', ...exact })).toHaveValue('360');
    expect(await zonePanel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  } finally { await context.close(); }
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, showObjectProperties } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('le volet Propriétés propose la palette de la barre, sans la remplacer par une autre', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Étape', x: -80, y: -60, w: 160, h: 120, fill: '#cbdcfa' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Palette', objects: [shape] } })).json();
  const fill = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].fill;
  await page.goto(`/?board=${board.id}#object=${shape.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  const trigger = properties.getByRole('button', { name: 'Couleur', exact: true });
  const panel = properties.getByRole('group', { name: 'Couleur', exact: true });
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle bleu.');
  await trigger.press('Enter');
  await expect(panel.getByRole('group', { name: 'Palette', exact: true }).getByRole('button')).toHaveCount(48);
  await expect(panel.getByRole('button', { name: 'Appliquer la couleur Bleu', exact: true })).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('palette.png') });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await panel.getByRole('button', { name: 'Appliquer la couleur Bleu roi', exact: true }).click();
  await expect.poll(fill).toBe('#2f66e8');
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle bleu roi.');
  await expect(trigger).toBeFocused();
});

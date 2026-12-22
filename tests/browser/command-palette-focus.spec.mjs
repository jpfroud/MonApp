import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });

test('keyboard shortcuts focus the command search and Escape restores the opener on a narrow board', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Navigation');
  const boardId = await createBoardByApi(page, 'Tableau de navigation clavier');
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');

  const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
  const search = palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true });
  const shortcuts = [
    { key: 'Control+k', opener: page.getByTestId('board-canvas') },
    { key: 'Meta+k', opener: button(page, 'Sélection (V)') },
  ];
  for (const { key, opener } of shortcuts) {
    await opener.focus();
    await expect(opener).toBeFocused();
    await page.keyboard.press(key);
    await expect(search).toBeFocused();
    await page.keyboard.type('Rechercher un objet');
    await expect(search).toHaveValue('Rechercher un objet');
    await expect(button(palette, 'Rechercher un objet')).toBeVisible();
    // Chromium and Firefox can consume Escape to clear a nonempty search field.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect(search).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await expect(opener).toBeFocused();
  }

  const share = button(page, 'Partager');
  await share.focus();
  await page.keyboard.press('Enter');
  const shareDialog = page.getByRole('dialog', { name: 'Partager le tableau', exact: true });
  await expect(button(shareDialog, 'Fermer')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(shareDialog).toHaveCount(0);
  await expect(share).toBeFocused();
});

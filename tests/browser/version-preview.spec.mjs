import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register } from './support.mjs';

test('opening a saved version shows its frozen objects in a read-only canvas before restore', async ({ page }) => {
  await register(page, 'Maya Legros');
  const memo = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 210, h: 145, color: '#f9e1a9', text: 'Compte rendu initial' };
  const guide = { id: randomUUID(), type: 'text', x: -300, y: 0, w: 190, h: 80, text: 'Préparation de la revue' };
  const importResult = await page.request.post('/api/boards/import', { data: { name: 'Versions de revue', objects: [memo, guide] } });
  expect(importResult.status()).toBe(201);
  const { board } = await importResult.json();
  const boardPath = `/api/boards/${board.id}`;
  const saved = await page.request.post(`${boardPath}/versions`, { data: { name: 'Avant la relecture' } });
  expect(saved.status()).toBe(201);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('.outline-list').getByRole('button', { name: /^Compte rendu initial/ }).click();
  const label = page.getByRole('textbox', { name: 'Texte', exact: true });
  await label.fill('Compte rendu corrigé');
  await label.blur();
  await expect.poll(async () => {
    const response = await page.request.get(boardPath);
    return (await response.json()).objects.find(object => object.id === memo.id).text;
  }).toBe('Compte rendu corrigé');

  await page.getByRole('button', { name: 'Historique', exact: true }).click();
  const opener = page.getByRole('button', { name: 'Aperçu de la version Avant la relecture' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Avant la relecture' });
  await expect(dialog.getByText(/Révision 0.*2 objets.*Lecture seule/)).toBeVisible();
  const canvas = dialog.getByRole('region', { name: 'Canevas de la version' }).getByTestId('board-canvas');
  expect((await canvas.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await expect(dialog.getByText('Compte rendu corrigé', { exact: true })).toHaveCount(0);
  const filter = dialog.getByRole('searchbox', { name: 'Rechercher dans la version' });
  await filter.fill('compte rendu');
  const original = dialog.getByRole('button', { name: 'Compte rendu initial' });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Préparation de la revue' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Augmenter le zoom de la version' }).click();
  await canvas.dblclick();
  await expect(dialog.getByTestId('canvas-text-editor')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'Restaurer en copie privée', exact: true }).click();
  const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée' });
  await expect(restore.getByLabel('Nom de la copie')).toHaveValue('Avant la relecture (copie)');
  await restore.getByRole('button', { name: 'Annuler' }).click();
  const unchanged = await page.request.get(boardPath);
  expect((await unchanged.json()).objects.find(object => object.id === memo.id).text).toBe('Compte rendu corrigé');
});

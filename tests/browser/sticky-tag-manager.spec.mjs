import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('une étiquette reçoit une icône, puis se renomme et se supprime sur tout le tableau', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const note = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: -75, w: 150, h: 150, ...(tags && { tags }) });
  const objects = [note('Un', -300), note('Deux', -100, ['Urgent', 'Client']), note('Trois', 100, ['urgent'])];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Étiquettes', objects } })).json();
  const tags = async () => {
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return Object.fromEntries(objects.map(object => [object.text, object.tags ?? []]));
  };
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 225, box.y + box.height / 2);

  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByRole('textbox', { name, exact: true });
  await button('Étiquettes du post-it').click();
  await button('Ajouter une icône').click();
  await button('Icône 🔥').click();
  await field('Nouvelle étiquette').pressSequentially('À revoir');
  await page.keyboard.press('Enter');
  await expect.poll(tags).toEqual({ Un: ['🔥 À revoir'], Deux: ['Urgent', 'Client'], Trois: ['urgent'] });
  await expect(button('🔥 À revoir')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('liste.png') });

  // Le menu ⋮ propose de modifier ou de supprimer ; Échap ne ferme que lui.
  const actions = name => page.getByRole('group', { name: `Actions sur l’étiquette ${name}`, exact: true });
  await button('Modifier ou supprimer l’étiquette Urgent').click();
  await expect(actions('Urgent').getByRole('button')).toHaveText(['Modifier', 'Supprimer']);
  await page.keyboard.press('Escape');
  await expect(actions('Urgent')).toHaveCount(0);
  await expect(button('Modifier ou supprimer l’étiquette Urgent')).toBeFocused();
  await page.keyboard.press('Enter');
  await actions('Urgent').getByRole('button', { name: 'Modifier', exact: true }).click();
  await field('Nom de l’étiquette').fill('Prioritaire');
  await page.screenshot({ path: test.info().outputPath('edition.png') });
  await button('Enregistrer').click();
  await expect.poll(tags).toEqual({ Un: ['🔥 À revoir'], Deux: ['Prioritaire', 'Client'], Trois: ['Prioritaire'] });

  await button('Modifier ou supprimer l’étiquette Prioritaire').click();
  await button('Modifier').click();
  await page.keyboard.press('Escape');
  await expect(field('Nouvelle étiquette')).toBeVisible();
  await button('Modifier ou supprimer l’étiquette Prioritaire').click();
  await actions('Prioritaire').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect.poll(tags).toEqual({ Un: ['🔥 À revoir'], Deux: ['Client'], Trois: [] });
  // La liste revient avec la réponse ; avant elle, Échap quitterait seulement la modification.
  await expect(field('Nouvelle étiquette')).toBeVisible();
  await expect(button('Prioritaire')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(field('Nouvelle étiquette')).toHaveCount(0);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(tags).toEqual({ Un: ['🔥 À revoir'], Deux: ['Prioritaire', 'Client'], Trois: ['Prioritaire'] });
});

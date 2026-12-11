import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

const names = ['Atelier A1', 'Atelier A2', 'Atelier A10', 'Atelier B', 'Atelier C'];
const [first, anchor, numeric, fourth, last] = names;

test('library modifiers use the visible order and Escape restores the appropriate focus', async ({ page }) => {
  await registerByApi(page, 'Anne Sélection');
  const ids = await Promise.all(names.map(name => createBoardByApi(page, name)));
  await page.goto('/');

  const cards = page.locator('.board-card');
  const card = name => cards.filter({ has: page.getByText(name, { exact: true }) });
  const checkbox = name => page.getByRole('checkbox', { name: 'Sélectionner « ' + name + ' »', exact: true });
  const mode = page.getByRole('button', { name: 'Sélectionner des tableaux', exact: true });
  const favorites = page.getByRole('group', { name: 'Favoris des tableaux sélectionnés', exact: true });
  const select = async (...selected) => {
    await expect(page.getByRole('checkbox', { name: /^Sélectionner « /u, checked: true })).toHaveCount(selected.length);
    for (const name of selected) await expect(checkbox(name)).toBeChecked();
  };
  const modifiedClick = (name, modifier) => card(name).click({ modifiers: [modifier] });

  await page.getByLabel('Trier par').selectOption('name');
  await expect(cards).toHaveCount(names.length);
  for (const [index, name] of names.entries()) await expect(cards.nth(index)).toContainText(name);
  await expect(mode).toHaveAttribute('aria-pressed', 'false');

  await modifiedClick(anchor, 'Control');
  await expect(card(anchor)).toBeFocused();
  await expect(mode).toHaveAttribute('aria-pressed', 'true');
  await select(anchor);
  await modifiedClick(fourth, 'Shift');
  await select(anchor, numeric, fourth);
  await modifiedClick(first, 'Shift');
  await select(first, anchor);

  await modifiedClick(last, 'Meta');
  await select(first, anchor, last);
  await modifiedClick(last, 'Meta');
  await select(first, anchor);
  await modifiedClick(fourth, 'Shift');
  await select(fourth, last);

  await checkbox(numeric).check();
  await modifiedClick(first, 'Shift');
  await select(first, anchor, numeric);
  const search = page.getByRole('searchbox', { name: 'Rechercher un tableau', exact: true });
  await search.fill(fourth);
  await expect(card(numeric)).toHaveCount(0);
  await expect(cards).toHaveCount(1);
  await search.clear();
  await expect(cards).toHaveCount(names.length);
  await modifiedClick(last, 'Shift');
  await select(last);

  await page.getByRole('button', { name: 'Rechercher dans les contenus', exact: true }).click();
  const searchDialog = page.getByRole('dialog', { name: 'Rechercher dans les contenus', exact: true });
  await expect(searchDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(searchDialog).toHaveCount(0);
  await expect(mode).toHaveAttribute('aria-pressed', 'true');
  await select(last);

  await checkbox(last).press('Escape');
  await expect(mode).toHaveAttribute('aria-pressed', 'false');
  await expect(card(last)).toBeFocused();
  await modifiedClick(first, 'Control');
  await favorites.getByRole('button', { name: 'Ajouter aux favoris', exact: true }).press('Escape');
  await expect(mode).toHaveAttribute('aria-pressed', 'false');
  await expect(mode).toBeFocused();

  await card(last).click();
  await expect(page).toHaveURL(new RegExp('[?&]board=' + ids.at(-1) + '(?:&|$)', 'u'));
  await expect(page.locator('#connection-status')).toContainText('En direct');
});

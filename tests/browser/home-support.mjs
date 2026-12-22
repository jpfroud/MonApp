import { expect } from '@playwright/test';

const sidebar = page => page.getByRole('navigation', { name: 'Navigation de l’accueil', exact: true });

/** Ouvre une page de l’accueil : Accueil, Récents, Favoris, Tableaux ou Salons. */
export async function showHome(page, name) {
  await sidebar(page).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

/** Recherche centrale, puis page de résultats ; rend la partie qui lit l’intérieur des tableaux. */
export async function searchContents(page, text) {
  const field = page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true });
  await field.fill(text);
  await field.press('Enter');
  return page.getByRole('region', { name: 'Dans les contenus', exact: true });
}

export async function openRoom(page, name) {
  await sidebar(page).getByRole('list', { name: 'Accès rapide aux salons', exact: true }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

export async function openRoomSettings(page, name) {
  await openRoom(page, name);
  await page.getByRole('button', { name: 'Accès et réglages', exact: true }).click();
}

export const chooseOrganization = (page, value) => page.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(value);

export async function manageOrganization(page, value) {
  if (value) await chooseOrganization(page, value);
  await sidebar(page).getByRole('button', { name: 'Gérer l’organisation', exact: true }).click();
}

export async function chooseAccountCommand(page, name) {
  await page.getByRole('button', { name: 'Mon compte', exact: true }).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name, exact: true }).click();
}

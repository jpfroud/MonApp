import { expect } from '@playwright/test';

const sidebar = page => page.getByRole('navigation', { name: 'Navigation de l’accueil', exact: true });
const administration = page => page.getByRole('navigation', { name: 'Navigation de l’administration', exact: true });
export const spaceButton = (page, name) => page.getByRole('button', { name: name ? `Espace de travail : ${name}` : /^Espace de travail : /u, exact: true });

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

/** Ouvre le menu de l’espace de travail, depuis l’accueil, l’administration d’un espace ou les réglages du compte. */
export async function openSpaceMenu(page) {
  const back = page.getByRole('navigation', { name: /^(?:Navigation de l’administration(?: générale)?|Réglages du compte)$/u }).getByRole('button', { name: 'Retour à l’accueil', exact: true });
  await expect(back.or(spaceButton(page)).first()).toBeVisible();
  if (await back.isVisible()) await back.click();
  await spaceButton(page).click();
  return page.getByRole('menu', { name: 'Espace de travail', exact: true });
}

/** Choisit un espace par son identifiant ou par `{ label }` ; '' revient à tous les espaces. */
export async function chooseOrganization(page, value) {
  let name = value ? value.label : 'Tous les espaces';
  if (!name) {
    const { organizations } = await (await page.request.get('/api/organizations')).json();
    name = organizations.find(({ id }) => id === value).name;
  }
  await (await openSpaceMenu(page)).getByRole('menuitemradio', { name, exact: true }).click();
  await expect(spaceButton(page, name)).toBeVisible();
}

export async function openAdminSection(page, name) {
  await administration(page).getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

/** Administration de l’espace, puis la rubrique demandée. */
export async function manageOrganization(page, value, section) {
  if (value) await chooseOrganization(page, value);
  await sidebar(page).getByRole('button', { name: 'Administration de l’espace', exact: true }).click();
  await expect(administration(page).getByRole('link', { name: 'Vue d’ensemble', exact: true })).toHaveAttribute('aria-current', 'page');
  if (section) await openAdminSection(page, section);
}

/** Un simple membre ne voit aucune commande de gestion, ni dans la colonne ni dans le menu de l’espace choisi. */
export async function expectNoAdministration(page) {
  await expect(sidebar(page).getByRole('button', { name: 'Administration de l’espace', exact: true })).toHaveCount(0);
  const menu = await openSpaceMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Créer une organisation', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^(?:Gérer|Inviter) /u })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}

export async function chooseAccountCommand(page, name) {
  await page.getByRole('button', { name: 'Mon compte', exact: true }).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name, exact: true }).click();
}

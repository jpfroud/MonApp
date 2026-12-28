import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, card, pin, workshop } from './comment-support.mjs';

test('un curseur masqué le reste après rechargement et dans un second onglet', async ({ page }) => {
  const room = await workshop(page);
  await room.open(page);
  const key = () => page.evaluate(() => Object.entries(localStorage).filter(([name]) => name.startsWith('canevif:cursor-hidden:')).map(([, value]) => value));
  const toggle = async view => {
    await view.locator('.presence-avatar').first().click();
    return view.getByRole('menuitemcheckbox', { name: 'Partager mon curseur' });
  };
  const second = await page.context().newPage();
  await room.open(second);
  await (await toggle(page)).click();
  await expect.poll(key).toEqual(['1']);
  await expect(await toggle(second)).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(await toggle(page)).toHaveAttribute('aria-checked', 'false');
});

test('la réponse d’une autre personne ne fait pas quitter le début d’un long fil', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const room = await workshop(page, [{ view: other, name: 'Alex Nguyen', role: 'editor' }]);
    const root = await room.post(page, { text: 'Premier message', objectId: room.note.id });
    for (let index = 0; index < 14; index++) await room.post(page, { text: `Réponse ${index}\nsur deux lignes`, parentId: root.id });
    await room.open(page);
    await pin(page, root).click();
    const list = card(page).locator('.comment-message').first();
    await list.scrollIntoViewIfNeeded();
    await expect(list).toBeInViewport();
    await room.post(other, { text: 'Arrivée entre-temps', parentId: root.id });
    await expect(card(page)).toContainText('Arrivée entre-temps');
    await expect(list).toBeInViewport();
    await answer(card(page)).fill('Ma réponse');
    await answer(card(page)).press('Enter');
    await expect(card(page).locator('.comment-message').last()).toContainText('Ma réponse');
    await expect(card(page).locator('.comment-message').last()).toBeInViewport();
  } finally { await context.close(); }
});

test('la recherche rapproche les apostrophes, et l’onglet porte le nom du tableau', async ({ page }) => {
  const room = await workshop(page);
  await room.open(page);
  await expect(page).toHaveTitle('Atelier produit — Canevif');
  await page.keyboard.press('Control+f');
  await page.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('l\'accueil');
  await expect(page.locator('.search-results')).toContainText('1 résultat');
});

test('« Tout afficher » montre un contenu très étendu, et réduire n’agrandit pas', async ({ page }) => {
  const far = { id: randomUUID(), type: 'sticky', text: 'Au loin', x: 30_000, y: 20_000, w: 160, h: 130 };
  const room = await workshop(page, [], [far]);
  await room.open(page);
  const level = async () => Number.parseFloat((await page.getByRole('button', { name: /^Niveau de zoom/u }).textContent()).replace(',', '.'));
  await page.keyboard.press('Alt+1');
  await expect.poll(level).toBeLessThan(5);
  const shown = await level();
  await page.getByRole('button', { name: 'Réduire le zoom', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Niveau de zoom/u })).toBeVisible();
  expect(await level()).toBeLessThanOrEqual(shown);
});

test('l’adresse tapée reste en passant de la connexion à la création du compte', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Adresse e-mail' }).fill('camille@example.test');
  await page.getByRole('button', { name: /Créer un compte/u }).click();
  await expect(page.getByRole('textbox', { name: 'Nom' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Adresse e-mail' })).toHaveValue('camille@example.test');
});

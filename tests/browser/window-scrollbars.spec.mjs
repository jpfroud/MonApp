import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import { doubleScrolls } from './scroll-check.mjs';
import { chooseAccountCommand, manageOrganization, openAdminSection } from './home-support.mjs';
import { openAtStartView, openCommandPalette, registerByApi } from './support.mjs';

// Playwright masque les barres de défilement ; Chrome sous Windows les montre, et elles prennent de la place.
const test = base.extend({
  launchOptions: [async ({ browserName }, use, info) => use({ ...info.project.use.launchOptions, ...(browserName === 'chromium' && { ignoreDefaultArgs: ['--hide-scrollbars'] }) }),
    { scope: 'worker', option: true }],
});
test.use({ reducedMotion: 'reduce', trace: 'off', actionTimeout: 10_000 });

/** Deux écrans courants, et le second avec un zoom de 125 %. */
const sizes = [[1920, 910], [1366, 768], [1093, 614]];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

/** Défauts de ce qui est ouvert, à chaque taille. */
async function defects(page, where) {
  const found = [];
  // Seul Chromium montre ses barres ici ; ailleurs, l’écran le plus serré suffit, car chaque taille y redessine lentement le tableau.
  const screens = page.context().browser().browserType().name() === 'chromium' ? sizes : sizes.slice(-1);
  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const line of await page.evaluate(doubleScrolls)) found.push(`${where} (${width} × ${height}) : ${line}`);
  }
  return found;
}

/** Un tableau assez rempli pour que les listes débordent. */
async function fullBoard(page) {
  const objects = Array.from({ length: 60 }, (_, index) => ({ id: randomUUID(), type: 'sticky', x: (index % 10) * 180 - 900, y: Math.floor(index / 10) * 180 - 500, w: 160, h: 160,
    text: `Idée ${index + 1}, avec assez de mots pour tenir sur plusieurs lignes`, fill: '#fff2a8' }));
  for (let index = 0; index < 14; index++) objects.push({ id: randomUUID(), type: 'frame', x: index * 700 - 900, y: 900, w: 600, h: 400, text: `Étape ${index + 1}` });
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import', { data: { name: 'Atelier', objects }, headers: { 'X-Canevif-Account': user.id } });
  expect(response.ok(), await response.text()).toBe(true);
  return { id: (await response.json()).board.id, objects };
}

test('le détecteur voit une liste qui défile dans une fenêtre qui défile, et une annonce qui allonge la fenêtre', async ({ page }) => {
  await page.setContent(`<style>.sr{position:absolute}</style>
    <dialog open class="fenetre" style="height:200px;overflow:auto"><div class="liste" style="height:150px;overflow:auto"><div style="height:900px">Contenu</div><p class="sr">Annonce</p></div></dialog>`);
  expect(await page.evaluate(doubleScrolls)).toEqual(['dialog.fenetre défile autour de div.liste', 'p.sr échappe à div.liste']);
  await page.locator('.liste').evaluate(list => { list.style.position = 'relative'; });
  expect(await page.evaluate(doubleScrolls)).toEqual([]);
});

test('aucune fenêtre ouverte par une commande du tableau n’a deux ascenseurs', async ({ page }) => {
  test.setTimeout(900_000); // Une soixantaine de commandes, la page rouverte à chacune : plus de huit minutes sous WebKit en CI, sans marge à dix.
  await registerByApi(page, 'Anne Coquille');
  const { id } = await fullBoard(page);
  const [width, height] = sizes[0];
  await page.setViewportSize({ width, height });
  await openAtStartView(page, id);
  const palette = await openCommandPalette(page);
  const names = new Set();
  const filters = palette.getByRole('group', { name: 'Catégories d’actions', exact: true }).getByRole('button');
  for (let index = 0; index < await filters.count(); index++) {
    await filters.nth(index).click();
    for (const name of await palette.evaluate(dialog => [...dialog.querySelectorAll('.command-list button:not([aria-disabled])')].map(item => item.getAttribute('aria-label')))) names.add(name);
  }
  expect(names.size).toBeGreaterThan(40);
  const found = await defects(page, 'Actions');
  const opened = [];
  for (const name of names) {
    await page.setViewportSize({ width, height });
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const choices = await openCommandPalette(page);
    await choices.getByRole('searchbox').or(choices.getByRole('textbox')).first().fill(name);
    const command = button(choices, name);
    if (!await command.count() || await command.getAttribute('aria-disabled')) continue;
    // Un export sans fenêtre finit par un téléchargement, ou dit pourquoi il refuse : les commandes d’avant ont posé des flèches, que le PowerPoint modifiable
    // ne reprend pas. Recharger la page avant l’interromprait, et Firefox abandonnerait alors le rechargement.
    const saved = /^Exporter/u.test(name) ? Promise.race([page.waitForEvent('download', { timeout: 30_000 }),
      ...(name === 'Exporter en PowerPoint modifiable' ? [page.getByText(/^La zone « Zone \d+ » ne peut pas être exportée en PowerPoint modifiable : .+ Choisissez « Exporter en PowerPoint »\.$/u).first().waitFor({ timeout: 30_000 })] : []),
    ]).then(() => true, () => false) : undefined;
    await command.click();
    const windows = page.locator('dialog[open], .side-panel, .tool-panel, .facilitation-window');
    if (!await windows.first().waitFor({ timeout: 1_500 }).then(() => true, () => false)) {
      if (saved) expect(await saved, `${name} : ni fenêtre, ni téléchargement, ni refus expliqué`).toBe(true);
      continue;
    }
    // Le contenu arrive parfois après la fenêtre.
    await page.waitForTimeout(400);
    opened.push(name);
    found.push(...await defects(page, name));
  }
  console.log(`${opened.length} fenêtres et panneaux ouverts : ${opened.join(', ')}`);
  expect(opened.length).toBeGreaterThan(20);
  expect(found).toEqual([]);
});

test('ni l’accueil, ni le compte, ni l’administration n’ont deux ascenseurs', async ({ page }) => {
  test.setTimeout(180_000);
  await registerByApi(page, 'Camille Martin');
  const response = await page.request.post('/api/organizations', { data: { name: 'Studio' } });
  expect(response.status()).toBe(201);
  const { organization } = await response.json();
  for (let index = 0; index < 12; index++) {
    expect((await page.request.post(`/api/organizations/${organization.id}/spaces`, { data: { name: `Salon ${index + 1}` } })).status()).toBe(201);
    await fullBoard(page);
  }
  await page.goto('/');
  await expect(page.locator('#create-board')).toBeVisible();
  const found = await defects(page, 'Accueil');
  await page.locator('#create-board').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  found.push(...await defects(page, 'Création'));
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1920, height: 910 });
  await manageOrganization(page, organization.id);
  for (const name of ['Vue d’ensemble', 'Membres', 'Groupes et connexion', 'Partage et visiteurs', 'Données et classification', 'Journal d’audit']) {
    await openAdminSection(page, name);
    await page.waitForTimeout(400);
    found.push(...await defects(page, name));
  }
  await page.goto('/');
  await button(page, 'Mon compte').click();
  const commands = await page.getByRole('menu', { name: 'Mon compte', exact: true }).evaluate(menu => [...menu.querySelectorAll('[role=menuitem]')].map(item => item.textContent.trim()));
  await page.keyboard.press('Escape');
  for (const name of commands.filter(value => !/déconnecter/iu.test(value))) {
    await page.goto('/');
    await chooseAccountCommand(page, name);
    await page.waitForTimeout(500);
    found.push(...await defects(page, `Compte : ${name}`));
  }
  expect(found).toEqual([]);
});

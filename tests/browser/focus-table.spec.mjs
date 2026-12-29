import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, openBoardMenu, openBoardSettings, openFacilitation, registerByApi, setTimerDuration, showObjectProperties, undoReady } from './support.mjs';

/** Une ligne par écran : le geste fait au clavier, puis où doit être le clavier. La page elle-même n’est jamais une réponse. */
test.use({ serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const at = (address, y) => ({ x: address * 256 + 1, y });
const letters = name => { const bytes = Buffer.from(name); return Array.from({ length: Math.ceil(bytes.length / 3) }, (_, index) => at(9600 + index, (bytes[index * 3] << 16) + ((bytes[index * 3 + 1] ?? 0) << 8) + (bytes[index * 3 + 2] ?? 0))); };
const dynamic = lanes => ({ id: randomUUID(), type: 'table', x: -330, y: -150, w: 660, h: 240, stroke: '#c9ccd8', strokeWidth: 1,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'État', 'Qui', 'Vu'], ['Alpha', 'À faire', '', ''], ['Beta', 'Fait', '', '']])}`, points: [at(9500, lanes ? 5 : 1), at(9511, 17), at(9512, 4), at(9513, 2), ...letters('Équipe')] });
const shape = (x = 0) => ({ id: randomUUID(), type: 'rect', x, y: 0, w: 120, h: 80, text: '' });
const zone = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: -100, w: 200, h: 200 });

async function press(page, target, key = 'Enter') {
  await expect(target).toBeEnabled();
  await page.keyboard.press('Shift');
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}
/** Le clavier se pose, et reste posé, là où il est attendu. */
async function lands(page, inside) {
  // Une machine chargée dessine peu d’images par seconde : attendre d’abord que le clavier arrive, puis qu’il reste.
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body), { timeout: 5000 }).toBe(true);
  await page.waitForTimeout(900);
  const where = await page.evaluate(() => { const { activeElement: a } = document; return a === document.body ? 'page' : `${a.tagName} ${a.getAttribute('aria-label') ?? a.textContent.slice(0, 40)}`; });
  expect(where).not.toBe('page');
  if (inside) expect(await inside.evaluate(element => element.contains(document.activeElement)), where).toBe(true);
}
const slow = (page, address, status) => page.route(address, async route => {
  if (route.request().method() === 'GET') return route.continue();
  await new Promise(done => { setTimeout(done, 300); });
  return status ? route.fulfill({ status, json: { error: 'Indisponible pour le moment.' } }) : route.continue();
});

const timer = async page => {
  await openFacilitation(page, 'Minuteur');
  const card = dialog(page, 'Minuteur');
  await setTimerDuration(card, 300);
  await card.getByRole('button', { name: /^(Lancer|Démarrer)/u }).click();
  await page.waitForTimeout(400);
  if (!await card.isVisible()) await page.getByRole('button', { name: /Minuteur|minuteur|Temps restant/u }).first().click();
  await expect(card).toBeVisible();
  return card;
};
const groups = async page => {
  await openFacilitation(page, 'Groupes d’atelier');
  const window = page.getByRole('dialog', { name: /Groupes/u });
  for (const name of ['Un', 'Deux']) await window.getByRole('checkbox', { name, exact: true }).check();
  return window;
};

const cases = {
  'H25 panneau Texte quitté par V': { async act(page) { await canvas(page).focus(); await page.keyboard.press('t'); await page.waitForTimeout(200); await page.keyboard.press('v'); return canvas(page); } },
  'H48 favori depuis les options': { async act(page) { await press(page, button(await openBoardMenu(page), 'Ajouter aux favoris')); } },
  'H49 archivage abandonné': { async act(page) { await press(page, button(await openBoardMenu(page), 'Archiver')); await expect(page.locator('dialog[open]')).toBeVisible(); await page.waitForTimeout(200); await page.keyboard.press('Escape'); } },
  'H101 fichier choisi': { async act(page) {
    await button(page, 'Importer').click();
    const chooser = page.waitForEvent('filechooser');
    await press(page, page.getByRole('button', { name: /^Fichier de l’ordinateur/u }));
    await chooser;
  } },
  'H101 image choisie': { async act(page) {
    await button(page, 'Images').click();
    const chooser = page.waitForEvent('filechooser');
    await press(page, page.getByRole('button', { name: /^Importer une image/u }));
    await chooser;
  } },
  'H102 planificateur posé': { async act(page) { await button(page, 'Tableaux et zones').click(); await press(page, button(page.locator('#tables-panel'), 'Planificateur')); } },
  'H103 objet supprimé depuis Propriétés': { objects: [shape()], async act(page) {
    await canvas(page).focus();
    await page.keyboard.press('Control+a');
    const properties = await showObjectProperties(page);
    await properties.locator('details').evaluateAll(all => { for (const part of all) part.open = true; });
    await press(page, button(properties, 'Supprimer'));
  } },
  'H104 minuteur mis en pause': { async act(page) { const card = await timer(page); await press(page, button(card, 'Mettre en pause')); return card; } },
  'H104 minuteur repris': { async act(page) { const card = await timer(page); await button(card, 'Mettre en pause').click(); await press(page, button(card, 'Reprendre')); return card; } },
  'H104 minuteur arrêté': { async act(page) { const card = await timer(page); await press(page, button(card, 'Arrêter le minuteur')); } },
  'H105 mode privé terminé': { async act(page) {
    const bar = page.getByRole('region', { name: 'Mode privé en cours', exact: true });
    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    await button(bar, 'Terminer').click();
    await press(page, button(dialog(page, 'Terminer le mode privé ?'), 'Révéler'));
    await expect(bar).toHaveCount(0);
  } },
  'H80 dernier vote depuis la liste': { objects: [{ ...shape(), type: 'sticky', text: 'Idée', w: 160, h: 160 }], async act(page) {
    await button(page, 'Animer').click();
    await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
    const setup = dialog(page, 'Lancer un vote');
    await button(setup, 'Lancer le vote').click();
    await button(page, 'Commencer à voter').click();
    await button(page, 'Voter depuis une liste').click();
    const list = dialog(page, 'Mes votes');
    await press(page, button(list, 'Voter pour « Idée »'));
    await lands(page, list);
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
  } },
  'H125 groupes démarrés': { objects: [zone('Un', -250), zone('Deux', 50)], async act(page) { const window = await groups(page); await press(page, button(window, 'Démarrer les groupes')); await expect(button(window, 'Terminer les groupes')).toBeVisible(); return window; } },
  'H125 groupes terminés': { objects: [zone('Un', -250), zone('Deux', 50)], async act(page) { const window = await groups(page); await button(window, 'Démarrer les groupes').click(); await press(page, button(window, 'Terminer les groupes')); await expect(button(window, 'Démarrer les groupes')).toBeVisible(); return window; } },
  'H126 vue Colonnes ajoutée': { objects: [dynamic(false)], async act(page) { await press(page, button(page, 'Ajouter une vue')); await press(page, page.getByRole('menuitem', { name: 'Colonnes', exact: true })); await expect(page.getByTestId('table-lanes')).toBeVisible(); } },
  'H126 vue Colonnes retirée': { objects: [dynamic(true)], async act(page) { await page.getByRole('tab', { name: 'Colonnes' }).click(); await press(page, button(page, 'Actions de la vue Colonnes')); await press(page, page.getByRole('menuitem', { name: 'Supprimer la vue', exact: true })); await expect(page.getByTestId('table-lanes')).toHaveCount(0); } },
  'H126 carte déplacée puis annulée': { objects: [dynamic(true)], async act(page) {
    await page.getByRole('tab', { name: 'Colonnes' }).click();
    const lanes = page.getByTestId('table-lanes');
    await press(page, lanes.getByRole('group', { name: /^Alpha/u }), 'ArrowRight');
    await undoReady(page);
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+z');
    await expect(lanes.getByRole('region', { name: 'À faire', exact: true })).toContainText('Alpha');
  } },
  'H126 menu Type refermé': { objects: [dynamic(false)], async act(page) { await press(page, button(page, 'Type de État : Choix')); await page.waitForTimeout(200); await page.keyboard.press('Escape'); } },
};

for (const [name, { objects = [], act }] of Object.entries(cases)) test(name, async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Clavier', objects } })).json();
  await openAtStartView(page, id);
  await lands(page, await act(page));
});

for (const refused of [true, false]) test(`H35 mot de passe ${refused ? 'refusé' : 'changé'}`, async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  await slow(page, '**/auth/password', refused ? 403 : 0);
  if (!refused) await page.route('**/auth/password', route => route.fulfill({ json: { endedCount: 0 } }));
  await page.goto('/#compte=profil');
  const form = page.locator('form', { has: page.locator('[name=current]') });
  for (const [field, value] of [['current', 'ancien-secret-1'], ['next', 'nouveau-secret-1'], ['again', 'nouveau-secret-1']]) await form.locator(`[name=${field}]`).fill(value);
  await press(page, form.getByRole('button', { name: /mot de passe/u }));
  await expect(refused ? form.getByRole('alert') : page.getByText('Mot de passe changé.')).toBeVisible();
  await lands(page, form);
});

test('H52 demande d’accès acceptée, puis sessions actualisées', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await Promise.all([registerByApi(page, 'Nour Clavier'), registerByApi(other, 'Zoé Demande')]);
    const id = await createBoardByApi(page, 'Atelier');
    const { user } = await (await other.request.get('/api/auth/me')).json();
    expect((await other.request.post(`/api/boards/${id}/access-requests`, { headers: { 'X-Canevif-Account': user.id }, data: { role: 'editor' } })).ok()).toBe(true);
    await page.goto('/');
    await page.getByRole('button', { name: /^Activité/u }).first().click();
    const inbox = dialog(page, 'Activité');
    await press(page, inbox.getByRole('button', { name: /^Accepter/u }));
    await expect(inbox.getByText('Zoé Demande a maintenant accès')).toBeVisible();
    await lands(page, inbox);
    await slow(page, '**/auth/sessions**');
    await page.goto('/#compte=sessions');
    await page.reload({ waitUntil: 'networkidle' });
    await press(page, button(page, 'Actualiser'));
    await lands(page);
    await expect(button(page, 'Actualiser')).toBeFocused();
  } finally { await context.close(); }
});

test('H118 archivage et copie refusés', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  await createBoardByApi(page, 'Original');
  await page.goto('/');
  await slow(page, '**/api/boards/**', 503);
  for (const [command, name] of [['Archiver', /^(Archiver|Confirmer)/u], ['Dupliquer', /^(Dupliquer|Créer)/u]]) {
    await button(page, 'Actions de « Original »').click();
    await page.getByRole('menuitem', { name: command, exact: true }).click();
    const window = page.locator('dialog[open]');
    await press(page, window.getByRole('button', { name }));
    await expect(window.getByRole('alert')).toBeVisible();
    await lands(page, window);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if (await button(page, 'Fermer sans enregistrer').isVisible()) await button(page, 'Fermer sans enregistrer').click();
    await expect(window).toHaveCount(0);
  }
});

test('H118 membre ajouté à un salon', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const organization = await (await page.request.post('/api/organizations', { headers, data: { name: 'Studio' } })).json();
  const room = await page.request.post(`/api/organizations/${organization.organization?.id ?? organization.id}/spaces`, { headers, data: { name: 'Conception' } });
  expect(room.ok(), await room.text()).toBe(true);
  // Qui crée un salon y est déjà : l’ajout se vérifie sur une personne qui n’y est pas.
  expect((await page.request.delete(`/api/spaces/${(await room.json()).space.id}/members/${user.id}`, { headers })).ok()).toBe(true);
  await page.goto('/');
  await button(page, 'Conception').click();
  await button(page, 'Accès et réglages').click();
  await page.getByText('Membres du salon « Conception »', { exact: true }).click();
  await page.getByLabel('Membre de l’organisation').selectOption({ index: 1 });
  await page.getByLabel('Rôle dans le salon').selectOption('viewer');
  await press(page, button(page, 'Ajouter au salon'));
  await expect(page.getByRole('button', { name: /^Retirer .* du salon$/u })).toBeVisible();
  await lands(page);
});

for (const [name, open] of Object.entries({
  'Journal d’activité': page => openBoardMenu(page).then(panel => button(panel, 'Journal d’activité')),
  'Discussion du tableau': page => openBoardMenu(page).then(panel => button(panel, 'Discussion du tableau')),
  'Question à choix': page => openBoardSettings(page, 'Atelier').then(panel => button(panel, 'Question à choix')),
})) test(`H50 Échap ferme ${name}`, async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  await openAtStartView(page, await createBoardByApi(page, 'Volets'));
  await press(page, await open(page));
  const panel = page.getByRole('complementary', { name, exact: true });
  await expect(panel).toBeVisible();
  await lands(page, panel);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

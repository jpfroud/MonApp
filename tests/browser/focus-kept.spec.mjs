import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, openBoardSettings, registerByApi } from './support.mjs';

test.use({ actionTimeout: 10_000, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
/** Le clavier n’est plus à la page, et ce qui le tient est encore là. */
const held = page => expect.poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement?.isConnected)).toBe(true);
/** Se poser au clavier : la souris ne demande rien. */
async function reach(page, target) {
  await page.keyboard.press('Shift');
  await target.focus();
}
async function board(page, objects = []) {
  await registerByApi(page, 'Anne Clavier');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Clavier', objects } })).json();
  await openAtStartView(page, id);
  await canvas(page).focus();
  return id;
}

test('un outil quitté rend le clavier au tableau', async ({ page }) => {
  await board(page);
  await page.keyboard.press('d');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await held(page);
  await canvas(page).focus();
  await page.keyboard.press('t');
  await page.waitForTimeout(150);
  await page.keyboard.press('n');
  await page.waitForTimeout(300);
  await held(page);
});

test('le dernier « Annuler » passe le clavier à son voisin', async ({ page }) => {
  await board(page);
  await page.keyboard.press('r');
  await page.mouse.click(700, 420);
  await page.keyboard.press('Escape');
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await expect(undo).toBeEnabled();
  await reach(page, undo);
  for (let step = 0; step < 6 && await undo.isEnabled(); step++) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); }
  await expect(undo).toBeDisabled();
  await page.waitForTimeout(800);
  await held(page);
});

test('« Plus de couleurs » laisse le clavier dans les réglages', async ({ page }) => {
  await board(page);
  await openBoardSettings(page);
  await reach(page, button(page, 'Plus de couleurs'));
  await page.keyboard.press('Enter');
  await held(page);
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('dialog')))).toBe(true);
});

test('enregistrer son nom, puis mettre en favori : le bouton reprend le clavier', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  await page.request.post('/api/boards/import', { data: { name: 'Clavier', objects: [] } });
  await page.route('**/favorite', async route => { await new Promise(done => { setTimeout(done, 400); }); await route.continue(); });
  await page.goto('/');
  const star = button(page, 'Favori « Clavier »');
  await reach(page, star);
  await page.keyboard.press('Enter');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toBeFocused();
  await page.goto('/#compte=profil');
  await page.getByLabel('Nom', { exact: true }).fill('Anne Autrement');
  await reach(page, button(page, 'Enregistrer le nom'));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nom enregistré.')).toBeVisible();
  await page.waitForTimeout(800);
  await held(page);
});

test('archiver un tableau laisse le clavier dans la page', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  for (const name of ['Premier', 'Second']) await page.request.post('/api/boards/import', { data: { name, objects: [] } });
  await page.goto('/');
  await reach(page, button(page, 'Actions de « Second »'));
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Archiver', exact: true }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog').getByRole('button', { name: /^(Archiver|Confirmer)/u });
  // La fenêtre place elle-même le clavier à son ouverture : attendre qu’elle l’ait fait.
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement.closest('dialog')))).toBe(true);
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Actions de « Second »')).toHaveCount(0);
  await held(page);
});

test('les volets ouverts au clavier prennent le focus et se ferment par Échap', async ({ page }) => {
  await board(page);
  const comments = button(page, 'Commentaires').last();
  await reach(page, comments);
  await page.keyboard.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Commentaires', exact: true });
  await expect(panel.getByRole('heading', { name: 'Commentaires', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('Ctrl et - restent au navigateur sur un clavier suisse', async ({ page }) => {
  await board(page);
  const taken = (key, code) => canvas(page).evaluate((target, init) => !target.dispatchEvent(new KeyboardEvent('keydown', { ...init, ctrlKey: true, bubbles: true, cancelable: true })), { key, code });
  expect(await taken('-', 'Slash')).toBe(false);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await taken('!', 'Slash')).toBe(true);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('« Déplacer la sélection » au clavier rend les flèches au tableau', async ({ page }) => {
  await board(page, [0, 200].map(x => ({ id: randomUUID(), type: 'rect', x, y: 0, w: 120, h: 80, text: '' })));
  await page.keyboard.press('Control+a');
  await reach(page, button(page, 'Déplacer la sélection'));
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toBeFocused();
});

test('Suppr n’efface pas l’objet choisi quand le clavier revient seul au tableau', async ({ page }) => {
  const id = await board(page, [{ id: randomUUID(), type: 'rect', x: 0, y: 0, w: 120, h: 80, text: '' }]);
  const count = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.length;
  await page.keyboard.press('Control+a');
  // Un bandeau qui s’en va avec son propre bouton.
  await page.locator('.board-banners').evaluate(banners => {
    const leave = Object.assign(document.createElement('button'), { textContent: 'Fermer ce bandeau', onclick: () => leave.remove() });
    banners.append(leave);
  });
  await reach(page, button(page, 'Fermer ce bandeau'));
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press('Delete');
  await page.waitForTimeout(500);
  expect(await count()).toBe(1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect.poll(count).toBe(0);
});

test('un champ éteint le temps d’un envoi se corrige aussitôt', async ({ page }) => {
  await board(page);
  await page.locator('.board-banners').evaluate(banners => {
    const form = document.createElement('form'), field = document.createElement('input');
    field.setAttribute('aria-label', 'Champ envoyé');
    form.append(field);
    form.onsubmit = event => { event.preventDefault(); field.disabled = true; setTimeout(() => { field.disabled = false; }, 300); };
    banners.append(form);
  });
  const field = page.getByRole('textbox', { name: 'Champ envoyé' });
  await reach(page, field);
  await page.keyboard.type('Bonjourr');
  await page.keyboard.press('Enter');
  await expect(field).toBeDisabled();
  await expect(field).toBeEnabled();
  await page.waitForTimeout(150);
  await expect(field).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(field).toHaveValue('Bonjour');
});

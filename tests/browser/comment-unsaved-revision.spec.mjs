import { expect, test } from '@playwright/test';
import { button, card, message, panel, pin, pins, unloadHeld, viewport, workshop } from './comment-support.mjs';
import { given, returned } from './writing-support.mjs';
import { commentOption, openFacilitation } from './support.mjs';

test.use({ viewport, reducedMotion: 'reduce' });

const refused = view => view.getByText('Enregistrez ou annulez d’abord votre modification.', { exact: true });
const keptAside = view => view.getByText('Modification gardée en brouillon : elle revient avec « Modifier ».', { exact: true });
const revision = scope => scope.getByRole('textbox', { name: 'Modifier le commentaire', exact: true });
/** Le premier ⋮ est celui du message qui ouvre le fil. */
const revise = async scope => (await commentOption(scope, 'Modifier')).click();
const threadOf = (view, { id }) => panel(view).locator(`[data-thread-id="${id}"]`);

test('une modification commencée retient la carte et le volet que l’on demande de fermer', async ({ page }) => {
  const { comments, post, open } = await workshop(page);
  const first = await post(page, { text: 'Réserver la salle', position: { x: -60, y: 170 } });
  const second = await post(page, { text: 'Prévoir les badges', position: { x: 60, y: 170 } });
  await open(page);
  await button(page, 'Commentaires').click();
  await pin(page, first).click();
  await revise(card(page));
  await revision(card(page)).fill('Réserver la grande salle');
  /** Le clavier, posé ailleurs, revient dans le champ : ce geste-là a été retenu, et la raison s’affiche au-dessus des boutons. */
  const stays = async (scope, text, gesture) => {
    await button(scope, 'Annuler').focus();
    await gesture();
    await expect(revision(scope)).toBeFocused();
    await expect(revision(scope)).toHaveValue(text);
    await expect(refused(scope)).toBeVisible();
  };
  const cardStays = gesture => stays(card(page), 'Réserver la grande salle', gesture);

  // Un autre fil du volet, au clic ou au clavier, une autre pastille, le fil suivant.
  await cardStays(() => message(panel(page), second.text).getByText(second.text, { exact: true }).click());
  await cardStays(() => button(threadOf(page, second), 'Répondre').press('Enter'));
  await cardStays(() => pin(page, second).press('Enter'));
  await cardStays(() => button(card(page), 'Fil suivant').click());
  await expect(threadOf(page, second)).not.toHaveAttribute('data-active');
  // ✕, Échap hors du champ, sur la carte puis sur le canevas, et la coche.
  await cardStays(() => button(card(page), 'Fermer').click());
  await cardStays(() => button(card(page), 'Options du commentaire').press('Escape'));
  await cardStays(() => page.getByTestId('board-canvas').press('Escape'));
  await cardStays(() => button(card(page), 'Résoudre le fil').click());
  await cardStays(() => button(threadOf(page, first), 'Résoudre le fil').click());
  expect((await comments()).map(({ resolved, text }) => [resolved, text])).toEqual([[false, first.text], [false, second.text]]);

  // Une fois annulée ou enregistrée, plus rien ne retient la carte.
  await button(card(page), 'Annuler').click();
  await expect(revision(card(page))).toHaveCount(0);
  await revise(card(page));
  await expect(revision(card(page))).toHaveValue(first.text);
  await revision(card(page)).fill('Réserver la grande salle');
  await page.keyboard.press('Enter');
  await expect(message(card(page), 'Réserver la grande salle')).toBeVisible();
  await button(card(page), 'Fermer').click();
  await expect(card(page)).toHaveCount(0);

  // Dans le volet : ✕, le bouton de la barre et la coche attendent ; changer d’onglet range le texte.
  await revise(threadOf(page, second));
  await revision(panel(page)).fill('Prévoir vingt badges');
  const panelStays = gesture => stays(panel(page), 'Prévoir vingt badges', gesture);
  await panelStays(() => button(panel(page), 'Fermer le volet').click());
  await panelStays(() => button(page, 'Commentaires').click());
  await panelStays(() => button(threadOf(page, second), 'Résoudre le fil').click());
  expect((await comments())[1].resolved).toBe(false);
  // Le message disparaît dès que le texte reprend.
  await revision(panel(page)).press('End');
  await page.keyboard.type('!');
  await expect(refused(panel(page))).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await panel(page).getByRole('tab', { name: 'Résolus 0', exact: true }).click();
  await expect(keptAside(page)).toBeVisible();
  await panel(page).getByRole('tab', { name: 'Ouverts 2', exact: true }).click();
  await revise(threadOf(page, second));
  await expect(revision(panel(page))).toHaveValue('Prévoir vingt badges');
  await page.keyboard.press('Enter');
  await expect(message(panel(page), 'Prévoir vingt badges')).toBeVisible();
  await button(panel(page), 'Fermer le volet').click();
  await expect(panel(page)).toHaveCount(0);
  expect((await comments()).map(({ text }) => text)).toEqual(['Réserver la grande salle', 'Prévoir vingt badges']);
});

test('une fenêtre ou le mode privé ferment la carte sans perdre la modification, que « Modifier » rend', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { path, comments, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const thread = await post(other, { text: 'Une idée par personne', position: { x: -60, y: 170 } });
    await open(page, other);
    await pin(other, thread).click();
    await revise(card(other));
    await revision(card(other)).fill('Deux idées par personne');

    await button(other, 'Partager').click();
    const share = other.getByRole('dialog', { name: /^Partager/u });
    await expect(share).toBeVisible();
    await expect(card(other)).toHaveCount(0);
    await button(share, 'Fermer').click();
    await expect(share).toHaveCount(0);
    await pin(other, thread).click();
    await expect(message(card(other), thread.text)).toBeVisible();
    await expect(card(other).locator('[data-unsaved]')).toHaveCount(0);
    await revise(card(other));
    await expect(revision(card(other))).toHaveValue('Deux idées par personne');
    await revision(card(other)).pressSequentially(', au plus');

    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    await expect(card(other)).toHaveCount(0);
    await expect(keptAside(other)).toBeVisible();
    // Pendant la manche, le même message change dans une autre session de la même personne.
    const elsewhere = await other.request.patch(`${path}/comments/${thread.id}`, { data: { text: 'Trois idées', expectedVersion: thread.version } });
    expect(elsewhere.ok()).toBe(true);
    await button(page, 'Terminer').click();
    await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    await expect(pins(other)).toHaveCount(1);

    await pin(other, thread).click();
    await expect(message(card(other), 'Trois idées')).toBeVisible();
    await revise(card(other));
    await expect(revision(card(other))).toHaveValue('Deux idées par personne, au plus');
    await expect(card(other).getByText('Ce commentaire a changé. Relisez le texte actuel.')).toBeVisible();
    await expect(card(other).getByText('Trois idées', { exact: true })).toBeVisible();
    await button(card(other), 'Reprendre après relecture').click();
    await button(card(other), 'Enregistrer le commentaire').click();
    await expect(message(card(other), 'Deux idées par personne, au plus')).toBeVisible();
    await expect.poll(async () => (await comments()).map(({ text }) => text)).toEqual(['Deux idées par personne, au plus']);
    await revise(card(other));
    await expect(revision(card(other))).toHaveValue('Deux idées par personne, au plus');
    await expect(card(other).locator('[data-unsaved]')).toHaveCount(0);

    // Un accès perdu rend le texte à copier : plus rien ne pourrait l’enregistrer.
    await revision(card(other)).fill('Une seule idée');
    expect(await unloadHeld(other)).toBe(true);
    const { user } = await (await other.request.get('/api/auth/me')).json();
    expect((await other.request.delete(`${path}/membership`, { headers: { 'X-Canevif-Account': user.id } })).ok()).toBe(true);
    await expect(other.getByText('Vous n’avez plus accès à ce tableau.', { exact: true })).toBeVisible();
    await expect(given(other)).toHaveValue('Une seule idée');
    expect(await unloadHeld(other)).toBe(true);
    await returned(other).getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(returned(other)).toHaveCount(0);
    expect(await unloadHeld(other)).toBe(false);
  } finally { await context.close(); }
});

test('sur téléphone, le volet s’efface pour montrer la modification qui retient la carte', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const { post, open } = await workshop(page);
    const first = await post(page, { text: 'Réserver la salle', position: { x: -60, y: 100 } });
    const second = await post(page, { text: 'Prévoir les badges', position: { x: 60, y: 100 } });
    await open(page);
    await pin(page, first).tap();
    await revise(card(page));
    await revision(card(page)).fill('Réserver la grande salle');
    await button(page, 'Plus de commandes').tap();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Commentaires', exact: true }).tap();
    await button(threadOf(page, second), 'Répondre').tap();
    await expect(panel(page)).toHaveCount(0);
    await expect(refused(card(page))).toBeVisible();
    await expect(revision(card(page))).toHaveValue('Réserver la grande salle');
    await expect(revision(card(page))).not.toBeFocused();
    await revision(card(page)).tap();
    await expect(revision(card(page))).toBeFocused();
  } finally { await context.close(); }
});

import { expect, test } from '@playwright/test';
import { certificates, secureApp } from './secure-app.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const region = (scope, name) => scope.getByRole('region', { name, exact: true });
const level = dialog => dialog.getByRole('combobox', { name: 'Accès général', exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');
const accountOf = async page => (await (await page.request.get('/api/auth/me')).json()).user.id;

test.use({ trace: 'off', screenshot: 'off' });
test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function openSharing(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await live(page);
  await page.locator('#share-board').click();
  return page.getByRole('dialog', { name: 'Partager le tableau', exact: true });
}

/** Aucun débordement : la fenêtre tient dans la largeur, réglages et boutons compris. */
const fits = dialog => dialog.evaluate(node => node.scrollWidth <= node.clientWidth && [...node.querySelectorAll('select, button')]
  .every(item => { const box = item.getBoundingClientRect(); return !box.width || box.left >= 0 && box.right <= innerWidth; }));

test('a person without an account opens the link, signs up and enters, until the owner removes them and closes the entry', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await registerByApi(owner, 'Gaël Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier ouvert');
    await owner.setViewportSize({ width: 390, height: 844 });
    const dialog = await openSharing(owner, boardId);
    const copy = button(dialog, 'Copier le lien');
    await expect(level(dialog)).toHaveValue('restricted');
    await expect(copy).toHaveAccessibleDescription('Le lien est réservé aux personnes qui ont déjà accès.');
    await level(dialog).selectOption({ label: 'Toute personne ayant un compte' });
    const right = dialog.getByRole('combobox', { name: 'Droit donné par le lien', exact: true });
    await expect(right).toHaveValue('viewer');
    await right.selectOption({ label: 'Peut modifier' });
    await expect(region(dialog, 'Accès général').getByText('Accès général modifié.', { exact: true })).toBeVisible();
    await expect(copy).toHaveAccessibleDescription('Toute personne qui a ce lien peut entrer : il suffit de créer un compte.');
    expect(await fits(dialog)).toBe(true);

    await guest.goto(`/?board=${boardId}`);
    await expect(guest.getByText('Identifiez-vous pour ouvrir ce tableau.', { exact: false })).toBeVisible();
    await button(guest, 'Créer un compte').click();
    await guest.getByLabel('Nom', { exact: true }).fill('Inès Terrain');
    await guest.getByLabel('Adresse e-mail').fill('ines@example.test');
    await guest.getByLabel('Mot de passe').fill('Atelier-ouvert-2026');
    await button(guest, 'Créer mon compte').click();
    await live(guest);
    await expect(button(guest, 'Post-it (N)')).toBeEnabled();
    const arrival = guest.getByText('Vous êtes maintenant membre de ce tableau.', { exact: false });
    await expect(arrival).toBeVisible();
    await button(guest, 'Compris').click();
    await expect(arrival).toHaveCount(0);
    await guest.reload();
    await live(guest);
    await expect(arrival).toHaveCount(0);

    await expect(dialog.getByRole('combobox', { name: 'Droit de Inès Terrain', exact: true })).toHaveValue('editor');
    // Un droit moindre ne tiendrait pas : la fenêtre le dit avant d’agir.
    await dialog.getByRole('combobox', { name: 'Droit de Inès Terrain', exact: true }).selectOption({ label: 'Peut voir' });
    const lowering = dialog.getByRole('group', { name: 'Baisser le droit de Inès Terrain ?', exact: true });
    await expect(lowering.getByText('Inès Terrain retrouvera ce droit en rouvrant le tableau.', { exact: false })).toBeVisible();
    await expect(button(lowering, 'Baisser et repasser à Restreint')).toBeEnabled();
    expect(await fits(dialog)).toBe(true);
    await button(lowering, 'Annuler').click();
    await expect(dialog.getByRole('combobox', { name: 'Droit de Inès Terrain', exact: true })).toHaveValue('editor');
    await button(dialog, 'Retirer l’accès de Inès Terrain').click();
    const confirm = dialog.getByRole('group', { name: 'Retirer l’accès de Inès Terrain ?', exact: true });
    await expect(confirm.getByText('cette personne pourra revenir en rouvrant le lien', { exact: false })).toBeVisible();
    expect(await fits(dialog)).toBe(true);
    await button(confirm, 'Retirer et repasser à Restreint').click();
    await expect(level(dialog)).toHaveValue('restricted');
    await expect(copy).toHaveAccessibleDescription('Le lien est réservé aux personnes qui ont déjà accès.');
    await expect(button(guest, 'Post-it (N)')).toHaveCount(0);
    await guest.goto(`/?board=${boardId}`);
    await expect(guest.getByRole('heading', { name: 'Demander un accès', exact: true })).toBeVisible();
  }, { generalAccessAccounts: true });
});

test('a board in a workspace opens to its members beyond the room, warns on a restrictive label, and refuses everyone else', async ({ browser }) => {
  await secureApp(browser, 3, async ([owner, member, stranger]) => {
    await Promise.all([registerByApi(owner, 'Gaël Propriété'), registerByApi(member, 'Noa Atelier'), registerByApi(stranger, 'Max Dehors')]);
    const headers = { 'X-MonApp-Account': await accountOf(owner) };
    const post = async (page, path, data, extra) => {
      const response = await page.request.post(path, { data, headers: extra });
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const { organization } = await post(owner, '/api/organizations', { name: 'Studio Nord' }, headers);
    const base = `/api/organizations/${organization.id}`;
    const { space } = await post(owner, `${base}/spaces`, { name: 'Projets' }, headers);
    const { token } = await post(owner, `${base}/invites`, {}, headers);
    await post(member, '/api/organization-invites/redeem', { token });
    const labels = [{ id: 'prive', name: 'Privé', description: '', color: 'red', guidelineUrl: null, restrictReplication: true }];
    const draft = await (await owner.request.put(`${base}/classification`, { headers, data: { expectedVersion: 0, catalog: { defaultId: 'prive', labels } } })).json();
    await post(owner, `${base}/classification/publish`, { expectedVersion: draft.state.version }, headers);
    const { board } = await post(owner, '/api/boards', { name: 'Feuille de route', spaceId: space.id }, headers);

    const dialog = await openSharing(owner, board.id);
    const general = region(dialog, 'Accès général');
    await expect(general.getByText('« Toute personne ayant un compte » est indisponible : seuls les membres de Studio Nord peuvent entrer dans ses tableaux.', { exact: true })).toBeVisible();
    await expect(level(dialog).locator('option[value="accounts"]')).toBeDisabled();
    await expect(general.getByRole('note')).toHaveCount(0);
    await level(dialog).selectOption({ label: 'Membres de Studio Nord' });
    await expect(general.getByRole('note')).toContainText('L’étiquette « Privé » réserve la copie');
    await expect(button(dialog, 'Copier le lien')).toHaveAccessibleDescription('Tous les membres de Studio Nord qui ont ce lien peuvent entrer, même hors du salon.');

    await member.goto(`/?board=${board.id}`);
    await live(member);
    await expect(member.getByText('Vous êtes maintenant membre de ce tableau.', { exact: false })).toBeVisible();
    await stranger.goto(`/?board=${board.id}`);
    await expect(stranger.getByRole('heading', { name: 'Demander un accès', exact: true })).toBeVisible();

    // Un membre voit ce que fait le lien, sans pouvoir le régler.
    await member.locator('#share-board').click();
    const memberDialog = member.getByRole('dialog', { name: 'Partager le tableau', exact: true });
    await expect(button(memberDialog, 'Copier le lien')).toHaveAccessibleDescription(/^Tous les membres de Studio Nord/u);
    await expect(level(memberDialog)).toHaveCount(0);

    // Refermer l’entrée garde la personne déjà entrée.
    await level(dialog).selectOption({ label: 'Restreint' });
    await expect(general.getByText('L’entrée par le lien est fermée.', { exact: false })).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'Droit de Noa Atelier', exact: true })).toHaveValue('viewer');
    await expect(member.locator('#connection-status')).toContainText('En direct');
  });
});

test('by default the account level is off and says why', async ({ browser }) => {
  await secureApp(browser, 1, async ([owner]) => {
    await registerByApi(owner, 'Gaël Propriété');
    const dialog = await openSharing(owner, await createBoardByApi(owner, 'Atelier personnel'));
    await expect(level(dialog).locator('option')).toHaveText(['Restreint', 'Toute personne ayant un compte']);
    await expect(level(dialog).locator('option[value="accounts"]')).toBeDisabled();
    await expect(region(dialog, 'Accès général').getByText('« Toute personne ayant un compte » est désactivé sur cette installation.', { exact: true })).toBeVisible();
  });
});

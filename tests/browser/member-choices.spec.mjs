import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';
import { openRoom, showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });
const shots = async (page, name) => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
};
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('an editor invites from the board until its owner reserves invitations', async ({ page, browser, baseURL }) => {
  const [second, third] = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  try {
    const [editor, guest] = [await second.newPage(), await third.newPage()];
    const editorEmail = await registerByApi(editor, 'Camille Éditrice');
    const guestEmail = await registerByApi(guest, 'Noa Invité');
    await registerByApi(page, 'Sam Propriétaire');
    const boardId = await createBoardByApi(page, 'Plan commun');
    await grantByApi(page, boardId, editorEmail, 'editor');

    await editor.goto(`/?board=${boardId}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await editor.locator('#share-board').click();
    const dialog = editor.getByRole('dialog', { name: /^Partager « /u });
    await expect(dialog.getByText('Vous donnez au plus votre propre droit. Seul le propriétaire change ensuite un accès.', { exact: true })).toBeVisible();
    await expect(button(dialog, 'Réglages avancés')).toHaveCount(0);
    await shots(editor, 'partager-editeur');
    await dialog.getByRole('textbox', { name: 'Adresse e-mail', exact: true }).fill(guestEmail);
    await dialog.getByRole('textbox', { name: 'Adresse e-mail', exact: true }).press('Enter');
    await expect(dialog.getByText('3 personnes ont accès', { exact: false })).toBeVisible();
    expect((await guest.request.get(`/api/boards/${boardId}`)).status()).toBe(200);
    await dialog.press('Escape');

    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const ownerId = (await (await page.request.get('/api/auth/me')).json()).user.id;
    const { draftScope } = await (await page.request.get(`/api/boards/${boardId}?metadata=1`)).json();
    expect((await page.request.patch(`/api/boards/${boardId}/appearance/settings`, { headers: { 'X-Canevif-Account': ownerId }, data: { editorsInvite: false, expectedVersion: 0, draftScope } })).status()).toBe(200);
    // La page de l’éditeur l’apprend sans se recharger.
    await editor.locator('#share-board').click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Adresse e-mail', exact: true })).toHaveCount(0);
  } finally { await second.close(); await third.close(); }
});

test('a member creates a room and edits in it, and the space can reserve this', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    await registerByApi(page, 'Sam Direction');
    const ownerId = (await (await page.request.get('/api/auth/me')).json()).user.id;
    const { organization } = await (await page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    const { token } = await (await page.request.post(`/api/organizations/${organization.id}/invites`, { data: {}, headers: { 'X-Canevif-Account': ownerId } })).json();
    await registerByApi(member, 'Camille Membre');
    expect((await member.request.post('/api/organization-invites/redeem', { data: { token } })).ok()).toBe(true);

    await member.goto('/');
    await showHome(member, 'Salons');
    await button(member.getByRole('main'), 'Nouveau salon').click();
    const creation = member.getByRole('dialog', { name: 'Nouveau salon', exact: true });
    await expect(creation.getByLabel('Nom de l’espace de travail')).toHaveCount(0);
    await expect(creation.getByText(/Vous en serez éditeur/u)).toBeVisible();
    await shots(member, 'nouveau-salon');
    await creation.getByLabel('Nom du salon').fill('Équipe de Camille');
    await creation.getByLabel('Nom du salon').press('Enter');
    await expect(creation).toHaveCount(0);
    const { organizations } = await (await member.request.get('/api/organizations')).json();
    expect(organizations.map(({ name }) => name)).toEqual(['Studio Horizon']);
    await member.goto('/');
    await openRoom(member, 'Équipe de Camille');

    await page.goto(`/#administration=${organization.id}&rubrique=partage`);
    const rules = page.getByRole('group', { name: 'Ce que les membres peuvent faire', exact: true });
    await rules.scrollIntoViewIfNeeded();
    await shots(page, 'droits-des-membres');
    await rules.getByRole('checkbox', { name: /^Créer des salons/u }).uncheck();
    await page.locator('form').filter({ has: rules }).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('Réglage enregistré.', { exact: true })).toBeVisible();
    await member.goto('/');
    await showHome(member, 'Salons');
    await button(member.getByRole('main'), 'Nouveau salon').click();
    await expect(creation.getByText(/réserve la création de salons/u)).toBeVisible();
    await expect(creation.getByRole('textbox')).toHaveCount(0);
  } finally { await context.close(); }
});

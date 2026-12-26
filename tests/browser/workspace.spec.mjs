import { expect, test } from '@playwright/test';
import { register, sharingView } from './support.mjs';
import { chooseOrganization, manageOrganization, openRoom, openSpaceMenu, spaceButton } from './home-support.mjs';

test('an invited organization member inherits a private space board role and keeps a direct grant', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const invited = await browser.newContext({ baseURL });
  try {
    const member = await invited.newPage();
    const email = await register(member, 'Lina Brandt');
    await register(page, 'Noé David');
    await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Créer une organisation', exact: true }).click();
    await page.getByLabel('Nom de l’organisation').fill('Studio Horizon');
    await page.getByRole('button', { name: 'Enregistrer l’organisation' }).click();
    await expect(page.getByRole('heading', { name: 'Salons', level: 1 })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Nouveau salon', exact: true }).click();
    await page.getByLabel('Nom du salon').fill('Conception');
    await page.getByRole('button', { name: 'Créer le salon', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Conception', level: 1 })).toBeVisible();

    await manageOrganization(page, undefined, 'Membres');
    await page.getByRole('button', { name: 'Inviter', exact: true }).click();
    await page.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
    const invitation = page.getByLabel('Lien d’invitation à usage unique');
    await expect(invitation).toHaveValue(/#organization-invite=[a-f0-9]{64}$/);
    let redeems = 0;
    member.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/organization-invites/redeem') redeems++;
    });
    await member.goto(await invitation.inputValue());
    await expect(spaceButton(member, 'Studio Horizon')).toBeVisible();
    await expect(member.getByRole('button', { name: 'Conception', exact: true })).toHaveCount(0);
    expect(redeems).toBe(1);

    async function openSpace(view) {
      await chooseOrganization(view, { label: 'Studio Horizon' });
      await openRoom(view, 'Conception');
    }

    await page.reload();
    await openSpace(page);
    await page.getByRole('button', { name: 'Accès et réglages', exact: true }).click();
    await page.getByText('Membres du salon « Conception »', { exact: true }).click();
    await page.getByLabel('Membre de l’organisation').selectOption({ label: `Lina Brandt · ${email}` });
    await page.getByLabel('Rôle dans le salon').selectOption('editor');
    await page.getByRole('button', { name: 'Ajouter au salon' }).click();
    await expect(page.getByRole('button', { name: 'Retirer Lina Brandt du salon' })).toBeVisible();

    await page.locator('#create-board').click();
    await page.getByLabel('Nom du tableau').fill('Parcours Horizon');
    await page.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const boardUrl = page.url();
    const boardId = new URL(boardUrl).searchParams.get('board');

    await member.reload();
    await openSpace(member);
    await member.locator('.board-grid').getByRole('button', { name: /^Parcours Horizon/ }).click();
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const edit = member.getByRole('button', { name: 'Post-it (N)', exact: true });
    await expect(edit).toBeEnabled();

    await page.locator('#share-board').click();
    const share = page.getByRole('dialog', { name: /^Partager « /u });
    await sharingView(share, 'people');
    await expect(share.getByText('Salon · Éditeur')).toBeVisible();
    await sharingView(share, 'share');
    await share.getByLabel('Adresse e-mail').fill(email);
    await share.locator('select[name="role"]').selectOption('viewer');
    await share.getByRole('button', { name: 'Inviter', exact: true }).click();
    await sharingView(share, 'people');
    await expect(share.getByRole('button', { name: 'Retirer l’accès direct de Lina Brandt' })).toBeVisible();
    await expect(edit).toBeEnabled();
    await share.getByRole('button', { name: 'Fermer', exact: true }).click();

    await page.locator('.home-mark').click();
    await openSpace(page);
    await page.getByRole('button', { name: 'Accès et réglages', exact: true }).click();
    await page.getByText('Membres du salon « Conception »', { exact: true }).click();
    await page.getByRole('button', { name: 'Retirer Lina Brandt du salon' }).click();
    // Un lecteur garde le tableau ouvert, sans les outils de création.
    await expect(edit).toHaveCount(0);
    expect(new URL(member.url()).searchParams.get('board')).toBe(boardId);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const snapshot = await member.request.get(`/api/boards/${boardId}`);
    expect(snapshot.ok()).toBe(true);
    expect((await snapshot.json()).board.role).toBe('viewer');
  } finally { await invited.close(); }
});

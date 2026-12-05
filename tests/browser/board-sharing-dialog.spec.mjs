import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

const sharing = page => page.getByRole('dialog', { name: 'Partager le tableau', exact: true });

test('the board URL is private, direct grants have their own role and invitation options open from the keyboard', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    const memberEmail = await registerByApi(member, 'Noa Atelier');
    await registerByApi(page, 'Sam Organisation');
    const boardId = await createBoardByApi(page, 'Atelier privé');
    await page.setViewportSize({ width: 414, height: 800 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { async writeText(text) { window.copiedBoardLink = text; } },
      });
    });

    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.locator('#share-board').click();
    const dialog = sharing(page);
    const link = dialog.getByRole('region', { name: 'Lien privé du tableau', exact: true });
    const copy = link.getByRole('button', { name: 'Copier le lien privé', exact: true });
    await expect(copy).toHaveAccessibleDescription('Réservé aux personnes qui ont déjà accès.');
    const visitorUnavailable = 'Les liens sans compte sont désactivés sur cette instance.';
    await expect(dialog.getByText(visitorUnavailable, { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Créer un lien visiteur', exact: true })).toHaveCount(0);
    await copy.click();
    await expect(link.getByRole('button', { name: 'Lien privé copié', exact: true })).toBeVisible();
    const copied = await page.evaluate(() => window.copiedBoardLink);
    expect(copied).toBe(new URL(`/?board=${boardId}`, baseURL).href);
    await member.goto(copied);
    await expect(member.getByRole('alert')).toContainText('Tableau introuvable');

    const direct = dialog.getByRole('region', { name: 'Donner accès par e-mail', exact: true });
    const role = direct.getByRole('combobox', { name: 'Rôle', exact: true });
    await role.selectOption('commenter');
    const advanced = dialog.getByText('Options avancées', { exact: true });
    const createInvitation = dialog.getByRole('button', { name: 'Créer un lien d’invitation', exact: true });
    await expect(createInvitation).toHaveCount(0);
    await advanced.press('Enter');
    const invitationRole = dialog.getByRole('combobox', { name: 'Rôle de l’invitation', exact: true });
    await expect(invitationRole).toHaveValue('editor');
    await invitationRole.selectOption('viewer');
    await expect(role).toHaveValue('commenter');
    await createInvitation.press('Enter');
    const invitation = dialog.getByRole('textbox', { name: 'Invitation · Lecteur', exact: true });
    await expect(invitation).toHaveValue(/#invite=[a-f0-9]{64}$/u);
    await expect(invitation).toBeFocused();
    await advanced.press('Enter');
    await expect(createInvitation).toHaveCount(0);
    await expect(advanced).toBeFocused();

    await direct.getByLabel('Adresse e-mail').fill(memberEmail);
    await direct.getByRole('button', { name: 'Donner accès', exact: true }).click();
    await expect(dialog.getByText(memberEmail, { exact: true })).toBeVisible();
    await member.goto(copied);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await member.locator('#share-board').click();
    const memberDialog = sharing(member);
    await expect(memberDialog.getByText('Votre rôle Commentateur', { exact: true })).toBeVisible();
    await expect(memberDialog.getByRole('button', { name: 'Copier le lien privé', exact: true })).toBeVisible();
    await expect(memberDialog.getByText(visitorUnavailable, { exact: true })).toHaveCount(0);
    await expect(memberDialog.getByText('Options avancées', { exact: true })).toHaveCount(0);
    await expect(memberDialog.getByRole('button', { name: 'Donner accès', exact: true })).toHaveCount(0);
  } finally { await memberContext.close(); }
});

import { expect, test } from '@playwright/test';
import { makeBoard, register, sharingView } from './support.mjs';

test('the owner approves access and a later editing upgrade requested from the board', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL });
  try {
    const applicant = await guest.newPage();
    await register(applicant, 'Sasha Lopez');
    await register(page, 'Lola Diaz');
    await makeBoard(page, 'Chantier partagé');
    await page.locator('#share-board').click();
    const ownerDialog = page.getByRole('dialog', { name: /^Partager « /u });

    await applicant.goto(page.url());
    await expect(applicant.getByRole('alert')).toContainText('Tableau introuvable');
    await applicant.getByLabel('Rôle souhaité').selectOption('viewer');
    await applicant.getByRole('button', { name: 'Envoyer la demande' }).click();
    await expect(applicant.getByRole('status').filter({ hasText: /demande/i })).toBeVisible();

    async function approve(role) {
      await expect(ownerDialog.getByRole('button', { name: /1 demande d’accès/u })).toBeVisible();
      await sharingView(ownerDialog, 'people');
      await expect(ownerDialog.getByLabel('Rôle à accorder')).toBeVisible();
      await ownerDialog.getByLabel('Rôle à accorder').selectOption(role);
      await ownerDialog.getByRole('button', { name: 'Examiner l’approbation' }).click();
      await ownerDialog.getByRole('button', { name: 'Confirmer l’accès' }).click();
      await expect(ownerDialog.getByLabel('Rôle à accorder')).toHaveCount(0);
      await sharingView(ownerDialog, 'share');
    }

    await approve('viewer');
    await expect(ownerDialog.getByLabel('Rôle à accorder')).toHaveCount(0);
    await applicant.getByRole('button', { name: 'Réessayer' }).click();
    await expect(applicant.locator('#connection-status')).toContainText('En direct');
    const addNote = applicant.getByRole('button', { name: 'Post-it (N)', exact: true });
    await expect(applicant.getByRole('button', { name: 'Sélection (V)', exact: true })).toBeVisible();
    await expect(addNote).toHaveCount(0);

    await applicant.locator('#share-board').click();
    const applicantDialog = applicant.getByRole('dialog', { name: /^Partager « /u });
    const upgrade = applicantDialog.getByLabel('Rôle souhaité');
    await expect(upgrade.locator('option[value="viewer"]')).toHaveCount(0);
    await upgrade.selectOption('editor');
    await applicantDialog.getByRole('button', { name: 'Envoyer la demande' }).click();
    await expect(applicantDialog.getByRole('status').filter({ hasText: /demande/i })).toBeVisible();
    await applicantDialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await approve('editor');
    await expect(addNote).toBeEnabled();
    await expect(applicant.locator('#connection-status')).toContainText('En direct');
  } finally { await guest.close(); }
});

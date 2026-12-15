import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openBoardHistory, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('a named version previews its frozen milestones and restores them to a private board', async ({ page }) => {
  test.setTimeout(75_000);
  await registerByApi(page, 'Noa Versions');
  const boardId = await createBoardByApi(page, 'Revue du calendrier');
  const boardPath = `/api/boards/${boardId}`;
  const path = `${boardPath}/timeline-milestones`;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const original = await (await page.request.get(boardPath)).json();
  const headers = { 'X-MonApp-Account': user.id };
  const first = { id: randomUUID(), date: '2040-02-29', title: 'Ouverture prévue', color: 'violet' };
  const changed = { ...first, date: '2040-03-07', title: 'Ouverture reportée', color: 'amber' };
  async function publish(expectedVersion, milestone) {
    const response = await page.request.put(path, { headers, data: {
      expectedVersion, draftScope: original.draftScope, milestones: [milestone],
    } });
    expect(response.status()).toBe(200);
  }

  await publish(0, first);
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openBoardHistory(page);
  await button(page, 'Enregistrer une version').click();
  const save = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
  const versionName = 'Calendrier avant décision';
  await save.getByLabel('Nom de la version').fill(versionName);
  await button(save, 'Enregistrer la version').click();
  const opener = button(page, `Aperçu de la version ${versionName}`);
  await expect(opener).toBeVisible();
  await publish(1, changed);

  await opener.press('Enter');
  const preview = page.getByRole('dialog', { name: versionName, exact: true });
  const summary = preview.locator('.version-preview-milestones summary');
  await expect(summary).toContainText('Jalons de la version');
  await summary.press('Enter');
  const frozen = preview.getByRole('list', { name: 'Jalons enregistrés', exact: true });
  await expect(frozen.getByText(first.title, { exact: true })).toBeVisible();
  await expect(frozen.locator('time')).toHaveAttribute('datetime', first.date);
  await expect(frozen.locator('time')).toHaveText('29 février 2040');
  await expect(frozen.getByText(changed.title, { exact: true })).toHaveCount(0);
  await button(preview, 'Restaurer en copie privée').click();
  const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true });
  await restore.getByLabel('Nom de la copie').fill('Copie du calendrier');
  await button(restore, 'Créer la copie privée').click();
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).not.toBe(boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const restoredId = new URL(page.url()).searchParams.get('board');
  expect(restoredId).toBeTruthy();
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Chronologie du tableau').click();
  const timeline = page.getByRole('dialog', { name: 'Chronologie du tableau', exact: true });
  const milestones = timeline.getByRole('region', { name: 'Jalons', exact: true });
  await expect(button(milestones, `Aller à ce jalon · ${first.title}`)).toBeVisible();
  await expect(button(milestones, `Aller à ce jalon · ${changed.title}`)).toHaveCount(0);
  const restored = await (await page.request.get(`/api/boards/${restoredId}`)).json();
  expect(restored.members.map(member => member.userId)).toEqual([user.id]);
  expect((await (await page.request.get(path, { headers })).json()).milestones).toEqual([changed]);
});

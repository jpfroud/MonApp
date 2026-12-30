import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { manageOrganization } from './home-support.mjs';

async function create(page, path, data) {
  const response = await page.request.post(path, { data });
  expect(response.status()).toBe(201);
  return response.json();
}

test('the organization owner downloads the filtered audit without applying a new draft', async ({ page }) => {
  await registerByApi(page, 'Léonie Responsable');
  const session = await page.request.get('/api/auth/me');
  expect(session.ok()).toBe(true);
  const { user } = await session.json();
  const { organization } = await create(page, '/api/organizations', { name: 'Atelier Lavande' });
  const organizationPath = `/api/organizations/${organization.id}`;
  const { space } = await create(page, `${organizationPath}/spaces`, { name: 'Fabrication' });
  const { board } = await create(page, '/api/boards', { name: 'Feuille de route', spaceId: space.id });
  const renamed = await page.request.patch(`/api/boards/${board.id}`, { data: { name: 'Feuille de route révisée' } });
  expect(renamed.ok()).toBe(true);

  await page.goto('/');
  await manageOrganization(page, organization.id, 'Journal d’audit');
  const actions = page.getByRole('list', { name: 'Actions de l’organisation', exact: true });
  await expect(actions.getByText('Tableau créé', { exact: true })).toBeVisible();
  await expect(actions.getByText('Tableau renommé', { exact: true })).toBeVisible();
  await expect(actions.getByText('Salon privé créé', { exact: true })).toBeVisible();

  const filters = page.getByRole('form', { name: 'Filtres du journal d’audit', exact: true });
  const actionType = filters.getByRole('combobox', { name: 'Type d’action', exact: true });
  await actionType.selectOption({ label: 'Tableau créé' });
  await filters.getByRole('button', { name: 'Filtrer', exact: true }).click();
  await expect(actions.getByRole('listitem')).toHaveCount(1);
  await expect(actions.getByText('Tableau créé', { exact: true })).toBeVisible();
  await expect(actions.locator('time')).toContainText('UTC');
  await expect(actions.getByText('Tableau renommé', { exact: true })).toHaveCount(0);
  await expect(actions.getByText('Salon privé créé', { exact: true })).toHaveCount(0);

  await actionType.selectOption({ label: 'Tableau renommé' });
  const exportButton = filters.getByRole('button', { name: 'Télécharger le CSV', exact: true });
  await expect(exportButton).toHaveAccessibleDescription('Le CSV utilise les filtres déjà appliqués.');
  const exportPath = `${organizationPath}/audit/export`;
  const [download, request] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest(request => new URL(request.url()).pathname === exportPath),
    exportButton.click(),
  ]);
  expect(request.method()).toBe('GET');
  expect((await request.allHeaders())['x-canevif-account']).toBe(user.id);
  expect([...new URL(request.url()).searchParams]).toEqual([['details', 'classification'], ['type', 'board.created']]);
  expect(download.suggestedFilename()).toMatch(/^journal-audit-\d{4}-\d{2}-\d{2}\.csv$/u);

  const bytes = await readFile(await download.path());
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimEnd().split(/\r?\n/u);
  expect(lines).toHaveLength(2);
  const [header, row] = lines;
  expect(header).toBe('id,type,actor_id,subject_id,board_id,space_id,previous_role,role,created_at_utc,' +
    'previous_classification_id,previous_classification_name,classification_id,classification_name,classification_reason,' +
    'restrictions_lifted,restriction_lifted_at_utc,restriction_lifted_by,board_withheld');
  const fields = row.split(',').map(field => field.replace(/^"|"$/gu, ''));
  expect(fields).toHaveLength(18);
  expect(fields.slice(1, 8)).toEqual(['board.created', user.id, '', board.id, space.id, '', 'owner']);
  expect(fields[8]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
  expect(fields.slice(9)).toEqual(Array(9).fill(''));
  await expect(actions.getByText('Tableau créé', { exact: true })).toBeVisible();
  await expect(actionType).toHaveValue('board.renamed');
});

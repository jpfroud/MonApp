import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { manageOrganization } from './home-support.mjs';

const adminTitle = 'Classification des tableaux';
const publishTitle = 'Confirmer la publication';
const boardName = 'Plan privé de continuité';
const spaceName = 'Espace confidentiel des opérations';
const level = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const retained = level('internal', 'Usage interne', 'blue');
const retired = level('obsolete', 'Niveau à retirer', 'red');
const originalCatalog = { labels: [retained, retired], defaultId: retained.id };
const nextCatalog = { labels: [retained], defaultId: retained.id };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('publication review keeps the same draft until board and space references are reassigned', async ({ page }) => {
  test.setTimeout(110_000);
  await registerByApi(page, 'Nora Revue');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const headers = { 'X-Canevif-Account': user.id };
  const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation pour la revue' } }), 201);
  const organizationPath = `/api/organizations/${organization.id}`;
  const catalogPath = `${organizationPath}/classification`;
  const readCatalog = async () => (await json(await page.request.get(catalogPath, { headers }))).state;
  const saveCatalog = async (expectedVersion, catalog) => (await json(await page.request.put(catalogPath, {
    headers, data: { expectedVersion, catalog },
  }))).state;
  const initial = await saveCatalog(0, originalCatalog);
  const { state: published } = await json(await page.request.post(`${catalogPath}/publish`, { headers, data: { expectedVersion: initial.version } }));

  const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: spaceName } }), 201);
  const spacePath = `/api/spaces/${space.id}/classification-default`;
  const { classification: configured } = await json(await page.request.put(spacePath, { headers, data: {
    expectedVersion: 0, catalogVersion: published.publishedVersion, labelId: retired.id,
  } }));
  const { board } = await json(await page.request.post('/api/boards', { data: { name: boardName, spaceId: space.id } }), 201);
  expect(board.classification?.id).toBe(retired.id);
  const boardPath = `/api/boards/${board.id}`;
  const boardClassificationPath = `${boardPath}/classification`;
  const draft = await saveCatalog(published.version, nextCatalog);

  await page.goto('/');
  await manageOrganization(page, organization.id, 'Données et classification');
  const admin = page.getByRole('region', { name: adminTitle, exact: true });
  await expect(admin.getByText('Brouillon enregistré', { exact: true })).toBeVisible();
  const review = admin.getByRole('group', { name: publishTitle, exact: true });
  const confirm = button(review, publishTitle);
  const table = review.getByRole('table', { name: 'Impact par niveau', exact: true });
  const removedRow = table.getByRole('row').filter({ hasText: retired.name });

  async function reviewRemoval(counts, blocked) {
    await button(admin, 'Publier le catalogue').click();
    await expect(removedRow.getByText('Retrait', { exact: true })).toBeVisible();
    await expect(removedRow.getByRole('cell')).toHaveText(counts.map(String));
    await expect(table).not.toContainText(boardName);
    await expect(table).not.toContainText(spaceName);
    if (blocked) {
      await expect(removedRow.getByText('Niveau encore utilisé', { exact: true })).toBeVisible();
      await expect(confirm).toBeDisabled();
    } else {
      await expect(removedRow.getByText('Niveau encore utilisé', { exact: true })).toHaveCount(0);
      await expect(confirm).toBeEnabled();
    }
  }

  async function cancelReview() {
    await button(review, 'Annuler').click();
    await expect(review).toHaveCount(0);
    expect(await readCatalog()).toEqual(draft);
  }

  await reviewRemoval([1, 0, 1], true);
  await cancelReview();

  const { draftScope } = await json(await page.request.get(`${boardPath}?metadata=1`, { headers }));
  expect(draftScope).toBeTruthy();
  const { classification: current } = await json(await page.request.get(boardClassificationPath, { headers }));
  const { classification: reassigned } = await json(await page.request.put(boardClassificationPath, { headers, data: {
    draftScope, expectedVersion: current.version, catalogVersion: current.catalogVersion, labelId: retained.id,
    reason: 'Réaffectation avant le retrait du niveau',
  } }));
  expect(reassigned.labelId).toBe(retained.id);

  await reviewRemoval([0, 0, 1], true);
  await cancelReview();

  const { classification: inherited } = await json(await page.request.put(spacePath, { headers, data: {
    expectedVersion: configured.version, catalogVersion: configured.catalogVersion, labelId: null,
  } }));
  expect(inherited).toMatchObject({ overrideId: null, organizationDefaultId: retained.id });
  expect(await readCatalog()).toEqual(draft);

  await reviewRemoval([0, 0, 0], false);
  await confirm.click();
  await expect(admin.getByText('Catalogue publié.', { exact: true })).toBeVisible();
  await expect(review).toHaveCount(0);
  expect(await readCatalog()).toEqual({
    version: draft.version + 1, publishedVersion: published.publishedVersion + 1, published: nextCatalog, draft: null,
  });
});

test('un ordre qui contredit les restrictions s’annonce avant la publication', async ({ page }) => {
  await registerByApi(page, 'Nora Ordre');
  const { user } = await json(await page.request.get('/api/auth/me'));
  const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Ordre' } }), 201);
  await json(await page.request.put(`/api/organizations/${organization.id}/classification`, { headers: { 'X-Canevif-Account': user.id },
    data: { expectedVersion: 0, catalog: { labels: [{ ...level('a', 'Interne', 'blue'), restrictReplication: true }, level('b', 'Secret', 'red')], defaultId: 'a' } } }));
  await page.goto('/');
  await manageOrganization(page, organization.id, 'Données et classification');
  const admin = page.getByRole('region', { name: adminTitle, exact: true });
  const doubt = admin.getByText('« Secret » est plus sensible que « Interne », mais permet la copie', { exact: false });
  await expect(doubt).toBeVisible();
  await admin.getByRole('list', { name: 'Ordre des niveaux', exact: true }).getByRole('button', { name: /Secret/u }).first().click();
  await admin.getByRole('checkbox', { name: 'Restreindre la réplication', exact: true }).check();
  await expect(doubt).toHaveCount(0);
});

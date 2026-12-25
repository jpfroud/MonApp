import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';
import { chooseOrganization, manageOrganization, showHome } from './home-support.mjs';

const classificationTitle = 'Classification du tableau';
const administrationTitle = 'Classification des tableaux';
const internalName = 'Interne côté projet';
const reason = 'Diffusion du compte rendu autorisée';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const boardPath = id => `/api/boards/${id}`;
const classificationPath = id => `${boardPath(id)}/classification`;

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openBoard(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function openClassification(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Accès et collaboration');
  await button(page, classificationTitle).click();
  return page.getByRole('dialog', { name: classificationTitle, exact: true });
}

function watchClassification(page) {
  const changes = [];
  page.on('websocket', socket => {
    const path = new URL(socket.url()).pathname;
    if (!path.endsWith('/live')) return;
    socket.on('framereceived', ({ payload }) => {
      const event = JSON.parse(payload.toString());
      if (event.type.startsWith('board-classification-')) changes.push({ path, event });
    });
  });
  return id => changes.filter(change => change.path === `${boardPath(id)}/live`).map(change => change.event);
}

test('the organization publishes a draft, future boards get its default, and a downgrade requires a reason', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(page, 'Nora Gouvernance'), registerByApi(reader, 'Camille Lecture')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: viewer } = await json(await reader.request.get('/api/auth/me'));
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation des synthèses' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const adminPath = `${organizationPath}/classification`;
    const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: 'Espace de validation' } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${viewer.id}`, { data: { role: 'viewer' } }));
    async function makeBoard(name) {
      return (await json(await page.request.post('/api/boards', { data: { name, spaceId: space.id } }), 201)).board;
    }
    const legacy = await makeBoard('Tableau avant le catalogue');
    const readClassification = async id => (await json(await reader.request.get(classificationPath(id), {
      headers: { 'X-Canevif-Account': viewer.id },
    }))).classification;
    const catalogState = async () => (await json(await page.request.get(adminPath, { headers: { 'X-Canevif-Account': owner.id } }))).state;
    const changes = watchClassification(reader);
    const networkPaths = [];
    reader.on('request', request => networkPaths.push(new URL(request.url()).pathname));
    await reader.goto('/');
    await chooseOrganization(reader, organization.id);
    await showHome(reader, 'Salons');
    await expect(reader.getByText(administrationTitle, { exact: true })).toHaveCount(0);
    await openBoard(reader, legacy.id);

    await page.goto('/');
    await manageOrganization(page, organization.id, 'Données et classification');
    const admin = page.getByRole('region', { name: administrationTitle, exact: true });
    await expect(admin.getByText('Aucun catalogue publié.', { exact: true })).toBeVisible();
    await admin.getByRole('button', { name: /^Interne\b/u }).click();
    const name = admin.getByRole('textbox', { name: 'Nom du niveau', exact: true });
    await name.fill(internalName);
    await button(admin, 'Enregistrer le brouillon').click();
    await expect(admin.getByRole('status')).toHaveText('Brouillon enregistré.');
    const draft = await catalogState();
    expect(draft.published).toBeNull();
    expect(draft.draft.labels.find(label => label.id === 'internal').name).toBe(internalName);
    expect(await readClassification(legacy.id)).toEqual({ version: 0, catalogVersion: 0, labelId: null, labels: [] });
    expect(changes(legacy.id)).toEqual([]);

    const publish = button(admin, 'Publier le catalogue');
    await publish.click();
    const confirmation = admin.getByRole('group', { name: 'Confirmer la publication', exact: true });
    const cancel = button(confirmation, 'Annuler');
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(confirmation).toHaveCount(0);
    expect(await catalogState()).toEqual(draft);
    await publish.click();
    await button(confirmation, 'Confirmer la publication').click();
    await expect(admin.getByRole('status')).toHaveText('Catalogue publié.');
    const published = await catalogState();
    expect(published.published).toEqual(draft.draft);
    expect(published.draft).toBeNull();
    await expect.poll(() => changes(legacy.id)).toEqual([{ type: 'board-classification-invalidated', label: null }]);
    expect(await readClassification(legacy.id)).toMatchObject({ labelId: null, catalogVersion: published.publishedVersion });

    const board = await makeBoard('Tableau après le catalogue');
    expect(await readClassification(board.id)).toMatchObject({ labelId: 'internal', catalogVersion: published.publishedVersion });
    await Promise.all([openBoard(page, board.id), openBoard(reader, board.id)]);
    const badge = view => view.getByRole('banner').locator('.board-classification');
    await expect(badge(page)).toHaveText(internalName);
    await expect(badge(reader)).toHaveText(internalName);

    const first = await openClassification(page);
    const firstLevel = first.getByRole('combobox', { name: 'Niveau', exact: true });
    await expect(firstLevel).toHaveValue('internal');
    await firstLevel.selectOption('restricted');
    await expect(first.getByRole('textbox', { name: 'Motif de l’abaissement', exact: true })).toHaveCount(0);
    await button(first, 'Enregistrer le niveau').click();
    await expect(first).toHaveCount(0);
    await expect(badge(reader)).toHaveText('Restreint');
    // Un clic sur l’étiquette mène au même réglage.
    await badge(reader).click();
    const readOnly = reader.getByRole('dialog', { name: classificationTitle, exact: true });
    const displayed = readOnly.getByRole('combobox', { name: 'Niveau', exact: true });
    await expect(displayed).toHaveValue('restricted');
    await expect(displayed).toBeDisabled();

    const second = await openClassification(page);
    const secondLevel = second.getByRole('combobox', { name: 'Niveau', exact: true });
    await expect(secondLevel).toHaveValue('restricted');
    await secondLevel.selectOption('public');
    const lower = button(second, 'Enregistrer le niveau');
    const motivation = second.getByRole('textbox', { name: 'Motif de l’abaissement', exact: true });
    await expect(motivation).toBeVisible();
    await expect(lower).toBeDisabled();
    expect((await readClassification(board.id)).labelId).toBe('restricted');
    await motivation.fill(reason);
    await expect(lower).toBeEnabled();
    await lower.click();
    await expect(second).toHaveCount(0);
    await expect(badge(reader)).toHaveText('Public');
    await expect(displayed).toHaveValue('public');
    await expect(displayed).toBeDisabled();
    await expect(button(readOnly, 'Enregistrer le niveau')).toBeDisabled();

    const { events } = await json(await page.request.get(`${organizationPath}/audit?type=board.classification.changed&affected=${board.id}`));
    expect(events.map(event => event.classification)).toEqual([
      { previous: { id: 'restricted', name: 'Restreint' }, label: { id: 'public', name: 'Public' }, reason },
      { previous: { id: 'internal', name: internalName }, label: { id: 'restricted', name: 'Restreint' }, reason: null },
    ]);
    const persisted = await json(await reader.request.get(boardPath(board.id)));
    expect(persisted).toMatchObject({ revision: 0, objects: [] });
    expect(JSON.stringify(changes(board.id))).not.toContain(reason);
    expect(JSON.stringify(persisted)).not.toContain(reason);
    expect(networkPaths).not.toContain(classificationPath(legacy.id));
  } finally {
    await context.close();
  }
});

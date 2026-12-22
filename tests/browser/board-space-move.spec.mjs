import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';
import { chooseOrganization, manageOrganization } from './home-support.mjs';

const moveName = 'Déplacer vers un autre salon';
const boardName = 'Tableau du parcours client';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function body(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

function nextPost(page, path) {
  return page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST');
}

test('an owner reviews a move between private spaces and stale access is never applied', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(100_000);
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [departing, arriving] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([registerByApi(owner, 'Nora Propriétaire'), registerByApi(departing, 'Alex Sortie'), registerByApi(arriving, 'Mina Arrivée')]);
    const { organization } = await body(await owner.request.post('/api/organizations', { data: { name: 'Organisation du parcours' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const { space: source } = await body(await owner.request.post(`${organizationPath}/spaces`, { data: { name: 'Découverte' } }), 201);
    const { space: destination } = await body(await owner.request.post(`${organizationPath}/spaces`, { data: { name: 'Mise en service' } }), 201);
    async function join(page, space, role) {
      const { token } = await body(await owner.request.post(`${organizationPath}/invites`), 201);
      await body(await page.request.post('/api/organization-invites/redeem', { data: { token } }));
      const { user } = await body(await page.request.get('/api/auth/me'));
      await body(await owner.request.put(`/api/spaces/${space.id}/members/${user.id}`, { data: { role } }));
      return user;
    }
    await join(departing, source, 'editor');
    const arrival = await join(arriving, destination, 'viewer');
    const { board } = await body(await owner.request.post('/api/boards', { data: { name: boardName, spaceId: source.id } }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const movePath = `${boardPath}/space-move`;
    const initial = await body(await owner.request.get(boardPath));
    const route = `/?board=${board.id}`;
    await Promise.all([owner.goto(route), departing.goto(route)]);
    await Promise.all([owner, departing].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    await expect(button(departing, 'Post-it (N)')).toBeEnabled();
    expect((await arriving.request.get(boardPath)).status()).toBe(404);

    await button(owner, 'Options du tableau').click();
    await showBoardOptionsGroup(owner, 'Gérer le tableau');
    await button(owner, moveName).click();
    const dialog = owner.getByRole('dialog', { name: moveName, exact: true });
    await expect(dialog.getByText(source.name, { exact: true })).toBeVisible();
    const choice = dialog.getByRole('combobox', { name: 'Salon de destination', exact: true });
    await choice.selectOption(destination.id);
    const previewResponse = nextPost(owner, `${movePath}/preview`);
    await button(dialog, 'Examiner l’impact').click();
    const { preview } = await body(await previewResponse);
    expect(preview).toMatchObject({ source: { id: source.id, name: source.name }, destination: { id: destination.id, name: destination.name },
      access: { gained: 1, lost: 1, promoted: 0, demoted: 0 }, canMove: true });
    await expect(dialog.getByText('Alex Sortie', { exact: true })).toHaveCount(0);
    await expect(dialog.getByText('Mina Arrivée', { exact: true })).toHaveCount(0);
    expect((await body(await owner.request.get(boardPath))).board.spaceId).toBe(source.id);

    // The count stays at one gained role, but the destination member now gets editing rights.
    await body(await owner.request.put(`/api/spaces/${destination.id}/members/${arrival.id}`, { data: { role: 'editor' } }));
    const staleMove = nextPost(owner, movePath);
    await button(dialog, 'Confirmer le déplacement').click();
    expect(await body(await staleMove, 409)).toMatchObject({ code: 'board_space_move_changed' });
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect((await body(await departing.request.get(boardPath))).board.role).toBe('editor');
    expect((await arriving.request.get(boardPath)).status()).toBe(404);

    const refreshedResponse = nextPost(owner, `${movePath}/preview`);
    await button(dialog, 'Actualiser l’aperçu').click();
    const refreshed = (await body(await refreshedResponse)).preview;
    expect(refreshed.access).toEqual(preview.access);
    expect(refreshed.token).not.toBe(preview.token);
    const moved = nextPost(owner, movePath);
    await button(dialog, 'Confirmer le déplacement').click();
    expect(await body(await moved)).toMatchObject({ changed: true, board: { id: board.id, spaceId: destination.id } });
    await expect(dialog).toHaveCount(0);
    await expect(owner.getByText('Tableau déplacé.', { exact: true })).toBeVisible();
    expect(new URL(owner.url()).searchParams.get('board')).toBe(board.id);
    await expect(departing.getByRole('alert')).toContainText('Vous n’avez plus accès à ce tableau.');
    await arriving.goto(route);
    await expect(arriving.locator('#connection-status')).toContainText('En direct');
    await expect(button(arriving, 'Post-it (N)')).toBeEnabled();
    const after = await body(await owner.request.get(boardPath));
    expect(after.revision).toBe(initial.revision);
    expect(after.objects).toEqual(initial.objects);

    await owner.locator('.home-mark').click();
    await chooseOrganization(owner, organization.id);
    const spaces = owner.getByRole('list', { name: 'Accès rapide aux salons', exact: true });
    const catalog = owner.locator('.board-grid');
    await button(spaces, source.name).click();
    await expect(catalog.getByRole('button', { name: new RegExp(`^${boardName}`) })).toHaveCount(0);
    await button(spaces, destination.name).click();
    await expect(catalog.getByRole('button', { name: new RegExp(`^${boardName}`) })).toBeVisible();
    await manageOrganization(owner);
    await owner.getByText('Journal d’audit', { exact: true }).click();
    const audit = owner.getByRole('list', { name: 'Actions de l’organisation', exact: true });
    const movedEvent = audit.getByRole('listitem').filter({ hasText: 'Tableau déplacé' });
    await expect(movedEvent).toContainText('Salon précédent');
    await expect(movedEvent).toContainText(source.id);
    await expect(movedEvent).toContainText('Salon de destination');
    await expect(movedEvent).toContainText(destination.id);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

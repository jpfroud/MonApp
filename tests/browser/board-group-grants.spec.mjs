import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

async function create(page, path, data) {
  const response = await page.request.post(path, { data });
  expect(response.status()).toBe(201);
  return response.json();
}

test('an owner assigns a group role, reviews concurrent changes and confirms removal', async ({ page }) => {
  await registerByApi(page, 'Maud Responsable');
  const session = await page.request.get('/api/auth/me');
  expect(session.ok()).toBe(true);
  const { user } = await session.json();
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Topaze' });
  const { space } = await create(page, `/api/organizations/${organization.id}/spaces`, { name: 'Conception' });
  const { board } = await create(page, '/api/boards', { name: 'Plan partagé', spaceId: space.id });

  const catalogPath = `/api/boards/${board.id}/group-grants`;
  const group = { id: randomUUID(), displayName: 'Équipe de conception', memberCount: 4 };
  const writePath = `${catalogPath}/${group.id}`;
  const calls = [];
  let currentRole = null;
  function catalog() {
    return { canAdd: true, groups: currentRole ? [] : [group], grants: currentRole ? [{ ...group, role: currentRole }] : [] };
  }

  await page.route(url => url.pathname === catalogPath || url.pathname === writePath, route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const headers = request.headers();
    const call = { method, path, account: headers['x-monapp-account'] };
    if (method === 'GET' && path === catalogPath) {
      calls.push(call);
      return route.fulfill({ json: catalog() });
    }
    if (method !== 'PUT' || path !== writePath) return route.fallback();
    const body = request.postDataJSON();
    calls.push({ ...call, contentType: headers['content-type'], body });
    if (body.role === 'viewer') {
      currentRole = 'commenter';
      return route.fulfill({ status: 409, json: { code: 'board_group_changed', message: 'L’accès de ce groupe a changé.' } });
    }
    currentRole = body.role;
    return route.fulfill({ json: catalog() });
  });

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  const share = page.getByRole('dialog', { name: 'Partager le tableau', exact: true });
  await share.getByText('Options avancées', { exact: true }).click();
  const opener = share.locator('details > summary').filter({ hasText: /^Accès par groupe$/u });
  const panel = share.getByRole('region', { name: 'Accès par groupe', exact: true });
  await expect(opener).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(calls).toEqual([]);
  await opener.click();

  await expect(panel.getByText('Aucun groupe n’a accès à ce tableau.', { exact: true })).toBeVisible();
  await panel.getByRole('combobox', { name: 'Groupe d’annuaire', exact: true }).selectOption(group.id);
  await panel.getByRole('combobox', { name: 'Rôle du nouveau groupe', exact: true }).selectOption('editor');
  await panel.getByRole('button', { name: 'Ajouter le groupe', exact: true }).click();
  const row = panel.getByRole('list', { name: 'Groupes ayant accès', exact: true }).getByRole('listitem');
  await expect(row).toContainText(group.displayName);
  await expect(row).toContainText('4 membres de l’annuaire · Éditeur');

  const edit = row.getByRole('combobox', { name: `Rôle de ${group.displayName}`, exact: true });
  const save = row.getByRole('button', { name: `Enregistrer le rôle de ${group.displayName}`, exact: true });
  await edit.selectOption('viewer');
  await save.click();
  await expect(panel.getByRole('status')).toHaveText('Les accès ont changé entre-temps. Relisez les rôles avant de réessayer.');
  await expect(row).toContainText('4 membres de l’annuaire · Commentateur');
  await expect(edit).toHaveValue('commenter');
  await expect(save).toBeDisabled();

  const remove = row.getByRole('button', { name: `Retirer l’accès du groupe ${group.displayName}`, exact: true });
  await remove.click();
  const confirmation = panel.getByRole('group', { name: `Retirer l’accès du groupe « ${group.displayName} » à ce tableau ?`, exact: true });
  const cancel = confirmation.getByRole('button', { name: 'Annuler', exact: true });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(remove).toBeFocused();
  expect(calls).toHaveLength(4);

  await remove.click();
  await confirmation.getByRole('button', { name: 'Confirmer le retrait', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Accès du groupe retiré.');
  await expect(panel.getByText('Aucun groupe n’a accès à ce tableau.', { exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);

  const get = { method: 'GET', path: catalogPath, account: user.id };
  const put = { method: 'PUT', path: writePath, account: user.id, contentType: 'application/json' };
  expect(calls).toEqual([
    get,
    { ...put, body: { role: 'editor', expectedRole: null } },
    { ...put, body: { role: 'viewer', expectedRole: 'editor' } },
    get,
    { ...put, body: { role: null, expectedRole: 'commenter' } },
  ]);
});

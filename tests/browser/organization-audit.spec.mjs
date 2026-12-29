import { expect, test } from '@playwright/test';
import { register } from './support.mjs';
import { chooseOrganization, manageOrganization, showHome } from './home-support.mjs';

test('the organization owner browses audit pages without seeing private board content', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    await register(page, 'Juliette Faure');
    await register(member, 'Sami Aït Ali');
    const org = await page.request.post('/api/organizations', { data: { name: 'Atelier Quartz' } });
    expect(org.status()).toBe(201);
    const { organization } = await org.json();
    const path = `/api/organizations/${organization.id}`;
    const createdSpace = await page.request.post(`${path}/spaces`, { data: { name: 'Études' } });
    expect(createdSpace.status()).toBe(201);
    const { space } = await createdSpace.json();
    const invitation = await page.request.post(`${path}/invites`, { data: {} });
    expect(invitation.status()).toBe(201);
    const { token } = await invitation.json();
    const redeemed = await member.request.post('/api/organization-invites/redeem', { data: { token } });
    expect(redeemed.ok()).toBeTruthy();

    const members = await page.request.get(`${path}/members`);
    const { members: directory } = await members.json();
    const editor = directory.find(person => person.name === 'Sami Aït Ali');
    expect(editor).toBeTruthy();
    const granted = await page.request.put(`/api/spaces/${space.id}/members/${editor.userId}`, { data: { role: 'editor' } });
    expect(granted.ok()).toBeTruthy();
    // Qui crée un salon en devient éditeur : la direction en sort pour cet essai.
    const creator = directory.find(person => person.role === 'owner');
    expect((await page.request.delete(`/api/spaces/${space.id}/members/${creator.userId}`)).ok()).toBeTruthy();
    const createdBoard = await member.request.post('/api/boards', { data: { name: 'Cahier confidentiel', spaceId: space.id } });
    expect(createdBoard.status()).toBe(201);
    const { board } = await createdBoard.json();
    const boardPath = `/api/boards/${board.id}`;
    const hidden = await page.request.get(boardPath);
    expect(hidden.status()).toBe(404);
    for (let revision = 1; revision <= 16; revision++) {
      const renamed = await member.request.patch(boardPath, { data: { name: `Cahier confidentiel ${revision}` } });
      expect(renamed.ok()).toBeTruthy();
    }

    await page.reload();
    await manageOrganization(page, { label: 'Atelier Quartz' }, 'Journal d’audit');
    const list = page.getByRole('list', { name: 'Actions de l’organisation' });
    const actions = list.getByRole('listitem');
    await expect(actions).toHaveCount(20);
    await expect(actions.first()).toContainText('Tableau renommé');
    await expect(actions.first()).toContainText('Sami Aït Ali');
    await expect(actions.first()).toContainText('Un tableau que vous n’ouvrez pas');
    await expect(list).not.toContainText(board.id);
    await expect(actions.last()).toContainText('Membre ajouté à l’organisation');
    await expect(list).not.toContainText('Cahier confidentiel');
    await expect(list).not.toContainText(editor.email);
    await expect(list).not.toContainText(token);

    await page.getByRole('button', { name: 'Actions plus anciennes' }).click();
    await expect(actions).toHaveCount(3);
    await expect(actions.last()).toContainText('Organisation créée');
    await expect(page.getByRole('button', { name: 'Actions plus anciennes' })).toBeDisabled();
    await page.getByRole('button', { name: 'Actions plus récentes' }).click();
    await expect(actions).toHaveCount(20);
    await expect(actions.first()).toContainText('Tableau renommé');

    await member.reload();
    await chooseOrganization(member, { label: 'Atelier Quartz' });
    await showHome(member, 'Salons');
    await expect(member.getByText('Journal d’audit', { exact: true })).toHaveCount(0);
    const rejected = await member.request.get(`${path}/audit`);
    expect(rejected.status()).toBe(403);
  } finally { await memberContext.close(); }
});

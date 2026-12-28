import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { chooseOrganization, expectNoAdministration, manageOrganization, openAdminSection } from './home-support.mjs';

const sectionName = 'Rétention et gel des archives';
const section = page => page.getByRole('region', { name: sectionName, exact: true });
const openSection = page => openAdminSection(page, 'Données et classification');
const list = page => page.getByRole('list', { name: 'Archives et tableaux sous gel', exact: true });
const entry = (page, name) => list(page).getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
const btn = (where, name) => where.getByRole('button', { name, exact: true });
const action = (where, name) => where.getByRole('button', { name: new RegExp('^' + name + ' · ', 'u') });
const boardPath = id => '/api/boards/' + id;

async function fixture(page, member) {
  await Promise.all([registerByApi(page, 'Clara Gouvernance'), registerByApi(member, 'Yanis Propriétaire du tableau')]);
  const [{ user: owner }, { user: participant }] = await Promise.all([page, member].map(async actor =>
    (await actor.request.get('/api/auth/me')).json()));
  const response = await page.request.post('/api/organizations', { data: { name: 'Organisation des archives' } });
  expect(response.status()).toBe(201);
  const { organization } = await response.json();
  const path = '/api/organizations/' + organization.id;
  const { token } = await (await page.request.post(path + '/invites', { data: {} })).json();
  expect((await member.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
  const room = async name => (await (await page.request.post(path + '/spaces', { data: { name } })).json()).space;
  // La gouvernance sort du salon des dossiers : ces tableaux lui sont fermés, la liste les désigne par une référence.
  const [space, own] = [await room('Dossiers réservés'), await room('Gouvernance')];
  expect((await page.request.delete('/api/spaces/' + space.id + '/members/' + owner.id)).ok()).toBe(true);
  expect((await page.request.put('/api/spaces/' + space.id + '/members/' + participant.id, { data: { role: 'editor' } })).status()).toBe(200);
  async function archive(actor, name) {
    const created = await actor.request.post('/api/boards', { data: { name, spaceId: (actor === page ? own : space).id } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    expect((await actor.request.delete(boardPath(board.id))).status()).toBe(200);
    return board;
  }
  async function retention() {
    const result = await page.request.get(path + '/retention?limit=50', { headers: { 'X-Canevif-Account': owner.id } });
    expect(result.status()).toBe(200);
    return (await result.json()).boards;
  }
  const listed = async ({ id, name }) => {
    const row = (await retention()).find(board => board.name === name);
    expect(row.id).not.toBe(id);
    return row;
  };
  return { organization, path, owner, participant, archive, retention, listed };
}

async function selectOrganization(page, name) {
  await page.goto('/');
  await manageOrganization(page, { label: name });
  await expect(page.getByRole('list', { name: 'Chiffres de l’espace', exact: true })).toBeVisible();
}

function nextHold(page, path, boardId) {
  return page.waitForResponse(response => new URL(response.url()).pathname === path + '/retention/' + boardId
    && response.request().method() === 'PUT');
}

test('retention inventory paginates, applies and releases an audited hold, and stays owner-only', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const f = await fixture(page, member);
    const target = await f.archive(member, 'Dossier sous contrôle');
    for (let index = 1; index <= 20; index++) await f.archive(page, 'Archive témoin ' + index);
    const initial = await f.listed(target);
    expect(initial.state).toBe('recoverable');
    expect((await page.request.get(boardPath(target.id))).status()).toBe(404);

    const counts = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith(f.path + '/retention')) counts.push(request.method());
    });
    await selectOrganization(page, f.organization.name);
    await expect(section(page)).toHaveCount(0);
    expect(counts).toEqual([]);
    await openSection(page);
    await expect(list(page).getByRole('listitem')).toHaveCount(20);
    await expect(entry(page, target.name)).toHaveCount(0);
    await expect(btn(page, 'Page précédente')).toBeDisabled();
    await btn(page, 'Page suivante').click();
    await expect(list(page).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Tableaux à conserver', exact: true })).toBeFocused();
    const row = entry(page, target.name);
    await expect(row.getByText('Récupérable', { exact: true })).toBeVisible();
    await expect(row.locator('time').last()).toHaveAttribute('datetime', initial.recoveryDeadline);
    await expect(btn(page, 'Page suivante')).toBeDisabled();

    const apply = action(row, 'Appliquer un gel');
    await apply.press('Enter');
    const confirmation = page.getByRole('group', { name: 'Confirmer le gel', exact: true });
    const cancel = btn(confirmation, 'Annuler');
    await expect(cancel).toBeFocused();
    await cancel.press('Escape');
    await expect(confirmation).toHaveCount(0);
    await expect(apply).toBeFocused();
    expect(counts.filter(method => method === 'PUT')).toHaveLength(0);

    await apply.click();
    const applied = nextHold(page, f.path, (await f.listed(target)).id);
    await btn(confirmation, 'Confirmer le gel').click();
    const response = await applied;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).toEqual({ held: true, expectedVersion: initial.version });
    expect(response.request().headers()['x-canevif-account']).toBe(f.owner.id);
    await expect(row.getByText('Sous gel', { exact: true })).toBeVisible();
    await expect(row.locator('time').nth(1)).toHaveAttribute('datetime', initial.recoveryDeadline);
    await expect(page.getByRole('status').filter({ hasText: 'Gel appliqué.' })).toBeVisible();

    expect((await member.request.post(boardPath(target.id) + '/restore')).status()).toBe(200);
    await btn(page, 'Actualiser les archives').click();
    await expect(entry(page, target.name).getByText('Restauré', { exact: true })).toBeVisible();
    const held = await f.listed(target);
    expect(held.state).toBe('held');
    await action(row, 'Lever le gel').click();
    const released = nextHold(page, f.path, (await f.listed(target)).id);
    await btn(page, 'Confirmer la levée du gel').click();
    const releaseResponse = await released;
    expect(releaseResponse.status()).toBe(200);
    expect(releaseResponse.request().postDataJSON()).toEqual({ held: false, expectedVersion: held.version });
    await expect(entry(page, target.name)).toHaveCount(0);
    await expect(btn(page, 'Actualiser les archives')).toBeFocused();

    await openAdminSection(page, 'Journal d’audit');
    await expect(section(page)).toHaveCount(0);
    const audit = page.getByRole('list', { name: 'Actions de l’organisation', exact: true });
    await expect(audit.getByText('Gel d’archive levé', { exact: true })).toBeVisible();
    await expect(audit.getByText('Gel d’archive appliqué', { exact: true })).toBeVisible();
    expect(counts.filter(method => method === 'PUT')).toHaveLength(2);

    // Un membre choisit l’organisation, sans page d’administration.
    await member.goto('/');
    await chooseOrganization(member, { label: f.organization.name });
    await expect(btn(member, 'Nouveau tableau')).toBeVisible();
    await expectNoAdministration(member);
    await expect(member.getByText(sectionName, { exact: true })).toHaveCount(0);
    const denied = await member.request.get(f.path + '/retention', { headers: { 'X-Canevif-Account': f.participant.id } });
    expect(denied.status()).toBe(403);
  } finally { await context.close(); }
});

test('a stale hold confirmation refreshes the archive and requires a fresh decision', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const f = await fixture(page, member);
    const target = await f.archive(member, 'Archive réouverte');
    const initial = (await f.retention())[0];
    await selectOrganization(page, f.organization.name);
    await openSection(page);
    const row = entry(page, target.name);
    const apply = action(row, 'Appliquer un gel');
    await apply.click();
    expect((await member.request.post(boardPath(target.id) + '/restore')).status()).toBe(200);
    expect((await member.request.delete(boardPath(target.id))).status()).toBe(200);
    const rejected = nextHold(page, f.path, (await f.listed(target)).id);
    await btn(page, 'Confirmer le gel').click();
    const conflict = await rejected;
    expect(conflict.status()).toBe(409);
    expect(conflict.request().postDataJSON()).toEqual({ held: true, expectedVersion: initial.version });
    await expect(page.getByRole('alert').filter({ hasText: 'L’état du gel a changé.' })).toBeVisible();
    await expect(btn(page, 'Confirmer le gel')).toHaveCount(0);
    await expect(apply).toBeFocused();
    const current = (await f.retention())[0];
    expect(current).toMatchObject({ version: initial.version + 2, state: 'recoverable' });
    await apply.click();
    const next = nextHold(page, f.path, (await f.listed(target)).id);
    await btn(page, 'Confirmer le gel').click();
    const confirmed = await next;
    expect(confirmed.status()).toBe(200);
    expect(confirmed.request().postDataJSON()).toEqual({ held: true, expectedVersion: current.version });
    await expect(row.getByText('Sous gel', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test.describe('synthetic authorization failures', () => {
  test.use({ serviceWorkers: 'block' });

  test('a proof challenge clears archive metadata and cancels the proposed hold', async ({ browser, baseURL, page }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const member = await context.newPage();
      const f = await fixture(page, member);
      const target = await f.archive(member, 'Archive avec vérification');
      const before = (await f.retention())[0];
      await page.route('**/api/auth/oidc/config', route => route.fulfill({ json: { enabled: true, linked: true } }));
      let needsProof = false;
      await page.route(url => url.pathname.startsWith(f.path + '/retention'), route => needsProof
        ? route.fulfill({ status: 403, json: { code: 'organization_sso_required' } }) : route.continue());
      await selectOrganization(page, f.organization.name);
      await openSection(page);
      const row = entry(page, target.name);
      await action(row, 'Appliquer un gel').click();
      needsProof = true;
      const rejected = nextHold(page, f.path, (await f.listed(target)).id);
      await btn(page, 'Confirmer le gel').click();
      expect((await rejected).status()).toBe(403);
      await expect(page.getByRole('alert').filter({ hasText: 'Vérifiez votre identité d’organisation' })).toBeVisible();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText(target.name, { exact: true })).toHaveCount(0);
      await expect(btn(page, 'Confirmer le gel')).toHaveCount(0);
      expect((await f.retention())[0]).toEqual(before);
      await btn(page, 'Vérifier mon identité').click();
      await expect(page.getByRole('dialog', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
    } finally { await context.close(); }
  });

  test('an organization scope denial discards all visible archive metadata and the decision', async ({ browser, baseURL, page }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const member = await context.newPage();
      const f = await fixture(page, member);
      const target = await f.archive(member, 'Archive hors périmètre');
      let removed = false;
      let subsequentReads = 0;
      await page.route(url => url.pathname.startsWith(f.path + '/retention'), route => {
        if (!removed) return route.continue();
        if (route.request().method() === 'GET') subsequentReads++;
        return route.fulfill({ status: 404, json: { code: 'organization_not_found' } });
      });
      await selectOrganization(page, f.organization.name);
      await openSection(page);
      await action(entry(page, target.name), 'Appliquer un gel').click();
      removed = true;
      const rejected = nextHold(page, f.path, (await f.listed(target)).id);
      await btn(page, 'Confirmer le gel').click();
      expect((await rejected).status()).toBe(404);
      await expect(page.getByRole('alert').filter({ hasText: 'Les archives de cette organisation sont indisponibles' })).toBeVisible();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText(target.name, { exact: true })).toHaveCount(0);
      await expect(btn(page, 'Confirmer le gel')).toHaveCount(0);
      expect(subsequentReads).toBe(0);
    } finally { await context.close(); }
  });
});

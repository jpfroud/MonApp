import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi } from './support.mjs';
import { chooseOrganization, manageOrganization } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('the organization report filters two completed scans and refreshes the stale one only on request', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Nora Rapport');
  const { user: owner } = await json(await page.request.get('/api/auth/me'));
  const headers = { 'X-Canevif-Account': owner.id };
  const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation du rapport' } }), 201);
  const orgPath = `/api/organizations/${organization.id}`;
  const discoveryPath = `${orgPath}/data-discovery`;
  const reportPath = `${discoveryPath}/report`;
  const { space } = await json(await page.request.post(`${orgPath}/spaces`, { data: { name: 'Espace du rapport' } }), 201);
  const rule = { id: 'signal-quartz', name: 'Intitulé de règle privé', phrases: ['Accord Quartz'], objectTypes: ['sticky'] };
  await json(await page.request.put(discoveryPath, { headers, data: { expectedVersion: 0, rules: [rule] } }));

  async function createBoard(name, spaceId) {
    return (await json(await page.request.post('/api/boards', { data: { name, spaceId } }), 201)).board;
  }
  const matching = await createBoard('Dossier Étoile', space.id);
  const empty = await createBoard('Dossier sans signal', space.id);
  const personal = await createBoard('Dossier Étoile personnel');
  const { draftScope: emptyScope } = await json(await page.request.get(`/api/boards/${empty.id}`));
  const cookie = (await page.context().cookies(baseURL)).find(candidate => candidate.name === 'canevif_session');
  expect(Boolean(cookie)).toBe(true);
  const writer = connectBoard(baseURL, matching.id, `${cookie.name}=${cookie.value}`);

  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    expect(emptyScope).toBeTruthy();

    async function commit(operation) {
      const op = { id: randomUUID(), ...operation };
      writer.send({ type: 'op', draftScope, op });
      const applied = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(applied.type).toBe('op');
      return applied.revision;
    }
    const note = { id: randomUUID(), type: 'sticky', text: 'ACCORD QUARTZ, texte synthétique réservé', x: 40, y: 50, w: 180, h: 90 };
    const revision = await commit({ kind: 'create', object: note });
    const readScheduled = async (board, scope) => (await json(await page.request.get(`/api/boards/${board.id}/data-discovery`, {
      headers: { ...headers, 'X-Canevif-Draft-Scope': scope },
    }))).scheduled;
    await json(await page.request.put(`${discoveryPath}/schedule`, { headers, data: { expectedVersion: 0, enabled: true } }));
    await expect.poll(() => Promise.all([readScheduled(matching, draftScope), readScheduled(empty, emptyScope)]), { timeout: 20_000 })
      .toMatchObject([
        { current: true, boardRevision: revision, result: { matchedRules: 1, matchedObjects: 1 } },
        { current: true, boardRevision: 0, result: { matchedRules: 0, matchedObjects: 0 } },
      ]);

    const reportReads = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === reportPath && request.method() === 'GET') reportReads.push(url.search);
    });
    await page.clock.install();
    await page.goto('/');
    await chooseOrganization(page, organization.id);
    await expect(button(page.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), space.name)).toBeVisible();
    await manageOrganization(page, undefined, 'Données et classification');
    const discovery = page.getByRole('region', { name: 'Détection des informations', exact: true });
    const panel = discovery.locator('details.organization-discovery-report');
    const summary = panel.getByText('Rapport de détection', { exact: true });
    await expect(summary).toBeVisible();
    expect(reportReads).toEqual([]);
    await summary.click();

    const table = panel.getByRole('table', { name: 'Rapport de détection', exact: true });
    const link = board => table.getByRole('link', { name: board.name, exact: true });
    const row = board => table.getByRole('row').filter({ has: page.getByRole('link', { name: board.name, exact: true }) });
    const counts = board => row(board).getByRole('cell');
    await expect(link(matching)).toHaveAttribute('href', `/?board=${matching.id}`);
    await expect(link(empty)).toHaveAttribute('href', `/?board=${empty.id}`);
    await expect(link(personal)).toHaveCount(0);
    await expect(row(matching).getByText('À jour', { exact: true })).toBeVisible();
    await expect(counts(matching).nth(3)).toHaveText('1');
    await expect(counts(matching).nth(4)).toHaveText('1');
    await expect(counts(empty).nth(3)).toHaveText('0');
    await expect(counts(empty).nth(4)).toHaveText('0');
    const checkedAt = await row(matching).locator('time').getAttribute('datetime');
    expect(checkedAt).toBeTruthy();
    for (const privateText of [rule.name, rule.phrases[0], note.text]) await expect(panel).not.toContainText(privateText);
    expect(reportReads).toEqual(['']);

    const filters = panel.getByRole('form', { name: 'Filtres du rapport de détection', exact: true });
    const search = filters.getByRole('searchbox', { name: 'Nom du tableau', exact: true });
    const apply = button(filters, 'Appliquer les filtres');
    const status = combo(filters, 'État de l’analyse');
    const matches = combo(filters, 'Correspondances');
    await search.fill('eTOILE');
    await expect(link(empty)).toBeVisible();
    expect(reportReads).toHaveLength(1);
    await apply.click();
    await expect(link(empty)).toHaveCount(0);
    await expect(link(matching)).toBeVisible();
    expect(new URLSearchParams(reportReads.at(-1)).get('q')).toBe('eTOILE');

    await search.fill('');
    await status.selectOption('current');
    await matches.selectOption('none');
    await apply.click();
    await expect(link(empty)).toBeVisible();
    await expect(link(matching)).toHaveCount(0);
    expect(Object.fromEntries(new URLSearchParams(reportReads.at(-1)))).toEqual({ status: 'current', matches: 'none' });

    await status.selectOption('all');
    await matches.selectOption('all');
    await apply.click();
    await expect(link(matching)).toBeVisible();
    expect(reportReads).toHaveLength(4);

    const edited = await commit({ kind: 'update', objectId: note.id, patch: { text: 'Texte sans correspondance' } });
    expect(edited).toBeGreaterThan(revision);
    expect(await readScheduled(matching, draftScope)).toMatchObject({ current: false, boardRevision: revision, checkedAt });
    await page.clock.fastForward(5 * 60_000);
    await expect(row(matching).getByText('À jour', { exact: true })).toBeVisible();
    expect(reportReads).toHaveLength(4);

    await button(filters, 'Actualiser le rapport').click();
    await expect(row(matching).getByText('Périmée', { exact: true })).toBeVisible();
    await expect(row(matching).locator('time')).toHaveAttribute('datetime', checkedAt);
    await expect(counts(matching).nth(3)).toHaveText('—');
    await expect(counts(matching).nth(4)).toHaveText('—');
    await expect(row(empty).getByText('À jour', { exact: true })).toBeVisible();
    expect(reportReads).toHaveLength(5);

    await link(matching).click();
    await expect(page).toHaveURL(new URL(`/?board=${matching.id}`, baseURL).href);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  } finally {
    await writer.close();
  }
});

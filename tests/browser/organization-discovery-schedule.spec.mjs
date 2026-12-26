import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';
import { chooseOrganization, manageOrganization } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

const spaceName = 'Espace de recette planifiée';
const classificationTitle = 'Classification du tableau';
const scheduleTitle = 'Dernière analyse planifiée';
const countText = '1 règle correspondante · 1 objet concerné';
const staleText = 'Ce résultat ne reflète peut-être plus l’état actuel du tableau.';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('a scheduled report is loaded on demand and marks itself stale after a live board edit', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Nora Planification');
  const { user: owner } = await json(await page.request.get('/api/auth/me'));
  const headers = { 'X-Canevif-Account': owner.id };
  const { organization } = await json(await page.request.post('/api/organizations', {
    data: { name: 'Organisation des analyses planifiées' },
  }), 201);
  const organizationPath = `/api/organizations/${organization.id}`;
  const rulesPath = `${organizationPath}/data-discovery`;
  const schedulePath = `${rulesPath}/schedule`;
  const catalogPath = `${organizationPath}/classification`;
  const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: spaceName } }), 201);
  const internal = { id: 'interne', name: 'Interne', color: 'blue', description: '', guidelineUrl: null };
  const reserved = { id: 'reserve', name: 'Réservé', color: 'red', description: '', guidelineUrl: null };
  const { state: draft } = await json(await page.request.put(catalogPath, { headers, data: {
    expectedVersion: 0, catalog: { defaultId: internal.id, labels: [internal, reserved] },
  } }));
  const { state: published } = await json(await page.request.post(`${catalogPath}/publish`, { headers, data: { expectedVersion: draft.version } }));
  const rule = { id: 'signal-prive', name: 'Règle privée de recette', phrases: ['Accord Quartz'],
    objectTypes: ['sticky'], minimumLabelId: reserved.id };
  await json(await page.request.put(rulesPath, { headers, data: {
    expectedVersion: 0, catalogVersion: published.publishedVersion, rules: [rule],
  } }));
  const { board } = await json(await page.request.post('/api/boards', {
    data: { name: 'Tableau des échéances', spaceId: space.id },
  }), 201);
  const boardPath = `/api/boards/${board.id}`;
  const resultPath = `${boardPath}/data-discovery`;
  const boardClassification = async () => (await json(await page.request.get(`${boardPath}/classification`, { headers }))).classification;
  const beforeClassification = await boardClassification();
  expect(beforeClassification.labelId).toBe(internal.id);

  const accountCookie = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  expect(Boolean(accountCookie)).toBe(true);
  const writer = connectBoard(baseURL, board.id, `${accountCookie.name}=${accountCookie.value}`);
  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    async function commit(operation) {
      const op = { id: randomUUID(), ...operation };
      writer.send({ type: 'op', draftScope, op });
      const receipt = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(receipt.type).toBe('op');
      return receipt.revision;
    }
    const note = { id: randomUUID(), type: 'sticky', x: 40, y: 30, w: 180, h: 120,
      text: 'ACCORD QUARTZ et détail de recette' };
    const boardRevision = await commit({ kind: 'create', object: note });
    const reportHeaders = { ...headers, 'X-Canevif-Draft-Scope': draftScope };
    const readReport = async () => json(await page.request.get(resultPath, { headers: reportHeaders }));
    expect(await readReport()).toEqual({ scheduled: null });

    const administration = await page.context().newPage();
    await administration.goto('/');
    await chooseOrganization(administration, organization.id);
    await expect(button(administration.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), spaceName)).toBeVisible();
    await manageOrganization(administration, undefined, 'Données et classification');
    const schedule = administration.locator('details.organization-discovery-schedule');
    await schedule.getByText('Analyses planifiées', { exact: true }).click();
    await expect(schedule.getByText('Planification désactivée.', { exact: true })).toBeVisible();

    async function changeSchedule(toggle, confirm, state) {
      await button(schedule, toggle).click();
      const confirmation = schedule.getByRole('group', { name: confirm, exact: true });
      const [updated] = await Promise.all([
        administration.waitForResponse(response => new URL(response.url()).pathname === schedulePath && response.request().method() === 'PUT'),
        button(confirmation, confirm).click(),
      ]);
      expect(updated.status()).toBe(200);
      await expect(schedule.getByText(state, { exact: true })).toBeVisible();
      await expect(confirmation).toHaveCount(0);
    }
    await changeSchedule('Activer les analyses planifiées', 'Confirmer l’activation', 'Planification activée.');
    await expect(schedule.getByText('Une analyse est prévue toutes les 45 minutes.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await readReport()).scheduled?.boardRevision ?? null, { timeout: 15_000 }).toBe(boardRevision);
    const { scheduled } = await readReport();
    expect(scheduled).toMatchObject({ current: true, catalogVersion: published.publishedVersion,
      result: { matchedRules: 1, matchedObjects: 1, suggestion: { id: reserved.id, rank: 2, currentRank: 1 } } });
    expect(scheduled.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);

    const resultReads = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === resultPath) resultReads.push(request.method());
    });
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Accès et collaboration');
    await button(page, classificationTitle).click();
    const dialog = page.getByRole('dialog', { name: classificationTitle, exact: true });
    const currentLevel = dialog.getByRole('combobox', { name: 'Niveau', exact: true });
    const report = dialog.getByRole('region', { name: scheduleTitle, exact: true });
    const refresh = button(report, 'Actualiser le résultat planifié');
    await expect(refresh).toBeEnabled();
    await expect(currentLevel).toHaveValue(internal.id);
    await expect(report.getByRole('status')).toHaveCount(0);
    expect(resultReads).toEqual([]);
    await refresh.click();
    await expect(report.getByText(countText, { exact: true })).toBeVisible();
    await expect(report.locator('time')).toHaveAttribute('datetime', scheduled.checkedAt);
    await expect(report.locator('time')).not.toHaveText('');
    await expect(report.getByText('Niveau minimal conseillé', { exact: true })).toBeVisible();
    await expect(report.getByText(reserved.name, { exact: true })).toBeVisible();
    await expect(report.getByText(staleText, { exact: true })).toHaveCount(0);
    for (const privateText of [rule.name, rule.phrases[0], note.text]) await expect(report).not.toContainText(privateText);
    expect(resultReads).toEqual(['GET']);

    const nextRevision = await commit({ kind: 'update', objectId: note.id, patch: { text: 'Note sans signal' } });
    expect(nextRevision).toBeGreaterThan(boardRevision);
    await expect(report.getByText(staleText, { exact: true })).toBeVisible();
    await expect(report.getByText(countText, { exact: true })).toBeVisible();
    await expect(report.locator('time')).toHaveAttribute('datetime', scheduled.checkedAt);
    await expect(currentLevel).toHaveValue(internal.id);
    expect((await readReport()).scheduled).toEqual({ ...scheduled, current: false });
    expect(await boardClassification()).toEqual(beforeClassification);
    expect(resultReads).toEqual(['GET']);

    await changeSchedule('Désactiver les analyses planifiées', 'Confirmer la désactivation', 'Planification désactivée.');
    expect(await readReport()).toEqual({ scheduled: null });
    await refresh.click();
    await expect(report.getByText('Aucune analyse planifiée enregistrée.', { exact: true })).toBeVisible();
    await expect(report.locator('time')).toHaveCount(0);
    expect(resultReads).toEqual(['GET', 'GET']);
  } finally {
    await writer.close();
  }
});

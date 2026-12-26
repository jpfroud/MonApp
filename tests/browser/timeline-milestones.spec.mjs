import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const timelineName = 'Chronologie du tableau';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const milestoneRegion = view => view.getByRole('region', { name: 'Jalons', exact: true });
const titleField = region => region.getByLabel('Titre du jalon', { exact: true });
const dateField = region => region.getByLabel('Date du jalon', { exact: true });
const colorField = region => region.getByRole('combobox', { name: 'Couleur du jalon', exact: true });

async function openTimeline(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, timelineName).click();
  const view = page.getByRole('dialog', { name: timelineName, exact: true });
  await expect(milestoneRegion(view)).toBeVisible();
  return view;
}

async function createMilestone(region, { title, date, color }) {
  await button(region, 'Ajouter un jalon').press('Enter');
  await titleField(region).fill(title);
  await dateField(region).fill(date);
  await colorField(region).selectOption(color, { timeout: 7500 });
  await button(region, 'Enregistrer le jalon').press('Enter');
  await expect(button(region, `Aller à ce jalon · ${title.normalize('NFC')}`)).toBeVisible();
}

test('milestones share a dated rail and survive an explicit collaborative merge', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(75_000);
  const viewerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await viewerContext.newPage();
    const [, viewerEmail] = await Promise.all([registerByApi(owner, 'Noa Planification'), registerByApi(viewer, 'Mina Lecture')]);
    const boardId = await createBoardByApi(owner, 'Dates et décisions');
    await grantByApi(owner, boardId, viewerEmail, 'viewer');
    const boardPath = `/api/boards/${boardId}`;
    const milestonesPath = `${boardPath}/timeline-milestones`;
    const account = (await (await owner.request.get('/api/auth/me')).json()).user.id;
    const before = await (await owner.request.get(boardPath)).json();
    const read = async () => {
      const response = await owner.request.get(milestonesPath, { headers: { 'X-Canevif-Account': account } });
      expect(response.status()).toBe(200);
      return response.json();
    };

    const [ownerView, viewerView] = await Promise.all([openTimeline(owner, boardId), openTimeline(viewer, boardId)]);
    const ownerMilestones = milestoneRegion(ownerView);
    const viewerMilestones = milestoneRegion(viewerView);
    await expect(ownerMilestones.getByText('Aucun jalon.', { exact: true })).toBeVisible();
    await expect(button(viewerMilestones, 'Ajouter un jalon')).toHaveCount(0);

    const first = { title: 'E\u0301tape de décision', date: '2040-02-29', color: 'violet' };
    const second = { title: 'Ouverture des essais', date: first.date, color: 'amber' };
    await createMilestone(ownerMilestones, first);
    await createMilestone(ownerMilestones, second);
    const firstTitle = first.title.normalize('NFC');
    const laterDate = '2040-03-01';
    const readerJump = button(viewerMilestones, `Aller à ce jalon · ${firstTitle}`);
    await expect(readerJump).toBeVisible();
    await readerJump.press('Enter');
    const readerDate = viewerView.getByLabel('Aller à une date', { exact: true });
    await expect(readerDate).toHaveValue(first.date);
    await expect(readerDate).toBeFocused();
    await expect(viewerView.locator('.timeline-milestone-rail .timeline-milestone-mark')).toHaveCount(1);
    await expect(button(viewerMilestones, `Modifier le jalon · ${firstTitle}`)).toHaveCount(0);

    await button(ownerMilestones, `Modifier le jalon · ${firstTitle}`).press('Enter');
    const newTitle = 'Décision conservée dans le brouillon';
    await titleField(ownerMilestones).fill(newTitle);
    const state = await read();
    expect(state.version).toBe(2);
    const same = state.milestones.find(milestone => milestone.title === firstTitle);
    const remote = await owner.request.put(milestonesPath, { headers: { 'X-Canevif-Account': account }, data: {
      expectedVersion: state.version, draftScope: before.draftScope,
      milestones: state.milestones.map(milestone => milestone.id === same.id ? { ...milestone, date: laterDate, color: 'blue' } : milestone),
    } });
    expect(remote.status()).toBe(200);
    await expect(ownerMilestones.getByText('Ce jalon a changé pendant votre saisie.', { exact: true })).toBeVisible();
    await expect(titleField(ownerMilestones)).toHaveValue(newTitle);
    await expect(button(ownerMilestones, 'Enregistrer le jalon')).toBeDisabled();
    await button(ownerMilestones, 'Garder mon brouillon').click();
    await expect(dateField(ownerMilestones)).toHaveValue(laterDate);
    await expect(colorField(ownerMilestones)).toHaveValue('blue');
    await button(ownerMilestones, 'Enregistrer le jalon').click();
    await expect(button(viewerMilestones, `Aller à ce jalon · ${newTitle}`)).toBeVisible();
    expect((await read()).milestones.find(milestone => milestone.id === same.id)).toEqual({ id: same.id, date: laterDate, title: newTitle, color: 'blue' });

    const deletion = button(ownerMilestones, `Supprimer le jalon · ${newTitle}`);
    await deletion.press('Enter');
    await expect(button(viewerMilestones, `Aller à ce jalon · ${newTitle}`)).toBeVisible();
    await button(ownerMilestones, 'Confirmer la suppression').press('Enter');
    await expect(button(viewerMilestones, `Aller à ce jalon · ${newTitle}`)).toHaveCount(0);
    const reloaded = milestoneRegion(await openTimeline(viewer, boardId));
    await expect(button(reloaded, `Aller à ce jalon · ${second.title}`)).toBeVisible();
    const after = await (await owner.request.get(boardPath)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual([]);
  } finally { await viewerContext.close(); }
});

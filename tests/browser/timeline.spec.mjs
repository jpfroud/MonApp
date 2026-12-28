import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const timelineName = 'Chronologie du tableau';
const card = (text, dates = {}) => ({ id: randomUUID(), type: 'card', x: 40, y: 60, w: 228, h: 125, text, ...dates });
const start = view => view.getByLabel('Début', { exact: true });
const due = view => view.getByLabel('Échéance', { exact: true });
const scale = view => view.getByRole('combobox', { name: 'Échelle', exact: true });
const save = view => view.getByRole('button', { name: 'Enregistrer les dates', exact: true });
const title = (view, item) => view.getByRole('button', { name: item.text, exact: true });
const bar = (view, item) => view.getByRole('button', { name: new RegExp(`^Dates de ${item.text} ·`) });

async function createWithCards(owner, name, objects) {
  const response = await owner.request.post('/api/boards/import', { data: { name, objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function openTimeline(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await page.getByRole('button', { name: timelineName, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: timelineName, exact: true });
  await expect(dialog.getByRole('heading', { name: timelineName, exact: true })).toBeVisible();
  await expect(scale(dialog)).toHaveValue('month');
  return dialog;
}

const chooseDate = (view, date) => view.getByLabel('Aller à une date', { exact: true }).fill(date);

test('the timeline shares leap-week dates, read-only views and one-day drag undo', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Salomé Planification'), registerByApi(editor, 'Alex Éditeur'), registerByApi(reader, 'Inès Lectrice'),
    ]);
    const deployment = card('Déployer le parcours', { cardStartDate: '2028-02-27', cardDueDate: '2028-03-02' });
    const milestone = card('Jalon intercalaire', { cardDueDate: '2028-02-29' });
    const undated = card('Préparer la formation');
    const id = await createWithCards(page, 'Plan de lancement', [deployment, milestone, undated]);
    const readBoard = async () => (await (await page.request.get(`/api/boards/${id}`)).json());
    const storedCard = async item => (await readBoard()).objects.find(object => object.id === item.id);
    const before = await readBoard();
    await grantByApi(page, id, editorEmail, 'editor');
    await grantByApi(page, id, readerEmail, 'viewer');

    const [ownerTimeline, editorTimeline, readerTimeline] = await Promise.all([page, editor, reader].map(tab => openTimeline(tab, id)));
    for (const dialog of [ownerTimeline, editorTimeline, readerTimeline]) await chooseDate(dialog, '2028-02-29');
    await expect(bar(ownerTimeline, deployment)).toHaveAttribute('data-clipped-start', 'false');
    await expect(bar(ownerTimeline, deployment)).toHaveAttribute('data-clipped-end', 'true');
    await expect(bar(readerTimeline, milestone)).toHaveAccessibleName('Dates de Jalon intercalaire · 29 février 2028');
    await expect(readerTimeline.getByRole('region', { name: 'Cartes sans date' }).getByRole('button', { name: undated.text, exact: true })).toBeVisible();

    for (const dialog of [ownerTimeline, editorTimeline, readerTimeline]) await scale(dialog).selectOption('week');
    await expect(bar(ownerTimeline, deployment)).toHaveAttribute('data-clipped-start', 'true');
    await expect(bar(ownerTimeline, deployment)).toHaveAttribute('data-clipped-end', 'false');
    await title(readerTimeline, milestone).press('Enter');
    await expect(start(readerTimeline)).toHaveValue('');
    await expect(due(readerTimeline)).toHaveValue('2028-02-29');
    await expect(due(readerTimeline)).not.toBeEditable();
    await expect(save(readerTimeline)).toHaveCount(0);
    await readerTimeline.getByRole('button', { name: 'Fermer les dates', exact: true }).click();

    await title(editorTimeline, undated).press('Enter');
    await due(editorTimeline).fill('2028-03-04');
    await save(editorTimeline).press('Enter');
    await expect(save(editorTimeline)).toHaveCount(0);
    await expect(bar(readerTimeline, undated)).toHaveAccessibleName('Dates de Préparer la formation · 4 mars 2028');
    await expect.poll(() => storedCard(undated)).toMatchObject({ cardStartDate: null, cardDueDate: '2028-03-04' });

    const ownerBar = bar(ownerTimeline, deployment);
    const track = ownerTimeline.locator('.timeline-row').filter({ has: title(page, deployment) }).locator('.timeline-track');
    await ownerBar.scrollIntoViewIfNeeded();
    const bounds = await ownerBar.boundingBox();
    expect(bounds).toBeTruthy();
    const oneDay = (await track.evaluate(element => element.clientWidth)) / 7;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + oneDay, y, { steps: 6 });
    await page.mouse.up();
    const movedDates = { cardStartDate: '2028-02-28', cardDueDate: '2028-03-03' };
    await expect.poll(() => storedCard(deployment)).toMatchObject({ ...movedDates, x: deployment.x, y: deployment.y });
    await expect(bar(readerTimeline, deployment)).toHaveAccessibleName('Dates de Déployer le parcours · 28 février 2028 – 3 mars 2028');

    await ownerTimeline.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => storedCard(deployment)).toMatchObject(deployment);
    await expect(bar(readerTimeline, deployment)).toHaveAccessibleName('Dates de Déployer le parcours · 27 février 2028 – 2 mars 2028');
    expect((await readBoard()).revision).toBe(before.revision + 3);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('keeping an editor timeline draft preserves the endpoint changed by another editor', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [first, second] = await Promise.all(contexts.map(context => context.newPage()));
    const [, firstEmail, secondEmail] = await Promise.all([
      registerByApi(page, 'Salomé Planification'), registerByApi(first, 'Alex Éditeur'), registerByApi(second, 'Mika Éditeur'),
    ]);
    const review = card('Revoir le dossier', { cardStartDate: '2028-02-27', cardDueDate: '2028-03-02' });
    const id = await createWithCards(page, 'Relecture partagée', [review]);
    await grantByApi(page, id, firstEmail, 'editor');
    await grantByApi(page, id, secondEmail, 'editor');
    const [mine, theirs] = await Promise.all([openTimeline(first, id), openTimeline(second, id)]);
    await Promise.all([chooseDate(mine, '2028-02-29'), chooseDate(theirs, '2028-02-29')]);
    await Promise.all([title(mine, review).click(), title(theirs, review).click()]);
    await expect(start(mine)).toHaveValue(review.cardStartDate);
    await expect(due(theirs)).toHaveValue(review.cardDueDate);

    await start(mine).fill('2028-02-26');
    await due(theirs).fill('2028-03-04');
    await save(theirs).click();
    await expect(save(theirs)).toHaveCount(0);
    await expect(mine.getByRole('alert').filter({ hasText: 'Les dates enregistrées ont changé' })).toBeVisible();
    await expect(start(mine)).toHaveValue('2028-02-26');
    await expect(save(mine)).toBeDisabled();

    await mine.getByRole('button', { name: 'Garder mon brouillon', exact: true }).click();
    await expect(start(mine)).toHaveValue('2028-02-26');
    await expect(due(mine)).toHaveValue('2028-03-04');
    await save(mine).click();
    await expect(save(mine)).toHaveCount(0);
    await expect(bar(theirs, review)).toHaveAccessibleName('Dates de Revoir le dossier · 26 février 2028 – 4 mars 2028');
    const response = await page.request.get(`/api/boards/${id}`);
    expect(response.status()).toBe(200);
    expect((await response.json()).objects).toMatchObject([{ ...review, cardStartDate: '2028-02-26', cardDueDate: '2028-03-04' }]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('une année tapée sur deux chiffres donne une date de ce siècle', async ({ page }) => {
  await registerByApi(page, 'Lou Années');
  const task = card('Relire', { cardStartDate: '2027-05-10', cardDueDate: '2027-05-12' });
  const id = await createWithCards(page, 'Années', [task]);
  const stored = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0];
  const view = await openTimeline(page, id);
  await chooseDate(view, '2027-05-11');
  await title(view, task).click();
  await due(view).fill('0028-06-01');
  await due(view).press('Enter');
  await expect.poll(async () => (await stored()).cardDueDate).toBe('2028-06-01');
  await expect(save(view)).toHaveCount(0);
  await title(view, task).click();
  await start(view).fill('0202-06-01');
  await save(view).click();
  await expect(view.getByRole('alert')).toHaveText('Écrivez l’année en entier, comme 2027.');
  await start(view).fill('0027-06-01');
  await save(view).click();
  await expect.poll(async () => (await stored()).cardStartDate).toBe('2027-06-01');
});

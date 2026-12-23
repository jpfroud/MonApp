import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const timelineName = 'Chronologie du tableau';
const timelineRegion = view => view.getByRole('region', { name: 'Dépendances', exact: true });
const addDependency = view => view.getByRole('button', { name: 'Ajouter la dépendance', exact: true });
const cardTitle = (timeline, card) => timeline.getByRole('button', { name: card.text, exact: true });
const linkTo = (region, card) => region.getByRole('button', { name: `Voir la dépendance avec ${card.text} sur le canevas`, exact: true });
const card = (text, x, cardStartDate, cardDueDate) => ({
  id: randomUUID(), type: 'card', x, y: 80, w: 228, h: 125, text, cardStartDate, cardDueDate,
});

async function openTimeline(view) {
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(view, 'Vues et présentation');
  await view.getByRole('button', { name: timelineName, exact: true }).click();
  const timeline = view.getByRole('dialog', { name: timelineName, exact: true });
  await timeline.getByLabel('Aller à une date', { exact: true }).fill('2028-02-24');
  await timeline.getByRole('combobox', { name: 'Échelle', exact: true }).selectOption('week');
  return timeline;
}

async function chooseDependency(timeline, from, to) {
  await cardTitle(timeline, from).click();
  const region = timelineRegion(timeline);
  await expect(region.getByRole('combobox', { name: 'Sens', exact: true })).toHaveValue('blocks');
  await region.getByRole('combobox', { name: 'Carte liée', exact: true }).selectOption(to.id);
  await addDependency(region).click();
  return region;
}

test('timeline dependencies reach readers, reject a cycle and remain complete in a duplicate', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alex Coordination'), registerByApi(reader, 'Alix Lectrice')]);
    const first = card('Préparer la synthèse', 40, '2028-02-21', '2028-02-22');
    const second = card('Valider les chiffres', 390, '2028-02-23', '2028-02-24');
    const third = card('Publier le bilan', 740, '2028-02-25', '2028-02-26');
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Préparation du bilan', objects: [first, second, third] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    const snapshot = async (id = board.id) => {
      const response = await page.request.get(`/api/boards/${id}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const edges = state => state.objects.filter(object => object.cardDependency === true);
    const initialRevision = (await snapshot()).revision;
    await grantByApi(page, board.id, email, 'viewer');
    await Promise.all([page.goto(url), reader.goto(url)]);
    const [ownerTimeline, readerTimeline] = await Promise.all([openTimeline(page), openTimeline(reader)]);
    await cardTitle(readerTimeline, first).click();
    const readerRegion = timelineRegion(readerTimeline);
    await expect(addDependency(readerRegion)).toHaveCount(0);
    await expect(readerRegion.getByRole('combobox', { name: 'Carte liée', exact: true })).toHaveCount(0);

    const outgoing = await chooseDependency(ownerTimeline, first, second);
    await expect(outgoing.getByRole('status')).toHaveText('Dépendance ajoutée.');
    await expect(readerRegion.getByText(`Bloque ${second.text}`, { exact: true })).toBeVisible();
    await cardTitle(readerTimeline, second).click();
    await expect(readerRegion.getByText(`Bloquée par ${first.text}`, { exact: true })).toBeVisible();
    await expect(addDependency(readerRegion)).toHaveCount(0);
    const afterFirst = await snapshot();
    expect(afterFirst.revision).toBe(initialRevision + 1);
    expect(edges(afterFirst)).toMatchObject([{ type: 'connector', fromId: first.id, toId: second.id }]);

    const overlay = readerTimeline.locator('canvas.timeline-connections');
    await expect(overlay).toBeVisible();
    await expect.poll(() => overlay.evaluate(canvas => {
      const drawing = canvas.getContext('2d');
      if (!drawing || !canvas.width || !canvas.height) return false;
      const pixels = drawing.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 3; index < pixels.length; index += 4) if (pixels[index]) return true;
      return false;
    })).toBe(true);
    const show = readerTimeline.getByRole('checkbox', { name: 'Afficher les dépendances', exact: true });
    await expect(show).toBeChecked();
    await show.uncheck();
    await expect(overlay).toBeHidden();
    await expect(readerRegion.getByText(`Bloquée par ${first.text}`, { exact: true })).toBeVisible();

    await linkTo(readerRegion, first).click();
    await expect(readerTimeline).toBeHidden();
    const properties = await showObjectProperties(reader);
    await expect(properties.getByText('Dépendance de carte', { exact: true })).toBeVisible();

    const secondOutgoing = await chooseDependency(ownerTimeline, second, third);
    await expect(secondOutgoing.getByRole('status')).toHaveText('Dépendance ajoutée.');
    const graph = await snapshot();
    expect(graph.revision).toBe(initialRevision + 2);
    expect(edges(graph)).toMatchObject([
      { type: 'connector', fromId: first.id, toId: second.id }, { type: 'connector', fromId: second.id, toId: third.id },
    ]);
    const rejected = await chooseDependency(ownerTimeline, third, first);
    await expect(rejected.getByRole('alert')).toHaveText('Cette dépendance créerait un cycle entre les cartes.');
    const afterCycle = await snapshot();
    expect(afterCycle.revision).toBe(graph.revision);
    expect(edges(afterCycle)).toEqual(edges(graph));

    await ownerTimeline.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Gérer le tableau');
    await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
    const [duplicate] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `${path}/duplicate`),
      page.getByRole('dialog', { name: 'Dupliquer le tableau', exact: true }).getByRole('button', { name: 'Dupliquer', exact: true }).click(),
    ]);
    expect(duplicate.status()).toBe(201);
    const { board: copy } = await duplicate.json();
    await expect(page).toHaveURL(current => current.searchParams.get('board') === copy.id);
    expect(edges(await snapshot(copy.id))).toEqual(edges(graph));

    await page.goto(url);
    const original = await openTimeline(page);
    const shared = await openTimeline(reader);
    await Promise.all([cardTitle(original, first).click(), cardTitle(shared, first).click()]);
    await timelineRegion(original).getByRole('button', { name: `Retirer la dépendance avec ${second.text}`, exact: true }).click();
    await expect(timelineRegion(original).getByRole('status')).toHaveText('Dépendance retirée.');
    await expect(timelineRegion(shared).getByText('Aucune dépendance.', { exact: true })).toBeVisible();
    const afterRemove = await snapshot();
    expect(afterRemove.revision).toBe(initialRevision + 3);
    expect(edges(afterRemove)).toEqual([edges(graph)[1]]);
    expect(edges(await snapshot(copy.id))).toHaveLength(2);
  } finally {
    await context.close();
  }
});

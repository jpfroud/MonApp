import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, openExport, showBoardOptionsGroup, chooseLibraryImport } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const boardPath = id => `/api/boards/${id}`;
const milestonesPath = id => `${boardPath(id)}/timeline-milestones`;

test('the board JSON export carries current milestones and imports them into an independent private timeline', async ({ page, browser, baseURL }) => {
  test.setTimeout(75_000);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Calendrier'), registerByApi(reader, 'Mina Lecture')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const name = 'Échéances de la livraison';
    const note = { id: randomUUID(), type: 'sticky', x: 32, y: 40, w: 180, h: 100, text: 'Ordre du jour' };
    const fixture = await page.request.post('/api/boards/import', { data: { name, objects: [note] } });
    expect(fixture.status()).toBe(201);
    const { board: original } = await fixture.json();
    await grantByApi(page, original.id, readerEmail, 'viewer');
    const base = await (await page.request.get(boardPath(original.id))).json();
    const first = { id: randomUUID(), date: '2040-02-29', title: 'Décision préparatoire', color: 'violet' };
    const second = { id: randomUUID(), date: '2040-03-07', title: 'Livraison approuvée 🌿', color: 'amber' };

    async function publish(expectedVersion, milestones) {
      const response = await page.request.put(milestonesPath(original.id), { headers, data: {
        expectedVersion, draftScope: base.draftScope, milestones,
      } });
      expect(response.status()).toBe(200);
      return response.json();
    }

    await publish(0, [first]);
    await page.goto(`/?board=${original.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const current = await publish(1, [first, second]);
    expect(current.version).toBe(2);
    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter le tableau (JSON)');
    const downloading = page.waitForEvent('download');
    await button(page, 'Exporter le tableau (JSON)').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.canevif\.json$/u);
    const bytes = await readFile(await download.path());
    const archive = JSON.parse(bytes.toString('utf8'));
    expect(archive.name).toBe(name);
    expect(archive.objects).toEqual([note]);
    expect(archive.timelineMilestones).toEqual([first, second]);
    for (const field of ['members', 'draftScope', 'organizationId', 'spaceId', 'versions', 'audit']) {
      expect(archive).not.toHaveProperty(field);
    }

    const updated = { ...first, title: 'Décision décalée' };
    await publish(2, [updated]);
    await page.goto('/');
    await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
    const form = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
    await form.getByLabel('Fichier JSON', { exact: true }).setInputFiles({
      name: 'calendrier.canevif.json', mimeType: 'application/json', buffer: bytes,
    });
    const posted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/boards/import' && response.request().method() === 'POST');
    await button(form, 'Importer').click();
    const response = await posted;
    expect(response.status()).toBe(201);
    expect(response.request().headers()['x-canevif-account']).toBe(user.id);
    const data = response.request().postDataJSON();
    expect(data.importId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(data.timelineMilestones).toEqual([first, second]);
    const { board: copy } = await response.json();
    expect(copy.id).not.toBe(original.id);
    await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(copy.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');

    const stored = await (await page.request.get(boardPath(copy.id))).json();
    expect(stored.objects).toEqual([note]);
    expect(stored.members.map(member => member.userId)).toEqual([user.id]);
    expect((await reader.request.get(boardPath(original.id))).status()).toBe(200);
    expect((await reader.request.get(boardPath(copy.id))).status()).toBe(404);
    expect(await (await page.request.get(milestonesPath(copy.id), { headers })).json()).toEqual({ version: 1, milestones: [first, second] });
    expect(await (await page.request.get(milestonesPath(original.id), { headers })).json()).toEqual({ version: 3, milestones: [updated] });

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Chronologie du tableau').click();
    const timeline = page.getByRole('dialog', { name: 'Chronologie du tableau', exact: true });
    const region = timeline.getByRole('region', { name: 'Jalons', exact: true });
    await expect(button(region, `Aller à ce jalon · ${first.title}`)).toBeVisible();
    await expect(button(region, `Aller à ce jalon · ${updated.title}`)).toHaveCount(0);
    await button(region, `Aller à ce jalon · ${second.title}`).click();
    await expect(timeline.getByLabel('Aller à une date', { exact: true })).toHaveValue(second.date);
    await button(region, `Modifier le jalon · ${second.title}`).click();
    await expect(region.getByRole('combobox', { name: 'Couleur du jalon', exact: true })).toHaveValue(second.color);
  } finally { await readerContext.close(); }
});

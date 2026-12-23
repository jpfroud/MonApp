import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { facilitateByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

async function deck(page, titles) {
  const frames = titles.map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 450, y: 0, w: 300 + index * 20, h: 240 }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Ordre de la revue', objects: frames } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  return { id: board.id, frames, path: `/api/boards/${board.id}/presentation-sequence` };
}

async function openSequence(page) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await page.getByRole('button', { name: 'Ordre de présentation', exact: true }).click();
  return page.getByRole('dialog', { name: 'Ordre de présentation', exact: true });
}

async function download(page, button) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).click()]);
  return readFile(await file.path());
}

test('a live deck follows its saved order and omits pages from PDF while JSON preserves its frames', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await context.newPage();
    const [email] = await Promise.all([registerByApi(viewer, 'Malik Denis'), registerByApi(page, 'Émilie Laurent')]);
    const { id, frames: [first, next, last] } = await deck(page, ['Ouverture', 'Prochaines décisions', 'Clôture']);
    await grantByApi(page, id, email, 'viewer');
    const url = `/?board=${id}`;
    await Promise.all([page.goto(url), viewer.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await viewer.locator('#present-board').click();
    const active = viewer.getByRole('combobox', { name: 'Zone présentée', exact: true });
    await expect(active).toHaveValue(first.id);

    const order = await openSequence(page);
    const up = order.getByRole('button', { name: 'Monter Clôture', exact: true });
    await up.click();
    await up.click();
    await order.getByRole('checkbox', { name: 'Inclure Ouverture dans la présentation' }).uncheck();
    await order.getByRole('button', { name: 'Enregistrer l’ordre', exact: true }).click();
    await expect(order.getByRole('status')).toHaveText('Ordre de présentation enregistré.');
    await expect(active).toHaveValue(next.id);
    await expect(active.locator('option')).toHaveText([last.text, next.text]);
    await order.getByRole('button', { name: 'Fermer', exact: true }).click();

    await viewer.getByRole('button', { name: 'Quitter la présentation', exact: true }).click();
    const readerOrder = await openSequence(viewer);
    await expect(readerOrder.locator('li strong')).toHaveText([last.text, first.text, next.text]);
    const save = readerOrder.getByRole('button', { name: 'Enregistrer l’ordre' });
    await expect(save).toHaveCount(0);
    await readerOrder.getByRole('button', { name: 'Fermer', exact: true }).click();
    // Un éditeur lit cet ordre sans le changer ; désigné pour animer, il le change sans recharger la page.
    await grantByApi(page, id, email, 'editor');
    await expect(viewer.getByRole('button', { name: 'Texte (T)', exact: true })).toBeVisible();
    await openSequence(viewer);
    await expect(readerOrder.locator('li strong')).toHaveText([last.text, first.text, next.text]);
    await expect(save).toHaveCount(0);
    await facilitateByApi(page, id, viewer);
    await expect(save).toBeVisible();
    await readerOrder.getByRole('button', { name: 'Fermer', exact: true }).click();
    await viewer.locator('#present-board').click();
    await expect(active).toHaveValue(last.id);

    const artifact = JSON.parse((await download(page, 'Exporter le tableau (JSON)')).toString('utf8'));
    expect(artifact.objects.map(object => object.id)).toEqual([first.id, next.id, last.id]);
    expect(artifact.presentationSequence).toEqual([{ id: last.id, omitted: false }, { id: first.id, omitted: true }, { id: next.id, omitted: false }]);
    expect(artifact.revision).toBe(0);
    const pdf = (await download(page, 'Exporter les zones en PDF')).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  } finally { await context.close(); }
});

test('a draft reorder can be reapplied while keeping a concurrent omission', async ({ page }) => {
  await registerByApi(page, 'Gaël Fabre');
  const { id, frames: [first, second], path } = await deck(page, ['Contexte', 'Décisions']);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const dialog = await openSequence(page);
  await dialog.getByRole('button', { name: 'Monter Décisions', exact: true }).click();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const { sequence } = await (await page.request.get(path)).json();
  const remote = await page.request.patch(path, { data: {
    draftScope, expectedVersion: sequence.version, frames: [{ id: first.id, omitted: true }, { id: second.id, omitted: false }],
  } });
  expect(remote.ok()).toBe(true);
  const conflict = dialog.getByRole('region', { name: 'Ordre de présentation modifié' });
  await expect(conflict).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Enregistrer l’ordre', exact: true })).toBeDisabled();
  await conflict.getByRole('button', { name: 'Réutiliser mes réglages', exact: true }).click();
  await expect(dialog.locator('li strong')).toHaveText([second.text, first.text]);
  await expect(dialog.getByRole('checkbox', { name: 'Inclure Contexte dans la présentation' })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Enregistrer l’ordre', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Ordre de présentation enregistré.');
  const confirmed = await (await page.request.get(path)).json();
  expect(confirmed.sequence.frames).toEqual([{ id: second.id, omitted: false }, { id: first.id, omitted: true }]);
});

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, presentInWindow, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const frame = (text, x) => ({ id: randomUUID(), type: 'frame', x, y: 30, w: 420, h: 260, text });

async function importFrames(page, frames) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Présenter la feuille de route', objects: frames } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function notesFor(view, boardId, frameId) {
  await view.goto(`/?board=${boardId}#object=${frameId}`);
  return openNotes(view);
}

async function openNotes(view) {
  await expect(view.locator('#connection-status')).toContainText('En direct');
  const properties = await showObjectProperties(view, 'Animation et présentation');
  await properties.getByRole('button', { name: 'Notes du présentateur', exact: true }).click();
  const dialog = view.getByRole('dialog', { name: 'Notes du présentateur', exact: true });
  await expect(dialog.getByRole('textbox', { name: 'Notes privées de la zone' })).toBeEditable();
  return dialog;
}

test('presenter notes follow the current frame and stay private in presentation and JSON', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await context.newPage();
    const [email] = await Promise.all([registerByApi(viewer, 'Lara Garnier'), registerByApi(page, 'Félix Masson')]);
    const first = frame('Priorités de l’équipe', 0);
    const second = frame('Décisions attendues', 510);
    const id = await importFrames(page, [first, second]);
    await grantByApi(page, id, email, 'viewer');
    const dialog = await notesFor(page, id, first.id);
    const secret = 'Rappeler le décalage des ateliers.\nGarder trois minutes pour les questions.';
    await dialog.getByRole('textbox', { name: 'Notes privées de la zone' }).fill(secret);
    await dialog.getByRole('button', { name: 'Enregistrer les notes' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Notes enregistrées.');
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await presentInWindow(page);
    const presentation = page.getByRole('region', { name: 'Commandes de présentation', exact: true });
    await presentation.getByRole('button', { name: 'Notes du présentateur', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Notes du présentateur', exact: true });
    const current = panel.getByRole('textbox', { name: 'Notes privées de la zone' });
    await expect(current).toHaveValue(secret);
    await current.press('ArrowRight');
    await expect(page.getByRole('combobox', { name: 'Zone présentée' })).toHaveValue(first.id);
    await page.getByRole('button', { name: 'Zone suivante', exact: true }).click();
    await expect(panel.getByText(second.text, { exact: true })).toBeVisible();
    await expect(current).toHaveValue('');
    await page.getByRole('button', { name: 'Zone précédente', exact: true }).click();
    await expect(current).toHaveValue(secret);

    const readerDialog = await notesFor(viewer, id, first.id);
    await expect(readerDialog.getByRole('textbox', { name: 'Notes privées de la zone' })).toHaveValue('');
    await expect(current).toHaveValue(secret);
    await current.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(presentation.getByRole('button', { name: 'Notes du présentateur', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Quitter la présentation', exact: true }).click();
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Exporter');
    const [exported] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click(),
    ]);
    const json = JSON.parse(await readFile(await exported.path(), 'utf8'));
    expect(json.revision).toBe(0);
    expect(json.objects.map(object => object.id)).toEqual([first.id, second.id]);
    expect(JSON.stringify(json)).not.toContain('Rappeler le décalage');
  } finally { await context.close(); }
});

test('presenter notes preserve a local draft when another tab saves first', async ({ page }) => {
  await registerByApi(page, 'Maeva Baron');
  const slide = frame('Mise au point', 0);
  const id = await importFrames(page, [slide]);
  const dialog = await notesFor(page, id, slide.id);
  const field = dialog.getByRole('textbox', { name: 'Notes privées de la zone' });
  const save = dialog.getByRole('button', { name: 'Enregistrer les notes' });
  const path = `/api/boards/${id}/presenter-notes/${slide.id}`;
  const other = await page.context().newPage();
  try {
    await field.fill('Ajouter un exemple au début.');
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.locator('.home-mark').click();
    await expect(page.getByText('Enregistrez ou abandonnez vos notes de présentation avant de quitter le tableau.', { exact: true })).toBeVisible();
    await openNotes(page);
    await expect(field).toHaveValue('Ajouter un exemple au début.');
    const { board } = await (await other.request.get(`/api/boards/${id}`)).json();
    const headers = { 'X-MonApp-Account': board.ownerId };
    const { note } = await (await other.request.get(path, { headers })).json();
    const remote = await other.request.put(path, { headers, data: { text: 'Proposer la démo après le vote.', expectedVersion: note.version, frameRevision: note.frameRevision } });
    expect(remote.ok()).toBe(true);
    await save.click();
    const conflict = dialog.getByRole('region', { name: 'Version enregistrée' });
    await expect(conflict).toContainText('Proposer la démo après le vote.');
    await expect(field).toHaveValue('Ajouter un exemple au début.');
    await expect(save).toBeDisabled();
    await conflict.getByRole('button', { name: 'Garder ma saisie', exact: true }).click();
    await save.click();
    await expect(dialog.getByRole('status')).toHaveText('Notes enregistrées.');
    await page.reload();
    const reloaded = await openNotes(page);
    await expect(reloaded.getByRole('textbox', { name: 'Notes privées de la zone' })).toHaveValue('Ajouter un exemple au début.');
    await field.fill('Brouillon à abandonner');
    await dialog.getByRole('button', { name: 'Abandonner le brouillon', exact: true }).click();
    await expect(field).toHaveValue('Ajouter un exemple au début.');
  } finally { await other.close(); }
});
